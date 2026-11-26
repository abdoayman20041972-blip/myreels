export type FacadeNote = {
  id: string;
  title: string;
  body: string;
  updatedAt: number;
  pinned?: boolean;
};

export function upsertNote(list: readonly FacadeNote[], note: FacadeNote): FacadeNote[] {
  const rest = list.filter((n) => n.id !== note.id);
  return sortNotes([note, ...rest]);
}

/** Pinned first, then newest first. */
export function sortNotes(list: readonly FacadeNote[]): FacadeNote[] {
  return [...list].sort((a, b) => {
    const p = Number(b.pinned === true) - Number(a.pinned === true);
    return p !== 0 ? p : b.updatedAt - a.updatedAt;
  });
}

export function togglePin(list: readonly FacadeNote[], id: string): FacadeNote[] {
  return sortNotes(list.map((n) => (n.id === id ? { ...n, pinned: n.pinned !== true } : n)));
}

/** Case-insensitive match on title or body; a blank query keeps everything. */
export function filterNotes(list: readonly FacadeNote[], query: string): FacadeNote[] {
  const q = query.trim().toLowerCase();
  if (q === '') {
    return [...list];
  }
  return list.filter((n) => `${n.title}\n${n.body}`.toLowerCase().includes(q));
}

/** Re-inserts a deleted note (undo), keeping its original timestamp. */
export function restoreNote(list: readonly FacadeNote[], note: FacadeNote): FacadeNote[] {
  return sortNotes([...list.filter((n) => n.id !== note.id), note]);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Date label under a card: time today, "أمس" yesterday, else day/month. */
export function noteDateLabel(ts: number, now: number): string {
  const d = new Date(ts);
  const n = new Date(now);
  const startOfToday = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
  if (ts >= startOfToday) {
    const h = String(d.getHours()).padStart(2, '0');
    const m = String(d.getMinutes()).padStart(2, '0');
    return `${h}:${m}`;
  }
  if (ts >= startOfToday - DAY_MS) {
    return 'أمس';
  }
  return `${d.getDate()}/${d.getMonth() + 1}`;
}

/** Generic starter notes for a fresh install, so the app does not look empty. */
export function seedNotes(now: number): FacadeNote[] {
  return sortNotes([
    {
      id: 'seed-1',
      title: 'قائمة المشتريات',
      body: 'خبز\nحليب\nبيض\nأرز\nفواكه',
      updatedAt: now - 2 * 60 * 60 * 1000,
      pinned: true,
    },
    {
      id: 'seed-2',
      title: 'مواعيد الأسبوع',
      body: 'الأحد: اجتماع العمل\nالأربعاء: موعد الطبيب\nالجمعة: زيارة العائلة',
      updatedAt: now - DAY_MS,
    },
    {
      id: 'seed-3',
      title: 'أفكار',
      body: 'ترتيب المكتبة وتنظيم الصور القديمة',
      updatedAt: now - 4 * DAY_MS,
    },
  ]);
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
        ? [
            {
              id: o.id,
              title: o.title,
              body: o.body,
              updatedAt: o.updatedAt,
              ...(o.pinned === true ? { pinned: true } : {}),
            },
          ]
        : [];
    });
  } catch {
    return [];
  }
}
