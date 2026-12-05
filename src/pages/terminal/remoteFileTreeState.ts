import {
  normalizeRemotePath,
  remoteDirname,
  type RemoteFileInfo,
} from "./fileManagerApi";

/**
 * Normalize a directory or entry path used as a key in the explorer tree.
 * Keeps "/" and Windows drive roots ("C:/") ending with "/", while stripping
 * trailing slashes from other paths so keys match `remoteDirname()`.
 */
export const normalizeTreePath = (value: string): string => {
  const normalized = normalizeRemotePath(value.trim());
  if (!normalized) {
    return "";
  }
  if (normalized === "/") {
    return "/";
  }
  if (/^[A-Za-z]:\/?$/.test(normalized)) {
    return `${normalized.slice(0, 2)}/`;
  }
  return normalized.replace(/\/+$/, "") || "/";
};

/**
 * Check whether `candidate` is the same path as `target` or a descendant inside it.
 */
export const isSameOrDescendantTreePath = (candidate: string, target: string): boolean => {
  const normalizedCandidate = normalizeTreePath(candidate);
  const normalizedTarget = normalizeTreePath(target);
  if (!normalizedCandidate || !normalizedTarget) {
    return false;
  }
  if (normalizedCandidate === normalizedTarget) {
    return true;
  }
  if (normalizedTarget === "/") {
    return normalizedCandidate.startsWith("/");
  }
  const prefix = normalizedTarget.endsWith("/")
    ? normalizedTarget
    : `${normalizedTarget}/`;
  return normalizedCandidate.startsWith(prefix);
};

/**
 * Deduplicate deletion targets and drop nested descendants when an ancestor
 * directory is also selected, avoiding redundant delete requests.
 */
export const dedupeDeleteTargets = <T extends { path: string }>(files: T[]): T[] => {
  const sorted = [...files].sort(
    (left, right) => normalizeTreePath(left.path).length - normalizeTreePath(right.path).length,
  );
  const kept: T[] = [];
  for (const file of sorted) {
    const normalized = normalizeTreePath(file.path);
    if (!normalized) {
      continue;
    }
    if (kept.some((existing) => isSameOrDescendantTreePath(normalized, existing.path))) {
      continue;
    }
    kept.push(file);
  }
  return kept;
};

/**
 * Return unique parent directories to refresh after deletion, skipping any
 * parent that was itself deleted (or lies inside a deleted subtree).
 */
export const getDeleteRefreshParents = (
  targets: Array<{ path: string }>,
  removedPaths: string[],
): string[] => {
  const parents = new Set<string>();
  for (const target of targets) {
    const parent = normalizeTreePath(remoteDirname(target.path));
    if (!parent) {
      continue;
    }
    if (removedPaths.some((removed) => isSameOrDescendantTreePath(parent, removed))) {
      continue;
    }
    parents.add(parent);
  }
  return Array.from(parents);
};

/**
 * Remove deleted items and any cached descendant directory listings from `children`.
 */
export const pruneChildrenAfterDelete = (
  children: Record<string, RemoteFileInfo[]>,
  removedPaths: string[],
): Record<string, RemoteFileInfo[]> => {
  if (removedPaths.length === 0) {
    return children;
  }
  const isRemoved = (path: string) =>
    removedPaths.some((target) => isSameOrDescendantTreePath(path, target));

  const next: Record<string, RemoteFileInfo[]> = {};
  for (const [dirPath, entries] of Object.entries(children)) {
    if (isRemoved(dirPath)) {
      continue;
    }
    next[dirPath] = entries.filter((entry) => !isRemoved(entry.path));
  }
  return next;
};

/**
 * Remove deleted paths and their descendants from a tracked path set.
 */
export const prunePathsAfterDelete = (
  paths: Iterable<string>,
  removedPaths: string[],
): Set<string> => {
  const next = new Set<string>();
  for (const path of paths) {
    if (!removedPaths.some((target) => isSameOrDescendantTreePath(path, target))) {
      next.add(path);
    }
  }
  return next;
};
