import type { AIConfig, AIProvider, AIPrompts } from '../../types';
import { getAICredentials } from '../api/ai';
import { AI_PROVIDERS, DEFAULT_AI_PROMPTS } from '../constants/ai';

const ANTHROPIC_VERSION = '2026-10-21';
const REQUEST_TIMEOUT_MS = 30000;
const MODELS_TIMEOUT_MS = 20000;

const DESCRIBE_SYSTEM_PROMPT = 'You are a helpful assistant that summarizes website bookmarks.';
const SUGGEST_SYSTEM_PROMPT = 'You are an intelligent classification assistant. You only output the category ID.';

export interface AIClientConfig {
  provider: AIProvider;
  baseUrl: string;
  model: string;
  apiKey: string;
  prompts: Required<AIPrompts>;
}

interface CompletionParams {
  system: string;
  prompt: string;
  maxTokens: number;
}

interface JsonResponse {
  ok: boolean;
  status: number;
  data: any;
  text: string;
}

export class AIClientError extends Error {
  status?: number;
  code?: string;

  constructor(message: string, status?: number, code?: string) {
    super(message);
    this.name = 'AIClientError';
    this.status = status;
    this.code = code;
  }
}

function normalizeProvider(provider?: string): AIProvider {
  return AI_PROVIDERS.some((item) => item.id === provider) ? (provider as AIProvider) : 'custom';
}

function normalizePrompts(prompts?: AIPrompts): Required<AIPrompts> {
  return {
    describe: String(prompts?.describe || '').trim() || DEFAULT_AI_PROMPTS.describe,
    suggestCategory: String(prompts?.suggestCategory || '').trim() || DEFAULT_AI_PROMPTS.suggestCategory,
  };
}

export function normalizeProviderBaseUrl(provider: AIProvider, rawBaseUrl?: string): string {
  const trimmed = String(rawBaseUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) {
    return AI_PROVIDERS.find((item) => item.id === provider)?.defaultBaseUrl || '';
  }
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new AIClientError('Base URL 格式无效');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new AIClientError('Base URL 仅支持 http/https');
  }
  const path = url.pathname.replace(/\/+$/, '');
  let base = `${url.origin}${path}`;
  if (provider === 'gemini' && url.hostname === 'generativelanguage.googleapis.com') {
    if (path === '/v1beta/openai' || path === '/v1/openai') {
      base = `${url.origin}${path.replace(/\/openai$/, '')}`;
    } else if (!path) {
      base = `${url.origin}/v1beta`;
    }
  } else if (provider === 'grok') {
    if (base === 'https://api.x.ai' || base === 'https://api.x.ai/v1') base = 'https://api.grok.com/v1';
    else if (base === 'https://api.grok.com') base = 'https://api.grok.com/v1';
  } else if (provider === 'deepseek') {
    if (base === 'https://api.deepseek.com/v1') base = 'https://api.deepseek.com';
  } else if (provider === 'claude') {
    if (base === 'https://api.anthropic.com') base = 'https://api.anthropic.com/v1';
  } else if (provider === 'openai') {
    if (base === 'https://api.openai.com') base = 'https://api.openai.com/v1';
  }
  return base;
}

function isGeminiOpenAICompatible(baseUrl: string): boolean {
  return /\/openai$/i.test(baseUrl);
}

function normalizeModel(provider: AIProvider, model: string): string {
  const trimmed = String(model || '').trim();
  return provider === 'gemini' ? trimmed.replace(/^models\//, '') : trimmed;
}

export async function resolveAIConfig(override?: Partial<AIConfig>): Promise<AIClientConfig> {
  const overrideKey = typeof override?.apiKey === 'string' ? override.apiKey.trim() : '';
  let provider: AIProvider;
  let baseUrlRaw: string;
  let modelRaw: string;
  let apiKey: string;
  let prompts: Required<AIPrompts>;

  if (overrideKey) {
    provider = normalizeProvider(override?.provider);
    baseUrlRaw = override?.baseUrl !== undefined ? String(override.baseUrl) : '';
    modelRaw = override?.model !== undefined ? String(override.model) : '';
    apiKey = overrideKey;
    prompts = normalizePrompts(override?.prompts);
  } else {
    const credentials = await getAICredentials();
    provider = normalizeProvider(override?.provider || credentials.provider);
    baseUrlRaw = override?.baseUrl !== undefined ? String(override.baseUrl) : credentials.baseUrl;
    modelRaw = override?.model !== undefined ? String(override.model) : credentials.model;
    apiKey = credentials.apiKey;
    prompts = normalizePrompts(credentials.prompts);
  }

  const baseUrl = normalizeProviderBaseUrl(provider, baseUrlRaw);
  if (!baseUrl) throw new AIClientError('请先配置 AI Base URL');
  if (!apiKey) throw new AIClientError('请先在设置面板填写 API Key 或配置服务端 AI_API_KEY');
  return {
    provider,
    baseUrl,
    model: normalizeModel(provider, modelRaw),
    apiKey,
    prompts,
  };
}

function sanitizeMessage(message: string, apiKey: string): string {
  let out = String(message || '').replace(/\s+/g, ' ').trim();
  if (apiKey) out = out.split(apiKey).join('***');
  return out.length > 300 ? `${out.slice(0, 300)}…` : out;
}

function extractProviderError(
  data: any,
  text: string,
  status: number,
  provider: AIProvider,
  apiKey: string,
): string {
  let raw = '';
  if (data && typeof data === 'object') {
    const err = data.error;
    if (typeof err === 'string') raw = err;
    else if (err && typeof err === 'object') raw = String(err.message || err.type || '');
    if (!raw) raw = String(data.message || data.detail || '');
  }
  if (!raw && text && !/^\s*</.test(text)) raw = text;
  raw = sanitizeMessage(raw, apiKey);
  if (provider === 'claude' && status === 401 && /cors requests are not allowed/i.test(raw)) {
    return '当前 Claude 组织/工作区设置禁止浏览器直连（如 Legacy ZDR / HIPAA），请调整组织设置或改用允许浏览器请求的组织。';
  }
  if (raw) return raw;
  if (status === 401) return provider === 'claude' ? 'Claude API Key 无效或已过期' : 'API Key 无效或已过期';
  if (status === 403) return '无权访问该模型或 API Key 受限';
  if (status === 404) return '接口或模型不存在，请检查 Base URL 与模型';
  if (status === 429) return '请求过于频繁或额度不足，请稍后重试';
  if (status >= 500) return 'AI 服务暂时不可用，请稍后重试';
  if (status === 400) return '请求参数不被服务商接受，请检查模型与 Base URL';
  return `AI 请求失败（HTTP ${status}）`;
}

function networkErrorMessage(provider: AIProvider): string {
  if (provider === 'claude') {
    return '浏览器直连 Claude 失败：请检查网络、API Key，以及组织/工作区是否允许浏览器请求（Legacy ZDR / HIPAA 会阻止直连）。';
  }
  if (provider === 'openai') {
    return '浏览器直连 OpenAI 失败：可能是网络不可达、CORS 限制或 API Key 无效（部分 4xx 错误会被浏览器隐藏为网络错误）。';
  }
  if (provider === 'gemini') {
    return '浏览器直连 Gemini 失败：请检查网络、API Key 与 Base URL，并确认服务商允许浏览器跨域请求。';
  }
  if (provider === 'grok') {
    return '浏览器直连 Grok 失败：请检查网络、API Key 与 Base URL，并确认服务商允许浏览器跨域请求。';
  }
  if (provider === 'deepseek') {
    return '浏览器直连 DeepSeek 失败：请检查网络、API Key 与 Base URL，并确认服务商允许浏览器跨域请求。';
  }
  return '浏览器直连 AI 服务失败：请检查网络、Base URL、API Key 与服务商 CORS 设置。';
}

async function requestJson(
  url: string,
  init: RequestInit,
  options: { timeoutMs?: number; provider: AIProvider },
): Promise<JsonResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? REQUEST_TIMEOUT_MS);
  let response: Response;
  let text = '';
  try {
    response = await fetch(url, { ...init, signal: controller.signal });
    text = await response.text();
  } catch (error: any) {
    if (error?.name === 'AbortError') {
      throw new AIClientError('AI 请求超时，请检查网络或服务商状态', 0, 'TIMEOUT');
    }
    throw new AIClientError(networkErrorMessage(options.provider), 0, 'NETWORK_ERROR');
  } finally {
    clearTimeout(timer);
  }
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return { ok: response.ok, status: response.status, data, text };
}

function assertOk(result: JsonResponse, provider: AIProvider, apiKey: string): void {
  if (result.ok) return;
  throw new AIClientError(
    extractProviderError(result.data, result.text, result.status, provider, apiKey),
    result.status,
    `HTTP_${result.status}`,
  );
}

function anthropicHeaders(apiKey: string, json = false): Record<string, string> {
  return {
    Accept: 'application/json',
    Authorization: `Bearer ${apiKey}`,
    'anthropic-version': ANTHROPIC_VERSION,
    'anthropic-dangerous-direct-browser-access': 'true',
    ...(json ? { 'Content-Type': 'application/json' } : {}),
  };
}

function bearerHeaders(apiKey: string, json = false): Record<string, string> {
  return {
    Accept: 'application/json',
    Authorization: `Bearer ${apiKey}`,
    ...(json ? { 'Content-Type': 'application/json' } : {}),
  };
}

function geminiHeaders(apiKey: string, json = false): Record<string, string> {
  return {
    Accept: 'application/json',
    'x-goog-api-key': apiKey,
    ...(json ? { 'Content-Type': 'application/json' } : {}),
  };
}

async function listAnthropicModels(config: AIClientConfig): Promise<string[]> {
  const models: string[] = [];
  let afterId = '';
  for (let page = 0; page < 10; page += 1) {
    const url = new URL(`${config.baseUrl}/models`);
    url.searchParams.set('limit', '1000');
    if (afterId) url.searchParams.set('after_id', afterId);
    const result = await requestJson(
      url.toString(),
      { headers: anthropicHeaders(config.apiKey) },
      { timeoutMs: MODELS_TIMEOUT_MS, provider: 'claude' },
    );
    assertOk(result, 'claude', config.apiKey);
    const list = Array.isArray(result.data?.data) ? result.data.data : [];
    for (const item of list) {
      if (item?.id) models.push(String(item.id));
    }
    if (!result.data?.has_more || !result.data?.last_id) break;
    afterId = String(result.data.last_id);
  }
  const unique = Array.from(new Set(models));
  if (unique.length === 0) {
    throw new AIClientError('未获取到模型，请检查 API Key、Base URL 或手动输入模型名称');
  }
  return unique;
}

async function listGeminiModels(config: AIClientConfig): Promise<string[]> {
  const result = await requestJson(
    `${config.baseUrl}/models`,
    { headers: geminiHeaders(config.apiKey) },
    { timeoutMs: MODELS_TIMEOUT_MS, provider: 'gemini' },
  );
  assertOk(result, 'gemini', config.apiKey);
  const list = Array.isArray(result.data?.models) ? result.data.models : [];
  const models: string[] = list
    .filter((item: any) => {
      const methods = Array.isArray(item?.supportedGenerationMethods)
        ? item.supportedGenerationMethods
        : [];
      if (methods.length > 0 && !methods.includes('generateContent') && !methods.includes('interactions')) {
        return false;
      }
      const id = String(item?.name || '').replace(/^models\//, '');
      return Boolean(id) && !/embedding/i.test(id);
    })
    .map((item: any) => String(item?.name || '').replace(/^models\//, ''));
  const unique = Array.from(new Set<string>(models));
  if (unique.length === 0) {
    throw new AIClientError('未获取到模型，请检查 API Key、Base URL 或手动输入模型名称');
  }
  return unique;
}

export async function listProviderModels(config: AIClientConfig): Promise<string[]> {
  if (!config.apiKey) throw new AIClientError('请先填写 API Key');
  if (!config.baseUrl) throw new AIClientError('请先配置 AI Base URL');
  if (config.provider === 'claude') return listAnthropicModels(config);
  if (config.provider === 'gemini' && !isGeminiOpenAICompatible(config.baseUrl)) {
    return listGeminiModels(config);
  }
  const result = await requestJson(
    `${config.baseUrl}/models`,
    { headers: bearerHeaders(config.apiKey) },
    { timeoutMs: MODELS_TIMEOUT_MS, provider: config.provider },
  );
  assertOk(result, config.provider, config.apiKey);
  const list = Array.isArray(result.data?.data)
    ? result.data.data
    : Array.isArray(result.data?.models)
      ? result.data.models
      : [];
  const models: string[] = list
    .map((item: any) => (typeof item === 'string' ? item : item?.id || item?.name || ''))
    .filter(Boolean)
    .map((id: string) => String(id).replace(/^models\//, ''));
  const unique = Array.from(new Set<string>(models));
  if (unique.length === 0) {
    throw new AIClientError('未获取到模型，请检查 API Key、Base URL 或手动输入模型名称');
  }
  return unique;
}

function extractResponsesText(data: any): string {
  if (typeof data?.output_text === 'string') return data.output_text.trim();
  const output = Array.isArray(data?.output) ? data.output : [];
  const parts: string[] = [];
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

function extractGeminiInteractionText(data: any): string {
  if (typeof data?.output_text === 'string') return data.output_text.trim();
  const steps = Array.isArray(data?.steps) ? data.steps : [];
  const parts: string[] = [];
  for (const step of steps) {
    if (!step || step.type !== 'model_output') continue;
    const content = Array.isArray(step.content) ? step.content : [];
    for (const block of content) {
      if (block && block.type === 'text' && typeof block.text === 'string') parts.push(block.text);
    }
  }
  return parts.join('').trim();
}

async function completeAnthropic(config: AIClientConfig, { system, prompt, maxTokens }: CompletionParams): Promise<string> {
  const result = await requestJson(
    `${config.baseUrl}/messages`,
    {
      method: 'POST',
      headers: anthropicHeaders(config.apiKey, true),
      body: JSON.stringify({
        model: config.model,
        max_tokens: maxTokens,
        system,
        messages: [{ role: 'user', content: prompt }],
      }),
    },
    { provider: 'claude' },
  );
  assertOk(result, 'claude', config.apiKey);
  const content = result.data?.content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((item: any) => item?.type === 'text')
    .map((item: any) => item.text || '')
    .join('')
    .trim();
}

async function completeOpenAIResponses(
  config: AIClientConfig,
  { system, prompt, maxTokens }: CompletionParams,
): Promise<string | null> {
  const result = await requestJson(
    `${config.baseUrl}/responses`,
    {
      method: 'POST',
      headers: bearerHeaders(config.apiKey, true),
      body: JSON.stringify({
        model: config.model,
        input: [
          { role: 'system', content: system },
          { role: 'user', content: prompt },
        ],
        max_output_tokens: maxTokens,
        store: false,
      }),
    },
    { provider: config.provider },
  );
  if ([404, 405, 501].includes(result.status)) return null;
  assertOk(result, config.provider, config.apiKey);
  if (result.data?.error) {
    throw new AIClientError(
      extractProviderError(result.data, result.text, result.status, config.provider, config.apiKey),
      result.status,
    );
  }
  return extractResponsesText(result.data);
}

async function completeOpenAIChat(
  config: AIClientConfig,
  { system, prompt, maxTokens }: CompletionParams,
): Promise<string> {
  const body: Record<string, unknown> = {
    model: config.model,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: prompt },
    ],
  };
  if (config.provider === 'openai' || config.provider === 'grok') {
    body.max_completion_tokens = maxTokens;
  } else {
    body.max_tokens = maxTokens;
  }
  const result = await requestJson(
    `${config.baseUrl}/chat/completions`,
    {
      method: 'POST',
      headers: bearerHeaders(config.apiKey, true),
      body: JSON.stringify(body),
    },
    { provider: config.provider },
  );
  assertOk(result, config.provider, config.apiKey);
  const content = result.data?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) {
    return content
      .map((part: any) => (typeof part === 'string' ? part : part?.text || ''))
      .join('')
      .trim();
  }
  return '';
}

async function completeGeminiGenerateContent(
  config: AIClientConfig,
  { system, prompt, maxTokens }: CompletionParams,
): Promise<string> {
  const result = await requestJson(
    `${config.baseUrl}/models/${encodeURIComponent(config.model)}:generateContent`,
    {
      method: 'POST',
      headers: geminiHeaders(config.apiKey, true),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: maxTokens },
      }),
    },
    { provider: 'gemini' },
  );
  assertOk(result, 'gemini', config.apiKey);
  const parts = result.data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts
    .map((part: any) => part?.text || '')
    .join('')
    .trim();
}

async function completeGemini(config: AIClientConfig, params: CompletionParams): Promise<string> {
  const { system, prompt, maxTokens } = params;
  const result = await requestJson(
    `${config.baseUrl}/interactions`,
    {
      method: 'POST',
      headers: geminiHeaders(config.apiKey, true),
      body: JSON.stringify({
        model: config.model,
        input: prompt,
        system_instruction: system,
        generation_config: { max_output_tokens: maxTokens },
        store: false,
      }),
    },
    { provider: 'gemini' },
  );
  if ([404, 405, 501].includes(result.status)) {
    return completeGeminiGenerateContent(config, params);
  }
  assertOk(result, 'gemini', config.apiKey);
  if (result.data?.status === 'failed' || result.data?.error) {
    throw new AIClientError(
      extractProviderError(result.data, result.text, result.status, 'gemini', config.apiKey),
      result.status,
    );
  }
  return extractGeminiInteractionText(result.data);
}

async function complete(config: AIClientConfig, params: CompletionParams): Promise<string> {
  if (!config.model) throw new AIClientError('请先获取并选择模型');
  if (!config.apiKey) throw new AIClientError('请先填写 API Key');
  if (!config.baseUrl) throw new AIClientError('请先配置 AI Base URL');
  if (config.provider === 'claude') return completeAnthropic(config, params);
  if (config.provider === 'gemini') {
    if (isGeminiOpenAICompatible(config.baseUrl)) return completeOpenAIChat(config, params);
    return completeGemini(config, params);
  }
  if (config.provider === 'openai' || config.provider === 'grok') {
    const responseText = await completeOpenAIResponses(config, params);
    if (responseText !== null) return responseText;
  }
  return completeOpenAIChat(config, params);
}

function renderPrompt(template: string, vars: Record<string, string>): string {
  return String(template || '').replace(/\{(title|url|categories)\}/g, (_, key: string) =>
    String(vars[key] ?? ''),
  );
}

export interface AIConnectionTestResult {
  ok: boolean;
  provider?: AIProvider;
  model?: string;
  latencyMs?: number;
  message?: string;
}

export async function testProviderConnection(config: AIClientConfig): Promise<AIConnectionTestResult> {
  const started = Date.now();
  try {
    const text = await complete(config, {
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
  } catch (error: any) {
    return {
      ok: false,
      provider: config.provider,
      model: config.model,
      latencyMs: Date.now() - started,
      message: error?.message || 'AI 连接测试失败',
    };
  }
}

export async function describeLink(config: AIClientConfig, title: string, url: string): Promise<string> {
  const prompt = renderPrompt(config.prompts.describe, { title, url });
  const text = await complete(config, {
    system: DESCRIBE_SYSTEM_PROMPT,
    prompt,
    maxTokens: 80,
  });
  if (!text) throw new AIClientError('AI 未返回有效描述');
  return text;
}

export async function suggestLinkCategory(
  config: AIClientConfig,
  title: string,
  url: string,
  categories: Array<{ id: string; name: string }>,
): Promise<string | null> {
  const catList = categories.map((category) => `${category.id}: ${category.name}`).join('\n');
  const prompt = renderPrompt(config.prompts.suggestCategory, {
    title,
    url,
    categories: catList,
  });
  const text = await complete(config, {
    system: SUGGEST_SYSTEM_PROMPT,
    prompt,
    maxTokens: 40,
  });
  const allowed = new Set(categories.map((category) => category.id));
  const matched = (text.match(/[a-zA-Z0-9_-]+/g) || []).find((id) => allowed.has(id));
  return matched || null;
}
