import type { ShoppingListItem } from '@/composables/items';

/**
 * Deep copy for an edit session. Ids, notes, checked state and both expansion
 * flags are kept, so nothing in the live tree is shared with the modal.
 */
export function cloneItemTree(list: ShoppingListItem[]): ShoppingListItem[] {
  return list.map(({ children, ...fields }) => {
    const copy: ShoppingListItem = { ...fields };
    if (children) copy.children = cloneItemTree(children);
    return copy;
  });
}

/**
 * Applies the modal's copy of the sub-items to the live ones. Live items are
 * matched by id and updated in place, so they keep their identity and their
 * expansion state. Items not in `edited` are dropped; items with no live match
 * (added during the edit) are used as they are. The order follows `edited`.
 */
export function mergeEditedChildren(
  live: ShoppingListItem[] | undefined,
  edited: ShoppingListItem[],
): ShoppingListItem[] {
  const liveById = new Map<string, ShoppingListItem>();
  for (const item of live ?? []) {
    if (item.id) liveById.set(item.id, item);
  }

  return edited.map((copy) => {
    const original = copy.id ? liveById.get(copy.id) : undefined;
    if (!original) return copy;
    original.name = copy.name;
    original.note = copy.note;
    original.checked = copy.checked;
    if (copy.children?.length || original.children?.length) {
      original.children = mergeEditedChildren(original.children, copy.children ?? []);
    }
    return original;
  });
}

export interface ParentOption {
  item: ShoppingListItem;
  /** Names from the root down, e.g. "Dairy › Milk", so equal names can be told apart. */
  label: string;
}

/**
 * Every item that can be a parent, in tree order. `exclude` and its descendants
 * are left out, so an item cannot be moved under itself.
 */
export function buildParentOptions(
  tree: ShoppingListItem[],
  exclude: ShoppingListItem | null,
): ParentOption[] {
  const options: ParentOption[] = [];
  const isExcluded = (item: ShoppingListItem) =>
    exclude !== null && (item === exclude || (item.id != null && item.id === exclude.id));

  const walk = (list: ShoppingListItem[], path: string[]) => {
    for (const item of list) {
      if (isExcluded(item)) continue;
      const itemPath = [...path, item.name];
      options.push({ item, label: itemPath.join(' › ') });
      if (item.children) walk(item.children, itemPath);
    }
  };

  walk(tree, []);
  return options;
}

/** ion-select compares option values with this, so a reloaded object still matches. */
export function sameItem(a: ShoppingListItem | null, b: ShoppingListItem | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.id != null && b.id != null) return a.id === b.id;
  return a === b;
}
