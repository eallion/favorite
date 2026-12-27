import OpenAI from 'openai';
import { apiError } from './_http.js';
import { assertPublicHttpUrl, safeFetch, readResponseBuffer } from './_ssrf.js';
import { getSetting } from './_db.js';
import { AI_PROVIDER_DEFAULT_BASE_URL, normalizeAiBaseUrl } from './_schemas.js';

const ANTHROPIC_VERSION = '2026-10-21';

const DEFAULT_PROMPTS = {
  describe: 'Title: {title}\nURL: {url}\n请用简体中文写一句不超过 15 个词的网站简介，只返回简介文本，不要引号。',
  suggestCategory:
    'Website: "{title}" ({url})\n\nAvailable Categories:\n{categories}\n\nReturn ONLY the id of the best matching category. If unsure, return \'common\'.',
};

const DESCRIBE_SYSTEM_PROMPT = 'You are a helpful assistant that summarizes website bookmarks.';
const SUGGEST_SYSTEM_PROMPT = 'You are an intelligent classification assistant. You only output the category ID.';

function isGeminiOpenAICompatible(baseUrl) {
  return /\/openai\/?$/i.test(String(baseUrl || ''));
}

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
    AI_PROVIDER_DEFAULT_BASE_URL[over.provider] !== undefined
      ? over.provider
      : AI_PROVIDER_DEFAULT_BASE_URL[base.provider] !== undefined
        ? base.provider
        : 'custom';
  const rawBaseUrl = String(
    over.baseUrl || base.baseUrl || AI_PROVIDER_DEFAULT_BASE_URL[provider] || '',
  ).trim();
  const baseUrl = normalizeAiBaseUrl(provider, rawBaseUrl);
  const model = String(over.model !== undefined ? over.model : base.model || '').trim();
  if (!baseUrl) apiError(400, 'AI_BASE_URL_MISSING', '请先配置 AI Base URL');
  if (requireModel && !model) apiError(400, 'AI_MODEL_MISSING', '请先获取并选择 AI 模型');
  assertPublicHttpUrl(baseUrl);
  const overrideKey = typeof over.apiKey === 'string' ? over.apiKey.trim() : '';
  const storedKey = typeof base.apiKey === 'string' ? base.apiKey.trim() : '';
  const envKey = String(env?.AI_API_KEY || '').trim();
  const apiKey = overrideKey || storedKey || envKey;
  if (!apiKey) apiError(503, 'AI_KEY_MISSING', '请先在设置面板填写 API Key 或配置服务端 AI_API_KEY');
  const apiKeySource = overrideKey ? 'override' : storedKey ? 'settings' : envKey ? 'env' : 'none';
  const basePrompts = base.prompts && typeof base.prompts === 'object' ? base.prompts : {};
  const prompts = {
    describe: String(basePrompts.describe || '').trim() || DEFAULT_PROMPTS.describe,
    suggestCategory: String(basePrompts.suggestCategory || '').trim() || DEFAULT_PROMPTS.suggestCategory,
  };
  return { provider, baseUrl, model, apiKey, apiKeySource, prompts };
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
  if (config.provider === 'claude') {
    const models = [];
    let afterId = '';
    for (let page = 0; page < 10; page += 1) {
      const url = new URL(`${config.baseUrl}/models`);
      url.searchParams.set('limit', '1000');
      if (afterId) url.searchParams.set('after_id', afterId);
      const result = await fetchJson(url.toString(), {
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
          'anthropic-version': ANTHROPIC_VERSION,
        },
        timeoutMs: 20000,
      });
      if (!result.ok || !result.data) break;
      const list = Array.isArray(result.data.data) ? result.data.data : [];
      for (const item of list) {
        if (item?.id) models.push(String(item.id));
      }
      if (!result.data.has_more || !result.data.last_id) break;
      afterId = String(result.data.last_id);
    }
    if (models.length > 0) return { models: Array.from(new Set(models)) };
    apiError(502, 'AI_MODELS_FAILED', '获取模型列表失败，请检查 API Key 与 Base URL');
  }

  if (config.provider === 'gemini' && !isGeminiOpenAICompatible(config.baseUrl)) {
    const result = await fetchJson(`${config.baseUrl}/models`, {
      headers: { Accept: 'application/json', 'x-goog-api-key': config.apiKey },
      timeoutMs: 20000,
    });
    if (result.ok && result.data && Array.isArray(result.data.models)) {
      const models = result.data.models
        .filter((item) => {
          const methods = Array.isArray(item?.supportedGenerationMethods) ? item.supportedGenerationMethods : [];
          if (methods.length > 0 && !methods.includes('generateContent') && !methods.includes('interactions')) {
            return false;
          }
          const id = String(item?.name || '').replace(/^models\//, '');
          return Boolean(id) && !/embedding/i.test(id);
        })
        .map((item) => String(item.name || '').replace(/^models\//, ''));
      if (models.length > 0) return { models: Array.from(new Set(models)) };
    }
    apiError(502, 'AI_MODELS_FAILED', '获取模型列表失败，请检查 API Key 与 Base URL');
  }

  const result = await fetchJson(`${config.baseUrl}/models`, {
    headers: { Accept: 'application/json', Authorization: `Bearer ${config.apiKey}` },
    timeoutMs: 20000,
  });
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
  apiError(502, 'AI_MODELS_FAILED', '获取模型列表失败，请检查 API Key 与 Base URL');
}

async function callClaude(config, { system, prompt, maxTokens }) {
  const result = await fetchJson(`${config.baseUrl}/messages`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
      'anthropic-version': ANTHROPIC_VERSION,
    },
    body: JSON.stringify({
      model: config.model,
      max_tokens: maxTokens,
      system,
      messages: [{ role: 'user', content: prompt }],
    }),
    timeoutMs: 30000,
    maxBytes: 10 * 1024 * 1024,
  });
  if (!result.ok) apiError(502, 'AI_REQUEST_FAILED', 'AI 请求失败，请检查模型与密钥');
  const content = result.data?.content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((item) => item?.type === 'text')
    .map((item) => item.text || '')
    .join('')
    .trim();
}

function extractResponsesText(data) {
  if (typeof data?.output_text === 'string') return data.output_text.trim();
  const output = Array.isArray(data?.output) ? data.output : [];
  const parts = [];
  for (const item of output) {
    const content = Array.isArray(item?.content) ? item.content : [];
    for (const block of content) {
      if (typeof block === 'string') parts.push(block);
      else if (
        block &&
        typeof block.text === 'string' &&
        (block.type === 'output_text' || block.type === 'text')
      ) {
        parts.push(block.text);
      }
    }
  }
  return parts.join('').trim();
}

async function callOpenAIResponses(config, { system, prompt, maxTokens }) {
  const result = await fetchJson(`${config.baseUrl}/responses`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      input: [
        { role: 'system', content: system },
        { role: 'user', content: prompt },
      ],
      max_output_tokens: maxTokens,
      store: false,
    }),
    timeoutMs: 30000,
    maxBytes: 10 * 1024 * 1024,
  });
  if ([404, 405, 501].includes(result.status)) return null;
  if (!result.ok || result.data?.error) apiError(502, 'AI_REQUEST_FAILED', 'AI 请求失败，请检查模型与密钥');
  return extractResponsesText(result.data);
}

function extractGeminiInteractionText(data) {
  if (typeof data?.output_text === 'string') return data.output_text.trim();
  const steps = Array.isArray(data?.steps) ? data.steps : [];
  const parts = [];
  for (const step of steps) {
    if (!step || step.type !== 'model_output') continue;
    const content = Array.isArray(step.content) ? step.content : [];
    for (const block of content) {
      if (block && block.type === 'text' && typeof block.text === 'string') parts.push(block.text);
    }
  }
  return parts.join('').trim();
}

async function callGeminiGenerateContent(config, { system, prompt, maxTokens }) {
  const result = await fetchJson(`${config.baseUrl}/models/${encodeURIComponent(config.model)}:generateContent`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-goog-api-key': config.apiKey,
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { maxOutputTokens: maxTokens },
    }),
    timeoutMs: 30000,
    maxBytes: 10 * 1024 * 1024,
  });
  if (!result.ok) apiError(502, 'AI_REQUEST_FAILED', 'AI 请求失败，请检查模型与密钥');
  const parts = result.data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts
    .map((part) => part?.text || '')
    .join('')
    .trim();
}

async function callGeminiNative(config, { system, prompt, maxTokens }) {
  const result = await fetchJson(`${config.baseUrl}/interactions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-goog-api-key': config.apiKey,
    },
    body: JSON.stringify({
      model: config.model,
      input: prompt,
      system_instruction: system,
      generation_config: { max_output_tokens: maxTokens },
      store: false,
    }),
    timeoutMs: 30000,
    maxBytes: 10 * 1024 * 1024,
  });
  if ([404, 405, 501].includes(result.status)) {
    return await callGeminiGenerateContent(config, { system, prompt, maxTokens });
  }
  if (!result.ok || result.data?.status === 'failed' || result.data?.error) {
    apiError(502, 'AI_REQUEST_FAILED', 'AI 请求失败，请检查模型与密钥');
  }
  return extractGeminiInteractionText(result.data);
}

export async function runAiAction(db, env, body) {
  const action = body.action;
  if (action === 'models') {
    const config = await getAiRuntimeConfig(db, env, body.config, { requireModel: false });
    return await listModels(config);
  }
  const config = await getAiRuntimeConfig(db, env, action === 'test' ? body.config : null);
  const isClaude = config.provider === 'claude';
  const isGeminiNative = config.provider === 'gemini' && !isGeminiOpenAICompatible(config.baseUrl);
  const client = isClaude || isGeminiNative ? null : createClient(config);

  const complete = async ({ system, prompt, maxTokens }) => {
    if (isClaude) {
      return callClaude(config, { system, prompt, maxTokens });
    }
    if (isGeminiNative) {
      return callGeminiNative(config, { system, prompt, maxTokens });
    }
    if (config.provider === 'openai' || config.provider === 'grok') {
      const responseText = await callOpenAIResponses(config, { system, prompt, maxTokens });
      if (responseText !== null) return responseText;
    }
    const result = await client.chat.completions.create({
      model: config.model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: prompt },
      ],
      ...(config.provider === 'openai' || config.provider === 'grok'
        ? { max_completion_tokens: maxTokens }
        : { max_tokens: maxTokens }),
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
    });
    const allowed = new Set(categories.map((c) => c.id));
    const matched = (text.match(/[a-zA-Z0-9_-]+/g) || []).find((id) => allowed.has(id));
    return { categoryId: matched || null };
  }

  apiError(400, 'INVALID_AI_ACTION', '不支持的 AI 操作');
}
