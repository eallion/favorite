import { apiPost } from './client';
import { API_ENDPOINTS } from '../constants';
import type { AIProvider, AIPrompts } from '../../types';

export interface AICredentials {
  provider: AIProvider;
  baseUrl: string;
  model: string;
  apiKey: string;
  prompts: Required<AIPrompts>;
  hasApiKey: boolean;
  apiKeySource?: 'settings' | 'env' | 'none';
}

let cachedCredentials: AICredentials | null = null;
let inflight: Promise<AICredentials> | null = null;
let generation = 0;

export async function getAICredentials(options: { force?: boolean } = {}): Promise<AICredentials> {
  if (!options.force && cachedCredentials) return cachedCredentials;
  if (!options.force && inflight) return inflight;
  const current = ++generation;
  const request = apiPost<AICredentials>(API_ENDPOINTS.AI_CREDENTIALS)
    .then((data) => {
      if (current === generation) cachedCredentials = data;
      return data;
    })
    .finally(() => {
      if (current === generation) inflight = null;
    });
  inflight = request;
  return request;
}

export function clearAICredentialsCache(): void {
  generation += 1;
  cachedCredentials = null;
  inflight = null;
}
