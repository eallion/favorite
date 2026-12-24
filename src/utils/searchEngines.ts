import type { CustomSearchEngine, SearchConfig } from '../../types';

export function getCustomSearchEngines(search?: SearchConfig | null): CustomSearchEngine[] {
  if (!search) return [];
  const list = Array.isArray(search.customEngines)
    ? search.customEngines
        .map((engine) => ({
          id: String(engine?.id || '').trim(),
          name: String(engine?.name || '').trim(),
          url: String(engine?.url || '').trim(),
          icon: String(engine?.icon || '').trim(),
        }))
        .filter((engine) => engine.id && engine.name && engine.url)
    : [];
  if (list.length > 0) return list;
  if (search.customEngineUrl && search.customEngineUrl.trim()) {
    return [
      {
        id: 'custom',
        name: '自定义',
        url: search.customEngineUrl.trim(),
        icon: (search.customEngineIcon || '').trim(),
      },
    ];
  }
  return [];
}

export function buildSearchUrl(url: string, query: string): string {
  const encoded = encodeURIComponent(query);
  const trimmed = String(url || '').trim();
  if (!trimmed) return '';
  if (trimmed.includes('%s')) return trimmed.replace(/%s/g, encoded);
  return trimmed + encoded;
}
