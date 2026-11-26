import * as fs from 'fs';
import * as path from 'path';

// The groups card and the about card on the settings tab must not touch.
it('the settings groups grid keeps a bottom margin above the about card', () => {
  const src = fs.readFileSync(path.join(__dirname, '../app/(tabs)/settings.tsx'), 'utf8');
  const grid = src.slice(src.indexOf('  grid: {'), src.indexOf('  tile: {'));
  expect(grid).toMatch(/marginBottom:\s*spacing\.lg/);
});
