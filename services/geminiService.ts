import { AIConfig } from '../types';
import { runAiAction } from '../src/api/ai';

export const generateLinkDescription = async (
  title: string,
  url: string,
  _config?: AIConfig,
): Promise<string> => {
  try {
    const result = await runAiAction({ action: 'describe', title, url });
    return result.text || '无法生成描述';
  } catch (error) {
    console.error('AI describe failed:', error);
    return '生成描述失败';
  }
};

export const suggestCategory = async (
  title: string,
  url: string,
  categories: { id: string; name: string }[],
  _config?: AIConfig,
): Promise<string | null> => {
  try {
    const result = await runAiAction({
      action: 'suggest-category',
      title,
      url,
      categories: categories.map((c) => ({ id: c.id, name: c.name })),
    });
    return result.categoryId || null;
  } catch (error) {
    console.error('AI suggest failed:', error);
    return null;
  }
};

export interface AITestResult {
  ok: boolean;
  provider?: string;
  model?: string;
  latencyMs?: number;
  message?: string;
}

export const testAIConnection = async (
  config?: { provider?: string; baseUrl?: string; model?: string; apiKey?: string },
): Promise<AITestResult> => {
  try {
    const result = await runAiAction({ action: 'test', config });
    return {
      ok: Boolean(result.ok),
      provider: result.provider,
      model: result.model,
      latencyMs: result.latencyMs,
      message: result.message,
    };
  } catch (error: any) {
    return { ok: false, message: error?.message || 'AI 连接测试失败' };
  }
};
