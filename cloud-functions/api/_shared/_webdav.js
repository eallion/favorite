import { createClient } from 'webdav';
import { apiError } from './_http.js';
import { assertPublicHttpUrl } from './_ssrf.js';

export async function runWebdavAction(env, body) {
  const password = String(env?.WEBDAV_PASSWORD || '').trim();
  if (!password) apiError(503, 'WEBDAV_PASSWORD_MISSING', '服务端未配置 WEBDAV_PASSWORD');
  const config = body.config || {};
  const rawUrl = String(config.url || '').trim();
  const username = String(config.username || '').trim();
  if (!rawUrl || !username) apiError(400, 'WEBDAV_CONFIG_MISSING', '请填写 WebDAV 地址和用户名');
  const url = assertPublicHttpUrl(rawUrl);
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  const client = createClient(url.toString(), {
    username,
    password: password,
  });
  const filename = 'favorite_backup.json';

  try {
    if (body.operation === 'check') {
      await client.getDirectoryContents('/');
      return { success: true };
    }
    if (body.operation === 'upload') {
      const success = await client.putFileContents(filename, JSON.stringify(body.payload ?? {}), {
        overwrite: true,
        contentLength: false,
      });
      return { success: Boolean(success) };
    }
    if (body.operation === 'download') {
      const content = await client.getFileContents(filename, { format: 'text' });
      if (typeof content !== 'string') {
        return { success: false, error: '备份文件格式错误' };
      }
      return JSON.parse(content);
    }
    apiError(400, 'INVALID_WEBDAV_OPERATION', '不支持的 WebDAV 操作');
  } catch (error) {
    if (error?.status === 404) apiError(404, 'WEBDAV_FILE_NOT_FOUND', '备份文件不存在');
    console.error('[webdav error]', error?.status || '', error?.message || '');
    apiError(502, 'WEBDAV_ERROR', 'WebDAV 请求失败，请检查配置或网络');
  }
}
