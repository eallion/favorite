import type { Category } from '../../types';

export interface CategoryWithChildren extends Category {
  children: CategoryWithChildren[];
}

export interface FlatCategoryOption {
  category: CategoryWithChildren;
  depth: number;
  path: string[];
}

function sortCategories(list: Category[]): Category[] {
  return [...list].sort(
    (a, b) => (a.weight ?? 0) - (b.weight ?? 0) || a.name.localeCompare(b.name),
  );
}

export function buildCategoryTree(cats: Category[]): CategoryWithChildren[] {
  const byId = new Map(cats.map((cat) => [cat.id, cat]));
  const childrenByParent = new Map<string, Category[]>();
  const roots: Category[] = [];

  for (const cat of cats) {
    const parentId =
      cat.parentId && cat.parentId !== cat.id && byId.has(cat.parentId) ? cat.parentId : null;
    if (parentId) {
      const list = childrenByParent.get(parentId) || [];
      list.push(cat);
      childrenByParent.set(parentId, list);
    } else {
      roots.push(cat);
    }
  }

  const visited = new Set<string>();
  const build = (cat: Category): CategoryWithChildren => {
    visited.add(cat.id);
    const children = sortCategories(childrenByParent.get(cat.id) || [])
      .filter((child) => !visited.has(child.id))
      .map((child) => build(child));
    return { ...cat, children };
  };

  const tree = sortCategories(roots).map((root) => build(root));
  const remaining = sortCategories(cats.filter((cat) => !visited.has(cat.id)));
  for (const cat of remaining) {
    if (!visited.has(cat.id)) tree.push(build(cat));
  }
  return tree;
}

export function flattenCategoryTree(
  tree: CategoryWithChildren[],
  depth = 0,
  path: string[] = [],
): FlatCategoryOption[] {
  const out: FlatCategoryOption[] = [];
  for (const category of tree) {
    const nextPath = [...path, category.name];
    out.push({ category, depth, path: nextPath });
    if (category.children?.length) {
      out.push(...flattenCategoryTree(category.children, depth + 1, nextPath));
    }
  }
  return out;
}

export function collectExpandableIds(
  tree: CategoryWithChildren[],
  maxDepth: number,
): Set<string> {
  const out = new Set<string>();
  const walk = (nodes: CategoryWithChildren[], depth: number) => {
    for (const node of nodes) {
      if (!node.children?.length) continue;
      if (maxDepth < 0 || depth < maxDepth) {
        out.add(node.id);
        walk(node.children, depth + 1);
      }
    }
  };
  walk(tree, 0);
  return out;
}

export function getCategoryPath(categories: Category[], id: string): Category[] {
  const byId = new Map(categories.map((cat) => [cat.id, cat]));
  const path: Category[] = [];
  const seen = new Set<string>();
  let current = byId.get(id);
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    path.unshift(current);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return path;
}

export function getCategoryPathLabel(categories: Category[], id: string): string {
  return getCategoryPath(categories, id)
    .map((cat) => cat.name)
    .join(' > ');
}

export function getDescendantIds(categories: Category[], id: string): Set<string> {
  const out = new Set<string>();
  const childrenByParent = new Map<string, Category[]>();
  for (const cat of categories) {
    if (!cat.parentId) continue;
    const list = childrenByParent.get(cat.parentId) || [];
    list.push(cat);
    childrenByParent.set(cat.parentId, list);
  }
  const walk = (parentId: string) => {
    for (const child of childrenByParent.get(parentId) || []) {
      if (out.has(child.id)) continue;
      out.add(child.id);
      walk(child.id);
    }
  };
  walk(id);
  return out;
}
