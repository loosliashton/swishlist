import { Item } from 'src/models/item';

export function isItemAddedSince(
  item?: Pick<Item, 'addedAt'> | null,
  lastViewed?: string | null,
): boolean {
  if (!item?.addedAt || !lastViewed) {
    return false;
  }
  const addedMs = Date.parse(item.addedAt);
  const viewedMs = Date.parse(lastViewed);
  if (Number.isNaN(addedMs) || Number.isNaN(viewedMs)) {
    return false;
  }
  return addedMs > viewedMs;
}

export function countItemsAddedSince(
  items?: Pick<Item, 'addedAt'>[] | null,
  lastViewed?: string | null,
): number {
  if (!items?.length || !lastViewed) {
    return 0;
  }
  const viewedMs = Date.parse(lastViewed);
  if (Number.isNaN(viewedMs)) {
    return 0;
  }
  let count = 0;
  for (const item of items) {
    if (!item?.addedAt) {
      continue;
    }
    const addedMs = Date.parse(item.addedAt);
    if (!Number.isNaN(addedMs) && addedMs > viewedMs) {
      count++;
    }
  }
  return count;
}
