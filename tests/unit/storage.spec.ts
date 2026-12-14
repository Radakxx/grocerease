import { Filesystem } from '@capacitor/filesystem';
import { flushWrites, onWriteError, parseLeadingJson, readJsonFile, scheduleJsonWrite, writeJsonFile } from '@/utils/storage';

jest.mock('@capacitor/filesystem', () => ({
  Filesystem: {
    readFile: jest.fn(),
    writeFile: jest.fn(),
    rename: jest.fn(),
  },
  Directory: { Data: 'DATA' },
  Encoding: { UTF16: 'utf16' },
}));

/** In-memory Data directory. Writes can be held open to model a slow device. */
const disk = new Map<string, string>();
let holdWrites = false;
const heldWrites: Array<() => void> = [];
let writesInFlight = 0;
let maxWritesInFlight = 0;

function release(): void {
  const next = heldWrites.shift();
  if (next) next();
}

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

beforeEach(() => {
  jest.clearAllMocks();
  disk.clear();
  holdWrites = false;
  heldWrites.length = 0;
  writesInFlight = 0;
  maxWritesInFlight = 0;

  jest.mocked(Filesystem.readFile).mockImplementation(async ({ path }) => {
    const data = disk.get(path);
    if (data === undefined) throw new Error('File does not exist.');
    return { data };
  });
  jest.mocked(Filesystem.writeFile).mockImplementation(async ({ path, data }) => {
    writesInFlight += 1;
    maxWritesInFlight = Math.max(maxWritesInFlight, writesInFlight);
    if (holdWrites) await new Promise<void>((resolve) => heldWrites.push(resolve));
    disk.set(path, data as string);
    writesInFlight -= 1;
    return { uri: path };
  });
  jest.mocked(Filesystem.rename).mockImplementation(async ({ from, to }) => {
    const data = disk.get(from);
    if (data === undefined) throw new Error('File does not exist.');
    disk.delete(to);
    disk.set(to, data);
    disk.delete(from);
  });
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('writeJsonFile', () => {
  it('writes to a temp file and moves it over the target', async () => {
    await writeJsonFile('itemslist.json', [{ name: 'Milk' }]);

    expect(Filesystem.writeFile).toHaveBeenCalledWith(expect.objectContaining({ path: 'itemslist.json.tmp' }));
    expect(Filesystem.rename).toHaveBeenCalledWith(expect.objectContaining({
      from: 'itemslist.json.tmp',
      to: 'itemslist.json',
    }));
    expect(disk.get('itemslist.json')).toBe('[{"name":"Milk"}]');
    expect(disk.has('itemslist.json.tmp')).toBe(false);
  });

  it('never runs two writes of one file at once and writes only the newest pending state', async () => {
    holdWrites = true;
    const first = writeJsonFile('itemslist.json', ['a']);
    await settle();
    const second = writeJsonFile('itemslist.json', ['a', 'b']);
    const third = writeJsonFile('itemslist.json', ['a', 'b', 'c']);
    await settle();

    expect(writesInFlight).toBe(1);
    release();
    await settle();
    release();
    await Promise.all([first, second, third]);

    expect(maxWritesInFlight).toBe(1);
    expect(jest.mocked(Filesystem.writeFile).mock.calls.map(([options]) => options.data)).toEqual([
      '["a"]',
      '["a","b","c"]',
    ]);
    expect(disk.get('itemslist.json')).toBe('["a","b","c"]');
  });

  it('serializes the value when called, so later edits wait for the next save', async () => {
    const list = ['a'];
    const saved = writeJsonFile('itemslist.json', list);
    list.push('b');
    await saved;

    expect(disk.get('itemslist.json')).toBe('["a"]');
  });

  it('starts a new write after a failed one', async () => {
    jest.mocked(Filesystem.writeFile).mockRejectedValueOnce(new Error('disk full'));
    await expect(writeJsonFile('settings.json', { a: 1 })).rejects.toThrow('disk full');

    await writeJsonFile('settings.json', { a: 2 });
    expect(disk.get('settings.json')).toBe('{"a":2}');
  });
});

describe('readJsonFile', () => {
  const isList = (value: unknown): value is unknown[] => Array.isArray(value);

  it('reports a missing file, and returns a valid one as it is', async () => {
    await expect(readJsonFile('itemslist.json')).resolves.toEqual({ status: 'missing' });

    disk.set('itemslist.json', '[{"name":"Milk"}]');
    await expect(readJsonFile('itemslist.json')).resolves.toEqual({ status: 'ok', value: [{ name: 'Milk' }] });
    expect(Filesystem.writeFile).not.toHaveBeenCalled();
  });

  it('recovers the list from a file damaged by overlapping writes and keeps a backup', async () => {
    // Shape seen on Android: a whole document, then the tail of a longer write.
    const damaged = '[{"name":"Fruits","children":[{"name":"Kiwi"}]}]expanded":true,"expandedShoppingList":true}]';
    disk.set('itemslist.json', damaged);

    await expect(readJsonFile('itemslist.json', isList)).resolves.toEqual({
      status: 'recovered',
      value: [{ name: 'Fruits', children: [{ name: 'Kiwi' }] }],
    });

    const backups = [...disk.keys()].filter((path) => path.startsWith('itemslist.json.damaged-'));
    expect(backups).toHaveLength(1);
    expect(disk.get(backups[0])).toBe(damaged);
  });

  it('prefers a complete temp file left by an interrupted replace', async () => {
    disk.set('itemslist.json.tmp', '["newer"]');
    await expect(readJsonFile('itemslist.json')).resolves.toEqual({ status: 'ok', value: ['newer'] });

    disk.set('itemslist.json', '["older"]');
    await expect(readJsonFile('itemslist.json')).resolves.toEqual({ status: 'ok', value: ['newer'] });
  });

  it('ignores a temp file cut off mid-write', async () => {
    disk.set('itemslist.json', '["saved"]');
    disk.set('itemslist.json.tmp', '["sav');

    await expect(readJsonFile('itemslist.json')).resolves.toEqual({ status: 'ok', value: ['saved'] });
  });

  it('reports a file with no complete document as unreadable, and keeps it as a backup', async () => {
    disk.set('onetimeitems.json', '[{"name":"Eg');

    await expect(readJsonFile('onetimeitems.json')).resolves.toEqual({ status: 'unreadable' });
    expect([...disk.keys()].some((path) => path.startsWith('onetimeitems.json.damaged-'))).toBe(true);
    expect(disk.get('onetimeitems.json')).toBe('[{"name":"Eg');
  });

  it('reports valid JSON of the wrong shape as unreadable, and keeps it as a backup', async () => {
    disk.set('shoppinghistory.json', '{"items":[]}');

    await expect(readJsonFile('shoppinghistory.json', isList)).resolves.toEqual({ status: 'unreadable' });
    expect([...disk.keys()].some((path) => path.startsWith('shoppinghistory.json.damaged-'))).toBe(true);
  });
});

describe('scheduleJsonWrite and flushWrites', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('writes the latest state once edits pause', async () => {
    const list = ['a'];
    scheduleJsonWrite('itemslist.json', () => list);
    list.push('b');
    scheduleJsonWrite('itemslist.json', () => list);
    jest.advanceTimersByTime(299);
    expect(Filesystem.writeFile).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1);
    await flushWrites();
    expect(Filesystem.writeFile).toHaveBeenCalledTimes(1);
    expect(disk.get('itemslist.json')).toBe('["a","b"]');
  });

  it('flushes a pending write at once and waits for it', async () => {
    scheduleJsonWrite('onetimeitems.json', () => ['eggs']);

    await flushWrites();

    expect(disk.get('onetimeitems.json')).toBe('["eggs"]');
    jest.advanceTimersByTime(1000);
    await flushWrites();
    expect(Filesystem.writeFile).toHaveBeenCalledTimes(1);
  });

  it('reports a failed write to the error handler', async () => {
    const handler = jest.fn();
    onWriteError(handler);
    jest.mocked(Filesystem.writeFile).mockRejectedValueOnce(new Error('disk full'));

    scheduleJsonWrite('settings.json', () => ({ a: 1 }));
    await flushWrites();

    expect(handler).toHaveBeenCalledWith('settings.json', expect.any(Error));
    onWriteError(null);
  });
});

describe('parseLeadingJson', () => {
  it('finds the document at the start of an object file too', () => {
    expect(parseLeadingJson('{"historyEnabled":true}ue}')).toEqual({ ok: true, value: { historyEnabled: true } });
    expect(parseLeadingJson('not json')).toEqual({ ok: false });
  });
});
