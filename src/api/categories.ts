import { apiDelete, apiPatch, apiPost, apiPut } from './client';
import type { Category } from '../../types';

export function createCategory(payload: {
  name: string;
  icon?: string;
  parentId?: string | null;
  weight?: number;
  password?: string;
}) {
  return apiPost<{ category: Category }>('/api/categories', payload);
}

export interface CategoryUpdatePayload {
  name?: string;
  icon?: string;
  parentId?: string | null;
  weight?: number;
  password?: string;
  clearPassword?: boolean;
}

export function updateCategory(id: string, payload: CategoryUpdatePayload) {
  return apiPatch<{ category: Category }>(`/api/categories/${encodeURIComponent(id)}`, payload);
}

export function deleteCategory(id: string) {
  return apiDelete<{ success: boolean }>(`/api/categories/${encodeURIComponent(id)}`);
}

export function syncCategories(
  categories: Array<Category & { password?: string; clearPassword?: boolean }>,
) {
  return apiPut<{ categories: Category[] }>('/api/categories', {
    categories: categories.map((cat) => ({
      id: cat.id,
      name: cat.name,
      icon: cat.icon,
      parentId: cat.parentId || null,
      weight: cat.weight ?? 0,
      ...(cat.clearPassword ? { clearPassword: true } : {}),
      ...(cat.password ? { password: cat.password } : {}),
    })),
  });
}

export function verifyCategoryPassword(id: string, password: string) {
  return apiPost<{ valid: boolean }>(`/api/categories/${encodeURIComponent(id)}/verify`, {
    password,
  });
}
