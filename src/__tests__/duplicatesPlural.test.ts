import { pluralizeCount } from '../domain/arabicPlural';
import { strings } from '../ui/strings.ar';

describe('L14 — duplicates copy goes through pluralizeCount', () => {
  it('the group header counts copies with the right noun form', () => {
    expect(pluralizeCount(2, strings.dupCopiesForms)).toBe('نسختان');
    expect(pluralizeCount(3, strings.dupCopiesForms)).toBe('3 نسخ');
    expect(pluralizeCount(11, strings.dupCopiesForms)).toBe('11 نسخة');
  });
  it('the delete dialog never prints «5 فيديو»', () => {
    const body = (n: number) =>
      strings.dupDeleteBody.replace('%1', pluralizeCount(n, strings.videosCountForms));
    expect(body(2)).toContain('فيديوهان');
    expect(body(5)).toContain('5 فيديوهات');
    expect(body(5)).not.toContain('5 فيديو ');
    expect(body(12)).toContain('12 فيديو ');
  });
});
