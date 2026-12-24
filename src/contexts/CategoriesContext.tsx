import React, { createContext, useContext, useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Category, CatalogData } from '../../types';
import { CATALOG_QUERY_KEY, useCatalogQuery } from '../hooks/useCatalogQuery';
import * as categoriesApi from '../api/categories';
import { useConfigContext } from './ConfigContext';
import {
  buildCategoryTree,
  collectExpandableIds,
  type CategoryWithChildren,
} from '../utils/categoryTree';

export type { CategoryWithChildren } from '../utils/categoryTree';

interface CategoriesState {
  unlockedCategoryIds: Set<string>;
  expandedCategories: Set<string>;
}

type CategoriesAction =
  | { type: 'UNLOCK_CATEGORY'; payload: string }
  | { type: 'TOGGLE_EXPAND'; payload: string }
  | { type: 'SET_EXPANDED'; payload: Set<string> }
  | { type: 'MERGE_EXPANDED'; payload: Set<string> };

interface CategoriesContextValue extends CategoriesState {
  categories: Category[];
  categoryTree: CategoryWithChildren[];
  createCategory: (payload: { name: string; icon?: string; parentId?: string | null; weight?: number; password?: string }) => Promise<Category>;
  updateCategory: (id: string, payload: categoriesApi.CategoryUpdatePayload) => Promise<Category>;
  deleteCategory: (id: string) => Promise<void>;
  syncCategories: (categories: Array<Category & { password?: string; clearPassword?: boolean }>) => Promise<Category[]>;
  verifyPassword: (id: string, password: string) => Promise<boolean>;
  unlockCategory: (id: string) => void;
  toggleExpand: (id: string) => void;
  buildCategoryTree: (cats: Category[]) => CategoryWithChildren[];
}

function categoriesReducer(state: CategoriesState, action: CategoriesAction): CategoriesState {
  switch (action.type) {
    case 'UNLOCK_CATEGORY':
      return { ...state, unlockedCategoryIds: new Set([...state.unlockedCategoryIds, action.payload]) };
    case 'TOGGLE_EXPAND': {
      const next = new Set(state.expandedCategories);
      if (next.has(action.payload)) next.delete(action.payload);
      else next.add(action.payload);
      return { ...state, expandedCategories: next };
    }
    case 'SET_EXPANDED':
      return { ...state, expandedCategories: new Set(action.payload) };
    case 'MERGE_EXPANDED': {
      const next = new Set(state.expandedCategories);
      for (const id of action.payload) next.add(id);
      return { ...state, expandedCategories: next };
    }
    default:
      return state;
  }
}

const CategoriesContext = createContext<CategoriesContextValue | null>(null);

export function CategoriesProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const catalogQuery = useCatalogQuery();
  const { features } = useConfigContext();
  const [state, dispatch] = useReducer(categoriesReducer, {
    unlockedCategoryIds: new Set<string>(),
    expandedCategories: new Set<string>(),
  });

  const categories = catalogQuery.data?.categories ?? [];
  const categoryTree = useMemo(() => buildCategoryTree(categories), [categories]);
  const defaultExpandDepth = Number.isFinite(Number(features?.categoryDefaultExpandDepth))
    ? Number(features?.categoryDefaultExpandDepth)
    : 0;
  const defaultExpandedIds = useMemo(
    () => collectExpandableIds(categoryTree, defaultExpandDepth),
    [categoryTree, defaultExpandDepth],
  );
  const previousDepthRef = useRef(defaultExpandDepth);
  const appliedDefaultIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const depthChanged = previousDepthRef.current !== defaultExpandDepth;
    previousDepthRef.current = defaultExpandDepth;
    if (depthChanged) {
      appliedDefaultIdsRef.current = new Set(defaultExpandedIds);
      dispatch({ type: 'SET_EXPANDED', payload: defaultExpandedIds });
      return;
    }
    const pending = new Set<string>();
    for (const id of defaultExpandedIds) {
      if (!appliedDefaultIdsRef.current.has(id)) pending.add(id);
    }
    if (pending.size === 0) return;
    for (const id of pending) appliedDefaultIdsRef.current.add(id);
    dispatch({ type: 'MERGE_EXPANDED', payload: pending });
  }, [defaultExpandDepth, defaultExpandedIds]);

  const patchCatalog = useCallback(
    (updater: (catalog: CatalogData) => CatalogData) => {
      queryClient.setQueryData<CatalogData>(CATALOG_QUERY_KEY, (old) => (old ? updater(old) : old));
    },
    [queryClient],
  );

  const createCategory = useCallback(
    async (payload: { name: string; icon?: string; parentId?: string | null; weight?: number; password?: string }) => {
      const result = await categoriesApi.createCategory(payload);
      patchCatalog((catalog) => ({ ...catalog, categories: [...catalog.categories, result.category] }));
      return result.category;
    },
    [patchCatalog],
  );

  const updateCategory = useCallback(
    async (id: string, payload: categoriesApi.CategoryUpdatePayload) => {
      const result = await categoriesApi.updateCategory(id, payload);
      patchCatalog((catalog) => ({
        ...catalog,
        categories: catalog.categories.map((item) => (item.id === id ? result.category : item)),
      }));
      return result.category;
    },
    [patchCatalog],
  );

  const deleteCategory = useCallback(
    async (id: string) => {
      await categoriesApi.deleteCategory(id);
      patchCatalog((catalog) => ({
        ...catalog,
        categories: catalog.categories.filter((item) => item.id !== id),
        links: catalog.links.map((link) =>
          link.categoryId === id ? { ...link, categoryId: 'common' } : link,
        ),
      }));
    },
    [patchCatalog],
  );

  const syncCategories = useCallback(
    async (nextCategories: Array<Category & { password?: string; clearPassword?: boolean }>) => {
      const result = await categoriesApi.syncCategories(nextCategories);
      const validIds = new Set(result.categories.map((item) => item.id));
      patchCatalog((catalog) => ({
        ...catalog,
        categories: result.categories,
        links: catalog.links.map((link) =>
          validIds.has(link.categoryId) ? link : { ...link, categoryId: 'common' },
        ),
      }));
      return result.categories;
    },
    [patchCatalog],
  );

  const verifyPassword = useCallback(async (id: string, password: string) => {
    const result = await categoriesApi.verifyCategoryPassword(id, password);
    return Boolean(result.valid);
  }, []);

  const unlockCategory = useCallback((id: string) => {
    dispatch({ type: 'UNLOCK_CATEGORY', payload: id });
  }, []);

  const toggleExpand = useCallback((id: string) => {
    dispatch({ type: 'TOGGLE_EXPAND', payload: id });
  }, []);

  const value: CategoriesContextValue = {
    ...state,
    categories,
    categoryTree,
    createCategory,
    updateCategory,
    deleteCategory,
    syncCategories,
    verifyPassword,
    unlockCategory,
    toggleExpand,
    buildCategoryTree,
  };

  return <CategoriesContext.Provider value={value}>{children}</CategoriesContext.Provider>;
}

export function useCategoriesContext() {
  const ctx = useContext(CategoriesContext);
  if (!ctx) throw new Error('useCategoriesContext must be used within CategoriesProvider');
  return ctx;
}
