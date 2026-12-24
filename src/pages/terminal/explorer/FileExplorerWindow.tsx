import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
} from "react";
import {
  ClipboardPaste,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FilePlus2,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Info,
  Pencil,
  RefreshCw,
  Scissors,
  Search,
  Server,
  SquareTerminal,
  Trash2,
  Upload,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { createRandomId } from "@/utils/randomId";
import { getOSImage } from "@/utils/osImageHelper";
import type { TerminalClient } from "../terminalTypes";
import ConfirmDialog from "../ConfirmDialog";
import { FileContextMenu, useContextMenu, type ContextMenuItemConfig } from "../FileContextMenu";
import TerminalUploadProgress from "../TerminalUploadProgress";
import { useRemoteFileService } from "../useRemoteFileService";
import { useRemoteFileUpload } from "../useRemoteFileUpload";
import { useMarqueeSelection } from "../useMarqueeSelection";
import { preloadFileEditorDialog } from "../preloadWorkbench";
import { isHiddenFileName, type FileSortConfig } from "../fileBrowserUtils";
import {
  copyTextToClipboard,
  fileDownloadUrl,
  formatClipboardPath,
  getClipboardUploadFiles,
  getDroppedUploadFiles,
  isEditableEventTarget,
  resolveSymlinkTargetPath,
  type RemoteFileInfo,
  type RemoteSearchMatch,
} from "../fileManagerApi";
import type { DesktopShortcut } from "../desktop/desktopIconLayout";
import type { FileMutationEvent } from "../desktop/editorBufferStore";
import { preloadBlankDragImage } from "../desktop/remoteFileDrag";
import ExplorerTabBar from "./ExplorerTabBar";
import ExplorerAddressBar from "./ExplorerAddressBar";
import ExplorerCommandBar from "./ExplorerCommandBar";
import ExplorerNavPane from "./ExplorerNavPane";
import ExplorerDetailsPane from "./ExplorerDetailsPane";
import ExplorerContentView from "./ExplorerContentView";
import ExplorerDragPreview from "./ExplorerDragPreview";
import ExplorerStatusBar from "./ExplorerStatusBar";
import ExplorerPropertiesDialog from "./ExplorerPropertiesDialog";
import {
  DEFAULT_EXPLORER_COLUMN_VISIBILITY,
  DEFAULT_EXPLORER_COLUMN_WIDTHS,
  type ExplorerClipboardState,
  type ExplorerColumnKey,
  type ExplorerColumnVisibility,
  type ExplorerColumnWidths,
  type ExplorerCreatingEntry,
  type ExplorerDragTarget,
  type ExplorerSortConfig,
  type ExplorerSortField,
  type ExplorerTabState,
  type ExplorerViewMode,
} from "./explorerTypes";
import {
  closeExplorerTab,
  createExplorerTab,
  isInvalidMoveTarget,
  joinPath,
  nextSortConfig,
  normalizePath,
  pathBasename,
  pathDirname,
  pushTabHistory,
  reorderExplorerTabs,
  sortExplorerFiles,
  stepTabHistory,
} from "./explorerUtils";

const BOOKMARKS_KEY_PREFIX = "komari:filemanager:bookmarks:v1:";

function loadBookmarks(uuid: string | null): string[] {
  if (!uuid || typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(`${BOOKMARKS_KEY_PREFIX}${uuid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

function saveBookmarks(uuid: string | null, paths: string[]) {
  if (!uuid || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${BOOKMARKS_KEY_PREFIX}${uuid}`, JSON.stringify(paths));
  } catch {
    // Ignore storage quota errors
  }
}

const makeTabId = () => `extab-${createRandomId()}`;

export interface FileExplorerWindowProps {
  uuid: string | null;
  open?: boolean;
  initialCwd?: string;
  serverName?: string;
  serverOs?: string;
  clients?: TerminalClient[];
  onSelectServer?: (client: TerminalClient) => void;
  initialShowHidden?: boolean;
  initialShowCheckboxes?: boolean;
  initialSortConfig?: FileSortConfig;
  initialViewMode?: ExplorerViewMode;
  initialShowNavPane?: boolean;
  initialShowDetailsPane?: boolean;
  refreshSignal?: number;
  isFocusedWindow?: boolean;
  onOpenInEditor?: (
    file: RemoteFileInfo | null,
    line: number,
    options: { newWindow: boolean; currentDir: string },
  ) => void;
  onOpenTerminal?: (cwd: string) => void;
  onCreateShortcut?: (shortcut: Omit<DesktopShortcut, "id">) => void;
  onFileMutated?: (event: FileMutationEvent) => void;
  onPathChange?: (path: string) => void;
}

export function FileExplorerWindow({
  uuid,
  open = true,
  initialCwd,
  serverName,
  serverOs,
  clients = [],
  onSelectServer,
  initialShowHidden = true,
  initialShowCheckboxes = true,
  initialSortConfig,
  initialViewMode = "details",
  initialShowNavPane = true,
  initialShowDetailsPane = false,
  refreshSignal = 0,
  isFocusedWindow = true,
  onOpenInEditor,
  onOpenTerminal,
  onCreateShortcut,
  onFileMutated,
  onPathChange,
}: FileExplorerWindowProps) {
  const { t } = useTranslation();
  const fileService = useRemoteFileService(uuid ?? "");

  const rootRef = useRef<HTMLDivElement | null>(null);
  const contentContainerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const uploadFolderInputRef = useRef<HTMLInputElement | null>(null);
  const uploadTargetRef = useRef<string>("/");
  const isHoveredRef = useRef(false);
  const requestVersionRef = useRef<Record<string, number>>({});
  const loadedTabPathRef = useRef<Set<string>>(new Set());
  const internalDragPathsRef = useRef<string[] | null>(null);

  const [containerWidth, setContainerWidth] = useState(960);
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = () => setContainerWidth(el.clientWidth || 960);
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, []);

  const isCompact = containerWidth < 700;
  const autoHideSidePanes = containerWidth < 640;

  const startingPath = useMemo(() => {
    const cand = initialCwd?.trim() ?? "";
    if (cand.startsWith("/") || /^[A-Za-z]:[\\/]/.test(cand)) return normalizePath(cand);
    return "/";
    // Only use initialCwd when first created for this uuid
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uuid]);

  // Multi-tab state
  const [tabs, setTabs] = useState<ExplorerTabState[]>(() => [
    createExplorerTab(makeTabId(), startingPath),
  ]);
  const [activeTabId, setActiveTabId] = useState<string>(() => tabs[0].id);
  const [dirItemsByPath, setDirItemsByPath] = useState<Record<string, RemoteFileInfo[]>>({});
  const [loadingPaths, setLoadingPaths] = useState<Set<string>>(() => new Set());
  const [localRefreshTick, setLocalRefreshTick] = useState(0);

  const activeTab = useMemo(
    () => tabs.find((item) => item.id === activeTabId) ?? tabs[0],
    [activeTabId, tabs],
  );
  const currentPath = activeTab?.path ?? "/";
  const currentFiles = useMemo(
    () => dirItemsByPath[normalizePath(currentPath)] ?? [],
    [currentPath, dirItemsByPath],
  );
  const isLoadingCurrent = loadingPaths.has(normalizePath(currentPath));

  // View & Layout Preferences
  const [viewMode, setViewMode] = useState<ExplorerViewMode>(initialViewMode);
  const [showHidden, setShowHidden] = useState(initialShowHidden);
  const [showCheckboxes, setShowCheckboxes] = useState(initialShowCheckboxes);
  const [sortConfig, setSortConfig] = useState<ExplorerSortConfig>(() => ({
    field: initialSortConfig?.field ?? "name",
    direction: initialSortConfig?.direction ?? "asc",
    foldersFirst: true,
  }));
  const [columnWidths, setColumnWidths] = useState<ExplorerColumnWidths>(
    DEFAULT_EXPLORER_COLUMN_WIDTHS,
  );
  const [columnVisibility, setColumnVisibility] = useState<ExplorerColumnVisibility>(
    DEFAULT_EXPLORER_COLUMN_VISIBILITY,
  );
  const [showNavPane, setShowNavPane] = useState(initialShowNavPane);
  const [showDetailsPane, setShowDetailsPane] = useState(initialShowDetailsPane);
  const [navPaneWidth, setNavPaneWidth] = useState(216);
  const [detailsPaneWidth, setDetailsPaneWidth] = useState(264);

  // Interactive UI state
  const [pathEditing, setPathEditing] = useState(false);
  const [searching, setSearching] = useState(false);
  const [bookmarks, setBookmarks] = useState<string[]>(() => loadBookmarks(uuid));
  const [clipboard, setClipboard] = useState<ExplorerClipboardState | null>(null);
  const [creatingEntry, setCreatingEntry] = useState<ExplorerCreatingEntry | null>(null);
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [propertiesFile, setPropertiesFile] = useState<RemoteFileInfo | null>(null);
  const [pendingDeleteFiles, setPendingDeleteFiles] = useState<RemoteFileInfo[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [dragTarget, setDragTarget] = useState<ExplorerDragTarget | null>(null);
  const [internalDragActive, setInternalDragActive] = useState(false);
  const [dragPreviewState, setDragPreviewState] = useState<{
    files: RemoteFileInfo[];
    startX: number;
    startY: number;
  } | null>(null);

  useEffect(() => {
    preloadBlankDragImage();
  }, []);
  const [contextTarget, setContextTarget] = useState<RemoteFileInfo | null>(null);
  const { contextMenuPosition, contextMenuOpen, openContextMenu, closeContextMenu } =
    useContextMenu();

  // Reset when uuid changes
  const prevUuidRef = useRef(uuid);
  useEffect(() => {
    if (prevUuidRef.current === uuid) return;
    prevUuidRef.current = uuid;
    loadedTabPathRef.current.clear();
    requestVersionRef.current = {};
    const first = createExplorerTab(makeTabId(), startingPath);
    setTabs([first]);
    setActiveTabId(first.id);
    setDirItemsByPath({});
    setBookmarks(loadBookmarks(uuid));
    setPathEditing(false);
    setCreatingEntry(null);
    setRenamingPath(null);
    setPropertiesFile(null);
    setPendingDeleteFiles([]);
  }, [startingPath, uuid]);

  const onPathChangeRef = useRef(onPathChange);
  onPathChangeRef.current = onPathChange;
  const onOpenInEditorRef = useRef(onOpenInEditor);
  onOpenInEditorRef.current = onOpenInEditor;
  const onOpenTerminalRef = useRef(onOpenTerminal);
  onOpenTerminalRef.current = onOpenTerminal;
  const onCreateShortcutRef = useRef(onCreateShortcut);
  onCreateShortcutRef.current = onCreateShortcut;

  // Notify parent window title only when active path or server actually changes
  useEffect(() => {
    if (uuid && currentPath) onPathChangeRef.current?.(currentPath);
  }, [currentPath, uuid]);

  const updateTab = useCallback(
    (tabId: string, updater: (prev: ExplorerTabState) => ExplorerTabState) => {
      setTabs((prev) => prev.map((item) => (item.id === tabId ? updater(item) : item)));
    },
    [],
  );

  const loadDirectory = useCallback(
    async (
      targetPath: string,
      options?: { silentError?: boolean; fallbackRoot?: boolean },
    ): Promise<boolean> => {
      if (!uuid) return false;
      const normalized = normalizePath(targetPath);
      const version = (requestVersionRef.current[normalized] ?? 0) + 1;
      requestVersionRef.current[normalized] = version;
      setLoadingPaths((prev) => {
        const next = new Set(prev);
        next.add(normalized);
        return next;
      });
      try {
        const items = await fileService.list(normalized);
        if (requestVersionRef.current[normalized] !== version) return false;
        setDirItemsByPath((prev) => ({ ...prev, [normalized]: items }));
        return true;
      } catch (error) {
        if (requestVersionRef.current[normalized] !== version) return false;
        if (options?.fallbackRoot && normalized !== "/") {
          return loadDirectory("/", { silentError: false });
        }
        if (!options?.silentError) {
          toast.error(
            error instanceof Error
              ? error.message
              : t("file_manager.load_failed", "Failed to load directory"),
          );
        }
        return false;
      } finally {
        if (requestVersionRef.current[normalized] === version) {
          setLoadingPaths((prev) => {
            const next = new Set(prev);
            next.delete(normalized);
            return next;
          });
        }
      }
    },
    [fileService, t, uuid],
  );

  // Initial load for active tab
  useEffect(() => {
    if (!uuid || !open) return;
    const key = `${uuid}:${normalizePath(currentPath)}`;
    if (loadedTabPathRef.current.has(key)) return;
    loadedTabPathRef.current.add(key);
    void loadDirectory(currentPath, {
      silentError: currentPath !== "/",
      fallbackRoot: currentPath !== "/",
    });
  }, [currentPath, loadDirectory, open, uuid]);

  const refreshCurrent = useCallback(async () => {
    if (!uuid) return;
    await loadDirectory(currentPath);
    setLocalRefreshTick((n) => n + 1);
  }, [currentPath, loadDirectory, uuid]);

  // External mutation refresh
  const lastRefreshSignalRef = useRef(refreshSignal);
  useEffect(() => {
    if (refreshSignal === lastRefreshSignalRef.current) return;
    lastRefreshSignalRef.current = refreshSignal;
    if (!uuid || !open) return;
    void loadDirectory(currentPath, { silentError: true });
    setLocalRefreshTick((n) => n + 1);
  }, [currentPath, loadDirectory, open, refreshSignal, uuid]);

  const navigateTo = useCallback(
    (targetPath: string, tabId = activeTab.id) => {
      const normalized = normalizePath(targetPath);
      updateTab(tabId, (tab) => pushTabHistory(tab, normalized));
      setPathEditing(false);
      setCreatingEntry(null);
      setRenamingPath(null);
      loadedTabPathRef.current.add(`${uuid}:${normalized}`);
      void loadDirectory(normalized);
    },
    [activeTab.id, loadDirectory, updateTab, uuid],
  );

  const navigateBack = useCallback(() => {
    const stepped = stepTabHistory(activeTab, -1);
    if (!stepped) return;
    updateTab(activeTab.id, () => stepped.tab);
    loadedTabPathRef.current.add(`${uuid}:${stepped.targetPath}`);
    void loadDirectory(stepped.targetPath);
  }, [activeTab, loadDirectory, updateTab, uuid]);

  const navigateForward = useCallback(() => {
    const stepped = stepTabHistory(activeTab, 1);
    if (!stepped) return;
    updateTab(activeTab.id, () => stepped.tab);
    loadedTabPathRef.current.add(`${uuid}:${stepped.targetPath}`);
    void loadDirectory(stepped.targetPath);
  }, [activeTab, loadDirectory, updateTab, uuid]);

  const jumpHistory = useCallback(
    (idx: number) => {
      const target = activeTab.history[idx];
      if (!target) return;
      updateTab(activeTab.id, (tab) => ({
        ...tab,
        path: target,
        historyIndex: idx,
        searchResult: null,
        selectedPaths: [],
        anchorPath: null,
      }));
      void loadDirectory(target);
    },
    [activeTab.history, activeTab.id, loadDirectory, updateTab],
  );

  const handleNewTab = useCallback(
    (initialPath?: string) => {
      const next = createExplorerTab(makeTabId(), initialPath ?? currentPath);
      setTabs((prev) => [...prev, next]);
      setActiveTabId(next.id);
      loadedTabPathRef.current.add(`${uuid}:${next.path}`);
      void loadDirectory(next.path);
    },
    [currentPath, loadDirectory, uuid],
  );

  const handleCloseTab = useCallback(
    (closingId: string) => {
      const result = closeExplorerTab(tabs, activeTabId, closingId);
      setTabs(result.tabs);
      setActiveTabId(result.activeTabId);
    },
    [activeTabId, tabs],
  );

  // Visible & sorted files
  const visibleFiles = useMemo(() => {
    const q = !activeTab.searchResult ? activeTab.filterQuery.trim().toLowerCase() : "";
    const filtered = currentFiles.filter((file) => {
      if (!showHidden && isHiddenFileName(file.name)) return false;
      if (q && !file.name.toLowerCase().includes(q)) return false;
      return true;
    });
    return sortExplorerFiles(filtered, sortConfig);
  }, [activeTab.filterQuery, activeTab.searchResult, currentFiles, showHidden, sortConfig]);

  const selectedPathsSet = useMemo(
    () => new Set(activeTab.selectedPaths),
    [activeTab.selectedPaths],
  );
  const selectedFiles = useMemo(
    () => visibleFiles.filter((file) => selectedPathsSet.has(file.path)),
    [selectedPathsSet, visibleFiles],
  );
  const selectedFile = selectedFiles.length === 1 ? selectedFiles[0] : null;
  const cutPathsSet = useMemo(
    () => (clipboard?.cut ? new Set(clipboard.paths) : null),
    [clipboard],
  );

  const setSelectedPaths = useCallback(
    (paths: string[], anchorPath: string | null = paths[0] ?? null) => {
      updateTab(activeTab.id, (tab) => ({ ...tab, selectedPaths: paths, anchorPath }));
    },
    [activeTab.id, updateTab],
  );

  const clearSelection = useCallback(() => {
    setSelectedPaths([], null);
  }, [setSelectedPaths]);

  const handleSelectFile = useCallback(
    (file: RemoteFileInfo, event: ReactMouseEvent<HTMLElement>) => {
      const toggle = event.ctrlKey || event.metaKey;
      const idx = visibleFiles.findIndex((item) => item.path === file.path);
      const anchorIdx = activeTab.anchorPath
        ? visibleFiles.findIndex((item) => item.path === activeTab.anchorPath)
        : -1;

      if (event.shiftKey && anchorIdx >= 0 && idx >= 0) {
        const [start, end] = idx < anchorIdx ? [idx, anchorIdx] : [anchorIdx, idx];
        const next = new Set(toggle ? activeTab.selectedPaths : []);
        for (let i = start; i <= end; i += 1) next.add(visibleFiles[i].path);
        setSelectedPaths(Array.from(next), activeTab.anchorPath);
        return;
      }
      if (toggle) {
        const next = new Set(activeTab.selectedPaths);
        if (!next.delete(file.path)) next.add(file.path);
        setSelectedPaths(Array.from(next), file.path);
        return;
      }
      setSelectedPaths([file.path], file.path);
    },
    [activeTab.anchorPath, activeTab.selectedPaths, setSelectedPaths, visibleFiles],
  );

  // Marquee selection
  const {
    marqueeRect,
    marqueeActiveRef,
    marqueeTrackingRef,
    startMarqueeSelection,
    consumeJustMarqueeSelected,
  } = useMarqueeSelection({
    containerRef: contentContainerRef,
    itemSelector: "[data-file-path]",
    ignoreSelector: "[data-file-path],[data-create-entry],button,input,textarea,select",
    getItemKey: (element) => element.dataset.filePath ?? null,
    getSelectedPaths: () => new Set(activeTab.selectedPaths),
    onDragStart: closeContextMenu,
    onSelectionChange: (next) => {
      const list = Array.from(next);
      setSelectedPaths(list, list[0] ?? null);
    },
    disabled: Boolean(activeTab.searchResult),
  });

  // Upload hook
  const { uploadProgress, uploadFiles, uploadBlob, cancelUpload } = useRemoteFileUpload(
    uuid,
    useCallback(() => {
      void refreshCurrent();
      if (uuid) onFileMutated?.({ type: "changed", uuid, path: currentPath });
    }, [currentPath, onFileMutated, refreshCurrent, uuid]),
  );

  // Bookmarks
  const isCurrentBookmarked = bookmarks.some(
    (p) => normalizePath(p) === normalizePath(currentPath),
  );
  const addBookmark = useCallback(
    (targetPath: string) => {
      const norm = normalizePath(targetPath);
      setBookmarks((prev) => {
        if (prev.some((p) => normalizePath(p) === norm)) return prev;
        const next = [norm, ...prev].slice(0, 16);
        saveBookmarks(uuid, next);
        toast.success(t("file_manager.bookmark_added", "Directory bookmarked"));
        return next;
      });
    },
    [t, uuid],
  );
  const removeBookmark = useCallback(
    (targetPath: string) => {
      const norm = normalizePath(targetPath);
      setBookmarks((prev) => {
        const next = prev.filter((p) => normalizePath(p) !== norm);
        saveBookmarks(uuid, next);
        toast.success(t("file_manager.bookmark_removed", "Bookmark removed"));
        return next;
      });
    },
    [t, uuid],
  );
  const toggleCurrentBookmark = useCallback(() => {
    if (isCurrentBookmarked) removeBookmark(currentPath);
    else addBookmark(currentPath);
  }, [addBookmark, currentPath, isCurrentBookmarked, removeBookmark]);

  // Open / Download / Copy Path
  const openFile = useCallback(
    async (file: RemoteFileInfo, line = 1, depth = 0, newWindow = false) => {
      if (!uuid || depth > 4) return;
      if (file.is_symlink && file.target) {
        const targetPath = resolveSymlinkTargetPath(file);
        if (!targetPath) return;
        try {
          const target = await fileService.stat(targetPath);
          await openFile(target, line, depth + 1, newWindow);
        } catch (error) {
          toast.error(
            error instanceof Error
              ? error.message
              : t("file_manager.load_failed", "Failed to load file"),
          );
        }
        return;
      }
      if (file.is_dir) {
        navigateTo(file.path);
        return;
      }
      if (onOpenInEditorRef.current) {
        onOpenInEditorRef.current(file, line, { newWindow, currentDir: currentPath || "/" });
      }
    },
    [currentPath, fileService, navigateTo, t, uuid],
  );

  const downloadFiles = useCallback(
    (items: RemoteFileInfo[]) => {
      if (!uuid) return;
      items
        .filter((file) => !file.is_dir)
        .forEach((file, index) => {
          window.setTimeout(() => {
            const a = document.createElement("a");
            a.href = fileDownloadUrl(uuid, file.path);
            a.download = file.name;
            document.body.appendChild(a);
            a.click();
            a.remove();
          }, index * 180);
        });
    },
    [uuid],
  );

  const copyPaths = useCallback(
    async (items: RemoteFileInfo[]) => {
      const ok = await copyTextToClipboard(
        items.map((item) => formatClipboardPath(item.path)).join("\n"),
      );
      if (ok) toast.success(t("file_manager.copy_path_success", "Path copied"));
      else toast.error(t("file_manager.copy_path_failed", "Could not copy path"));
    },
    [t],
  );

  // Mutations
  const beginClipboard = useCallback(
    (items: RemoteFileInfo[], cut: boolean) => {
      if (!uuid || items.length === 0) return;
      setClipboard({ paths: items.map((f) => f.path), cut, sourceUuid: uuid });
      toast.info(
        cut
          ? t("file_manager.cut_to_clipboard", { count: items.length, defaultValue: `Cut ${items.length} item(s)` })
          : t("file_manager.copied_to_clipboard", { count: items.length, defaultValue: `Copied ${items.length} item(s)` }),
      );
    },
    [t, uuid],
  );

  const pasteClipboard = useCallback(async () => {
    if (!uuid || !clipboard) return;
    if (clipboard.sourceUuid !== uuid) {
      toast.error(t("file_manager.explorer.cross_server_paste_unsupported", "Cross-server paste is not supported"));
      return;
    }
    setSubmitting(true);
    const failedPaths: string[] = [];
    let successCount = 0;
    let firstError: unknown = null;
    try {
      for (const source of clipboard.paths) {
        const target = joinPath(currentPath, pathBasename(source));
        if (target.toLowerCase() === source.toLowerCase()) continue;
        try {
          if (clipboard.cut) {
            await fileService.move(source, target);
            onFileMutated?.({ type: "renamed", uuid, source, destination: target });
          } else {
            await fileService.copy(source, target);
            onFileMutated?.({ type: "changed", uuid, path: currentPath });
          }
          successCount += 1;
        } catch (error) {
          failedPaths.push(source);
          if (firstError === null) firstError = error;
        }
      }
      if (clipboard.cut) {
        setClipboard(failedPaths.length > 0 ? { ...clipboard, paths: failedPaths } : null);
      }
      await refreshCurrent();
      if (failedPaths.length === 0) {
        toast.success(t("file_manager.action_success", "File operation completed"));
      } else if (successCount > 0) {
        toast.warning(
          t("file_manager.explorer.partial_action_failed", {
            success: successCount,
            failed: failedPaths.length,
            defaultValue: `${successCount} succeeded, ${failedPaths.length} failed`,
          }),
        );
      } else {
        toast.error(
          firstError instanceof Error
            ? firstError.message
            : t("file_manager.action_failed", "File operation failed"),
        );
      }
    } finally {
      setSubmitting(false);
    }
  }, [clipboard, currentPath, fileService, onFileMutated, refreshCurrent, t, uuid]);

  const movePathsToDir = useCallback(
    async (sourcePaths: string[], destDir: string) => {
      if (!uuid) return;
      const valid = sourcePaths.filter((source) => {
        const target = joinPath(destDir, pathBasename(source));
        return target !== source && !isInvalidMoveTarget(source, destDir);
      });
      if (valid.length === 0) {
        setInternalDragActive(false);
        setDragPreviewState(null);
        setDragTarget(null);
        return;
      }
      setSubmitting(true);
      const succeededPaths: string[] = [];
      const failedPaths: string[] = [];
      let firstError: unknown = null;
      try {
        for (const source of valid) {
          const target = joinPath(destDir, pathBasename(source));
          try {
            await fileService.move(source, target);
            onFileMutated?.({ type: "renamed", uuid, source, destination: target });
            succeededPaths.push(source);
          } catch (error) {
            failedPaths.push(source);
            if (firstError === null) firstError = error;
          }
        }
        if (succeededPaths.length > 0) {
          const succeededSet = new Set(succeededPaths);
          setSelectedPaths(
            activeTab.selectedPaths.filter((p) => !succeededSet.has(p)),
            failedPaths[0] ?? null,
          );
        }
        await refreshCurrent();
        if (failedPaths.length === 0) {
          toast.success(t("file_manager.action_success", "File operation completed"));
        } else if (succeededPaths.length > 0) {
          toast.warning(
            t("file_manager.explorer.partial_action_failed", {
              success: succeededPaths.length,
              failed: failedPaths.length,
              defaultValue: `${succeededPaths.length} succeeded, ${failedPaths.length} failed`,
            }),
          );
        } else {
          toast.error(
            firstError instanceof Error
              ? firstError.message
              : t("file_manager.action_failed", "File operation failed"),
          );
        }
      } finally {
        setSubmitting(false);
        setInternalDragActive(false);
        setDragPreviewState(null);
        setDragTarget(null);
        internalDragPathsRef.current = null;
      }
    },
    [activeTab.selectedPaths, fileService, onFileMutated, refreshCurrent, setSelectedPaths, t, uuid],
  );

  const submitCreate = useCallback(async () => {
    const entry = creatingEntry;
    const name = entry?.name.trim();
    setCreatingEntry(null);
    if (!uuid || !entry || !name) return;
    const targetPath = joinPath(currentPath, name);
    setSubmitting(true);
    try {
      if (entry.kind === "file") {
        if (!(await uploadBlob(new Blob(), targetPath, { silent: true }))) {
          throw new Error(t("file_manager.upload_failed", "Upload failed"));
        }
      } else {
        await fileService.mkdir(targetPath);
      }
      await refreshCurrent();
      onFileMutated?.({ type: "changed", uuid, path: currentPath });
      setSelectedPaths([targetPath], targetPath);
      toast.success(t("file_manager.action_success", "File operation completed"));
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t("file_manager.action_failed", "File operation failed"),
      );
      await refreshCurrent();
    } finally {
      setSubmitting(false);
    }
  }, [creatingEntry, currentPath, fileService, onFileMutated, refreshCurrent, setSelectedPaths, t, uploadBlob, uuid]);

  const submitRename = useCallback(async () => {
    const file = currentFiles.find((item) => item.path === renamingPath);
    const nextName = renameValue.trim();
    setRenamingPath(null);
    if (!uuid || !file || !nextName || nextName === file.name) return;
    setSubmitting(true);
    try {
      const destination = joinPath(pathDirname(file.path), nextName);
      await fileService.move(file.path, destination);
      onFileMutated?.({ type: "renamed", uuid, source: file.path, destination });
      await refreshCurrent();
      setSelectedPaths([destination], destination);
      toast.success(t("file_manager.action_success", "File operation completed"));
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t("file_manager.action_failed", "File operation failed"),
      );
      await refreshCurrent();
    } finally {
      setSubmitting(false);
    }
  }, [currentFiles, fileService, onFileMutated, refreshCurrent, renameValue, renamingPath, setSelectedPaths, t, uuid]);

  const runPendingDelete = useCallback(async () => {
    if (!uuid || pendingDeleteFiles.length === 0) return;
    setSubmitting(true);
    try {
      const results = await Promise.allSettled(
        pendingDeleteFiles.map((file) => fileService.remove(file.path)),
      );
      const removedPaths: string[] = [];
      const failedPaths: string[] = [];
      let firstError: unknown = null;
      results.forEach((result, index) => {
        const targetPath = pendingDeleteFiles[index].path;
        if (result.status === "fulfilled") {
          removedPaths.push(targetPath);
        } else {
          failedPaths.push(targetPath);
          if (firstError === null) firstError = result.reason;
        }
      });

      if (removedPaths.length > 0) {
        onFileMutated?.({ type: "removed", uuid, paths: removedPaths });
        const removedSet = new Set(removedPaths);
        setSelectedPaths(
          activeTab.selectedPaths.filter((p) => !removedSet.has(p)),
          failedPaths[0] ?? null,
        );
      }
      await refreshCurrent();

      if (failedPaths.length === 0) {
        toast.success(t("file_manager.action_success", "File operation completed"));
      } else if (removedPaths.length > 0) {
        toast.warning(
          t("file_manager.explorer.partial_action_failed", {
            success: removedPaths.length,
            failed: failedPaths.length,
            defaultValue: `${removedPaths.length} succeeded, ${failedPaths.length} failed`,
          }),
        );
      } else {
        toast.error(
          firstError instanceof Error
            ? firstError.message
            : t("file_manager.action_failed", "File operation failed"),
        );
      }
    } finally {
      setPendingDeleteFiles([]);
      setSubmitting(false);
    }
  }, [activeTab.selectedPaths, fileService, onFileMutated, pendingDeleteFiles, refreshCurrent, setSelectedPaths, t, uuid]);

  const applyProperties = useCallback(
    async (
      file: RemoteFileInfo,
      changes: { mode?: string; owner?: string; group?: string },
    ) => {
      if (!uuid) return;
      setSubmitting(true);
      try {
        if (changes.mode) {
          await fileService.chmod(file.path, changes.mode);
        }
        if (changes.owner !== undefined || changes.group !== undefined) {
          await fileService.chown(file.path, changes.owner ?? "", changes.group ?? "");
        }
        await refreshCurrent();
        toast.success(t("file_manager.action_success", "File operation completed"));
        setPropertiesFile(null);
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : t("file_manager.action_failed", "File operation failed"),
        );
      } finally {
        setSubmitting(false);
      }
    },
    [fileService, refreshCurrent, t, uuid],
  );

  // Remote recursive search
  const runSearch = useCallback(async () => {
    const query = activeTab.filterQuery.trim();
    if (!uuid || !query) {
      updateTab(activeTab.id, (tab) => ({ ...tab, searchResult: null }));
      return;
    }
    setSearching(true);
    try {
      const result = await fileService.search(currentPath, query, activeTab.searchContent);
      updateTab(activeTab.id, (tab) => ({ ...tab, searchResult: result }));
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t("file_manager.search_failed", "Search failed"),
      );
    } finally {
      setSearching(false);
    }
  }, [activeTab.filterQuery, activeTab.id, activeTab.searchContent, currentPath, fileService, t, updateTab, uuid]);

  const openSearchMatch = useCallback(
    async (match: RemoteSearchMatch) => {
      if (!uuid) return;
      if (match.is_dir) {
        navigateTo(match.path);
        return;
      }
      try {
        const file = await fileService.stat(match.path);
        await openFile(file, Math.max(match.line, 1));
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : t("file_manager.load_failed", "Failed to load file"),
        );
      }
    },
    [fileService, navigateTo, openFile, t, uuid],
  );

  // OS Clipboard paste upload / remote clipboard paste
  useEffect(() => {
    if (
      !uuid ||
      !isFocusedWindow ||
      propertiesFile !== null ||
      pendingDeleteFiles.length > 0
    ) {
      return;
    }
    const handlePaste = (event: ClipboardEvent) => {
      if (event.defaultPrevented) return;
      const root = rootRef.current;
      if (!root) return;
      const activeEl = document.activeElement;
      if (isEditableEventTarget(event.target) || isEditableEventTarget(activeEl)) return;
      const focusedInside = Boolean(activeEl && root.contains(activeEl));
      const bodyFocused =
        !activeEl || activeEl === document.body || activeEl === document.documentElement;
      if (!focusedInside && !(isHoveredRef.current && bodyFocused)) return;

      const existingNames = new Set(currentFiles.map((f) => f.name));
      const pastedFiles = getClipboardUploadFiles(event.clipboardData, existingNames);
      if (pastedFiles.length > 0) {
        event.preventDefault();
        closeContextMenu();
        toast.info(
          pastedFiles.length === 1
            ? t("file_manager.paste_uploading", { name: pastedFiles[0].name, defaultValue: `Uploading ${pastedFiles[0].name}` })
            : t("file_manager.paste_uploading_multiple", { count: pastedFiles.length, defaultValue: `Uploading ${pastedFiles.length} pasted files` }),
        );
        void uploadFiles(pastedFiles, normalizePath(currentPath));
        return;
      }
      if (clipboard) {
        event.preventDefault();
        closeContextMenu();
        void pasteClipboard();
      }
    };
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [
    clipboard,
    closeContextMenu,
    currentFiles,
    currentPath,
    isFocusedWindow,
    pasteClipboard,
    pendingDeleteFiles.length,
    propertiesFile,
    t,
    uploadFiles,
    uuid,
  ]);

  // Splitters for left nav pane & right details pane
  const startPaneResize = useCallback(
    (side: "nav" | "details", event: ReactMouseEvent) => {
      event.preventDefault();
      const startX = event.clientX;
      const startWidth = side === "nav" ? navPaneWidth : detailsPaneWidth;
      const onMove = (moveEvt: MouseEvent) => {
        const delta = moveEvt.clientX - startX;
        if (side === "nav") {
          setNavPaneWidth(Math.max(150, Math.min(360, Math.round(startWidth + delta))));
        } else {
          setDetailsPaneWidth(Math.max(200, Math.min(440, Math.round(startWidth - delta))));
        }
      };
      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [detailsPaneWidth, navPaneWidth],
  );

  // Keyboard shortcuts
  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (isEditableEventTarget(event.target)) return;
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();

      if (event.altKey && event.key === "ArrowLeft") {
        event.preventDefault();
        navigateBack();
        return;
      }
      if (event.altKey && event.key === "ArrowRight") {
        event.preventDefault();
        navigateForward();
        return;
      }
      if (event.altKey && event.key === "ArrowUp") {
        event.preventDefault();
        const parent = pathDirname(currentPath);
        if (parent !== currentPath) navigateTo(parent);
        return;
      }
      if (event.key === "F5") {
        event.preventDefault();
        void refreshCurrent();
        return;
      }
      if (mod && key === "l") {
        event.preventDefault();
        setPathEditing(true);
        return;
      }
      if (mod && key === "f") {
        event.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }
      if (mod && key === "t") {
        event.preventDefault();
        handleNewTab();
        return;
      }
      if (mod && key === "w" && tabs.length > 1) {
        event.preventDefault();
        handleCloseTab(activeTab.id);
        return;
      }
      if (mod && key === "a") {
        event.preventDefault();
        setSelectedPaths(visibleFiles.map((f) => f.path), visibleFiles[0]?.path ?? null);
        return;
      }
      if (mod && (key === "c" || key === "x") && selectedFiles.length > 0) {
        event.preventDefault();
        beginClipboard(selectedFiles, key === "x");
        return;
      }
      if (event.key === "F2" && selectedFile) {
        event.preventDefault();
        setRenamingPath(selectedFile.path);
        setRenameValue(selectedFile.name);
        return;
      }
      if (event.key === "Delete" && selectedFiles.length > 0) {
        event.preventDefault();
        setPendingDeleteFiles(selectedFiles);
        return;
      }
      if (event.key === "Enter" && selectedFile) {
        event.preventDefault();
        void openFile(selectedFile);
        return;
      }
      if (event.key === "Backspace" && currentPath !== "/") {
        event.preventDefault();
        navigateTo(pathDirname(currentPath));
        return;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (visibleFiles.length === 0) return;
        event.preventDefault();
        const curPath = activeTab.selectedPaths[activeTab.selectedPaths.length - 1];
        const curIdx = curPath ? visibleFiles.findIndex((f) => f.path === curPath) : -1;
        const delta = event.key === "ArrowDown" ? 1 : -1;
        const nextIdx =
          curIdx < 0
            ? delta > 0
              ? 0
              : visibleFiles.length - 1
            : Math.max(0, Math.min(visibleFiles.length - 1, curIdx + delta));
        const nextFile = visibleFiles[nextIdx];
        if (!nextFile) return;
        if (event.shiftKey) {
          const anchorIdx = activeTab.anchorPath
            ? visibleFiles.findIndex((f) => f.path === activeTab.anchorPath)
            : curIdx >= 0
              ? curIdx
              : nextIdx;
          const safeAnchorIdx = anchorIdx >= 0 ? anchorIdx : nextIdx;
          const [start, end] =
            nextIdx < safeAnchorIdx ? [nextIdx, safeAnchorIdx] : [safeAnchorIdx, nextIdx];
          const rangePaths = visibleFiles.slice(start, end + 1).map((f) => f.path);
          // 将最新移动到的焦点放到数组末尾，便于连续 Shift+方向键扩展或收缩
          const ordered =
            nextIdx >= safeAnchorIdx ? rangePaths : [...rangePaths].reverse();
          setSelectedPaths(ordered, visibleFiles[safeAnchorIdx].path);
        } else {
          setSelectedPaths([nextFile.path], nextFile.path);
        }
        const el = contentContainerRef.current?.querySelector<HTMLElement>(
          `[data-file-path="${CSS.escape(nextFile.path)}"]`,
        );
        el?.scrollIntoView({ block: "nearest" });
        return;
      }
      if (event.key === "Home" && visibleFiles.length > 0) {
        event.preventDefault();
        if (event.shiftKey) {
          const anchorIdx = activeTab.anchorPath
            ? visibleFiles.findIndex((f) => f.path === activeTab.anchorPath)
            : 0;
          const safeAnchorIdx = anchorIdx >= 0 ? anchorIdx : 0;
          const rangePaths = visibleFiles.slice(0, safeAnchorIdx + 1).map((f) => f.path).reverse();
          setSelectedPaths(rangePaths, visibleFiles[safeAnchorIdx].path);
        } else {
          setSelectedPaths([visibleFiles[0].path], visibleFiles[0].path);
        }
        return;
      }
      if (event.key === "End" && visibleFiles.length > 0) {
        event.preventDefault();
        const lastIdx = visibleFiles.length - 1;
        const last = visibleFiles[lastIdx];
        if (event.shiftKey) {
          const anchorIdx = activeTab.anchorPath
            ? visibleFiles.findIndex((f) => f.path === activeTab.anchorPath)
            : lastIdx;
          const safeAnchorIdx = anchorIdx >= 0 ? anchorIdx : lastIdx;
          const rangePaths = visibleFiles.slice(safeAnchorIdx, lastIdx + 1).map((f) => f.path);
          setSelectedPaths(rangePaths, visibleFiles[safeAnchorIdx].path);
        } else {
          setSelectedPaths([last.path], last.path);
        }
        return;
      }
      if (event.key === "Escape") {
        if (selectedFiles.length > 0) clearSelection();
        else if (activeTab.searchResult) {
          updateTab(activeTab.id, (tab) => ({ ...tab, searchResult: null }));
        }
      }
    },
    [
      activeTab.anchorPath,
      activeTab.id,
      activeTab.searchResult,
      activeTab.selectedPaths,
      beginClipboard,
      clearSelection,
      currentPath,
      handleCloseTab,
      handleNewTab,
      navigateBack,
      navigateForward,
      navigateTo,
      openFile,
      refreshCurrent,
      selectedFile,
      selectedFiles,
      setSelectedPaths,
      tabs.length,
      updateTab,
      visibleFiles,
    ],
  );

  // Context Menu Items (Windows Explorer structure)
  const contextMenuItems = useMemo<ContextMenuItemConfig[]>(() => {
    const file = contextTarget;
    if (!file) {
      return [
        { key: "new-folder", label: t("file_manager.new_folder", "New Folder"), icon: <FolderPlus size={14} />, onSelect: () => setCreatingEntry({ kind: "folder", name: "" }) },
        { key: "new-file", label: t("file_manager.new_file", "New File"), icon: <FilePlus2 size={14} />, onSelect: () => setCreatingEntry({ kind: "file", name: "" }) },
        { key: "upload", label: t("file_manager.upload", "Upload"), icon: <Upload size={14} />, onSelect: () => { uploadTargetRef.current = currentPath; uploadInputRef.current?.click(); } },
        { key: "paste", label: t("file_manager.paste", "Paste"), icon: <ClipboardPaste size={14} />, disabled: !clipboard, onSelect: () => void pasteClipboard() },
        ...(onOpenTerminalRef.current
          ? [{ key: "terminal", label: t("file_manager.explorer.open_in_terminal", "Open in Terminal"), icon: <SquareTerminal size={14} />, separatorBefore: true, onSelect: () => onOpenTerminalRef.current?.(currentPath) }]
          : []),
        ...(onCreateShortcutRef.current && uuid
          ? [
              {
                key: "shortcut-cwd",
                label: t("terminal.desktop.shortcuts_action.send_folder", "Send folder shortcut to desktop"),
                icon: <ExternalLink size={14} />,
                separatorBefore: !onOpenTerminalRef.current,
                onSelect: () =>
                  onCreateShortcutRef.current?.({
                    kind: "folder",
                    label: pathBasename(currentPath) || currentPath || "/",
                    serverUuid: uuid,
                    serverName,
                    serverOs,
                    path: currentPath || "/",
                  }),
              },
              {
                key: "shortcut-cwd-term",
                label: t("terminal.desktop.shortcuts_action.send_terminal", "Send terminal shortcut to desktop"),
                icon: <SquareTerminal size={14} />,
                onSelect: () =>
                  onCreateShortcutRef.current?.({
                    kind: "terminal",
                    label: `${serverName || uuid} (${pathBasename(currentPath) || "/"})`,
                    serverUuid: uuid,
                    serverName,
                    serverOs,
                    path: currentPath || "/",
                  }),
              },
            ]
          : []),
        { key: "refresh", label: t("common.refresh", "Refresh"), icon: <RefreshCw size={14} />, separatorBefore: true, onSelect: () => void refreshCurrent() },
      ];
    }

    const activeSelection = selectedPathsSet.has(file.path) ? selectedFiles : [file];
    const multiple = activeSelection.length > 1;
    const selectedDirs = activeSelection.filter((i) => i.is_dir);
    const downloadableFiles = activeSelection.filter((i) => !i.is_dir);
    const items: ContextMenuItemConfig[] = [];

    if (!multiple) {
      if (file.is_dir) {
        items.push(
          { key: "open", label: t("file_manager.open", "Open"), icon: <FolderOpen size={14} />, onSelect: () => navigateTo(file.path) },
          { key: "open-tab", label: t("file_manager.explorer.open_in_new_tab", "Open in new tab"), icon: <ExternalLink size={14} />, onSelect: () => handleNewTab(file.path) },
          ...(onOpenTerminalRef.current
            ? [{ key: "open-term", label: t("file_manager.explorer.open_in_terminal", "Open in Terminal"), icon: <SquareTerminal size={14} />, onSelect: () => onOpenTerminalRef.current?.(file.path) }]
            : []),
          { key: "upload-dir", label: t("file_manager.upload", "Upload here"), icon: <Upload size={14} />, separatorBefore: true, onSelect: () => { uploadTargetRef.current = file.path; uploadInputRef.current?.click(); } },
        );
      } else {
        items.push(
          { key: "open-editor", label: t("file_manager.open_in_editor", "Open in editor"), icon: <FileCode2 size={14} />, onSelect: () => void openFile(file, 1, 0, false) },
          ...(onOpenInEditorRef.current
            ? [{ key: "open-new-win", label: t("file_manager.open_in_new_window", "Open in new window"), icon: <Code2 size={14} />, onSelect: () => void openFile(file, 1, 0, true) }]
            : []),
        );
      }
    } else if (selectedDirs.length > 0) {
      items.push({
        key: "open-tabs",
        label:
          selectedDirs.length > 1
            ? `${t("file_manager.explorer.open_in_new_tab", "Open in new tab")} (${selectedDirs.length})`
            : t("file_manager.explorer.open_in_new_tab", "Open in new tab"),
        icon: <ExternalLink size={14} />,
        onSelect: () => {
          for (const dir of selectedDirs) handleNewTab(dir.path);
        },
      });
    }

    if (downloadableFiles.length > 0) {
      items.push({
        key: "download",
        label: multiple
          ? `${t("file_manager.download", "Download")} (${downloadableFiles.length})`
          : t("file_manager.download", "Download"),
        icon: <Download size={14} />,
        onSelect: () => downloadFiles(downloadableFiles),
      });
    }

    items.push(
      { key: "cut", label: multiple ? `${t("file_manager.cut", "Cut")} (${activeSelection.length})` : t("file_manager.cut", "Cut"), icon: <Scissors size={14} />, separatorBefore: true, onSelect: () => beginClipboard(activeSelection, true) },
      { key: "copy", label: multiple ? `${t("file_manager.copy", "Copy")} (${activeSelection.length})` : t("file_manager.copy", "Copy"), icon: <Copy size={14} />, onSelect: () => beginClipboard(activeSelection, false) },
      { key: "copy-path", label: multiple ? t("file_manager.copy_paths", "Copy paths") : t("file_manager.copy_path", "Copy path"), icon: <Copy size={14} />, onSelect: () => void copyPaths(activeSelection) },
    );

    if (!multiple) {
      if (onCreateShortcutRef.current && uuid) {
        items.push({
          key: "send-desktop-shortcut",
          label: t("terminal.desktop.shortcuts_action.send_to_desktop", "Send to desktop shortcut"),
          icon: <ExternalLink size={14} />,
          separatorBefore: true,
          onSelect: () =>
            onCreateShortcutRef.current?.({
              kind: file.is_dir ? "folder" : "file",
              label: file.name || pathBasename(file.path) || file.path,
              serverUuid: uuid,
              serverName,
              serverOs,
              path: file.path,
            }),
        });
        if (file.is_dir) {
          items.push({
            key: "send-term-shortcut",
            label: t("terminal.desktop.shortcuts_action.send_terminal", "Send terminal shortcut to desktop"),
            icon: <SquareTerminal size={14} />,
            onSelect: () =>
              onCreateShortcutRef.current?.({
                kind: "terminal",
                label: `${serverName || uuid} (${file.name})`,
                serverUuid: uuid,
                serverName,
                serverOs,
                path: file.path,
              }),
          });
        }
      }
      items.push(
        {
          key: "rename",
          label: t("file_manager.rename", "Rename"),
          icon: <Pencil size={14} />,
          separatorBefore: true,
          onSelect: () => {
            setRenamingPath(file.path);
            setRenameValue(file.name);
          },
        },
        {
          key: "properties",
          label: t("file_manager.explorer.properties", "Properties"),
          icon: <Info size={14} />,
          onSelect: () => setPropertiesFile(file),
        },
      );
    }

    items.push({
      key: "delete",
      label: multiple
        ? `${t("file_manager.delete", "Delete")} (${activeSelection.length})`
        : t("file_manager.delete", "Delete"),
      icon: <Trash2 size={14} />,
      destructive: true,
      separatorBefore: true,
      onSelect: () => setPendingDeleteFiles(activeSelection),
    });

    return items;
  }, [
    beginClipboard,
    clipboard,
    contextTarget,
    copyPaths,
    currentPath,
    downloadFiles,
    handleNewTab,
    navigateTo,
    openFile,
    pasteClipboard,
    refreshCurrent,
    selectedFiles,
    selectedPathsSet,
    serverName,
    serverOs,
    t,
    uuid,
  ]);

  const [serverQuery, setServerQuery] = useState("");
  const filteredServerChoices = useMemo(() => {
    const q = serverQuery.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.os.toLowerCase().includes(q) ||
        c.uuid.toLowerCase().includes(q),
    );
  }, [clients, serverQuery]);

  if (!uuid) {
    return (
      <div
        data-explorer-server-picker="true"
        className="flex h-full min-h-0 w-full flex-col items-center justify-center bg-[#181a20]/65 px-6 py-8 text-neutral-200"
      >
        <div className="flex w-full max-w-[560px] flex-col gap-4">
          <div className="flex flex-col items-center gap-1.5 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-[12px] border border-[#e5b567]/30 bg-[#e5b567]/10">
              <HardDrive size={22} className="text-[#e5b567]" />
            </div>
            <h2 className="text-sm font-semibold text-white">
              {t("file_manager.explorer.pick_server", "Select a server to browse")}
            </h2>
            <p className="text-xs text-neutral-400">
              {t("file_manager.explorer.pick_server_desc", "Choose a remote host to open its file system")}
            </p>
          </div>

          {clients.length > 0 && onSelectServer ? (
            <>
              <div className="relative">
                <Search
                  size={13.5}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400"
                />
                <input
                  autoFocus
                  data-explorer-server-search="true"
                  value={serverQuery}
                  onChange={(event) => setServerQuery(event.target.value)}
                  placeholder={t("terminal.desktop.search_servers", "Search servers...")}
                  className="h-9 w-full rounded-[7px] border border-white/[0.12] bg-black/35 pl-9 pr-3 text-xs text-white placeholder-neutral-500 outline-none focus:border-[#55a7e0]"
                />
              </div>
              <div className="grid max-h-[320px] grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                {filteredServerChoices.map((client) => (
                  <button
                    key={client.uuid}
                    type="button"
                    data-explorer-pick-server={client.uuid}
                    onClick={() => onSelectServer(client)}
                    className="flex cursor-pointer items-center gap-3 rounded-[8px] border border-white/[0.08] bg-white/[0.04] px-3 py-2.5 text-left transition-colors hover:border-[#55a7e0]/50 hover:bg-[#55a7e0]/12"
                  >
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[7px] bg-white/[0.06]">
                      <img
                        src={getOSImage(client.os)}
                        alt=""
                        draggable={false}
                        className="h-5 w-5 object-contain"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-medium text-white">
                        {client.name || client.uuid}
                      </div>
                      <div className="truncate text-[10.5px] text-neutral-400">
                        {client.os || client.uuid}
                      </div>
                    </div>
                  </button>
                ))}
                {filteredServerChoices.length === 0 && (
                  <div className="col-span-full flex items-center justify-center gap-2 py-8 text-xs text-neutral-400">
                    <Server size={16} />
                    <span>{t("file_manager.no_results", "No results")}</span>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="py-4 text-center text-xs text-neutral-400">
              {t("terminal.tabs.no_servers", "No servers available")}
            </div>
          )}
        </div>
      </div>
    );
  }

  const displayServerName = serverName?.trim() || uuid;
  const effectiveShowNav = showNavPane && !autoHideSidePanes;
  const effectiveShowDetails = showDetailsPane && !autoHideSidePanes;

  const handleSortChange = (field: ExplorerSortField) => {
    setSortConfig((prev) => nextSortConfig(prev, field));
  };

  const handleToggleColumn = (col: ExplorerColumnKey) => {
    setColumnVisibility((prev) => ({ ...prev, [col]: !prev[col] }));
  };

  return (
    <div
      ref={rootRef}
      data-file-explorer="true"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onMouseEnter={() => { isHoveredRef.current = true; }}
      onMouseLeave={() => { isHoveredRef.current = false; }}
      onMouseDown={(event) => {
        if (!isEditableEventTarget(event.target)) {
          rootRef.current?.focus({ preventScroll: true });
        }
      }}
      onClick={closeContextMenu}
      className="relative flex h-full min-h-0 w-full flex-col bg-[#181a20]/65 text-neutral-100 outline-none"
    >
      {/* Hidden file inputs for files / folder upload */}
      <input
        ref={uploadInputRef}
        type="file"
        className="hidden"
        multiple
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          if (files.length) void uploadFiles(files, uploadTargetRef.current || currentPath);
        }}
      />
      <input
        ref={(el) => {
          uploadFolderInputRef.current = el;
          if (el && !el.hasAttribute("webkitdirectory")) {
            el.setAttribute("webkitdirectory", "");
          }
        }}
        type="file"
        className="hidden"
        multiple
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          if (files.length) void uploadFiles(files, uploadTargetRef.current || currentPath);
        }}
      />

      {/* 1. Windows 11 Style Tab Bar */}
      <ExplorerTabBar
        tabs={tabs}
        activeTabId={activeTab.id}
        serverUuid={uuid}
        serverName={displayServerName}
        serverOs={serverOs}
        clients={clients}
        onSelectServer={onSelectServer}
        onSelectTab={(tabId) => {
          setActiveTabId(tabId);
          const target = tabs.find((item) => item.id === tabId);
          if (target) void loadDirectory(target.path, { silentError: true });
        }}
        onNewTab={() => handleNewTab()}
        onCloseTab={handleCloseTab}
        onReorderTabs={(src, dst) => setTabs((prev) => reorderExplorerTabs(prev, src, dst))}
      />

      {/* 2. Navigation & Address Bar + Search Box */}
      <ExplorerAddressBar
        uuid={uuid}
        path={currentPath}
        history={activeTab.history}
        historyIndex={activeTab.historyIndex}
        loading={isLoadingCurrent}
        pathEditing={pathEditing}
        isBookmarked={isCurrentBookmarked}
        searchQuery={activeTab.filterQuery}
        searchContent={activeTab.searchContent}
        searching={searching}
        hasSearchResult={activeTab.searchResult !== null}
        searchInputRef={searchInputRef}
        listDirectory={fileService.list}
        onPathEditingChange={setPathEditing}
        onNavigate={(dir) => navigateTo(dir)}
        onJumpHistory={jumpHistory}
        onBack={navigateBack}
        onForward={navigateForward}
        onRefresh={() => void refreshCurrent()}
        onCopyPath={() => {
          void copyTextToClipboard(formatClipboardPath(currentPath)).then((ok) => {
            if (ok) toast.success(t("file_manager.copy_path_success", "Path copied"));
          });
        }}
        onToggleBookmark={toggleCurrentBookmark}
        onSelectFile={(file) => void openFile(file)}
        onSearchQueryChange={(q) =>
          updateTab(activeTab.id, (tab) => ({ ...tab, filterQuery: q }))
        }
        onSearchContentChange={(val) =>
          updateTab(activeTab.id, (tab) => ({ ...tab, searchContent: val }))
        }
        onRunSearch={() => void runSearch()}
        onClearSearch={() =>
          updateTab(activeTab.id, (tab) => ({ ...tab, filterQuery: "", searchResult: null }))
        }
        onDropMove={(srcs, dst) => void movePathsToDir(srcs, dst)}
        onDropUpload={(transfer, dst) => {
          const dropped = getDroppedUploadFiles(transfer);
          if (dropped.length > 0) void uploadFiles(dropped, dst);
        }}
      />

      {/* 3. Explorer Command Bar */}
      <ExplorerCommandBar
        compact={isCompact}
        selectionCount={selectedFiles.length}
        hasDownloadableSelection={selectedFiles.some((f) => !f.is_dir)}
        canPaste={Boolean(clipboard)}
        showHidden={showHidden}
        showCheckboxes={showCheckboxes}
        sortConfig={sortConfig}
        viewMode={viewMode}
        columnVisibility={columnVisibility}
        showNavPane={showNavPane}
        showDetailsPane={showDetailsPane}
        onCreateFile={() => setCreatingEntry({ kind: "file", name: "" })}
        onCreateFolder={() => setCreatingEntry({ kind: "folder", name: "" })}
        onCut={() => beginClipboard(selectedFiles, true)}
        onCopy={() => beginClipboard(selectedFiles, false)}
        onPaste={() => void pasteClipboard()}
        onRename={() => {
          if (selectedFile) {
            setRenamingPath(selectedFile.path);
            setRenameValue(selectedFile.name);
          }
        }}
        onDownload={() => downloadFiles(selectedFiles)}
        onUploadFiles={() => {
          uploadTargetRef.current = currentPath;
          uploadInputRef.current?.click();
        }}
        onUploadFolder={() => {
          uploadTargetRef.current = currentPath;
          uploadFolderInputRef.current?.click();
        }}
        onDelete={() => setPendingDeleteFiles(selectedFiles)}
        onOpenTerminal={() => {
          const targetDir = selectedFile?.is_dir ? selectedFile.path : currentPath;
          onOpenTerminal?.(targetDir);
        }}
        onOpenProperties={() => {
          if (selectedFile) setPropertiesFile(selectedFile);
        }}
        onSelectAll={() =>
          setSelectedPaths(visibleFiles.map((f) => f.path), visibleFiles[0]?.path ?? null)
        }
        onInvertSelection={() => {
          const inverted = visibleFiles
            .filter((f) => !selectedPathsSet.has(f.path))
            .map((f) => f.path);
          setSelectedPaths(inverted, inverted[0] ?? null);
        }}
        onSortChange={handleSortChange}
        onToggleFoldersFirst={() =>
          setSortConfig((prev) => ({ ...prev, foldersFirst: !prev.foldersFirst }))
        }
        onViewModeChange={setViewMode}
        onToggleHidden={() => setShowHidden((v) => !v)}
        onToggleCheckboxes={() => setShowCheckboxes((v) => !v)}
        onToggleColumn={handleToggleColumn}
        onToggleNavPane={() => setShowNavPane((v) => !v)}
        onToggleDetailsPane={() => setShowDetailsPane((v) => !v)}
      />

      {/* 4. Main Three-Pane Body */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {effectiveShowNav && (
          <>
            <ExplorerNavPane
              uuid={uuid}
              serverName={displayServerName}
              serverOs={serverOs}
              currentPath={currentPath}
              bookmarks={bookmarks}
              showHidden={showHidden}
              refreshSignal={localRefreshTick}
              fileService={fileService}
              width={navPaneWidth}
              onNavigate={(p) => navigateTo(p)}
              onOpenInNewTab={(p) => handleNewTab(p)}
              onAddBookmark={addBookmark}
              onRemoveBookmark={removeBookmark}
              onMovePathsToDir={(srcs, dst) => void movePathsToDir(srcs, dst)}
            />
            <div
              onMouseDown={(event) => startPaneResize("nav", event)}
              className="w-1 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-[#55a7e0]/50"
              aria-hidden="true"
            />
          </>
        )}

        <ExplorerContentView
          uuid={uuid}
          serverName={serverName}
          serverOs={serverOs}
          currentPath={currentPath}
          files={visibleFiles}
          loading={isLoadingCurrent}
          viewMode={viewMode}
          sortConfig={sortConfig}
          columnWidths={columnWidths}
          columnVisibility={columnVisibility}
          selectedPathsSet={selectedPathsSet}
          showCheckboxes={showCheckboxes}
          cutPathsSet={cutPathsSet}
          creatingEntry={creatingEntry}
          renamingPath={renamingPath}
          renameValue={renameValue}
          searchQuery={activeTab.filterQuery}
          searchResult={activeTab.searchResult}
          dragTarget={dragTarget}
          internalDragActive={internalDragActive}
          marqueeRect={marqueeRect}
          marqueeActiveRef={marqueeActiveRef}
          marqueeTrackingRef={marqueeTrackingRef}
          containerRef={contentContainerRef}
          onStartMarquee={startMarqueeSelection}
          onConsumeMarqueeClick={consumeJustMarqueeSelected}
          onClearSelection={clearSelection}
          onSelectFile={handleSelectFile}
          onToggleSelectFile={(file) => {
            const exists = selectedPathsSet.has(file.path);
            const next = exists
              ? activeTab.selectedPaths.filter((p) => p !== file.path)
              : [...activeTab.selectedPaths, file.path];
            setSelectedPaths(next, next.at(-1) ?? null);
          }}
          onToggleSelectAll={() => {
            if (visibleFiles.length > 0 && selectedFiles.length === visibleFiles.length) {
              clearSelection();
            } else {
              setSelectedPaths(visibleFiles.map((f) => f.path), visibleFiles[0]?.path ?? null);
            }
          }}
          onOpenFile={(file) => void openFile(file)}
          onOpenSearchMatch={(match) => void openSearchMatch(match)}
          onSortChange={handleSortChange}
          onColumnResize={(col, nextWidth) =>
            setColumnWidths((prev) => ({ ...prev, [col]: nextWidth }))
          }
          onCreatingNameChange={(name) =>
            setCreatingEntry((prev) => (prev ? { ...prev, name } : null))
          }
          onSubmitCreate={() => void submitCreate()}
          onCancelCreate={() => setCreatingEntry(null)}
          onRenameValueChange={setRenameValue}
          onSubmitRename={() => void submitRename()}
          onCancelRename={() => {
            setRenamingPath(null);
            setRenameValue("");
          }}
          onStartInternalDrag={(file, pointer) => {
            const dragFiles = selectedPathsSet.has(file.path) ? selectedFiles : [file];
            const srcs = dragFiles.map((f) => f.path);
            internalDragPathsRef.current = srcs;
            setInternalDragActive(true);
            setDragPreviewState({
              files: dragFiles,
              startX: pointer.x,
              startY: pointer.y,
            });
            return srcs;
          }}
          onGetDragFiles={(file) =>
            selectedPathsSet.has(file.path) ? selectedFiles : [file]
          }
          onClearInternalDrag={() => {
            internalDragPathsRef.current = null;
            setInternalDragActive(false);
            setDragPreviewState(null);
            setDragTarget(null);
          }}
          onDragTargetChange={setDragTarget}
          onDropMove={(srcs, dst) => void movePathsToDir(srcs, dst)}
          onDropUpload={(transfer, dst) => {
            const dropped = getDroppedUploadFiles(transfer);
            if (dropped.length > 0) void uploadFiles(dropped, dst);
          }}
          onContextMenuItem={(event, file) => {
            if (!selectedPathsSet.has(file.path)) {
              setSelectedPaths([file.path], file.path);
            }
            setContextTarget(file);
            openContextMenu(event);
          }}
          onContextMenuBlank={(event) => {
            setContextTarget(null);
            openContextMenu(event);
          }}
          onNavigateParent={() => navigateTo(pathDirname(currentPath))}
          onPreloadEditor={() => void preloadFileEditorDialog()}
        />

        {effectiveShowDetails && (
          <>
            <div
              onMouseDown={(event) => startPaneResize("details", event)}
              className="w-1 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-[#55a7e0]/50"
              aria-hidden="true"
            />
            <ExplorerDetailsPane
              uuid={uuid}
              currentPath={currentPath}
              allFiles={currentFiles}
              selectedFiles={selectedFiles}
              width={detailsPaneWidth}
              fileService={fileService}
              onClose={() => setShowDetailsPane(false)}
              onOpenFile={(file) => void openFile(file)}
              onDownload={downloadFiles}
              onCopyPath={(items) => void copyPaths(items)}
              onOpenProperties={setPropertiesFile}
            />
          </>
        )}
      </div>

      {/* 5. Bottom Status Bar */}
      <ExplorerStatusBar
        totalCount={visibleFiles.length}
        selectedFiles={selectedFiles}
        clipboard={clipboard}
        viewMode={viewMode}
        loading={isLoadingCurrent}
        onViewModeChange={setViewMode}
        onClearClipboard={() => setClipboard(null)}
      />

      {/* Upload Progress */}
      <TerminalUploadProgress progress={uploadProgress} onCancel={cancelUpload} />

      {/* Custom Windows 11-style floating drag preview */}
      {uuid && dragPreviewState && (
        <ExplorerDragPreview
          uuid={uuid}
          files={dragPreviewState.files}
          startX={dragPreviewState.startX}
          startY={dragPreviewState.startY}
          onEnd={() => {
            internalDragPathsRef.current = null;
            setInternalDragActive(false);
            setDragPreviewState(null);
            setDragTarget(null);
          }}
        />
      )}

      {/* Properties Dialog */}
      <ExplorerPropertiesDialog
        file={propertiesFile}
        submitting={submitting}
        onClose={() => setPropertiesFile(null)}
        onApply={applyProperties}
      />

      {/* Delete Confirm Dialog */}
      <ConfirmDialog
        open={pendingDeleteFiles.length > 0}
        title={t("file_manager.delete", "Delete")}
        description={
          pendingDeleteFiles.length > 1
            ? t("file_manager.confirm_delete_multiple", {
                count: pendingDeleteFiles.length,
                defaultValue: `Delete ${pendingDeleteFiles.length} items?`,
              })
            : t("file_manager.confirm_delete", {
                name: pendingDeleteFiles[0]?.name ?? "",
                defaultValue: `Delete ${pendingDeleteFiles[0]?.name ?? "this item"}?`,
              })
        }
        confirmLabel={t("common.delete", "Delete")}
        cancelLabel={t("common.cancel", "Cancel")}
        destructive
        submitting={submitting}
        onConfirm={() => void runPendingDelete()}
        onCancel={() => setPendingDeleteFiles([])}
      />

      {/* Context Menu */}
      <FileContextMenu
        open={contextMenuOpen}
        position={contextMenuPosition}
        items={contextMenuItems}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) closeContextMenu();
        }}
      />
    </div>
  );
}

export default FileExplorerWindow;
