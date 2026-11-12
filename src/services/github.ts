import { fetchTextWithTimeout } from './net';
import {
  githubReleasesUrl,
  githubRepoUrl,
  githubSearchUrl,
  githubTreeUrl,
  parseGitHubRepoInput,
  reposFromSearchJson,
  treeTruncatedFromJson,
  videoAssetsFromReleasesJson,
  videoFilesFromTreeJson,
  type GhRepo,
  type GhRepoRef,
  type GhVideoFile,
} from '../domain/github';

/**
 * GitHub service (v3.0): repo search + video file listing via the public
 * unauthenticated api.github.com. Rate limits are part of the contract
 * (60 REST calls/hour, 10 searches/minute per IP), so every outcome carries
 * an explicit 'rate-limited' status the UI can phrase in Arabic.
 */

type GhSearchOutcome =
  | { status: 'ok'; repos: GhRepo[] }
  | { status: 'rate-limited' }
  | { status: 'failed'; error: Error };

type GhFilesOutcome =
  | { status: 'ok'; files: GhVideoFile[]; truncated: boolean }
  | { status: 'rate-limited' }
  | { status: 'not-found' }
  | { status: 'failed'; error: Error };

const GH_ACCEPT = 'application/vnd.github+json';
const GH_TIMEOUT_MS = 15_000;

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

async function ghFetchJson(
  url: string,
): Promise<{ status: number; json: unknown; rateLimited: boolean }> {
  // v5.7 — fetchTextWithTimeout: the abort timer stays armed through the
  // body read (a stalled body used to hang past the 15s header timeout).
  const res = await fetchTextWithTimeout(url, GH_TIMEOUT_MS, undefined, {
    headers: { Accept: GH_ACCEPT },
  });
  const text = res.text;
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* non-JSON body (proxy page, empty body) — callers treat it as no data */
  }
  const remaining = res.headers.get('x-ratelimit-remaining');
  const rateLimited = (res.status === 403 || res.status === 429) && remaining === '0';
  return { status: res.status, json, rateLimited };
}

/**
 * Searches repositories by keyword. A pasted repo reference (URL or
 * "owner/repo") short-circuits straight to that single repo — no search
 * quota spent.
 */
export async function searchGithubRepos(query: string): Promise<GhSearchOutcome> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { status: 'ok', repos: [] };
  }
  const direct = parseGitHubRepoInput(trimmed);
  if (direct) {
    // The browse step fetches the real metadata anyway; stars/description
    // are unknown at this point.
    return {
      status: 'ok',
      repos: [{ ...direct, description: null, stars: 0, defaultBranch: 'main' }],
    };
  }
  try {
    const { status, json, rateLimited } = await ghFetchJson(githubSearchUrl(trimmed));
    if (rateLimited) {
      return { status: 'rate-limited' };
    }
    if (status !== 200) {
      return { status: 'failed', error: new Error(`GitHub search: HTTP ${status}`) };
    }
    return { status: 'ok', repos: reposFromSearchJson(json) };
  } catch (error) {
    return { status: 'failed', error: toError(error) };
  }
}

/**
 * Lists every downloadable video file in a repository: files in the git
 * tree plus release assets. Repo info is fetched first (default branch),
 * the tree and releases follow. Release failures are best-effort — tree
 * files are still returned.
 */
export async function listRepoVideoFiles(ref: GhRepoRef): Promise<GhFilesOutcome> {
  try {
    const repo = await ghFetchJson(githubRepoUrl(ref));
    if (repo.rateLimited) {
      return { status: 'rate-limited' };
    }
    if (repo.status === 404) {
      return { status: 'not-found' };
    }
    if (repo.status !== 200) {
      return { status: 'failed', error: new Error(`GitHub repo info: HTTP ${repo.status}`) };
    }
    const branch =
      typeof repo.json === 'object' &&
      repo.json !== null &&
      typeof (repo.json as Record<string, unknown>).default_branch === 'string' &&
      (repo.json as Record<string, unknown>).default_branch
        ? ((repo.json as Record<string, unknown>).default_branch as string)
        : 'main';

    const tree = await ghFetchJson(githubTreeUrl(ref, branch));
    if (tree.rateLimited) {
      return { status: 'rate-limited' };
    }
    const truncated = tree.status === 200 && treeTruncatedFromJson(tree.json);
    const treeFiles = tree.status === 200 ? videoFilesFromTreeJson(tree.json, ref, branch) : [];

    let releaseFiles: GhVideoFile[] = [];
    if (tree.status === 200) {
      // Best effort: a failing releases call must not hide the tree files.
      try {
        const releases = await ghFetchJson(githubReleasesUrl(ref));
        if (releases.status === 200) {
          releaseFiles = videoAssetsFromReleasesJson(releases.json);
        }
      } catch {
        /* ignore */
      }
    }

    return { status: 'ok', files: [...treeFiles, ...releaseFiles], truncated };
  } catch (error) {
    return { status: 'failed', error: toError(error) };
  }
}
