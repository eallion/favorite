import type { AIConfig } from '../types';
import {
  describeLink,
  listProviderModels,
  resolveAIConfig,
  suggestLinkCategory,
  testProviderConnection,
} from '../src/services/aiClient';

export const generateLinkDescription = async (
  title: string,
  url: string,
  config?: Partial<AIConfig>,
): Promise<string> => {
  const resolved = await resolveAIConfig(config);
  return describeLink(resolved, title, url);
};

export const suggestCategory = async (
  title: string,
  url: string,
  categories: { id: string; name: string }[],
  config?: Partial<AIConfig>,
): Promise<string | null> => {
  const resolved = await resolveAIConfig(config);
  return suggestLinkCategory(resolved, title, url, categories);
};

export interface AITestResult {
  ok: boolean;
  provider?: string;
  model?: string;
  latencyMs?: number;
  message?: string;
}

export const testAIConnection = async (config?: Partial<AIConfig>): Promise<AITestResult> => {
  try {
    const resolved = await resolveAIConfig(config);
    if (!resolved.model) {
      return { ok: false, provider: resolved.provider, model: resolved.model, message: '请先获取并选择模型' };
    }
    return await testProviderConnection(resolved);
  } catch (error: any) {
    return { ok: false, message: error?.message || 'AI 连接测试失败' };
  }
};

export const listAIModels = async (config?: Partial<AIConfig>): Promise<{ models: string[] }> => {
  const resolved = await resolveAIConfig(config);
  const models = await listProviderModels(resolved);
  return { models };
};
