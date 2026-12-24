import type { Category, LinkItem } from '../types';

export interface DuplicateLinkPair {
  newLink: LinkItem;
  existingLink: LinkItem;
}

export interface ImportedCategoryResolution {
  categoriesToAdd: Category[];
  idMap: Map<string, string>;
}

export function generateId(prefix = ''): string {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return prefix ? `${prefix}-${random}` : random;
}

export function normalizeImportedUrl(raw: string): string | null {
  const value = String(raw || '').trim();
  if (!value) return null;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value) && !/^https?:\/\//i.test(value)) {
    return null;
  }
  const candidate = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function normalizeUrlForCompare(raw: string): string {
  const value = String(raw || '').trim();
  if (!value) return '';
  try {
    const parsed = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    parsed.hash = '';
    const pathname = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.protocol.toLowerCase()}//${parsed.host.toLowerCase()}${pathname}${parsed.search}`;
  } catch {
    return value.replace(/\/+$/, '');
  }
}

function categoryPathNames(
  category: Category,
  byId: Map<string, Category>,
  seen = new Set<string>(),
): string[] {
  const name = String(category.name || '').trim();
  if (!category.parentId || seen.has(category.id)) return [name];
  const parent = byId.get(category.parentId);
  if (!parent) return [name];
  seen.add(category.id);
  return [...categoryPathNames(parent, byId, seen), name];
}

function categoryDepth(category: Category, byId: Map<string, Category>, seen = new Set<string>()): number {
  if (!category.parentId || seen.has(category.id)) return 0;
  const parent = byId.get(category.parentId);
  if (!parent) return 0;
  seen.add(category.id);
  return 1 + categoryDepth(parent, byId, seen);
}

function pathKey(names: string[]): string {
  return JSON.stringify(names);
}

export function resolveImportedCategories(
  importedCategories: Category[],
  existingCategories: Category[],
): ImportedCategoryResolution {
  const existingById = new Map(existingCategories.map((cat) => [cat.id, cat]));
  const existingByPath = new Map<string, Category>();
  for (const cat of existingCategories) {
    const key = pathKey(categoryPathNames(cat, existingById));
    if (!existingByPath.has(key)) existingByPath.set(key, cat);
  }

  const importedById = new Map(importedCategories.map((cat) => [cat.id, cat]));
  const lookupById = new Map<string, Category>(existingById);
  for (const cat of importedCategories) lookupById.set(cat.id, cat);

  const ordered = [...importedCategories].sort(
    (a, b) => categoryDepth(a, lookupById) - categoryDepth(b, lookupById),
  );

  const idMap = new Map<string, string>();
  const categoriesToAdd: Category[] = [];
  const newByPath = new Map<string, Category>();
  const usedIds = new Set(existingCategories.map((cat) => cat.id));

  for (const cat of ordered) {
    if (!cat || !cat.id) continue;
    const name = String(cat.name || '').trim() || '未命名分类';
    const normalizedCat = { ...cat, name };
    const key = pathKey(categoryPathNames(normalizedCat, lookupById));
    const existing = existingByPath.get(key);
    if (existing) {
      idMap.set(cat.id, existing.id);
      continue;
    }

    const existingNew = newByPath.get(key);
    if (existingNew) {
      idMap.set(cat.id, existingNew.id);
      continue;
    }

    let newId = cat.id;
    if (!newId || usedIds.has(newId)) newId = generateId('cat');
    usedIds.add(newId);

    const mappedParentId = cat.parentId
      ? idMap.get(cat.parentId) || (existingById.has(cat.parentId) ? cat.parentId : undefined)
      : undefined;
    const newCategory: Category = {
      ...normalizedCat,
      id: newId,
      icon: cat.icon || 'Folder',
      parentId: mappedParentId,
      isSubcategory: Boolean(mappedParentId),
      weight: cat.weight ?? 0,
      hasPassword: false,
    };
    categoriesToAdd.push(newCategory);
    newByPath.set(key, newCategory);
    idMap.set(cat.id, newId);
  }

  return { categoriesToAdd, idMap };
}

export function diffImportedLinks(
  importedLinks: LinkItem[],
  existingLinks: LinkItem[],
): {
  uniqueNewLinks: LinkItem[];
  duplicateLinks: DuplicateLinkPair[];
  usedIds: Set<string>;
} {
  const seenByUrl = new Map<string, LinkItem>();
  const usedIds = new Set<string>();
  for (const link of existingLinks) {
    usedIds.add(link.id);
    const key = normalizeUrlForCompare(link.url);
    if (key && !seenByUrl.has(key)) seenByUrl.set(key, link);
  }

  const uniqueNewLinks: LinkItem[] = [];
  const duplicateLinks: DuplicateLinkPair[] = [];

  for (const link of importedLinks) {
    const key = normalizeUrlForCompare(link.url);
    const existing = key ? seenByUrl.get(key) : undefined;
    if (existing) {
      duplicateLinks.push({ newLink: link, existingLink: existing });
      continue;
    }

    let id = link.id || generateId('link');
    if (usedIds.has(id)) id = generateId('link');
    usedIds.add(id);
    const nextLink = { ...link, id };
    uniqueNewLinks.push(nextLink);
    if (key) seenByUrl.set(key, nextLink);
  }

  return { uniqueNewLinks, duplicateLinks, usedIds };
}

function mergeDuplicateLink(
  existingLink: LinkItem,
  newLink: LinkItem,
  mode: 'overwrite' | 'merge',
): LinkItem {
  const preferNew = (newValue: string | undefined, existingValue: string | undefined) => {
    if (mode === 'overwrite') {
      return newValue !== undefined && newValue !== null ? newValue : existingValue;
    }
    return newValue && String(newValue).trim() ? newValue : existingValue;
  };

  return {
    ...existingLink,
    id: existingLink.id,
    title: preferNew(newLink.title, existingLink.title) || existingLink.title,
    url: existingLink.url,
    description: preferNew(newLink.description, existingLink.description) || '',
    icon: preferNew(newLink.icon, existingLink.icon) || '',
    categoryId: newLink.categoryId || existingLink.categoryId,
    pinned: newLink.pinned !== undefined ? newLink.pinned : existingLink.pinned,
    pinnedOrder: existingLink.pinnedOrder ?? newLink.pinnedOrder,
    order: existingLink.order ?? newLink.order,
    weight: existingLink.weight ?? newLink.weight,
    iconType: preferNew(newLink.iconType, existingLink.iconType),
    iconConfig: newLink.iconConfig ?? existingLink.iconConfig,
    customIconUrl: preferNew(newLink.customIconUrl, existingLink.customIconUrl),
    edgeoneBlobUrl: preferNew(newLink.edgeoneBlobUrl, existingLink.edgeoneBlobUrl),
    cloudflareR2Url: preferNew(newLink.cloudflareR2Url, existingLink.cloudflareR2Url),
    hidden: newLink.hidden !== undefined ? newLink.hidden : existingLink.hidden,
    healthFailCount: existingLink.healthFailCount ?? newLink.healthFailCount,
    createdAt: existingLink.createdAt || newLink.createdAt,
    updatedAt: Date.now(),
  };
}

export function buildFinalLinks(
  uniqueNewLinks: LinkItem[],
  duplicateLinks: DuplicateLinkPair[],
  mode: 'skip' | 'overwrite' | 'add' | 'merge',
  usedIds: Set<string>,
): LinkItem[] {
  const map = new Map<string, LinkItem>();
  for (const link of uniqueNewLinks) map.set(link.id, link);
  const ids = new Set(usedIds);

  for (const { newLink, existingLink } of duplicateLinks) {
    if (mode === 'skip') continue;
    if (mode === 'add') {
      let id = generateId('link');
      while (ids.has(id)) id = generateId('link');
      ids.add(id);
      const title = newLink.title || existingLink.title || '未命名链接';
      map.set(id, {
        ...newLink,
        id,
        title: title.includes(' (副本)') ? title : `${title} (副本)`,
        url: newLink.url || existingLink.url,
        createdAt: Date.now(),
      });
      continue;
    }
    const base = map.get(existingLink.id) || existingLink;
    map.set(existingLink.id, mergeDuplicateLink(base, newLink, mode));
  }

  return Array.from(map.values());
}

export function remapLinksToCategories(
  links: LinkItem[],
  idMap: Map<string, string>,
  existingCategories: Category[],
): LinkItem[] {
  const existingIds = new Set(existingCategories.map((cat) => cat.id));
  return links.map((link) => {
    const mapped = idMap.get(link.categoryId);
    if (mapped) return { ...link, categoryId: mapped };
    if (existingIds.has(link.categoryId)) return link;
    return { ...link, categoryId: 'common' };
  });
}
