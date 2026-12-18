/**
 * A fake `expo-file-system` that models the one rule the real module enforces
 * and the app kept tripping over:
 *
 *   `Directory.create()` and `File.create()` ask for WRITE on the path they are
 *   about to create, and the check is `File.canWrite()` of that path, which is
 *   false because the path does not exist yet. So they always throw
 *   "Missing 'WRITE' permission for accessing the file." outside the sandbox.
 *
 * `Directory.createDirectory()` / `Directory.createFile()` ask the same question
 * about the PARENT, so they work as long as the parent exists.
 *
 * `createGateHits` counts every attempt to create a missing path: a test can
 * assert it stayed at zero, which is what keeps the old calls from coming back.
 */

export const FAKE_STORAGE_ROOT = 'file:///storage/emulated/0';
export const FAKE_DOCUMENT = 'file:///data/user/0/com.abdo.myreels/files';
export const FAKE_CACHE = 'file:///data/user/0/com.abdo.myreels/cache';

const WRITE_GATE = "Missing 'WRITE' permission for accessing the file.";

type Entry = { kind: 'file'; bytes: Uint8Array } | { kind: 'dir' };

function normalize(uri: string): string {
  return uri.replace(/\/+$/, '');
}

function joinUri(first: string, names: readonly string[]): string {
  let out = normalize(first);
  for (const name of names) {
    out = `${out}/${String(name).replace(/^\/+|\/+$/g, '')}`;
  }
  return out;
}

function parentOf(uri: string): string {
  const cut = uri.lastIndexOf('/');
  return cut <= 'file://'.length ? uri : uri.slice(0, cut);
}

class FakeFs {
  readonly entries = new Map<string, Entry>();
  createGateHits = 0;
  /** When set, the next createDirectory lands the folder and then throws, the
   *  way a real mkdir() fails when a second run got there first. */
  failDirectoryCreateOnce = false;

  reset(): void {
    this.entries.clear();
    this.createGateHits = 0;
    this.failDirectoryCreateOnce = false;
    this.entries.set(FAKE_STORAGE_ROOT, { kind: 'dir' });
    this.entries.set(FAKE_DOCUMENT, { kind: 'dir' });
    this.entries.set(FAKE_CACHE, { kind: 'dir' });
  }

  hasDir(uri: string): boolean {
    return this.entries.get(normalize(uri))?.kind === 'dir';
  }

  hasFile(uri: string): boolean {
    return this.entries.get(normalize(uri))?.kind === 'file';
  }

  readFile(uri: string): number[] {
    const entry = this.entries.get(normalize(uri));
    return entry?.kind === 'file' ? Array.from(entry.bytes) : [];
  }

  seedFile(uri: string, bytes: Uint8Array): void {
    this.entries.set(normalize(uri), { kind: 'file', bytes });
  }

  /** The gate: creating a path that is not there is a permission error. */
  rejectCreate(uri: string): never {
    this.createGateHits += 1;
    throw new Error(`${WRITE_GATE} (${normalize(uri)})`);
  }
}

export const fakeFs = new FakeFs();

export class File {
  uri: string;

  constructor(...uris: (string | File | Directory)[]) {
    const [first, ...rest] = uris;
    const head = typeof first === 'string' ? first : first.uri;
    this.uri = joinUri(head, rest.map((item) => (typeof item === 'string' ? item : item.name)));
  }

  get name(): string {
    return this.uri.slice(this.uri.lastIndexOf('/') + 1);
  }

  get parentDirectory(): Directory {
    return new Directory(parentOf(this.uri));
  }

  get exists(): boolean {
    return fakeFs.hasFile(this.uri);
  }

  get size(): number {
    const entry = fakeFs.entries.get(this.uri);
    return entry?.kind === 'file' ? entry.bytes.length : 0;
  }

  create(): void {
    if (this.exists) {
      throw new Error(`file already exists or could not be created (${this.uri})`);
    }
    fakeFs.rejectCreate(this.uri);
  }

  delete(): void {
    if (!this.exists) {
      throw new Error(`uri '${this.uri}' does not exist`);
    }
    fakeFs.entries.delete(this.uri);
  }

  write(content: string): void {
    if (!this.exists) {
      // The real File.write() calls create() for a missing file.
      fakeFs.rejectCreate(this.uri);
    }
    fakeFs.entries.set(this.uri, {
      kind: 'file',
      bytes: new TextEncoder().encode(content),
    });
  }

  textSync(): string {
    const entry = fakeFs.entries.get(this.uri);
    if (entry?.kind !== 'file') {
      throw new Error(`file does not exist (${this.uri})`);
    }
    return new TextDecoder().decode(entry.bytes);
  }

  open(mode?: string): FakeHandle {
    if (!this.exists) {
      throw new Error(`file does not exist (${this.uri})`);
    }
    return new FakeHandle(this.uri, mode === 'w');
  }

  rename(newName: string): void {
    if (!this.exists) {
      throw new Error(`file does not exist (${this.uri})`);
    }
    const target = joinUri(parentOf(this.uri), [newName]);
    if (fakeFs.entries.has(target)) {
      // The native rename is Files.move without REPLACE_EXISTING: it throws.
      throw new Error(`the destination already exists (${target})`);
    }
    const entry = fakeFs.entries.get(this.uri);
    fakeFs.entries.delete(this.uri);
    if (entry) {
      fakeFs.entries.set(target, entry);
    }
    this.uri = target;
  }

  /** Models the real move(): it validates WRITE on the DESTINATION. */
  move(destination: File | Directory): void {
    const target = destination instanceof Directory ? joinUri(destination.uri, [this.name]) : destination.uri;
    if (!fakeFs.entries.has(target)) {
      fakeFs.rejectCreate(target);
    }
    const entry = fakeFs.entries.get(this.uri);
    fakeFs.entries.delete(this.uri);
    if (entry) {
      fakeFs.entries.set(target, entry);
    }
    this.uri = target;
  }
}

class FakeHandle {
  private position = 0;

  constructor(
    private readonly uri: string,
    private readonly truncate: boolean,
  ) {
    if (truncate) {
      fakeFs.seedFile(uri, new Uint8Array(0));
    }
  }

  set offset(value: number) {
    this.position = value;
  }

  get offset(): number {
    return this.position;
  }

  async readBytes(length: number): Promise<Uint8Array> {
    const bytes = new Uint8Array(fakeFs.readFile(this.uri));
    const slice = bytes.slice(this.position, this.position + length);
    this.position += slice.length;
    return slice;
  }

  async writeBytes(bytes: Uint8Array): Promise<void> {
    const current = new Uint8Array(fakeFs.readFile(this.uri));
    const next = new Uint8Array(current.length + bytes.length);
    next.set(current, 0);
    next.set(bytes, current.length);
    fakeFs.seedFile(this.uri, next);
  }

  close(): void {}
}

export class Directory {
  uri: string;

  constructor(...uris: (string | File | Directory)[]) {
    const [first, ...rest] = uris;
    const head = typeof first === 'string' ? first : first.uri;
    this.uri = joinUri(head, rest.map((item) => (typeof item === 'string' ? item : item.name)));
  }

  get name(): string {
    return this.uri.slice(this.uri.lastIndexOf('/') + 1);
  }

  get parentDirectory(): Directory {
    return new Directory(parentOf(this.uri));
  }

  get exists(): boolean {
    return fakeFs.hasDir(this.uri);
  }

  create(options?: { idempotent?: boolean }): void {
    if (this.exists) {
      if (options?.idempotent) {
        return;
      }
      throw new Error(`directory already exists or could not be created (${this.uri})`);
    }
    fakeFs.rejectCreate(this.uri);
  }

  createDirectory(name: string): Directory {
    if (!this.exists) {
      throw new Error(`parent directory does not exist (${this.uri})`);
    }
    const child = new Directory(joinUri(this.uri, [name]));
    if (fakeFs.entries.has(child.uri)) {
      // A real mkdir() returns false when the name is taken, and expo ignores
      // that result; the caller then finds no folder.
      throw new Error(`a path already sits at ${child.uri}`);
    }
    fakeFs.entries.set(child.uri, { kind: 'dir' });
    if (fakeFs.failDirectoryCreateOnce) {
      fakeFs.failDirectoryCreateOnce = false;
      throw new Error(`directory already exists (${child.uri})`);
    }
    return child;
  }

  createFile(name: string, _mimeType: string | null): File {
    if (!this.exists) {
      throw new Error(`parent directory does not exist (${this.uri})`);
    }
    const child = new File(joinUri(this.uri, [name]));
    if (fakeFs.entries.has(child.uri)) {
      throw new Error(`a path already sits at ${child.uri}`);
    }
    fakeFs.seedFile(child.uri, new Uint8Array(0));
    return child;
  }

  list(): (File | Directory)[] {
    const prefix = `${this.uri}/`;
    return [...fakeFs.entries.keys()]
      .filter((uri) => uri.startsWith(prefix) && !uri.slice(prefix.length).includes('/'))
      .map((uri) => (fakeFs.hasDir(uri) ? new Directory(uri) : new File(uri)));
  }
}

export const FileMode = {
  ReadOnly: 'r',
  WriteOnly: 'w',
  ReadWrite: 'rw',
  Truncate: 'w',
  Append: 'a',
} as const;

export const Paths = {
  get document(): Directory {
    return new Directory(FAKE_DOCUMENT);
  },
  get cache(): Directory {
    return new Directory(FAKE_CACHE);
  },
  availableDiskSpace: 64 * 1024 ** 3,
  totalDiskSpace: 128 * 1024 ** 3,
};

export const fakeExpoFileSystem = { File, Directory, FileMode, Paths };
