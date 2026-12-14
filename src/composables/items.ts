import { ref, watch } from "vue";
import { scheduleJsonWrite, readJsonFile, type ReadResult } from "@/utils/storage";
import { createId } from "@/utils/ids";
import { useSettings } from "@/composables/settings";

const FILENAME = "itemslist.json";
const ONETIME_FILENAME = "onetimeitems.json";

const items = ref<ShoppingListItem[]>([]);

export interface OneTimeItem {
  id?: string;
  name: string;
  note: string;
  checked: boolean;
}

const oneTimeItems = ref<OneTimeItem[]>([]);

/** Ensures every item in the tree has an id; assigns UUID where missing. */
function ensureItemIds(list: ShoppingListItem[]): void {
  for (const item of list) {
    if (item.id == null) item.id = createId();
    if (item.children?.length) ensureItemIds(item.children);
  }
}

/**
 * Recursively sorts items alphabetically by name (case-insensitive) at each level
 * Uses localeCompare for proper handling of accented characters (e.g., Hungarian á, é, í, ó, ö, ő, ú, ü, ű)
 */
function sortItemsAlphabetically(itemList: ShoppingListItem[]): void {
  // Sort current level using localeCompare for proper accented character handling
  // Using undefined locale uses browser's default locale, which handles accented characters correctly
  itemList.sort((a, b) => {
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base', caseFirst: 'lower' });
  });
  
  // Recursively sort children of each item
  for (const item of itemList) {
    if (item.children && item.children.length > 0) {
      sortItemsAlphabetically(item.children);
    }
  }
}

/**
 * Finds the correct alphabetical insertion index for a new item
 * Uses localeCompare for proper handling of accented characters
 */
function findAlphabeticalInsertIndex(itemList: ShoppingListItem[], itemName: string): number {
  for (let i = 0; i < itemList.length; i++) {
    if (itemName.localeCompare(itemList[i].name, undefined, { sensitivity: 'base', caseFirst: 'lower' }) < 0) {
      return i;
    }
  }
  return itemList.length; // Insert at end if it's alphabetically last
}

const addItem = async (
  item: ShoppingListItem,
  parentItem: ShoppingListItem | null = null,
  insertAlphabetically = false
) => {
  if (parentItem) {
    parentItem.children = parentItem.children || [];
    if (insertAlphabetically) {
      const insertIndex = findAlphabeticalInsertIndex(parentItem.children, item.name);
      parentItem.children.splice(insertIndex, 0, item);
    } else {
      // When not sorting alphabetically, insert new items at the beginning
      parentItem.children.unshift(item);
    }
  } else {
    // Add to root items
    if (insertAlphabetically) {
      const insertIndex = findAlphabeticalInsertIndex(items.value, item.name);
      items.value.splice(insertIndex, 0, item);
    } else {
      // When not sorting alphabetically, insert new items at the beginning
      items.value.unshift(item);
    }
  }
};


// Get all items that can be parents (all items in the tree, excluding a specific item and its descendants)
const getPossibleParents = (excludeItem: ShoppingListItem | null = null): ShoppingListItem[] => {
  const possibleParents: ShoppingListItem[] = [];
  
  const collectItems = (itemList: ShoppingListItem[]) => {
    for (const item of itemList) {
      // Skip the item being excluded and its descendants
      if (excludeItem && (item === excludeItem || isDescendant(item, excludeItem))) {
        continue;
      }
      possibleParents.push(item);
      if (item.children) {
        collectItems(item.children);
      }
    }
  };
  
  collectItems(items.value);
  return possibleParents;
};

/**
 * Returns true if an item with the same name (case-insensitive) already exists at the given level.
 * Only checks siblings (same parent); does not check children or parents.
 * @param name - The name to check
 * @param parent - The parent of the level to check (null = root level)
 * @param excludeItem - If provided, this item is excluded from the check (e.g. when editing)
 */
function hasDuplicateNameAtLevel(
  name: string,
  parent: ShoppingListItem | null,
  excludeItem: ShoppingListItem | null = null
): boolean {
  const siblings = parent ? (parent.children || []) : items.value;
  const normalizedName = name.trim().toLowerCase();
  return siblings.some(
    (s) => s !== excludeItem && s.name.trim().toLowerCase() === normalizedName
  );
}

// Recursive helper to get all descendants of an item
const getAllDescendants = (item: ShoppingListItem): ShoppingListItem[] => {
  const descendants: ShoppingListItem[] = [];
  if (item.children) {
    for (const child of item.children) {
      descendants.push(child);
      descendants.push(...getAllDescendants(child));
    }
  }
  return descendants;
};

// Check if an item is a descendant of another item (for circular reference prevention)
const isDescendant = (item: ShoppingListItem, potentialParent: ShoppingListItem): boolean => {
  if (!potentialParent.children) return false;
  for (const child of potentialParent.children) {
    if (child === item) return true;
    if (isDescendant(item, child)) return true;
  }
  return false;
};

// Recursively check all descendants of an item
const checkAllDescendants = (item: ShoppingListItem) => {
  if (item.children) {
    for (const child of item.children) {
      if (!child.checked) {
        child.checked = true;
      }
      checkAllDescendants(child);
    }
  }
};

// Recursively uncheck all descendants of an item
const uncheckAllDescendants = (item: ShoppingListItem) => {
  if (item.children) {
    for (const child of item.children) {
      child.checked = false;
      uncheckAllDescendants(child);
    }
  }
};

// Find item in the tree structure
const findItemInTree = (
  items: ShoppingListItem[],
  targetItem: ShoppingListItem
): { item: ShoppingListItem; parent: ShoppingListItem | null; index: number } | null => {
  for (let i = 0; i < items.length; i++) {
    if (items[i] === targetItem) {
      return { item: items[i], parent: null, index: i };
    }
    const children = items[i].children;
    if (children) {
      for (let j = 0; j < children.length; j++) {
        if (children[j] === targetItem) {
          return { item: children[j], parent: items[i], index: j };
        }
        const found = findItemInTree([children[j]], targetItem);
        if (found) return found;
      }
    }
  }
  return null;
};

const deleteItem = async (
  item: ShoppingListItem
) => {
  // Recursively delete all descendants first
  if (item.children) {
    const descendants = getAllDescendants(item);
    for (const descendant of descendants) {
      const found = findItemInTree(items.value, descendant);
      if (found && !found.parent) {
        // Remove from root items
        const rootIndex = items.value.indexOf(descendant);
        if (rootIndex !== -1) {
          items.value.splice(rootIndex, 1);
        }
      }
    }
  }
  
  // Find and remove the item itself
  const found = findItemInTree(items.value, item);
  if (found) {
    if (found.parent) {
      // Remove from parent's children
      found.parent.children?.splice(found.index, 1);
      
      // Collapse parent if it now has no children
      if (found.parent.children?.length === 0) {
        found.parent.expanded = false;
      }
    } else {
      // Remove from root items
      const rootIndex = items.value.indexOf(item);
      if (rootIndex !== -1) {
        items.value.splice(rootIndex, 1);
      }
    }
  }
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A list of item nodes, each with a string name; children, when present, follow the same rule. */
export function isItemTree(value: unknown): value is ShoppingListItem[] {
  return Array.isArray(value) && value.every((node) =>
    isRecord(node)
    && typeof node.name === 'string'
    && (node.children === undefined || node.children === null || isItemTree(node.children)));
}

export function isOneTimeList(value: unknown): value is OneTimeItem[] {
  return Array.isArray(value) && value.every((item) => isRecord(item) && typeof item.name === 'string');
}

/** Fill in fields an older or hand-edited file may lack, and give every node an id. */
function normalizeItemTree(list: ShoppingListItem[]): void {
  for (const item of list) {
    if (item.id == null) item.id = createId();
    if (typeof item.note !== 'string') item.note = '';
    item.checked = item.checked === true;
    if (item.children == null) {
      delete item.children;
    } else {
      normalizeItemTree(item.children);
    }
  }
}

function normalizeOneTimeList(list: OneTimeItem[]): void {
  for (const item of list) {
    if (item.id == null) item.id = createId();
    if (typeof item.note !== 'string') item.note = '';
    item.checked = item.checked === true;
  }
}

/** Saves wait until the files have been read, so an empty startup list is never written over them. */
let listsLoaded = false;

export type LoadStatus = ReadResult<unknown>['status'];

/**
 * Reads both lists once, at startup. A file that is missing leaves its list empty;
 * one that cannot be used leaves the list as it is (its raw text is kept as a backup).
 */
export async function loadItemLists(): Promise<LoadStatus[]> {
  const [catalog, oneTime] = await Promise.all([
    readJsonFile(FILENAME, isItemTree),
    readJsonFile(ONETIME_FILENAME, isOneTimeList),
  ]);

  if (catalog.status === 'ok' || catalog.status === 'recovered') {
    normalizeItemTree(catalog.value);
    if (alphabeticalSortEnabled.value) sortItemsAlphabetically(catalog.value);
    items.value = catalog.value;
  }
  if (oneTime.status === 'ok' || oneTime.status === 'recovered') {
    normalizeOneTimeList(oneTime.value);
    oneTimeItems.value = oneTime.value;
  }
  listsLoaded = true;
  return [catalog.status, oneTime.status];
}

/** Add a one-time item. The list watcher saves it. */
const addOneTimeItem = async (name: string, note: string) => {
  const item: OneTimeItem = {
    id: createId(),
    name,
    note,
    checked: false,
  };
  oneTimeItems.value.push(item);
};

/** Remove a one-time item by id. Does nothing if it is already gone. The list watcher saves it. */
const removeOneTimeItem = async (id: string) => {
  const index = oneTimeItems.value.findIndex((item) => item.id === id);
  if (index === -1) return;
  oneTimeItems.value.splice(index, 1);
};

// Every change to either list is saved once edits pause for 300 ms.
// Pending saves are flushed when the app goes to the background (see App.vue).
watch(items, () => {
  if (listsLoaded) scheduleJsonWrite(FILENAME, () => items.value);
}, { deep: true });
watch(oneTimeItems, () => {
  if (listsLoaded) scheduleJsonWrite(ONETIME_FILENAME, () => oneTimeItems.value);
}, { deep: true });

// Alphabetical order applies to the whole tree as soon as it is turned on,
// whichever tab is showing. loadItemLists sorts again after reading the file.
const { alphabeticalSortEnabled } = useSettings();
watch(alphabeticalSortEnabled, (enabled) => {
  if (enabled) sortItemsAlphabetically(items.value);
});

export const useItemsList = () => {
  return {
    addItem,
    deleteItem,
    items,
    oneTimeItems,
    addOneTimeItem,
    removeOneTimeItem,
    ensureItemIds,
    getAllDescendants,
    checkAllDescendants,
    uncheckAllDescendants,
    isDescendant,
    getPossibleParents,
    findItemInTree,
    sortItemsAlphabetically,
    findAlphabeticalInsertIndex,
    hasDuplicateNameAtLevel,
  };
};

export interface ShoppingListItem {
  id?: string;
  name: string;
  note: string;
  checked: boolean;
  expanded?: boolean; // Expansion state for Items tab (Tab1Page)
  expandedShoppingList?: boolean; // Expansion state for Shopping List tab (Tab2Page)
  children?: ShoppingListItem[];
}
