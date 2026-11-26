export type FacadeNote = { id: string; title: string; body: string; updatedAt: number };

export function upsertNote(list: readonly FacadeNote[], note: FacadeNote): FacadeNote[] {
  const rest = list.filter((n) => n.id !== note.id);
  return [note, ...rest].sort((a, b) => b.updatedAt - a.updatedAt);
}

export function removeNote(list: readonly FacadeNote[], id: string): FacadeNote[] {
  return list.filter((n) => n.id !== id);
}

/** A blank note (no title, no body) is discarded instead of saved. */
export function isBlankNote(title: string, body: string): boolean {
  return title.trim() === '' && body.trim() === '';
}

export function parseNotes(raw: string | null): FacadeNote[] {
  if (!raw) {
    return [];
  }
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) {
      return [];
    }
    return data.flatMap((n) => {
      const o = n as Partial<FacadeNote>;
      return typeof o.id === 'string' &&
        typeof o.title === 'string' &&
        typeof o.body === 'string' &&
        typeof o.updatedAt === 'number'
        ? [{ id: o.id, title: o.title, body: o.body, updatedAt: o.updatedAt }]
        : [];
    });
  } catch {
    return [];
  }
}
