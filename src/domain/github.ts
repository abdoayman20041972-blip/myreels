/**
 * Pure helpers for the GitHub source (v3.0): repo search, repo video file
 * listing (git tree + release assets) and raw download URLs. The app talks
 * to the public api.github.com unauthenticated (60 REST calls/hour, 10
 * searches/minute per IP) — the service layer maps the rate-limit responses
 * to a friendly outcome. No network access here, so it stays unit-testable.
 */

/** A repository worth showing in the search results. */
export type GhRepo = {
  owner: string;
  repo: string;
  description: string | null;
  stars: number;
  /** Branch the tree listing should walk. */
  defaultBranch: string;
};

/** A downloadable video file found inside a repository. */
export type GhVideoFile = {
  /** Basename for the saved file. */
  name: string;
  /** Full path inside the repo (tree) or the asset name (release). */
  path: string;
  sizeBytes: number;
  /** Direct download URL (raw.githubusercontent.com or release asset). */
  url: string;
  source: 'tree' | 'release';
};

export const GH_VIDEO_EXTENSIONS = ['mp4', 'm4v', 'mov', 'webm', 'mkv', '3gp'] as const;

/** Mirrors the extensions the download pipeline can actually save. */
export function isVideoFileName(name: string): boolean {
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) {
    return false;
  }
  return (GH_VIDEO_EXTENSIONS as readonly string[]).includes(name.slice(dot + 1).toLowerCase());
}

const NAME_RE = /^[A-Za-z0-9](?:[A-Za-z0-9_.-]*[A-Za-z0-9])?$/;

function validName(value: string, max: number): boolean {
  return value.length > 0 && value.length <= max && NAME_RE.test(value) && !value.includes('..');
}

function isGithubHost(host: string): boolean {
  return host === 'github.com' || host === 'www.github.com' || host === 'm.github.com' || host === 'raw.githubusercontent.com';
}

export type GhRepoRef = { owner: string; repo: string };

/**
 * Accepts everything a user would paste as "a repo":
 * - https://github.com/owner/repo[/tree/branch/…, /releases, /blob/…, …]
 * - https://raw.githubusercontent.com/owner/repo/branch/path
 * - bare "github.com/owner/repo"
 * - plain "owner/repo" (exactly two segments)
 */
export function parseGitHubRepoInput(input: string): GhRepoRef | null {
  const trimmed = input.trim();
  if (!trimmed) {
    return null;
  }
  let path = trimmed;
  let wasUrl = false;
  if (/^https?:\/\//i.test(trimmed)) {
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      return null;
    }
    if (!isGithubHost(url.hostname.toLowerCase())) {
      return null;
    }
    path = url.pathname;
    wasUrl = true;
  } else {
    // Bare-domain form without a protocol: "github.com/owner/repo".
    const m = /^([a-z0-9.-]+)\/(.+)$/i.exec(trimmed);
    if (m && isGithubHost(m[1].toLowerCase())) {
      path = m[2];
      wasUrl = true;
    }
  }
  const parts = path
    .split('/')
    .filter(Boolean)
    .map((p) => {
      try {
        return decodeURIComponent(p);
      } catch {
        return p;
      }
    });
  if (!wasUrl && parts.length !== 2) {
    return null; // plain text must be exactly "owner/repo"
  }
  const [owner, repo] = parts;
  if (!owner || !repo || !validName(owner, 39) || !validName(repo, 100)) {
    return null;
  }
  return { owner, repo };
}

/** api.github.com URL builders (kept here so tests can pin them down). */
export function githubSearchUrl(query: string): string {
  return `https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&sort=stars&order=desc&per_page=20`;
}

export function githubRepoUrl({ owner, repo }: GhRepoRef): string {
  return `https://api.github.com/repos/${owner}/${repo}`;
}

export function githubTreeUrl({ owner, repo }: GhRepoRef, branch: string): string {
  return `https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`;
}

export function githubReleasesUrl({ owner, repo }: GhRepoRef): string {
  return `https://api.github.com/repos/${owner}/${repo}/releases?per_page=5`;
}

/** raw download URL with every path segment safely encoded. */
export function rawUrlFor(ref: GhRepoRef, branch: string, path: string): string {
  const encoded = path
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `https://raw.githubusercontent.com/${ref.owner}/${ref.repo}/${encodeURIComponent(branch)}/${encoded}`;
}

/** Maps a /search/repositories payload to display rows (invalid ones dropped). */
export function reposFromSearchJson(json: unknown): GhRepo[] {
  if (typeof json !== 'object' || json === null || !Array.isArray((json as Record<string, unknown>).items)) {
    return [];
  }
  const out: GhRepo[] = [];
  for (const item of (json as { items: unknown[] }).items) {
    if (typeof item !== 'object' || item === null) {
      continue;
    }
    const obj = item as Record<string, unknown>;
    const fullName = typeof obj.full_name === 'string' ? obj.full_name : '';
    const [owner, repo] = fullName.split('/');
    if (!owner || !repo || !validName(owner, 39) || !validName(repo, 100)) {
      continue;
    }
    out.push({
      owner,
      repo,
      description: typeof obj.description === 'string' && obj.description.trim() ? obj.description.trim() : null,
      stars: Number.isFinite(Number(obj.stargazers_count)) ? Math.max(0, Number(obj.stargazers_count)) : 0,
      defaultBranch: typeof obj.default_branch === 'string' && obj.default_branch.trim() ? obj.default_branch.trim() : 'main',
    });
  }
  return out;
}

/** True when the tree payload was truncated by GitHub (huge repos). */
export function treeTruncatedFromJson(json: unknown): boolean {
  return typeof json === 'object' && json !== null && (json as Record<string, unknown>).truncated === true;
}

/** Maps a git-tree payload to the video files it contains. */
export function videoFilesFromTreeJson(json: unknown, ref: GhRepoRef, branch: string): GhVideoFile[] {
  if (typeof json !== 'object' || json === null || !Array.isArray((json as Record<string, unknown>).tree)) {
    return [];
  }
  const out: GhVideoFile[] = [];
  for (const entry of (json as { tree: unknown[] }).tree) {
    if (typeof entry !== 'object' || entry === null) {
      continue;
    }
    const obj = entry as Record<string, unknown>;
    if (obj.type !== 'blob' || typeof obj.path !== 'string') {
      continue;
    }
    const path = obj.path;
    const name = path.split('/').pop() ?? path;
    if (!isVideoFileName(name)) {
      continue;
    }
    out.push({
      name,
      path,
      sizeBytes: Number.isFinite(Number(obj.size)) ? Math.max(0, Number(obj.size)) : 0,
      url: rawUrlFor(ref, branch, path),
      source: 'tree',
    });
  }
  out.sort((a, b) => a.path.localeCompare(b.path));
  return out;
}

/** Maps a /releases payload to its video assets (newest release first). */
export function videoAssetsFromReleasesJson(json: unknown): GhVideoFile[] {
  if (!Array.isArray(json)) {
    return [];
  }
  const out: GhVideoFile[] = [];
  for (const release of json) {
    if (typeof release !== 'object' || release === null || !Array.isArray((release as Record<string, unknown>).assets)) {
      continue;
    }
    for (const asset of (release as { assets: unknown[] }).assets) {
      if (typeof asset !== 'object' || asset === null) {
        continue;
      }
      const obj = asset as Record<string, unknown>;
      const name = typeof obj.name === 'string' ? obj.name : '';
      const url = typeof obj.browser_download_url === 'string' ? obj.browser_download_url : '';
      if (!name || !/^https:\/\//i.test(url) || !isVideoFileName(name)) {
        continue;
      }
      out.push({
        name,
        path: name,
        sizeBytes: Number.isFinite(Number(obj.size)) ? Math.max(0, Number(obj.size)) : 0,
        url,
        source: 'release',
      });
    }
  }
  return out;
}
