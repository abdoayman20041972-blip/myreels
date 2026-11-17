/**
 * v6.5.3 — Arabic counted-noun formatting (قواعد العدد والتمييز). PURE.
 *
 * Arabic grammar for a counted noun after a number:
 * - 1        → singular, no digit shown:  «فيديو واحد» / «صورة واحدة»
 * - 2        → dual, no digit shown:      «فيديوهان» / «صورتان»
 * - 3..10    → number + plural:           «3 فيديوهات» / «10 صور»
 * - 0, 11..99, 100+ → number + singular:  «11 فيديو» / «100 صورة»
 *
 * The noun FORMS live in strings.ar.ts (no hard-coded text in domain code);
 * this module only applies the rule.
 */
export type CountForms = {
  /** n = 1 — complete phrase, e.g. «فيديو واحد». */
  one: string;
  /** n = 2 — complete dual phrase, e.g. «فيديوهان». */
  two: string;
  /** n = 3..10 — plural noun (the number is prepended). */
  few: string;
  /** n = 0 and 11+ — singular noun (the number is prepended). */
  many: string;
};

/** Formats `n` with the correct Arabic counted-noun form. */
export function pluralizeCount(n: number, forms: CountForms): string {
  if (!Number.isFinite(n)) {
    return `${n}`;
  }
  const abs = Math.abs(Math.trunc(n));
  if (abs === 1) {
    return forms.one;
  }
  if (abs === 2) {
    return forms.two;
  }
  if (abs >= 3 && abs <= 10) {
    return `${n} ${forms.few}`;
  }
  return `${n} ${forms.many}`;
}
