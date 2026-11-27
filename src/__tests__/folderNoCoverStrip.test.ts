import * as fs from 'fs';
import * as path from 'path';

// The folder screen must not repeat its videos in a thumbnail strip above
// the filter chips (the grid below already shows them).
it('the folder screen has no cover strip', () => {
  const src = fs.readFileSync(path.join(__dirname, '../app/folder/[id].tsx'), 'utf8');
  expect(src).not.toMatch(/FolderCover/);
  expect(src).toMatch(/<VideoGrid/);
});
