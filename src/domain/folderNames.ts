/**
 * 8.3.4 — two folders can honestly share one label.
 *
 * A device folder's identity is its MediaStore album id, while its label comes
 * from `mapAlbumTitleToDisplayName`, a contains-match alias table: every album
 * whose title contains «whatsapp» shows «واتساب», and WhatsApp really does keep
 * several albums («WhatsApp Video», «WhatsApp Images»…). Telegram does the same.
 * So the list can hold two different folders with the same name, and the screen
 * gives the user no way to tell them apart.
 *
 * This adds the distinguishing part of the original album title AT DISPLAY TIME
 * only: nothing is written back, because the sync rewrites `display_name` on
 * every scan and the folder's identity must never change with its label.
 *
 * PURE — no React/Expo imports.
 */

export type NamedFolder = {
  id: string;
  /** The label the screen would show today (a custom name wins over the sync's). */
  name: string;
  /** The album's own title, used only to tell two equal labels apart. */
  albumTitle?: string | null;
};

const SEPARATOR = ' · ';

/** Trim + collapse whitespace + casefold, for comparing labels only. */
function normalize(value: string): string {
  return value.replace(/\s+/g, ' ').trim().toLocaleLowerCase();
}

/** The album title as a short qualifier, or '' when it adds nothing. */
function qualifier(folder: NamedFolder): string {
  const title = (folder.albumTitle ?? '').replace(/\s+/g, ' ').trim();
  if (title === '') {
    return '';
  }
  // An album titled exactly like the shown label («واتساب» → «واتساب») tells the
  // user nothing, so it is not used as a qualifier.
  if (normalize(title) === normalize(folder.name)) {
    return '';
  }
  return title;
}

/**
 * Returns the same folders in the same order with unique labels.
 *
 * - a label that appears once is untouched;
 * - every repeated label gets ` · <album title>` when that title distinguishes
 *   it;
 * - whatever still collides (two albums with the same title, or no title at
 *   all) gets a stable ` (2)`, ` (3)` suffix by input order, so the same folder
 *   keeps the same label between renders.
 */
export function disambiguateFolderNames<T extends NamedFolder>(folders: readonly T[]): T[] {
  const groups = new Map<string, number[]>();
  folders.forEach((folder, index) => {
    const key = normalize(folder.name);
    const list = groups.get(key);
    if (list) {
      list.push(index);
    } else {
      groups.set(key, [index]);
    }
  });

  const out = folders.slice() as T[];
  for (const indexes of groups.values()) {
    if (indexes.length < 2) {
      continue;
    }
    // First pass: the album title, when it actually distinguishes.
    const labels = new Map<number, string>();
    for (const index of indexes) {
      const folder = folders[index];
      const extra = qualifier(folder);
      labels.set(index, extra === '' ? folder.name : `${folder.name}${SEPARATOR}${extra}`);
    }
    // Second pass: anything still identical gets an ordinal, in input order.
    const seen = new Map<string, number>();
    for (const index of indexes) {
      const label = labels.get(index) ?? folders[index].name;
      const key = normalize(label);
      const count = (seen.get(key) ?? 0) + 1;
      seen.set(key, count);
      out[index] = {
        ...folders[index],
        name: count === 1 ? label : `${label} (${count})`,
      } as T;
    }
  }
  return out;
}

/** A card/list row whose label is `title` (the folders grid's shape). */
export type TitledEntry = { id: string; title: string };

/**
 * The grid's flavour: same rule, applied to rows that carry their label as
 * `title`, with the album titles looked up by folder id.
 */
export function disambiguateTitles<T extends TitledEntry>(
  entries: readonly T[],
  albumTitles: ReadonlyMap<string, string>,
): T[] {
  const named = disambiguateFolderNames(
    entries.map((entry) => ({
      id: entry.id,
      name: entry.title,
      albumTitle: albumTitles.get(entry.id) ?? '',
    })),
  );
  return entries.map((entry, index) => ({ ...entry, title: named[index].name }));
}
