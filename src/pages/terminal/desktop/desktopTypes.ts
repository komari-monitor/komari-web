import type { FileSortConfig, FileSortDirection, FileSortField } from "../fileBrowserUtils";
import type { ExplorerViewMode } from "../explorer/explorerTypes";
import type { DesktopAppId, WindowRect } from "./desktopGeometry";
import {
  parseDesktopIconPositions,
  parseDesktopShortcuts,
  type DesktopIconPositions,
  type DesktopShortcut,
} from "./desktopIconLayout.ts";

export type SettingsCategoryId =
  | "personalization"
  | "desktop"
  | "taskbar"
  | "terminal"
  | "files"
  | "editor"
  | "shortcuts";

export type ReduceMotionMode = "system" | "on" | "off";
export type OpenMode = "reuse" | "new";

export interface DesktopWindow {
  id: string;
  appId: DesktopAppId;
  title: string;
  subtitle?: string;
  serverUuid?: string;
  serverName?: string;
  serverOs?: string;
  rect: WindowRect;
  restoreRect?: WindowRect | null;
  maximized: boolean;
  snapped?: boolean;
  minimized: boolean;
  pinned: boolean;
  zIndex: number;
  openedAt: number;
  dirty?: boolean;
  /** Optional launch parameters passed once on creation */
  initialCwd?: string;
  initialPath?: string | null;
  initialLine?: number;
  initialSettingsCategory?: SettingsCategoryId;
  monitorServers?: string[];
}

export interface DesktopPreferences {
  // Personalization
  showDesktopIcons: boolean;
  desktopIconsSnapToGrid: boolean;
  desktopIconPositions: DesktopIconPositions;
  desktopShortcuts: DesktopShortcut[];
  windowOpacity: number; // 0..100
  taskbarOpacity: number; // 0..100
  taskbarBlur: number; // 0..60

  // Desktop & Windows
  enableSnap: boolean;
  suspendBlurWhileDragging: boolean;
  rememberWindowBounds: boolean;
  defaultOpenApp: Exclude<DesktopAppId, "settings">;
  reduceMotion: ReduceMotionMode;

  // Taskbar
  taskbarAdaptiveWidth: boolean;
  taskbarShowTitle: boolean;
  taskbarMinWidth: number; // 48..260
  taskbarMaxWidth: number; // 120..520
  taskbarShowClock: boolean;
  taskbarShowDesktopButton: boolean;

  // Files
  filesShowHidden: boolean;
  filesShowCheckboxes: boolean;
  filesSortField: FileSortField;
  filesSortDirection: FileSortDirection;
  filesFollowTerminalCwd: boolean;
  filesDoubleClickBehavior: OpenMode;
  filesViewMode: ExplorerViewMode;
  filesShowNavPane: boolean;
  filesShowDetailsPane: boolean;

  // Editor
  editorDefaultRootDir: string; // default "/"
  editorFontFamily: string; // empty = follow terminal font
  editorFontSize: number; // 8..48
  editorTabSize: 2 | 4 | 8;
  editorWordWrap: boolean;
  editorShowExplorer: boolean;
  editorShowOutline: boolean;
  editorShowMinimap: boolean;
  editorOpenMode: OpenMode;
}

export const DEFAULT_DESKTOP_PREFERENCES: DesktopPreferences = {
  showDesktopIcons: true,
  desktopIconsSnapToGrid: true,
  desktopIconPositions: {},
  desktopShortcuts: [],
  windowOpacity: 92,
  taskbarOpacity: 82,
  taskbarBlur: 14,

  enableSnap: true,
  suspendBlurWhileDragging: false,
  rememberWindowBounds: true,
  defaultOpenApp: "terminal",
  reduceMotion: "system",

  taskbarAdaptiveWidth: true,
  taskbarShowTitle: true,
  taskbarMinWidth: 120,
  taskbarMaxWidth: 260,
  taskbarShowClock: true,
  taskbarShowDesktopButton: true,

  filesShowHidden: true,
  filesShowCheckboxes: true,
  filesSortField: "name",
  filesSortDirection: "asc",
  filesFollowTerminalCwd: true,
  filesDoubleClickBehavior: "reuse",
  filesViewMode: "details",
  filesShowNavPane: true,
  filesShowDetailsPane: false,

  editorDefaultRootDir: "/",
  editorFontFamily: "",
  editorFontSize: 14,
  editorTabSize: 2,
  editorWordWrap: false,
  editorShowExplorer: true,
  editorShowOutline: true,
  editorShowMinimap: true,
  editorOpenMode: "reuse",
};

const clampNumber = (value: unknown, min: number, max: number, fallback: number): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
};

export const parseDesktopPreferences = (raw: unknown): DesktopPreferences => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_DESKTOP_PREFERENCES };
  }
  const r = raw as Partial<DesktopPreferences>;
  const taskbarMinWidth = clampNumber(r.taskbarMinWidth, 48, 260, DEFAULT_DESKTOP_PREFERENCES.taskbarMinWidth);
  const taskbarMaxWidth = Math.max(
    taskbarMinWidth,
    clampNumber(r.taskbarMaxWidth, 120, 520, DEFAULT_DESKTOP_PREFERENCES.taskbarMaxWidth),
  );
  const tabSize = r.editorTabSize === 2 || r.editorTabSize === 4 || r.editorTabSize === 8
    ? r.editorTabSize
    : DEFAULT_DESKTOP_PREFERENCES.editorTabSize;
  const sortField: FileSortField =
    r.filesSortField === "name" || r.filesSortField === "size" || r.filesSortField === "modified"
      ? r.filesSortField
      : DEFAULT_DESKTOP_PREFERENCES.filesSortField;
  const sortDirection: FileSortDirection =
    r.filesSortDirection === "asc" || r.filesSortDirection === "desc"
      ? r.filesSortDirection
      : DEFAULT_DESKTOP_PREFERENCES.filesSortDirection;
  const defaultOpenApp: Exclude<DesktopAppId, "settings"> =
    r.defaultOpenApp === "terminal" ||
    r.defaultOpenApp === "files" ||
    r.defaultOpenApp === "editor" ||
    r.defaultOpenApp === "monitor"
      ? r.defaultOpenApp
      : DEFAULT_DESKTOP_PREFERENCES.defaultOpenApp;
  const reduceMotion: ReduceMotionMode =
    r.reduceMotion === "system" || r.reduceMotion === "on" || r.reduceMotion === "off"
      ? r.reduceMotion
      : DEFAULT_DESKTOP_PREFERENCES.reduceMotion;

  return {
    showDesktopIcons:
      typeof r.showDesktopIcons === "boolean"
        ? r.showDesktopIcons
        : DEFAULT_DESKTOP_PREFERENCES.showDesktopIcons,
    desktopIconsSnapToGrid:
      typeof r.desktopIconsSnapToGrid === "boolean"
        ? r.desktopIconsSnapToGrid
        : DEFAULT_DESKTOP_PREFERENCES.desktopIconsSnapToGrid,
    desktopIconPositions: parseDesktopIconPositions(r.desktopIconPositions),
    desktopShortcuts: parseDesktopShortcuts(r.desktopShortcuts),
    windowOpacity: clampNumber(r.windowOpacity, 0, 100, DEFAULT_DESKTOP_PREFERENCES.windowOpacity),
    taskbarOpacity: clampNumber(r.taskbarOpacity, 0, 100, DEFAULT_DESKTOP_PREFERENCES.taskbarOpacity),
    taskbarBlur: clampNumber(r.taskbarBlur, 0, 60, DEFAULT_DESKTOP_PREFERENCES.taskbarBlur),

    enableSnap:
      typeof r.enableSnap === "boolean" ? r.enableSnap : DEFAULT_DESKTOP_PREFERENCES.enableSnap,
    suspendBlurWhileDragging:
      typeof r.suspendBlurWhileDragging === "boolean"
        ? r.suspendBlurWhileDragging
        : DEFAULT_DESKTOP_PREFERENCES.suspendBlurWhileDragging,
    rememberWindowBounds:
      typeof r.rememberWindowBounds === "boolean"
        ? r.rememberWindowBounds
        : DEFAULT_DESKTOP_PREFERENCES.rememberWindowBounds,
    defaultOpenApp,
    reduceMotion,

    taskbarAdaptiveWidth:
      typeof r.taskbarAdaptiveWidth === "boolean"
        ? r.taskbarAdaptiveWidth
        : DEFAULT_DESKTOP_PREFERENCES.taskbarAdaptiveWidth,
    taskbarShowTitle:
      typeof r.taskbarShowTitle === "boolean"
        ? r.taskbarShowTitle
        : DEFAULT_DESKTOP_PREFERENCES.taskbarShowTitle,
    taskbarMinWidth,
    taskbarMaxWidth,
    taskbarShowClock:
      typeof r.taskbarShowClock === "boolean"
        ? r.taskbarShowClock
        : DEFAULT_DESKTOP_PREFERENCES.taskbarShowClock,
    taskbarShowDesktopButton:
      typeof r.taskbarShowDesktopButton === "boolean"
        ? r.taskbarShowDesktopButton
        : DEFAULT_DESKTOP_PREFERENCES.taskbarShowDesktopButton,

    filesShowHidden:
      typeof r.filesShowHidden === "boolean"
        ? r.filesShowHidden
        : DEFAULT_DESKTOP_PREFERENCES.filesShowHidden,
    filesShowCheckboxes:
      typeof r.filesShowCheckboxes === "boolean"
        ? r.filesShowCheckboxes
        : DEFAULT_DESKTOP_PREFERENCES.filesShowCheckboxes,
    filesSortField: sortField,
    filesSortDirection: sortDirection,
    filesFollowTerminalCwd:
      typeof r.filesFollowTerminalCwd === "boolean"
        ? r.filesFollowTerminalCwd
        : DEFAULT_DESKTOP_PREFERENCES.filesFollowTerminalCwd,
    filesDoubleClickBehavior:
      r.filesDoubleClickBehavior === "reuse" || r.filesDoubleClickBehavior === "new"
        ? r.filesDoubleClickBehavior
        : DEFAULT_DESKTOP_PREFERENCES.filesDoubleClickBehavior,
    filesViewMode:
      r.filesViewMode === "details" ||
      r.filesViewMode === "list" ||
      r.filesViewMode === "grid-md" ||
      r.filesViewMode === "grid-lg"
        ? r.filesViewMode
        : DEFAULT_DESKTOP_PREFERENCES.filesViewMode,
    filesShowNavPane:
      typeof r.filesShowNavPane === "boolean"
        ? r.filesShowNavPane
        : DEFAULT_DESKTOP_PREFERENCES.filesShowNavPane,
    filesShowDetailsPane:
      typeof r.filesShowDetailsPane === "boolean"
        ? r.filesShowDetailsPane
        : DEFAULT_DESKTOP_PREFERENCES.filesShowDetailsPane,

    editorDefaultRootDir:
      typeof r.editorDefaultRootDir === "string" && r.editorDefaultRootDir.trim()
        ? r.editorDefaultRootDir.trim().replace(/\\/g, "/").replace(/\/+$/, "") || "/"
        : DEFAULT_DESKTOP_PREFERENCES.editorDefaultRootDir,
    editorFontFamily:
      typeof r.editorFontFamily === "string"
        ? r.editorFontFamily.trim()
        : DEFAULT_DESKTOP_PREFERENCES.editorFontFamily,
    editorFontSize: clampNumber(r.editorFontSize, 8, 48, DEFAULT_DESKTOP_PREFERENCES.editorFontSize),
    editorTabSize: tabSize,
    editorWordWrap:
      typeof r.editorWordWrap === "boolean"
        ? r.editorWordWrap
        : DEFAULT_DESKTOP_PREFERENCES.editorWordWrap,
    editorShowExplorer:
      typeof r.editorShowExplorer === "boolean"
        ? r.editorShowExplorer
        : DEFAULT_DESKTOP_PREFERENCES.editorShowExplorer,
    editorShowOutline:
      typeof r.editorShowOutline === "boolean"
        ? r.editorShowOutline
        : DEFAULT_DESKTOP_PREFERENCES.editorShowOutline,
    editorShowMinimap:
      typeof r.editorShowMinimap === "boolean"
        ? r.editorShowMinimap
        : DEFAULT_DESKTOP_PREFERENCES.editorShowMinimap,
    editorOpenMode:
      r.editorOpenMode === "reuse" || r.editorOpenMode === "new"
        ? r.editorOpenMode
        : DEFAULT_DESKTOP_PREFERENCES.editorOpenMode,
  };
};

export const getFileSortFromPrefs = (prefs: DesktopPreferences): FileSortConfig => ({
  field: prefs.filesSortField,
  direction: prefs.filesSortDirection,
});

const PREFS_KEY_PREFIX = "komari:desktop:prefs:v1:";
const BOUNDS_KEY_PREFIX = "komari:desktop:bounds:v1:";

const safeUserScope = (userKey?: string | null) => {
  const cleaned = (userKey ?? "").trim();
  return cleaned || "default";
};

export const loadDesktopPreferences = (userKey?: string | null): DesktopPreferences => {
  if (typeof window === "undefined") return { ...DEFAULT_DESKTOP_PREFERENCES };
  try {
    const raw = window.localStorage.getItem(`${PREFS_KEY_PREFIX}${safeUserScope(userKey)}`);
    if (!raw) return { ...DEFAULT_DESKTOP_PREFERENCES };
    return parseDesktopPreferences(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_DESKTOP_PREFERENCES };
  }
};

export const saveDesktopPreferences = (
  userKey: string | null | undefined,
  prefs: DesktopPreferences,
): void => {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      `${PREFS_KEY_PREFIX}${safeUserScope(userKey)}`,
      JSON.stringify(parseDesktopPreferences(prefs)),
    );
  } catch {
    // Ignore storage quota or private mode failures
  }
};

export type SavedWindowBoundsMap = Partial<Record<DesktopAppId, WindowRect>>;

export const loadWindowBounds = (userKey?: string | null): SavedWindowBoundsMap => {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(`${BOUNDS_KEY_PREFIX}${safeUserScope(userKey)}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const result: SavedWindowBoundsMap = {};
    for (const appId of ["terminal", "files", "editor", "monitor", "settings"] as DesktopAppId[]) {
      const entry = parsed[appId];
      if (!entry || typeof entry !== "object") continue;
      const r = entry as Partial<WindowRect>;
      if (
        typeof r.x === "number" &&
        typeof r.y === "number" &&
        typeof r.width === "number" &&
        typeof r.height === "number" &&
        Number.isFinite(r.x) &&
        Number.isFinite(r.y) &&
        Number.isFinite(r.width) &&
        Number.isFinite(r.height)
      ) {
        result[appId] = { x: r.x, y: r.y, width: r.width, height: r.height };
      }
    }
    return result;
  } catch {
    return {};
  }
};

export const saveWindowBounds = (
  userKey: string | null | undefined,
  appId: DesktopAppId,
  rect: WindowRect,
): void => {
  if (typeof window === "undefined") return;
  try {
    const existing = loadWindowBounds(userKey);
    existing[appId] = {
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    };
    window.localStorage.setItem(
      `${BOUNDS_KEY_PREFIX}${safeUserScope(userKey)}`,
      JSON.stringify(existing),
    );
  } catch {
    // Ignore storage failures
  }
};

export const clearWindowBounds = (userKey?: string | null): void => {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(`${BOUNDS_KEY_PREFIX}${safeUserScope(userKey)}`);
  } catch {
    // Ignore storage failures
  }
};
