import type { AIProvider } from '../../types';

export interface AIProviderMeta {
  id: AIProvider;
  label: string;
  defaultBaseUrl: string;
  docUrl?: string;
}

export const AI_PROVIDERS: AIProviderMeta[] = [
  {
    id: 'claude',
    label: 'Claude',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    docUrl: 'https://platform.claude.com/docs/en/api/overview',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    defaultBaseUrl: 'https://api.openai.com/v1',
    docUrl: 'https://developers.openai.com/api/reference/overview/',
  },
  {
    id: 'gemini',
    label: 'Gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    docUrl: 'https://ai.google.dev/api/interactions',
  },
  {
    id: 'grok',
    label: 'Grok',
    defaultBaseUrl: 'https://api.grok.com/v1',
    docUrl: 'https://docs.grok.com/developers/rest-api-reference/inference/responses',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    defaultBaseUrl: 'https://api.deepseek.com',
    docUrl: 'https://api-docs.deepseek.com/',
  },
  {
    id: 'custom',
    label: 'OpenAI 兼容端点',
    defaultBaseUrl: '',
  },
];

export const DEFAULT_AI_PROVIDER: AIProvider = 'deepseek';
export const DEFAULT_AI_BASE_URL = 'https://api.deepseek.com';

export const DEFAULT_AI_PROMPTS = {
  describe:
    'Title: {title}\nURL: {url}\n请用简体中文写一句不超过 15 个词的网站简介，只返回简介文本，不要引号。',
  suggestCategory:
    'Website: "{title}" ({url})\n\nAvailable Categories:\n{categories}\n\nReturn ONLY the id of the best matching category. If unsure, return \'common\'.',
};
