import { apiPost } from './client';

export interface AIActionConfig {
  provider?: string;
  baseUrl?: string;
  model?: string;
  apiKey?: string;
  clearApiKey?: boolean;
}

export function runAiAction(payload: {
  action: 'describe' | 'suggest-category' | 'test' | 'models';
  title?: string;
  url?: string;
  categories?: Array<{ id: string; name: string }>;
  config?: AIActionConfig;
}) {
  return apiPost<{
    text?: string;
    categoryId?: string | null;
    ok?: boolean;
    message?: string;
    latencyMs?: number;
    provider?: string;
    model?: string;
    models?: string[];
  }>('/api/ai', payload);
}

export function listAIModels(config: AIActionConfig) {
  return runAiAction({ action: 'models', config });
}
