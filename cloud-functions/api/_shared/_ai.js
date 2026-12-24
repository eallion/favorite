import OpenAI from 'openai';
import { apiError } from './_http.js';
import { assertPublicHttpUrl, safeFetch, readResponseBuffer } from './_ssrf.js';
import { getSetting } from './_db.js';

const PROVIDER_DEFAULT_BASE_URL = {
  claude: 'https://api.anthropic.com/v1',
  openai: 'https://api.openai.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
  grok: 'https://api.x.ai/v1',
  deepseek: 'https://api.deepseek.com/v1',
  custom: '',
};

const DEFAULT_PROMPTS = {
  describe: 'Title: {title}\nURL: {url}\n请用简体中文写一句不超过 15 个词的网站简介，只返回简介文本，不要引号。',
  suggestCategory:
    'Website: "{title}" ({url})\n\nAvailable Categories:\n{categories}\n\nReturn ONLY the id of the best matching category. If unsure, return \'common\'.',
};

const DESCRIBE_SYSTEM_PROMPT = 'You are a helpful assistant that summarizes website bookmarks.';
const SUGGEST_SYSTEM_PROMPT = 'You are an intelligent classification assistant. You only output the category ID.';

async function safeOpenAiFetch(url, init = {}) {
  const method = init.method || 'GET';
  const headers = {};
  new Headers(init.headers || {}).forEach((value, key) => {
    headers[key] = value;
  });
  let body;
  if (typeof init.body === 'string') body = init.body;
  else if (init.body instanceof Uint8Array) body = init.body;
  else if (init.body instanceof ArrayBuffer) body = init.body;
  const result = await safeFetch(url, {
    method,
    headers,
    body,
    timeoutMs: 30000,
  });
  try {
    const buffer = await readResponseBuffer(result.response, 10 * 1024 * 1024);
    const responseHeaders = new Headers();
    result.response.headers.forEach((value, key) => responseHeaders.set(key, value));
    return new Response(buffer, {
      status: result.response.status,
      statusText: result.response.statusText,
      headers: responseHeaders,
    });
  } finally {
    await result.close();
  }
}

async function fetchJson(url, { method = 'GET', headers = {}, body, timeoutMs = 30000, maxBytes = 2 * 1024 * 1024 } = {}) {
  const result = await safeFetch(url, { method, headers, body, timeoutMs });
  try {
    const buffer = await readResponseBuffer(result.response, maxBytes);
    const text = new TextDecoder().decode(buffer);
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    return { ok: result.response.ok, status: result.response.status, data, text };
  } finally {
    await result.close();
  }
}

export async function getAiRuntimeConfig(db, env, override = null, { requireModel = true } = {}) {
  const stored = await getSetting(db, 'ai', {});
  const base = stored && typeof stored === 'object' ? stored : {};
  const over = override && typeof override === 'object' ? override : {};
  const provider =
    PROVIDER_DEFAULT_BASE_URL[over.provider] !== undefined
      ? over.provider
      : PROVIDER_DEFAULT_BASE_URL[base.provider] !== undefined
        ? base.provider
        : 'custom';
  const baseUrl = String(over.baseUrl || base.baseUrl || PROVIDER_DEFAULT_BASE_URL[provider] || '').trim();
  const model = String(over.model !== undefined ? over.model : base.model || '').trim();
  if (!baseUrl) apiError(400, 'AI_BASE_URL_MISSING', '请先配置 AI Base URL');
  if (requireModel && !model) apiError(400, 'AI_MODEL_MISSING', '请先获取并选择 AI 模型');
  assertPublicHttpUrl(baseUrl);
  const overrideKey = typeof over.apiKey === 'string' ? over.apiKey.trim() : '';
  const storedKey = typeof base.apiKey === 'string' ? base.apiKey.trim() : '';
  const apiKey = overrideKey || storedKey || String(env?.AI_API_KEY || '').trim();
  if (!apiKey) apiError(503, 'AI_KEY_MISSING', '请先在设置面板填写 API Key 或配置服务端 AI_API_KEY');
  const basePrompts = base.prompts && typeof base.prompts === 'object' ? base.prompts : {};
  const prompts = {
    describe: String(basePrompts.describe || '').trim() || DEFAULT_PROMPTS.describe,
    suggestCategory: String(basePrompts.suggestCategory || '').trim() || DEFAULT_PROMPTS.suggestCategory,
  };
  return { provider, baseUrl: baseUrl.replace(/\/$/, ''), model, apiKey, prompts };
}

function createClient(config) {
  return new OpenAI({
    apiKey: config.apiKey,
    baseURL: config.baseUrl,
    fetch: safeOpenAiFetch,
  });
}

function renderPrompt(template, vars) {
  return String(template || '').replace(/\{(title|url|categories)\}/g, (_, key) => String(vars[key] ?? ''));
}

async function listModels(config) {
  const headers = { Accept: 'application/json' };
  if (config.provider === 'claude') {
    headers['x-api-key'] = config.apiKey;
    headers['anthropic-version'] = '2023-06-01';
  } else {
    headers.Authorization = `Bearer ${config.apiKey}`;
  }
  const result = await fetchJson(`${config.baseUrl}/models`, { headers, timeoutMs: 20000 });
  if (result.ok && result.data) {
    const list = Array.isArray(result.data.data)
      ? result.data.data
      : Array.isArray(result.data.models)
        ? result.data.models
        : [];
    const models = list
      .map((item) => (typeof item === 'string' ? item : item?.id || item?.name || ''))
      .filter(Boolean)
      .map((id) => String(id).replace(/^models\//, ''));
    if (models.length > 0) return { models: Array.from(new Set(models)) };
  }
  if (config.provider === 'gemini') {
    const nativeUrl = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(config.apiKey)}`;
    const native = await fetchJson(nativeUrl, { headers: { Accept: 'application/json' }, timeoutMs: 20000 });
    if (native.ok && native.data && Array.isArray(native.data.models)) {
      const models = native.data.models
        .filter(
          (item) =>
            !Array.isArray(item.supportedGenerationMethods) ||
            item.supportedGenerationMethods.includes('generateContent'),
        )
        .map((item) => String(item.name || '').replace(/^models\//, ''))
        .filter(Boolean);
      if (models.length > 0) return { models: Array.from(new Set(models)) };
    }
  }
  apiError(502, 'AI_MODELS_FAILED', '获取模型列表失败，请检查 API Key 与 Base URL');
}

async function callClaude(config, { system, prompt, maxTokens, temperature }) {
  const result = await fetchJson(`${config.baseUrl}/messages`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': config.apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: config.model,
      max_tokens: maxTokens,
      temperature,
      system,
      messages: [{ role: 'user', content: prompt }],
    }),
    timeoutMs: 30000,
    maxBytes: 10 * 1024 * 1024,
  });
  if (!result.ok) {
    apiError(502, 'AI_REQUEST_FAILED', 'AI 请求失败，请检查模型与密钥');
  }
  const content = result.data?.content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((item) => item?.type === 'text')
    .map((item) => item.text || '')
    .join('')
    .trim();
}

export async function runAiAction(db, env, body) {
  const action = body.action;
  if (action === 'models') {
    const config = await getAiRuntimeConfig(db, env, body.config, { requireModel: false });
    return await listModels(config);
  }
  const config = await getAiRuntimeConfig(db, env, action === 'test' ? body.config : null);
  const isClaude = config.provider === 'claude';
  const client = isClaude ? null : createClient(config);

  const complete = async ({ system, prompt, maxTokens, temperature }) => {
    if (isClaude) {
      return callClaude(config, { system, prompt, maxTokens, temperature });
    }
    const result = await client.chat.completions.create({
      model: config.model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: prompt },
      ],
      temperature,
      max_tokens: maxTokens,
    });
    return result.choices?.[0]?.message?.content?.trim() || '';
  };

  if (action === 'test') {
    const started = Date.now();
    try {
      const text = await complete({
        system: 'You are a helpful assistant.',
        prompt: 'ping',
        maxTokens: 4,
        temperature: 0,
      });
      return {
        ok: true,
        provider: config.provider,
        model: config.model,
        latencyMs: Date.now() - started,
        message: text || '连接成功',
      };
    } catch (error) {
      return {
        ok: false,
        provider: config.provider,
        model: config.model,
        latencyMs: Date.now() - started,
        message: 'AI 连接测试失败，请检查 Base URL、模型与密钥',
      };
    }
  }

  if (action === 'describe') {
    const prompt = renderPrompt(config.prompts.describe, {
      title: body.title || '',
      url: body.url || '',
    });
    const text = await complete({
      system: DESCRIBE_SYSTEM_PROMPT,
      prompt,
      maxTokens: 80,
      temperature: 0.5,
    });
    if (!text) apiError(502, 'AI_EMPTY_RESPONSE', 'AI 未返回有效描述');
    return { text };
  }

  if (action === 'suggest-category') {
    const categories = Array.isArray(body.categories) ? body.categories : [];
    const catList = categories.map((c) => `${c.id}: ${c.name}`).join('\n');
    const prompt = renderPrompt(config.prompts.suggestCategory, {
      title: body.title || '',
      url: body.url || '',
      categories: catList,
    });
    const text = await complete({
      system: SUGGEST_SYSTEM_PROMPT,
      prompt,
      maxTokens: 40,
      temperature: 0,
    });
    const allowed = new Set(categories.map((c) => c.id));
    const matched = (text.match(/[a-zA-Z0-9_-]+/g) || []).find((id) => allowed.has(id));
    return { categoryId: matched || null };
  }

  apiError(400, 'INVALID_AI_ACTION', '不支持的 AI 操作');
}
