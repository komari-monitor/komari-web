import type { RemoteFileInfo, RemoteSearchResult } from "../fileManagerApi";

export type ExplorerViewMode = "details" | "grid-lg" | "grid-md" | "list";

export type ExplorerSortField =
  | "name"
  | "modified"
  | "type"
  | "size"
  | "permissions"
  | "owner";

export type ExplorerSortDirection = "asc" | "desc";

export interface ExplorerSortConfig {
  field: ExplorerSortField;
  direction: ExplorerSortDirection;
  foldersFirst: boolean;
}

export type ExplorerColumnKey = "modified" | "type" | "size" | "permissions" | "owner";

export interface ExplorerColumnWidths {
  name: number;
  modified: number;
  type: number;
  size: number;
  permissions: number;
  owner: number;
}

export type ExplorerColumnVisibility = Record<ExplorerColumnKey, boolean>;

export const DEFAULT_EXPLORER_COLUMN_WIDTHS: ExplorerColumnWidths = {
  name: 300,
  modified: 142,
  type: 112,
  size: 96,
  permissions: 84,
  owner: 118,
};

export const DEFAULT_EXPLORER_COLUMN_VISIBILITY: ExplorerColumnVisibility = {
  modified: true,
  type: true,
  size: true,
  permissions: true,
  owner: false,
};

export interface ExplorerTabState {
  id: string;
  path: string;
  history: string[];
  historyIndex: number;
  filterQuery: string;
  searchContent: boolean;
  searchResult: RemoteSearchResult | null;
  selectedPaths: string[];
  anchorPath: string | null;
  scrollTop: number;
}

export interface ExplorerClipboardState {
  paths: string[];
  cut: boolean;
  sourceUuid: string;
}

export type ExplorerDragTarget =
  | { kind: "blank" }
  | { kind: "directory"; path: string }
  | { kind: "bookmark-zone" };

export interface ExplorerPermissionBits {
  special: number; // 0..7 (setuid=4, setgid=2, sticky=1)
  owner: { read: boolean; write: boolean; execute: boolean };
  group: { read: boolean; write: boolean; execute: boolean };
  other: { read: boolean; write: boolean; execute: boolean };
}

export type ExplorerRightPaneMode = "none" | "details" | "preview";

export type ExplorerCreatingEntry = {
  kind: "file" | "folder";
  name: string;
};

export type ExplorerSortLegacy = {
  field: "name" | "size" | "modified";
  direction: ExplorerSortDirection;
};

export interface ExplorerDirectoryCacheEntry {
  items: RemoteFileInfo[];
  loadedAt: number;
}
