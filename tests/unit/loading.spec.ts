import { nextTick } from 'vue';
import { Filesystem } from '@capacitor/filesystem';
import { loadItemLists, useItemsList } from '@/composables/items';
import { useSettings } from '@/composables/settings';
import { flushWrites } from '@/utils/storage';

jest.mock('@capacitor/filesystem', () => ({
  Filesystem: {
    readFile: jest.fn(),
    writeFile: jest.fn(),
    rename: jest.fn(),
  },
  Directory: { Data: 'DATA' },
  Encoding: { UTF16: 'utf16' },
}));

const disk = new Map<string, string>();

beforeEach(() => {
  jest.mocked(Filesystem.readFile).mockImplementation(async ({ path }) => {
    const data = disk.get(path);
    if (data === undefined) throw new Error('File does not exist.');
    return { data };
  });
  jest.mocked(Filesystem.writeFile).mockImplementation(async ({ path, data }) => {
    disk.set(path, data as string);
    return { uri: path };
  });
  jest.mocked(Filesystem.rename).mockImplementation(async ({ from, to }) => {
    disk.set(to, disk.get(from) as string);
    disk.delete(from);
  });
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

/** Let watchers run, then let any scheduled save happen. */
async function settleAndSave(): Promise<void> {
  await nextTick();
  jest.advanceTimersByTime(300);
  await flushWrites();
}

describe('loading the item lists once', () => {
  const { items, oneTimeItems } = useItemsList();
  const { handleAlphabeticalSortChange } = useSettings();

  beforeAll(() => jest.useFakeTimers());
  afterAll(() => jest.useRealTimers());

  it('does not save before the files have been read', async () => {
    disk.set('itemslist.json', JSON.stringify([{ id: 'milk', name: 'Milk', note: '', checked: true }]));

    items.value.push({ id: 'early', name: 'Early', note: '', checked: false });
    await settleAndSave();

    expect(JSON.parse(disk.get('itemslist.json') as string)).toEqual([
      { id: 'milk', name: 'Milk', note: '', checked: true },
    ]);
  });

  it('reads both lists, fills in missing fields, and sorts when alphabetical order is on', async () => {
    handleAlphabeticalSortChange(true);
    await nextTick();
    disk.set('itemslist.json', JSON.stringify([
      { name: 'pears', checked: 'yes', children: null },
      { id: 'apples', name: 'Apples', note: '2 kg', checked: true, children: [{ name: 'Gala' }] },
    ]));
    disk.set('onetimeitems.json', JSON.stringify([{ name: 'Soap' }]));

    await expect(loadItemLists()).resolves.toEqual(['ok', 'ok']);

    expect(items.value.map((item) => item.name)).toEqual(['Apples', 'pears']);
    const pears = items.value[1];
    expect(pears).toEqual({ id: expect.any(String), name: 'pears', note: '', checked: false });
    expect(items.value[0].children?.[0]).toEqual({ id: expect.any(String), name: 'Gala', note: '', checked: false });
    expect(oneTimeItems.value).toEqual([{ id: expect.any(String), name: 'Soap', note: '', checked: false }]);
  });

  it('saves edits once they pause, after loading', async () => {
    items.value[0].note = '3 kg';
    items.value[0].note = '4 kg';
    await nextTick();
    expect(JSON.parse(disk.get('itemslist.json') as string)[1].note).toBe('2 kg');

    await settleAndSave();

    const saved = JSON.parse(disk.get('itemslist.json') as string);
    expect(saved.map((item: { name: string }) => item.name)).toEqual(['Apples', 'pears']);
    expect(saved[0].note).toBe('4 kg');
  });

  it('sorts the whole tree when alphabetical order is turned on, with no tab involved', async () => {
    handleAlphabeticalSortChange(false);
    await nextTick();
    items.value.unshift({ id: 'zucchini', name: 'Zucchini', note: '', checked: false });
    expect(items.value[0].name).toBe('Zucchini');

    handleAlphabeticalSortChange(true);
    await nextTick();

    expect(items.value.map((item) => item.name)).toEqual(['Apples', 'pears', 'Zucchini']);
  });

  it('keeps the list in memory when a file has the wrong shape, and keeps that file as a backup', async () => {
    const before = items.value.map((item) => item.name);
    disk.set('itemslist.json', JSON.stringify([{ title: 'not an item' }]));

    const [catalogStatus] = await loadItemLists();

    expect(catalogStatus).toBe('unreadable');
    expect(items.value.map((item) => item.name)).toEqual(before);
    expect([...disk.keys()].some((path) => path.startsWith('itemslist.json.damaged-'))).toBe(true);
  });
});
