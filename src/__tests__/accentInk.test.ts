import { accentInk } from '@/ui/theme';

describe('accentInk', () => {
  it.each(['#CDF56A', '#FFB88A', '#7FDCEE', '#FFFFFF'])('%s text is plain black', (c) => {
    expect(accentInk(c)).toBe('#000000');
  });
});
