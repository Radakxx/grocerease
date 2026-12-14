import type { ShoppingListItem } from '@/composables/items';
import { buildParentOptions, cloneItemTree, mergeEditedChildren, sameItem } from '@/utils/itemEdit';

function item(id: string, name: string, extras: Partial<ShoppingListItem> = {}): ShoppingListItem {
  return { id, name, note: '', checked: false, ...extras };
}

describe('edit modal helpers', () => {
  it('copies sub-items deeply, keeping ids and both expansion flags', () => {
    const grandchild = item('as-you-need', 'as you need', { checked: true });
    const child = item('nested', 'nested', { expanded: true, expandedShoppingList: false, children: [grandchild] });

    const [copy] = cloneItemTree([child]);

    expect(copy).toEqual(child);
    expect(copy).not.toBe(child);
    expect(copy.children?.[0]).not.toBe(grandchild);

    copy.checked = true;
    const [grandchildCopy] = copy.children ?? [];
    grandchildCopy.checked = false;
    expect(child.checked).toBe(false);
    expect(grandchild.checked).toBe(true);
  });

  it('applies an edit to the live sub-items in place, adds new ones, and drops removed ones', () => {
    const skim = item('skim', 'Skim', { checked: true });
    const milk = item('milk', 'Milk', { expanded: true, expandedShoppingList: true, children: [skim] });
    const eggs = item('eggs', 'Eggs');
    const live = [milk, eggs];

    const edited = cloneItemTree(live);
    edited[0].checked = true;
    const [skimCopy] = edited[0].children ?? [];
    skimCopy.checked = false;
    edited.splice(1, 1);
    edited.unshift(item('kiwi', 'Kiwi'));

    const merged = mergeEditedChildren(live, edited);

    expect(merged.map((entry) => entry.id)).toEqual(['kiwi', 'milk']);
    expect(merged[1]).toBe(milk);
    expect(merged[1].children?.[0]).toBe(skim);
    expect(milk).toMatchObject({ checked: true, expanded: true, expandedShoppingList: true });
    expect(skim.checked).toBe(false);
  });

  it('labels parents with their path and leaves out the edited item and its descendants', () => {
    const whole = item('whole', 'Milk');
    const dairy = item('dairy', 'Dairy', { children: [whole] });
    const rootMilk = item('milk', 'Milk');
    const fruit = item('fruit', 'Fruit', { children: [item('apples', 'Apples')] });
    const tree = [dairy, rootMilk, fruit];

    expect(buildParentOptions(tree, null).map((option) => option.label)).toEqual([
      'Dairy', 'Dairy › Milk', 'Milk', 'Fruit', 'Fruit › Apples',
    ]);
    expect(buildParentOptions(tree, fruit).map((option) => option.label)).toEqual([
      'Dairy', 'Dairy › Milk', 'Milk',
    ]);
  });

  it('treats two objects with the same id as the same parent', () => {
    expect(sameItem(item('a', 'A'), item('a', 'A again'))).toBe(true);
    expect(sameItem(item('a', 'A'), item('b', 'A'))).toBe(false);
    expect(sameItem(null, null)).toBe(true);
    expect(sameItem(null, item('a', 'A'))).toBe(false);
  });
});
