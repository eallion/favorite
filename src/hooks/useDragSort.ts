import { useCallback } from 'react';
import { DragEndEvent, PointerSensor, useSensor, useSensors, KeyboardSensor } from '@dnd-kit/core';
import { arrayMove, sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { LinkItem } from '../../types';
import { useLinksContext } from '../contexts/LinksContext';
import { toast } from '../../components/Toast';

export function useDragSort() {
  const { links = [], reorderLinks } = useLinksContext();

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleDragEnd = useCallback(
    (event: DragEndEvent, categoryId: string) => {
      const { active, over } = event;
      if (!over || active.id === over.id) return;

      const categoryLinks = links
        .filter((l) => l.categoryId === categoryId)
        .sort(
          (a, b) =>
            (a.weight ?? 0) - (b.weight ?? 0) ||
            (a.order ?? 0) - (b.order ?? 0),
        );

      const oldIndex = categoryLinks.findIndex((l) => l.id === active.id);
      const newIndex = categoryLinks.findIndex((l) => l.id === over.id);
      if (oldIndex === -1 || newIndex === -1) return;

      const reordered: LinkItem[] = arrayMove(categoryLinks, oldIndex, newIndex);
      const items = reordered.map((l, i) => ({ id: l.id, order: i, weight: i }));
      reorderLinks(items).catch((error) => {
        toast.error(error?.message || '排序保存失败');
      });
    },
    [links, reorderLinks],
  );

  const handlePinnedDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event;
      if (!over || active.id === over.id) return;

      const pinnedLinks = links
        .filter((l) => l.pinned)
        .sort(
          (a, b) =>
            (a.pinnedOrder ?? 0) - (b.pinnedOrder ?? 0) ||
            (a.weight ?? 0) - (b.weight ?? 0) ||
            (a.order ?? 0) - (b.order ?? 0),
        );

      const oldIndex = pinnedLinks.findIndex((l) => l.id === active.id);
      const newIndex = pinnedLinks.findIndex((l) => l.id === over.id);
      if (oldIndex === -1 || newIndex === -1) return;

      const reordered: LinkItem[] = arrayMove(pinnedLinks, oldIndex, newIndex);
      const items = reordered.map((l, i) => ({ id: l.id, pinnedOrder: i }));
      reorderLinks(items).catch((error) => {
        toast.error(error?.message || '置顶排序保存失败');
      });
    },
    [links, reorderLinks],
  );

  return { sensors, handleDragEnd, handlePinnedDragEnd };
}
