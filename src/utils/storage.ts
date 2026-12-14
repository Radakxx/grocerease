import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';

/**
 * JSON files in the app Data directory.
 *
 * Android runs Filesystem writes in parallel, and each one truncates the file
 * before writing. Two saves of the same file could interleave and leave a
 * shorter document followed by the tail of a longer one. Writes to one path
 * therefore run one at a time, and only the newest pending state is written.
 */

interface PathWriter {
  pending: string | null;
  running: Promise<void> | null;
}

const writers = new Map<string, PathWriter>();
const backedUpThisSession = new Set<string>();

function tempPath(path: string): string {
  return `${path}.tmp`;
}

/** Write the full file next to the target, then move it over the target. */
async function writeThenReplace(path: string, data: string): Promise<void> {
  await Filesystem.writeFile({
    path: tempPath(path),
    data,
    directory: Directory.Data,
    encoding: Encoding.UTF16,
  });
  await Filesystem.rename({
    from: tempPath(path),
    to: path,
    directory: Directory.Data,
    toDirectory: Directory.Data,
  });
}

/**
 * Saves `value` as JSON. The value is serialized now; if a write of this path is
 * already running, this state replaces any older pending one and is written next.
 * Resolves once this state, or a newer one, is on disk.
 */
export function writeJsonFile(path: string, value: unknown): Promise<void> {
  let writer = writers.get(path);
  if (!writer) {
    writer = { pending: null, running: null };
    writers.set(path, writer);
  }
  writer.pending = JSON.stringify(value);

  if (writer.running) return writer.running;

  const current = writer;
  const running = (async () => {
    try {
      while (current.pending !== null) {
        const data = current.pending;
        current.pending = null;
        await writeThenReplace(path, data);
      }
    } finally {
      current.running = null;
    }
  })();
  current.running = running;
  return running;
}

async function readText(path: string): Promise<string | null> {
  try {
    const file = await Filesystem.readFile({
      path,
      directory: Directory.Data,
      encoding: Encoding.UTF16,
    });
    return file.data.toString();
  } catch {
    return null;
  }
}

function parseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

/**
 * Returns the complete JSON document at the start of `text`, if there is one.
 * Files damaged by overlapping writes hold a whole document followed by leftover
 * bytes from a longer write.
 */
export function parseLeadingJson(text: string): { ok: true; value: unknown } | { ok: false } {
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch !== ']' && ch !== '}') continue;
    const parsed = parseJson(text.slice(0, i + 1));
    if (parsed.ok) return parsed;
  }
  return { ok: false };
}

/** Keep the unreadable bytes so a later save cannot destroy them. */
async function backUpDamagedFile(path: string, text: string): Promise<void> {
  if (backedUpThisSession.has(path)) return;
  backedUpThisSession.add(path);
  try {
    await Filesystem.writeFile({
      path: `${path}.damaged-${Date.now()}`,
      data: text,
      directory: Directory.Data,
      encoding: Encoding.UTF16,
    });
  } catch (error) {
    console.error(`Could not back up damaged ${path}:`, error);
  }
}

/**
 * Reads a JSON file. Returns `undefined` when there is nothing usable.
 *
 * A temp file that parses is a complete save that was not moved into place:
 * Android's rename deletes the target before moving, so the app can be killed
 * in between. It is newer than the target, so it is read first. A temp file cut
 * off mid-write does not parse and is ignored. After that comes the file itself,
 * then the complete document at the start of a damaged file.
 */
export async function readJsonFile(path: string): Promise<unknown | undefined> {
  const tempText = await readText(tempPath(path));
  if (tempText !== null) {
    const parsedTemp = parseJson(tempText);
    if (parsedTemp.ok) return parsedTemp.value;
  }

  const text = await readText(path);
  if (text === null) return undefined;
  const parsed = parseJson(text);
  if (parsed.ok) return parsed.value;

  await backUpDamagedFile(path, text);
  const leading = parseLeadingJson(text);
  if (leading.ok) {
    console.warn(`Recovered ${path} from a damaged file.`);
    return leading.value;
  }
  console.error(`Could not read ${path}; the damaged file was kept as a backup.`);
  return undefined;
}
