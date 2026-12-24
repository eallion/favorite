export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export interface RequestOptions {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  skipAuthEvent?: boolean;
}

function shouldEmitAuthExpired(path: string, status: number): boolean {
  if (status !== 401) return false;
  if (path.startsWith('/api/auth/login')) return false;
  if (path.startsWith('/api/auth/setup')) return false;
  if (path.startsWith('/api/auth/me')) return false;
  return true;
}

export async function apiRequest<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, headers = {}, signal, skipAuthEvent = false } = options;
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
  const finalHeaders: Record<string, string> = { ...headers };
  if (body !== undefined && !isFormData && !finalHeaders['Content-Type']) {
    finalHeaders['Content-Type'] = 'application/json';
  }
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'include',
      headers: finalHeaders,
      body: body === undefined ? undefined : isFormData ? body : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') throw error;
    throw new ApiError(0, 'NETWORK_ERROR', '网络连接失败，请稍后重试');
  }

  if (response.status === 304) {
    return undefined as T;
  }
  if (!response.ok) {
    let payload: any = null;
    try {
      payload = await response.json();
    } catch {
      // ignore non-JSON error body
    }
    const code = String(payload?.code || `HTTP_${response.status}`);
    const message = String(payload?.error || response.statusText || '请求失败');
    if (!skipAuthEvent && shouldEmitAuthExpired(path, response.status) && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('favorite:auth-expired'));
    }
    throw new ApiError(response.status, code, message);
  }
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    return text as T;
  }
}

export function apiGet<T>(path: string, options?: RequestOptions): Promise<T> {
  return apiRequest<T>(path, { ...(options || {}), method: 'GET' });
}

export function apiPost<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
  return apiRequest<T>(path, { ...(options || {}), method: 'POST', body });
}

export function apiPut<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
  return apiRequest<T>(path, { ...(options || {}), method: 'PUT', body });
}

export function apiPatch<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
  return apiRequest<T>(path, { ...(options || {}), method: 'PATCH', body });
}

export function apiDelete<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
  return apiRequest<T>(path, { ...(options || {}), method: 'DELETE', body });
}
