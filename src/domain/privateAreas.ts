/** The app-private video areas and their directory names under Paths.document. */
export type PrivateArea = 'downloads' | 'vault' | 'private' | 'trash';

export const PRIVATE_AREAS: readonly PrivateArea[] = ['downloads', 'vault', 'private', 'trash'];

export function privateAreaDirName(area: PrivateArea): string {
  if (area === 'vault') {
    return 'myreels-vault';
  }
  if (area === 'private') {
    return 'myreels-private';
  }
  if (area === 'trash') {
    return 'myreels-trash';
  }
  return 'myreels-downloads';
}
