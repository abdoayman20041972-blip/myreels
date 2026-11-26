import { File, Paths } from 'expo-file-system';
import { parseNotes, seedNotes, type FacadeNote } from '../domain/facadeNotes';

/** The notepad facade's own file: never mixed with the real notes. */
function notesFile(): File {
  return new File(Paths.document, 'facade-notes.json');
}

export async function loadFacadeNotes(): Promise<FacadeNote[]> {
  try {
    const f = notesFile();
    if (f.exists) {
      return parseNotes(await f.text());
    }
    // First run: a few generic notes so the app does not look empty.
    const seeded = seedNotes(Date.now());
    saveFacadeNotes(seeded);
    return seeded;
  } catch {
    return [];
  }
}

export function saveFacadeNotes(list: readonly FacadeNote[]): void {
  try {
    notesFile().write(JSON.stringify(list));
  } catch {
    // best effort
  }
}
