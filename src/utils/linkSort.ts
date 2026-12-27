import type { LinkItem } from '../../types';

function normalizedWeight(weight: number | undefined): number {
  const value = Number(weight);
  return Number.isFinite(value) && value !== 0 ? value : Number.POSITIVE_INFINITY;
}

export function compareLinkOrder(a: LinkItem, b: LinkItem): number {
  const aWeight = normalizedWeight(a.weight);
  const bWeight = normalizedWeight(b.weight);
  if (aWeight !== bWeight) return aWeight < bWeight ? -1 : 1;

  const timeDiff = (a.createdAt ?? 0) - (b.createdAt ?? 0);
  if (timeDiff !== 0) return timeDiff;

  return (a.order ?? 0) - (b.order ?? 0);
}

export function comparePinnedLinks(a: LinkItem, b: LinkItem): number {
  const pinnedDiff = (a.pinnedOrder ?? 0) - (b.pinnedOrder ?? 0);
  if (pinnedDiff !== 0) return pinnedDiff;
  return compareLinkOrder(a, b);
}
