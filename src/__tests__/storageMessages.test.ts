import { megabytes, missingSpaceMessage } from '../domain/storageMessages';

/**
 * 8.3.1 — «المساحة المتاحة الآن 0 ميجابايت» was a lie on a phone with 47 GB
 * free. An unmeasurable destination (NaN) now reads as «could not measure»,
 * and only a real number is ever printed as megabytes.
 */

const MB = 1024 * 1024;

describe('megabytes', () => {
  it('rounds one decimal below 100', () => {
    expect(megabytes(1.234 * MB)).toBe('1.2');
  });
  it('rounds to whole numbers at 100 and above', () => {
    expect(megabytes(4795 * MB)).toBe('4795');
  });
  it('is a dash for NaN, infinity and negatives', () => {
    expect(megabytes(Number.NaN)).toBe('—');
    expect(megabytes(Number.POSITIVE_INFINITY)).toBe('—');
    expect(megabytes(-1)).toBe('—');
  });
});

describe('missingSpaceMessage', () => {
  it('never claims zero available when the volume could not be measured', () => {
    const text = missingSpaceMessage(4795 * MB, Number.NaN);
    expect(text).not.toContain('المساحة المتاحة الآن');
    expect(text).toContain('تعذّر قياس المساحة');
    expect(text).toContain('4795');
    expect(text).toContain('لم يبدأ النقل');
  });

  it('says how much is really missing when the volume was measured', () => {
    const text = missingSpaceMessage(4795 * MB, 1000 * MB);
    expect(text).toContain('تحتاج 3795 ميجابايت');
    expect(text).toContain('المساحة المتاحة الآن 1000 ميجابايت');
  });

  it('treats a negative reading as zero instead of inventing space', () => {
    const text = missingSpaceMessage(500 * MB, -5);
    expect(text).toContain('تحتاج 500 ميجابايت');
    expect(text).toContain('المساحة المتاحة الآن 0 ميجابايت');
  });
});
