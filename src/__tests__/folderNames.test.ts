/**
 * 8.3.4 — telling two folders with the same label apart.
 *
 * WhatsApp and Telegram each keep several MediaStore albums, and the alias
 * table maps every one of them to a single label («واتساب» / «تليجرام»), so the
 * folder lists can show two different folders under one name.
 */
import { disambiguateFolderNames, disambiguateTitles } from '../domain/folderNames';

describe('disambiguateFolderNames', () => {
  it('leaves unique labels untouched', () => {
    const out = disambiguateFolderNames([
      { id: 'a', name: 'الكاميرا', albumTitle: 'Camera' },
      { id: 'b', name: 'التحميلات', albumTitle: 'Download' },
    ]);
    expect(out.map((f) => f.name)).toEqual(['الكاميرا', 'التحميلات']);
  });

  it('adds the album title to two folders that share a label', () => {
    const out = disambiguateFolderNames([
      { id: '1', name: 'واتساب', albumTitle: 'WhatsApp Video' },
      { id: '2', name: 'واتساب', albumTitle: 'WhatsApp Images' },
    ]);
    expect(out.map((f) => f.name)).toEqual([
      'واتساب · WhatsApp Video',
      'واتساب · WhatsApp Images',
    ]);
    // Identity never changes with the label.
    expect(out.map((f) => f.id)).toEqual(['1', '2']);
  });

  it('does the same for Telegram', () => {
    const out = disambiguateFolderNames([
      { id: 't1', name: 'تليجرام', albumTitle: 'Telegram' },
      { id: 't2', name: 'تليجرام', albumTitle: 'Telegram Video' },
    ]);
    expect(out.map((f) => f.name)).toEqual(['تليجرام · Telegram', 'تليجرام · Telegram Video']);
  });

  it('falls back to an ordinal when the album titles are identical too', () => {
    const out = disambiguateFolderNames([
      { id: 'x1', name: 'واتساب', albumTitle: 'WhatsApp Video' },
      { id: 'x2', name: 'واتساب', albumTitle: 'WhatsApp Video' },
    ]);
    expect(out.map((f) => f.name)).toEqual([
      'واتساب · WhatsApp Video',
      'واتساب · WhatsApp Video (2)',
    ]);
  });

  it('falls back to an ordinal when a stale row has no album title', () => {
    const out = disambiguateFolderNames([
      { id: 's1', name: 'تليجرام', albumTitle: '' },
      { id: 's2', name: 'تليجرام', albumTitle: null },
    ]);
    expect(out.map((f) => f.name)).toEqual(['تليجرام', 'تليجرام (2)']);
  });

  it('ignores an album title that repeats the shown label', () => {
    const out = disambiguateFolderNames([
      { id: 'n1', name: 'واتساب', albumTitle: 'واتساب' },
      { id: 'n2', name: 'واتساب', albumTitle: 'WhatsApp Images' },
    ]);
    expect(out.map((f) => f.name)).toEqual(['واتساب', 'واتساب · WhatsApp Images']);
  });

  it('is stable between renders: the same input gives the same labels', () => {
    const input = [
      { id: 'b', name: 'واتساب', albumTitle: '' },
      { id: 'a', name: 'واتساب', albumTitle: '' },
    ];
    const first = disambiguateFolderNames(input).map((f) => `${f.id}:${f.name}`);
    const second = disambiguateFolderNames(input).map((f) => `${f.id}:${f.name}`);
    expect(first).toEqual(second);
    expect(first).toEqual(['b:واتساب', 'a:واتساب (2)']);
  });

  it('compares labels ignoring case and extra spaces', () => {
    const out = disambiguateFolderNames([
      { id: 'c1', name: 'Camera', albumTitle: 'Camera' },
      { id: 'c2', name: ' camera ', albumTitle: 'DCIM' },
    ]);
    expect(out.map((f) => f.name)).toEqual(['Camera', ' camera  · DCIM']);
  });

  it('handles a three-way collision without leaving two labels equal', () => {
    const out = disambiguateFolderNames([
      { id: '1', name: 'تليجرام', albumTitle: 'Telegram' },
      { id: '2', name: 'تليجرام', albumTitle: 'Telegram Video' },
      { id: '3', name: 'تليجرام', albumTitle: 'Telegram' },
    ]);
    const names = out.map((f) => f.name);
    expect(new Set(names).size).toBe(3);
    expect(names[0]).toBe('تليجرام · Telegram');
    expect(names[2]).toBe('تليجرام · Telegram (2)');
  });

  it('keeps the input order and does not mutate the input', () => {
    const input = [
      { id: '1', name: 'واتساب', albumTitle: 'WhatsApp Video' },
      { id: '2', name: 'واتساب', albumTitle: 'WhatsApp Images' },
    ];
    const out = disambiguateFolderNames(input);
    expect(out.map((f) => f.id)).toEqual(['1', '2']);
    expect(input.map((f) => f.name)).toEqual(['واتساب', 'واتساب']);
  });
});

describe('disambiguateTitles (the folders grid shape)', () => {
  const albumTitles = new Map([
    ['wa-v', 'WhatsApp Video'],
    ['wa-i', 'WhatsApp Images'],
    ['cam', 'Camera'],
  ]);

  it('rewrites only the duplicated titles and keeps every other field', () => {
    const rows = [
      { id: 'wa-v', title: 'واتساب', counts: { total: 3, unseen: 1 }, variant: 'folder' },
      { id: 'wa-i', title: 'واتساب', counts: { total: 7, unseen: 0 }, variant: 'folder' },
      { id: 'cam', title: 'الكاميرا', counts: { total: 2, unseen: 2 }, variant: 'folder' },
    ];
    const out = disambiguateTitles(rows, albumTitles);
    expect(out.map((r) => r.title)).toEqual([
      'واتساب · WhatsApp Video',
      'واتساب · WhatsApp Images',
      'الكاميرا',
    ]);
    expect(out.map((r) => r.counts.total)).toEqual([3, 7, 2]);
    expect(out.map((r) => r.id)).toEqual(['wa-v', 'wa-i', 'cam']);
  });

  it('leaves a row with no known album title alone when its label is unique', () => {
    const out = disambiguateTitles([{ id: 'x', title: 'مجهول' }], albumTitles);
    expect(out[0].title).toBe('مجهول');
  });
});
