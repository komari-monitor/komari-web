import type { RemoteFileInfo } from "../fileManagerApi";
import type {
  ExplorerPermissionBits,
  ExplorerSortConfig,
  ExplorerSortField,
  ExplorerTabState,
} from "./explorerTypes";

/** Normalize remote POSIX/Windows path slashes without pulling browser-only dependencies. */
export const normalizePath = (value: string): string => {
  const cleaned = value.trim().replace(/\\/g, "/").replace(/\/{2,}/g, "/");
  if (!cleaned) return "/";
  if (/^[A-Za-z]:$/.test(cleaned)) return `${cleaned}/`;
  return cleaned;
};

export const pathBasename = (value: string): string => {
  const normalized = normalizePath(value);
  if (normalized === "/") return "/";
  const trimmed = normalized.replace(/\/$/, "");
  if (/^[A-Za-z]:$/.test(trimmed)) return `${trimmed}/`;
  const idx = trimmed.lastIndexOf("/");
  return idx >= 0 ? trimmed.slice(idx + 1) || "/" : trimmed;
};

export const pathDirname = (value: string): string => {
  const normalized = normalizePath(value).replace(/\/$/, "");
  if (normalized === "" || normalized === "/") return "/";
  if (/^[A-Za-z]:$/.test(normalized)) return `${normalized}/`;
  const idx = normalized.lastIndexOf("/");
  if (idx < 0) return "/";
  if (idx === 0) return "/";
  const parent = normalized.slice(0, idx);
  return /^[A-Za-z]:$/.test(parent) ? `${parent}/` : parent;
};

export const joinPath = (dir: string, name: string): string => {
  const base = normalizePath(dir);
  const sep = base.endsWith("/") ? "" : "/";
  return normalizePath(`${base}${sep}${name}`);
};

export const getTabDisplayLabel = (path: string): string => {
  const normalized = normalizePath(path);
  if (normalized === "/") return "/";
  if (/^[A-Za-z]:\/$/.test(normalized)) return normalized;
  return pathBasename(normalized);
};

export const isWithinDirectory = (candidate: string, directory: string): boolean => {
  const src = normalizePath(candidate).replace(/\/$/, "");
  const target = normalizePath(directory).replace(/\/$/, "");
  if (src.toLowerCase() === target.toLowerCase()) return false;
  return src.toLowerCase().startsWith(`${target}/`.toLowerCase());
};

export const isInvalidMoveTarget = (source: string, destination: string): boolean => {
  const src = normalizePath(source).replace(/\/$/, "");
  const dst = normalizePath(destination).replace(/\/$/, "");
  return src.toLowerCase() === dst.toLowerCase() || isWithinDirectory(dst, src);
};

/** Returns true if at least one source path would actually move into destDir. */
export const canMovePathsToDir = (sourcePaths: string[], destDir: string): boolean => {
  if (sourcePaths.length === 0) return false;
  const targetDir = normalizePath(destDir).replace(/\/$/, "") || "/";
  return sourcePaths.some((source) => {
    if (isInvalidMoveTarget(source, targetDir)) return false;
    const parent = pathDirname(source).replace(/\/$/, "") || "/";
    return parent.toLowerCase() !== targetDir.toLowerCase();
  });
};

export const REMOTE_DRAG_PREFIX = "komari-remote-paths:";

export const encodeDragPaths = (paths: string[]): string =>
  `${REMOTE_DRAG_PREFIX}${JSON.stringify(paths)}`;

export const decodeDragPaths = (raw: string): string[] | null => {
  if (!raw || !raw.startsWith(REMOTE_DRAG_PREFIX)) return null;
  try {
    const parsed = JSON.parse(raw.slice(REMOTE_DRAG_PREFIX.length));
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : null;
  } catch {
    return null;
  }
};

export const getFileExtension = (name: string): string => {
  const lower = name.toLowerCase();
  const dot = lower.lastIndexOf(".");
  if (dot <= 0 || dot === lower.length - 1) return "";
  return lower.slice(dot + 1);
};

export const getExplorerTypeKey = (file: Pick<RemoteFileInfo, "name" | "is_dir" | "is_symlink">): string => {
  if (file.is_symlink) return "symlink";
  if (file.is_dir) return "folder";
  const ext = getFileExtension(file.name);
  return ext ? `ext:${ext}` : "file";
};

export const sortExplorerFiles = <T extends RemoteFileInfo>(
  files: T[],
  config: ExplorerSortConfig,
): T[] => {
  const factor = config.direction === "asc" ? 1 : -1;
  return [...(Array.isArray(files) ? files : [])].sort((left, right) => {
    if (config.foldersFirst && left.is_dir !== right.is_dir) {
      return left.is_dir ? -1 : 1;
    }

    let diff = 0;
    switch (config.field) {
      case "size":
        if (left.is_dir && right.is_dir) diff = 0;
        else if (left.is_dir !== right.is_dir) diff = left.is_dir ? -1 : 1;
        else diff = (left.size || 0) - (right.size || 0);
        break;
      case "modified": {
        const lt = left.modified_at ? Date.parse(left.modified_at) : 0;
        const rt = right.modified_at ? Date.parse(right.modified_at) : 0;
        diff = (Number.isFinite(lt) ? lt : 0) - (Number.isFinite(rt) ? rt : 0);
        break;
      }
      case "type":
        diff = getExplorerTypeKey(left).localeCompare(getExplorerTypeKey(right), undefined, {
          sensitivity: "base",
        });
        break;
      case "permissions":
        diff = (left.mode_octal || "").localeCompare(right.mode_octal || "", undefined, {
          sensitivity: "base",
        });
        break;
      case "owner": {
        const lo = `${left.owner || left.uid}:${left.group || left.gid}`;
        const ro = `${right.owner || right.uid}:${right.group || right.gid}`;
        diff = lo.localeCompare(ro, undefined, { sensitivity: "base" });
        break;
      }
      case "name":
      default:
        diff = 0;
        break;
    }

    if (diff !== 0) return diff * factor;
    return left.name.localeCompare(right.name, undefined, {
      sensitivity: "base",
      numeric: true,
    }) * factor;
  });
};

export const nextSortConfig = (
  prev: ExplorerSortConfig,
  field: ExplorerSortField,
): ExplorerSortConfig => {
  if (prev.field === field) {
    return { ...prev, direction: prev.direction === "asc" ? "desc" : "asc" };
  }
  return {
    ...prev,
    field,
    direction: field === "modified" || field === "size" ? "desc" : "asc",
  };
};

/** Parse octal mode string like "0755", "755", "4755" into structured rwx bits. */
export const parseOctalMode = (raw: string): ExplorerPermissionBits | null => {
  const cleaned = raw.trim().replace(/^0o/i, "");
  if (!/^[0-7]{3,4}$/.test(cleaned)) return null;
  const padded = cleaned.padStart(4, "0");
  const special = Number.parseInt(padded[0], 8);
  const o = Number.parseInt(padded[1], 8);
  const g = Number.parseInt(padded[2], 8);
  const t = Number.parseInt(padded[3], 8);
  return {
    special,
    owner: { read: Boolean(o & 4), write: Boolean(o & 2), execute: Boolean(o & 1) },
    group: { read: Boolean(g & 4), write: Boolean(g & 2), execute: Boolean(g & 1) },
    other: { read: Boolean(t & 4), write: Boolean(t & 2), execute: Boolean(t & 1) },
  };
};

const triadValue = (t: { read: boolean; write: boolean; execute: boolean }) =>
  (t.read ? 4 : 0) + (t.write ? 2 : 0) + (t.execute ? 1 : 0);

export const formatOctalMode = (bits: ExplorerPermissionBits): string => {
  const s = Math.max(0, Math.min(7, bits.special | 0));
  return `${s}${triadValue(bits.owner)}${triadValue(bits.group)}${triadValue(bits.other)}`;
};

export const formatRwxString = (bits: ExplorerPermissionBits): string => {
  const oExec = bits.special & 4 ? (bits.owner.execute ? "s" : "S") : bits.owner.execute ? "x" : "-";
  const gExec = bits.special & 2 ? (bits.group.execute ? "s" : "S") : bits.group.execute ? "x" : "-";
  const tExec = bits.special & 1 ? (bits.other.execute ? "t" : "T") : bits.other.execute ? "x" : "-";
  return [
    bits.owner.read ? "r" : "-",
    bits.owner.write ? "w" : "-",
    oExec,
    bits.group.read ? "r" : "-",
    bits.group.write ? "w" : "-",
    gExec,
    bits.other.read ? "r" : "-",
    bits.other.write ? "w" : "-",
    tExec,
  ].join("");
};

export const formatExplorerDate = (value: string): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

export const formatExactBytes = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes < 0) return "-";
  return `${bytes.toLocaleString()} B`;
};

export const sumSelectedFileBytes = (files: Array<Pick<RemoteFileInfo, "is_dir" | "size">>): number =>
  files.reduce((acc, file) => (file.is_dir || !Number.isFinite(file.size) || file.size < 0 ? acc : acc + file.size), 0);

export const createExplorerTab = (id: string, initialPath = "/"): ExplorerTabState => {
  const normalized = normalizePath(initialPath);
  return {
    id,
    path: normalized,
    history: [normalized],
    historyIndex: 0,
    filterQuery: "",
    searchContent: false,
    searchResult: null,
    selectedPaths: [],
    anchorPath: null,
    scrollTop: 0,
  };
};

export const pushTabHistory = (
  tab: ExplorerTabState,
  targetPath: string,
  maxEntries = 50,
): ExplorerTabState => {
  const normalized = normalizePath(targetPath);
  if (tab.history[tab.historyIndex] === normalized) {
    return { ...tab, path: normalized, searchResult: null };
  }
  const nextHistory = [...tab.history.slice(0, tab.historyIndex + 1), normalized].slice(-maxEntries);
  return {
    ...tab,
    path: normalized,
    history: nextHistory,
    historyIndex: nextHistory.length - 1,
    searchResult: null,
    selectedPaths: [],
    anchorPath: null,
    scrollTop: 0,
  };
};

export const stepTabHistory = (
  tab: ExplorerTabState,
  delta: -1 | 1,
): { tab: ExplorerTabState; targetPath: string } | null => {
  const nextIdx = tab.historyIndex + delta;
  if (nextIdx < 0 || nextIdx >= tab.history.length) return null;
  const targetPath = tab.history[nextIdx];
  return {
    targetPath,
    tab: {
      ...tab,
      path: targetPath,
      historyIndex: nextIdx,
      searchResult: null,
      selectedPaths: [],
      anchorPath: null,
      scrollTop: 0,
    },
  };
};

export const closeExplorerTab = (
  tabs: ExplorerTabState[],
  activeTabId: string,
  closingId: string,
): { tabs: ExplorerTabState[]; activeTabId: string } => {
  if (tabs.length <= 1) return { tabs, activeTabId };
  const idx = tabs.findIndex((item) => item.id === closingId);
  if (idx < 0) return { tabs, activeTabId };
  const nextTabs = tabs.filter((item) => item.id !== closingId);
  if (activeTabId !== closingId) {
    return { tabs: nextTabs, activeTabId };
  }
  const fallbackIdx = Math.min(idx, nextTabs.length - 1);
  return { tabs: nextTabs, activeTabId: nextTabs[fallbackIdx].id };
};

export const reorderExplorerTabs = (
  tabs: ExplorerTabState[],
  sourceId: string,
  targetId: string,
): ExplorerTabState[] => {
  const from = tabs.findIndex((item) => item.id === sourceId);
  const to = tabs.findIndex((item) => item.id === targetId);
  if (from < 0 || to < 0 || from === to) return tabs;
  const next = [...tabs];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
};
