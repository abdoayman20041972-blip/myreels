import { File, Paths } from 'expo-file-system';
import { parseNotes, type FacadeNote } from '../domain/facadeNotes';

/** The notepad facade's own file: never mixed with the real notes. */
function notesFile(): File {
  return new File(Paths.document, 'facade-notes.json');
}

export async function loadFacadeNotes(): Promise<FacadeNote[]> {
  try {
    const f = notesFile();
    return f.exists ? parseNotes(await f.text()) : [];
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
