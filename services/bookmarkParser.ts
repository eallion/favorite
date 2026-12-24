import { LinkItem, Category } from '../types';
import { generateId, normalizeImportedUrl } from './importUtils';

export interface ImportResult {
  links: LinkItem[];
  categories: Category[];
}

const GENERIC_FOLDER_NAMES = new Set([
  'bookmarks bar',
  'bookmarks toolbar',
  'bookmarks menu',
  'bookmarks',
  'favorites bar',
  'favorites',
  'other bookmarks',
  'other favorites',
  'mobile bookmarks',
  'imported',
  '书签栏',
  '书签工具栏',
  '书签菜单',
  '收藏夹栏',
  '收藏夹',
  '其他书签',
  '其他收藏夹',
  '移动设备书签',
  '已导入',
]);

function isGenericFolderName(name: string): boolean {
  return GENERIC_FOLDER_NAMES.has(name.trim().toLowerCase());
}

function directChild(element: Element, tagName: string): Element | null {
  const target = tagName.toUpperCase();
  return Array.from(element.children).find((child) => child.tagName.toUpperCase() === target) || null;
}

function parseAddDate(element: Element): number {
  const raw = element.getAttribute('add_date') || element.getAttribute('ADD_DATE');
  if (!raw) return Date.now();
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return Date.now();
  const ms = value > 1e12 ? value : value * 1000;
  return ms > 0 && ms < Date.now() + 24 * 60 * 60 * 1000 ? ms : Date.now();
}

export const parseBookmarks = async (file: File): Promise<ImportResult> => {
  const text = await file.text();
  const parser = new DOMParser();
  const doc = parser.parseFromString(text, 'text/html');

  const links: LinkItem[] = [];
  const categories: Category[] = [];
  const categoryMap = new Map<string, string>();
  const visitedContainers = new WeakSet<Element>();

  const getCategoryId = (name: string, parentId?: string): string => {
    if (!name) return 'common';
    const uniqueKey = parentId ? `${parentId}/${name}` : name;
    if (categoryMap.has(uniqueKey)) return categoryMap.get(uniqueKey)!;

    const newId = generateId('cat');
    categories.push({
      id: newId,
      name,
      icon: 'Folder',
      parentId,
      isSubcategory: Boolean(parentId),
      weight: categories.length,
    });
    categoryMap.set(uniqueKey, newId);
    return newId;
  };

  const ensureCategoryPath = (categoryPath: string[]): string => {
    if (categoryPath.length === 0) return 'common';
    let categoryId = 'common';
    let parentId: string | undefined;
    for (const categoryName of categoryPath) {
      categoryId = getCategoryId(categoryName, parentId);
      parentId = categoryId;
    }
    return categoryId;
  };

  const findFolderList = (node: Element, parent: Element, index: number): Element | null => {
    const nested = directChild(node, 'DL');
    if (nested) return nested;
    for (let i = index + 1; i < parent.children.length; i += 1) {
      const sibling = parent.children[i];
      const tag = sibling.tagName.toUpperCase();
      if (tag === 'DL') return sibling;
      if (tag === 'DT' || tag === 'H3') break;
    }
    return null;
  };

  const traverse = (container: Element, categoryPath: string[] = []) => {
    if (visitedContainers.has(container)) return;
    visitedContainers.add(container);

    const children = Array.from(container.children);
    for (let i = 0; i < children.length; i += 1) {
      const node = children[i];
      const tagName = node.tagName.toUpperCase();

      if (tagName === 'DT') {
        const h3 = directChild(node, 'H3');
        const dl = findFolderList(node, container, i);
        const a = directChild(node, 'A') || (h3 || dl ? null : node.querySelector('a'));

        if (h3) {
          const folderName = (h3.textContent || '').trim();
          if (!folderName) {
            if (dl) traverse(dl, categoryPath);
            continue;
          }
          if (isGenericFolderName(folderName)) {
            if (dl) traverse(dl, categoryPath);
          } else {
            const nextPath = [...categoryPath, folderName];
            ensureCategoryPath(nextPath);
            if (dl) traverse(dl, nextPath);
          }
          continue;
        }

        if (a) {
          const url = normalizeImportedUrl(a.getAttribute('href') || '');
          if (!url) continue;
          const title = ((a.textContent || '').trim() || url).slice(0, 300);
          const rawIcon = (a.getAttribute('icon') || '').trim();
          links.push({
            id: generateId('link'),
            title,
            url,
            categoryId: ensureCategoryPath(categoryPath),
            createdAt: parseAddDate(a),
            icon: rawIcon && rawIcon.length <= 4096 ? rawIcon : undefined,
          });
        }
        continue;
      }

      if (tagName === 'H3') {
        const folderName = (node.textContent || '').trim();
        const dl = findFolderList(node, container, i);
        if (!folderName) {
          if (dl) traverse(dl, categoryPath);
        } else if (isGenericFolderName(folderName)) {
          if (dl) traverse(dl, categoryPath);
        } else {
          const nextPath = [...categoryPath, folderName];
          ensureCategoryPath(nextPath);
          if (dl) traverse(dl, nextPath);
        }
        continue;
      }

      if (tagName === 'DL') {
        traverse(node, categoryPath);
      }
    }
  };

  const rootLists = Array.from(doc.querySelectorAll('dl')).filter(
    (dl) => !dl.parentElement?.closest('dl'),
  );
  for (const rootList of rootLists) {
    traverse(rootList, []);
  }

  return { links, categories };
};
