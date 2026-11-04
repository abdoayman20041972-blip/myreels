import {
  githubRepoUrl,
  githubSearchUrl,
  githubTreeUrl,
  githubReleasesUrl,
  isVideoFileName,
  parseGitHubRepoInput,
  rawUrlFor,
  reposFromSearchJson,
  treeTruncatedFromJson,
  videoAssetsFromReleasesJson,
  videoFilesFromTreeJson,
} from '../domain/github';

describe('parseGitHubRepoInput', () => {
  it('accepts the usual github.com URL shapes', () => {
    expect(parseGitHubRepoInput('https://github.com/owner/repo')).toEqual({ owner: 'owner', repo: 'repo' });
    expect(parseGitHubRepoInput('https://github.com/owner/repo/tree/main/videos')).toEqual({
      owner: 'owner',
      repo: 'repo',
    });
    expect(parseGitHubRepoInput('https://github.com/owner/repo/releases')).toEqual({ owner: 'owner', repo: 'repo' });
    expect(parseGitHubRepoInput('github.com/Owner/Repo_x-1')).toEqual({ owner: 'Owner', repo: 'Repo_x-1' });
    expect(parseGitHubRepoInput('https://github.com/owner/repo/blob/main/folder/file.mp4')).toEqual({
      owner: 'owner',
      repo: 'repo',
    });
  });

  it('accepts raw.githubusercontent.com URLs and plain owner/repo text', () => {
    expect(parseGitHubRepoInput('https://raw.githubusercontent.com/owner/repo/main/folder/clip.mp4')).toEqual({
      owner: 'owner',
      repo: 'repo',
    });
    expect(parseGitHubRepoInput('owner/repo')).toEqual({ owner: 'owner', repo: 'repo' });
    expect(parseGitHubRepoInput('  Owner/Repo  ')).toEqual({ owner: 'Owner', repo: 'Repo' });
  });

  it('rejects anything that is not a repo reference', () => {
    expect(parseGitHubRepoInput('')).toBeNull();
    expect(parseGitHubRepoInput('just one word')).toBeNull();
    expect(parseGitHubRepoInput('https://youtube.com/watch?v=x')).toBeNull();
    expect(parseGitHubRepoInput('https://github.com/onlyowner')).toBeNull();
    expect(parseGitHubRepoInput('https://github.com/bad name/repo')).toBeNull();
    expect(parseGitHubRepoInput('a/b/c d')).toBeNull();
    expect(parseGitHubRepoInput('owner/../repo')).toBeNull();
  });
});

describe('URL builders', () => {
  it('encodes the search query', () => {
    expect(githubSearchUrl('sample videos mp4')).toBe(
      'https://api.github.com/search/repositories?q=sample%20videos%20mp4&sort=stars&order=desc&per_page=20',
    );
  });

  it('builds repo, tree and releases URLs', () => {
    const ref = { owner: 'own', repo: 'r' };
    expect(githubRepoUrl(ref)).toBe('https://api.github.com/repos/own/r');
    expect(githubTreeUrl(ref, 'main')).toBe('https://api.github.com/repos/own/r/git/trees/main?recursive=1');
    expect(githubReleasesUrl(ref)).toBe('https://api.github.com/repos/own/r/releases?per_page=5');
  });

  it('encodes every raw-URL path segment', () => {
    expect(rawUrlFor({ owner: 'o', repo: 'r' }, 'main', 'فيلم 1/clip name.mp4')).toBe(
      'https://raw.githubusercontent.com/o/r/main/%D9%81%D9%8A%D9%84%D9%85%201/clip%20name.mp4',
    );
  });
});

describe('isVideoFileName', () => {
  it('accepts the extensions the download pipeline can save', () => {
    ['a.mp4', 'b.WebM', 'c.mkv', 'd.mov', 'e.m4v', 'f.3gp'].forEach((n) => expect(isVideoFileName(n)).toBe(true));
  });

  it('rejects everything else', () => {
    ['a.mp3', 'b.mp4x', '.mp4', 'noext', 'a.m3u8', 'b.jpg', 'a.b.mkv.exe'].forEach((n) =>
      expect(isVideoFileName(n)).toBe(false),
    );
  });
});

describe('reposFromSearchJson', () => {
  it('maps valid items and drops broken ones', () => {
    const repos = reposFromSearchJson({
      items: [
        { full_name: 'user/sample-videos', description: 'Sample videos', stargazers_count: 42, default_branch: 'master' },
        { full_name: 'broken' },
        { full_name: 'x/y/z', stargazers_count: 1, default_branch: 'main' },
        'not an object',
      ],
    });
    expect(repos).toEqual([
      { owner: 'user', repo: 'sample-videos', description: 'Sample videos', stars: 42, defaultBranch: 'master' },
      { owner: 'x', repo: 'y', description: null, stars: 1, defaultBranch: 'main' },
    ]);
  });

  it('falls back to the main branch and hides empty payloads', () => {
    expect(reposFromSearchJson({ items: [{ full_name: 'a/b', default_branch: '' }] })[0].defaultBranch).toBe('main');
    expect(reposFromSearchJson(null)).toEqual([]);
    expect(reposFromSearchJson({})).toEqual([]);
    expect(reposFromSearchJson({ items: 'nope' })).toEqual([]);
  });
});

describe('videoFilesFromTreeJson', () => {
  const ref = { owner: 'o', repo: 'r' };

  it('keeps only video blobs, sorted by path, with raw URLs', () => {
    const files = videoFilesFromTreeJson(
      {
        tree: [
          { type: 'tree', path: 'videos' },
          { type: 'blob', path: 'readme.md', size: 10 },
          { type: 'blob', path: 'videos/b.mp4', size: 2048 },
          { type: 'blob', path: 'videos/a.mkv', size: 4096 },
          { type: 'blob', path: 'assets/logo.png', size: 5 },
          { type: 'blob', path: 'no-size.mp4' },
        ],
      },
      ref,
      'main',
    );
    expect(files.map((f) => f.path)).toEqual(['no-size.mp4', 'videos/a.mkv', 'videos/b.mp4']);
    expect(files[1]).toEqual({
      name: 'a.mkv',
      path: 'videos/a.mkv',
      sizeBytes: 4096,
      url: 'https://raw.githubusercontent.com/o/r/main/videos/a.mkv',
      source: 'tree',
    });
    expect(files[2].sizeBytes).toBe(2048);
    expect(files[0].sizeBytes).toBe(0); // size missing from the payload
  });

  it('reports truncation and survives broken payloads', () => {
    expect(treeTruncatedFromJson({ truncated: true })).toBe(true);
    expect(treeTruncatedFromJson({ tree: [] })).toBe(false);
    expect(videoFilesFromTreeJson(null, ref, 'main')).toEqual([]);
    expect(videoFilesFromTreeJson({ tree: 'x' }, ref, 'main')).toEqual([]);
  });
});

describe('videoAssetsFromReleasesJson', () => {
  it('maps video assets with their download URLs', () => {
    const files = videoAssetsFromReleasesJson([
      {
        assets: [
          { name: 'movie-1080p.mp4', size: 123456, browser_download_url: 'https://github.com/o/r/releases/download/v1/movie-1080p.mp4' },
          { name: 'checksums.txt', size: 10, browser_download_url: 'https://github.com/o/r/releases/download/v1/checksums.txt' },
          { name: 'broken.mp4', size: 1 },
        ],
      },
      'not a release',
      { assets: 'nope' },
    ]);
    expect(files).toEqual([
      {
        name: 'movie-1080p.mp4',
        path: 'movie-1080p.mp4',
        sizeBytes: 123456,
        url: 'https://github.com/o/r/releases/download/v1/movie-1080p.mp4',
        source: 'release',
      },
    ]);
  });

  it('returns nothing for a non-array payload', () => {
    expect(videoAssetsFromReleasesJson(null)).toEqual([]);
    expect(videoAssetsFromReleasesJson({})).toEqual([]);
  });
});
