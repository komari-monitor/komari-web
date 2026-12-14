import Loading from "@/components/loading";
import { Checkbox, DropdownMenu } from "@radix-ui/themes";
import type {
  DragEvent as ReactDragEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
} from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Bookmark,
  Check,
  Code2,
  Copy,
  ClipboardCopy,
  Download,
  Ellipsis,
  Eye,
  EyeOff,
  FileCode2,
  FilePlus2,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  HardDrive,
  KeyRound,
  Link2,
  Pencil,
  RefreshCw,
  Scissors,
  Search,
  Server,
  Star,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { getOSImage } from "@/utils/osImageHelper";
import {
  Suspense,
  useCallback,
  lazy,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { AnimatePresence, motion } from "motion/react";
import { AnimatedNumber } from "@/components/motion";
import {
  CONTENT_MOTION,
  CONTROL_MOTION,
  MOTION_SPRING,
  MOTION_TRANSITION,
} from "@/lib/motion";
import { useRemoteFileService } from "./useRemoteFileService";
import ConfirmDialog from "./ConfirmDialog";
import { FileContextMenu, useContextMenu, type ContextMenuItemConfig } from "./FileContextMenu";
import PathBreadcrumbs from "./PathBreadcrumbs";
import { FileTypeIcon } from "./fileIcons";
import {
  isHiddenFileName,
  selectFilenameStem,
  sortRemoteFilesBy,
  type FileSortConfig,
  type FileSortField,
} from "./fileBrowserUtils";
import TerminalDialog from "./TerminalDialog";
import TerminalUploadProgress from "./TerminalUploadProgress";
import WorkbenchLoadingShell from "./WorkbenchLoadingShell";
import { preloadFileEditorDialog } from "./preloadWorkbench";
import { Skeletonize, skeletonText } from "@/components/ui/skeleton";

/** 目录加载中的占位行（文件名宽度，按数字宽计） */
const FILE_PLACEHOLDER_ROWS = [14, 10, 18, 12, 9, 16];
import {
  formatFileDate,
  formatFileSize,
  formatClipboardPath,
  fileDownloadUrl,
  copyTextToClipboard,
  getClipboardUploadFiles,
  getDroppedUploadFiles,
  isEditableEventTarget,
  joinRemotePath,
  normalizeRemotePath,
  remoteBasename,
  remoteDirname,
  resolveSymlinkTargetPath,
  sortRemoteFiles,
  type RemoteFileInfo,
  type RemoteSearchMatch,
  type RemoteSearchResult,
} from "./fileManagerApi";
import { useRemoteFileUpload } from "./useRemoteFileUpload";
import { useMarqueeSelection } from "./useMarqueeSelection";
import type { TerminalSettings } from "./terminalDefaults";

const FileEditorDialog = lazy(preloadFileEditorDialog);

interface FileManagerPanelProps {
  uuid: string | null;
  open?: boolean;
  initialCwd?: string;
  serverName?: string;
  serverOs?: string;
  terminalSettings?: TerminalSettings;
}

type FileAction =
  | "rename"
  | "permissions";

type CreatingEntry = {
  kind: "file" | "folder";
  name: string;
};

type DragTarget =
  | { kind: "blank" }
  | { kind: "directory"; path: string };

const isWithinRemoteDirectory = (path: string, directory: string) => {
  const source = normalizeRemotePath(path).replace(/\/$/, "");
  const target = normalizeRemotePath(directory).replace(/\/$/, "");
  if (source.toLowerCase() === target.toLowerCase()) return false;
  return source.toLowerCase().startsWith(`${target}/`.toLowerCase());
};

const isInvalidMoveDestination = (source: string, destination: string) => {
  const normalizedSource = normalizeRemotePath(source).replace(/\/$/, "");
  const normalizedDestination = normalizeRemotePath(destination).replace(/\/$/, "");
  return normalizedSource.toLowerCase() === normalizedDestination.toLowerCase()
    || isWithinRemoteDirectory(destination, source);
};

const encodeRemoteDragPaths = (paths: string[]) =>
  `komari-remote-paths:${JSON.stringify(paths)}`;

const decodeRemoteDragPaths = (value: string): string[] | null => {
  if (!value.startsWith("komari-remote-paths:")) return null;
  try {
    const paths = JSON.parse(value.slice("komari-remote-paths:".length));
    return Array.isArray(paths) ? paths.filter((path): path is string => typeof path === "string") : null;
  } catch {
    return null;
  }
};

type ClipboardState = {
  paths: string[];
  cut: boolean;
} | null;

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
    // 忽略隐私模式或配额限制
  }
}

const toolbarButton =
  "km-pressable inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[4px] border-0 bg-transparent text-[#c8c8c8] transition-colors hover:bg-white/10 hover:text-white disabled:cursor-default disabled:opacity-35";

const FileManagerPanel = ({
  uuid,
  open = true,
  initialCwd,
  serverName,
  serverOs,
  terminalSettings,
}: FileManagerPanelProps) => {
  const { t } = useTranslation();
  const fileService = useRemoteFileService(uuid ?? "");
  const [currentPath, setCurrentPath] = useState("");
  const [pathEditing, setPathEditing] = useState(false);
  const [files, setFiles] = useState<RemoteFileInfo[]>([]);
  const [sortConfig, setSortConfig] = useState<FileSortConfig>({ field: "name", direction: "asc" });
  const [showHidden, setShowHidden] = useState(true);
  const [bookmarks, setBookmarks] = useState<string[]>(() => loadBookmarks(uuid));
  const historyRef = useRef<string[]>([]);
  const historyIndexRef = useRef(-1);
  const [historyNav, setHistoryNav] = useState({ back: false, forward: false });
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const selectedPathsRef = useRef<Set<string>>(new Set());
  const lastSelectedIndexRef = useRef(-1);
  const [loading, setLoading] = useState(false);
  const [action, setAction] = useState<FileAction | null>(null);
  const [actionFile, setActionFile] = useState<RemoteFileInfo | null>(null);
  const [pendingDeleteFiles, setPendingDeleteFiles] = useState<RemoteFileInfo[]>([]);
  const [creatingEntry, setCreatingEntry] = useState<CreatingEntry | null>(null);
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [modeValue, setModeValue] = useState("0755");
  const [ownerValue, setOwnerValue] = useState("");
  const [groupValue, setGroupValue] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchContent, setSearchContent] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchResult, setSearchResult] = useState<RemoteSearchResult | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorFile, setEditorFile] = useState<RemoteFileInfo | null>(null);
  const [editorLine, setEditorLine] = useState(1);
  const [refreshToken, setRefreshToken] = useState(0);
  const pathCacheRef = useRef<Map<string, string>>(new Map());
  const openedUuidsRef = useRef<Set<string>>(new Set());
  const loadedUuidRef = useRef<string | null>(null);
  const initialCwdRef = useRef(initialCwd);
  initialCwdRef.current = initialCwd;
  const [contextTarget, setContextTarget] = useState<RemoteFileInfo | null>(null);
  const [dragTarget, setDragTarget] = useState<DragTarget | null>(null);
  const [internalDrag, setInternalDrag] = useState<string[] | null>(null);
  const internalDragPathsRef = useRef<string[] | null>(null);

  const { contextMenuPosition, contextMenuOpen, openContextMenu, closeContextMenu } = useContextMenu();
  const [clipboardSource, setClipboardSource] = useState<ClipboardState>(null);

  const requestVersionRef = useRef(0);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const isHoveredRef = useRef(false);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const uploadTargetRef = useRef("");
  const listRef = useRef<HTMLDivElement | null>(null);

  const visibleFiles = useMemo(() => {
    const q = !searchResult ? searchQuery.trim().toLowerCase() : "";
    const filtered = files.filter((file) => {
      if (!showHidden && isHiddenFileName(file.name)) return false;
      if (q && !file.name.toLowerCase().includes(q)) return false;
      return true;
    });
    return sortRemoteFilesBy(filtered, sortConfig);
  }, [files, searchQuery, searchResult, showHidden, sortConfig]);

  const cutPathsSet = useMemo(
    () => (clipboardSource?.cut ? new Set(clipboardSource.paths) : null),
    [clipboardSource],
  );

  const selectedFiles = visibleFiles.filter((file) => selectedPathsRef.current.has(file.path));
  const selectedFile = selectedFiles.length === 1 ? selectedFiles[0] : null;

  const clearSelection = useCallback(() => {
    selectedPathsRef.current = new Set();
    setSelectedPath(null);
    lastSelectedIndexRef.current = -1;
  }, []);

  const setSelectedOnly = useCallback((path: string | null) => {
    selectedPathsRef.current = new Set(path ? [path] : []);
    setSelectedPath(path);
    lastSelectedIndexRef.current = path ? visibleFiles.findIndex((file) => file.path === path) : -1;
  }, [visibleFiles]);

  const handleSelect = useCallback((file: RemoteFileInfo, event: ReactMouseEvent<HTMLDivElement>) => {
    const index = visibleFiles.findIndex((item) => item.path === file.path);
    const toggle = event.ctrlKey || event.metaKey;
    if (event.shiftKey && selectedPath && lastSelectedIndexRef.current >= 0) {
      const [start, end] = index < lastSelectedIndexRef.current
        ? [index, lastSelectedIndexRef.current]
        : [lastSelectedIndexRef.current, index];
      const next = new Set(toggle ? selectedPathsRef.current : []);
      for (let i = start; i <= end; i++) next.add(visibleFiles[i].path);
      selectedPathsRef.current = next;
      setSelectedPath(file.path);
      return;
    }
    if (toggle) {
      const next = new Set(selectedPathsRef.current);
      if (!next.delete(file.path)) next.add(file.path);
      selectedPathsRef.current = next;
      setSelectedPath(next.size ? file.path : null);
      lastSelectedIndexRef.current = index;
      return;
    }
    setSelectedOnly(file.path);
  }, [visibleFiles, selectedPath, setSelectedOnly]);

  const {
    marqueeRect,
    marqueeActiveRef,
    marqueeTrackingRef,
    startMarqueeSelection,
    consumeJustMarqueeSelected,
  } = useMarqueeSelection({
    containerRef: listRef,
    itemSelector: "[data-file-path]",
    ignoreSelector: "[data-file-path],[data-parent-entry],[data-create-entry],button,input,textarea,select",
    getItemKey: (element) => element.dataset.filePath ?? null,
    getSelectedPaths: () => selectedPathsRef.current,
    onDragStart: closeContextMenu,
    onSelectionChange: (next) => {
      selectedPathsRef.current = next;
      const firstPath = next.size ? String(next.values().next().value) : null;
      setSelectedPath(firstPath);
      lastSelectedIndexRef.current = firstPath ? files.findIndex((file) => file.path === firstPath) : -1;
    },
    disabled: Boolean(searchResult),
  });

  const downloadFile = useCallback(
    (file: RemoteFileInfo) => {
      if (!uuid || file.is_dir) return;
      const anchor = document.createElement("a");
      anchor.href = fileDownloadUrl(uuid, file.path);
      anchor.download = file.name;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    },
    [uuid],
  );

  const loadDirectory = useCallback(
    async (
      path: string,
      options?: { recordHistory?: boolean; silentError?: boolean },
    ): Promise<"ok" | "error" | "stale"> => {
      if (!uuid) return "stale";
      const version = ++requestVersionRef.current;
      setLoading(true);
      let items: RemoteFileInfo[] = [];
      try {
        items = await fileService.list(path);
        if (requestVersionRef.current !== version) return "stale";
        const normalized = normalizeRemotePath(path);
        setFiles(sortRemoteFiles(items));
        setCurrentPath(normalized);
        if (uuid) pathCacheRef.current.set(uuid, normalized);
        if (options?.recordHistory !== false) {
          const stack = historyRef.current;
          const idx = historyIndexRef.current;
          if (stack[idx] !== normalized) {
            const nextStack = [...stack.slice(0, idx + 1), normalized].slice(-50);
            historyRef.current = nextStack;
            historyIndexRef.current = nextStack.length - 1;
          }
          setHistoryNav({
            back: historyIndexRef.current > 0,
            forward: historyIndexRef.current < historyRef.current.length - 1,
          });
        }
        selectedPathsRef.current = new Set();
        setSelectedPath(null);
        setSearchResult(null);
        return "ok";
      } catch (error) {
        if (requestVersionRef.current !== version) {
          return "stale";
        }
        if (!options?.silentError) {
          toast.error(error instanceof Error ? error.message : t("file_manager.load_failed", "Failed to load directory"));
        }
        return "error";
      } finally {
        if (requestVersionRef.current === version) setLoading(false);
      }
    },
    [fileService, t, uuid],
  );

  const navigateBack = useCallback(() => {
    if (historyIndexRef.current <= 0) return;
    historyIndexRef.current -= 1;
    const target = historyRef.current[historyIndexRef.current];
    setHistoryNav({
      back: historyIndexRef.current > 0,
      forward: historyIndexRef.current < historyRef.current.length - 1,
    });
    if (target) void loadDirectory(target, { recordHistory: false });
  }, [loadDirectory]);

  const navigateForward = useCallback(() => {
    if (historyIndexRef.current >= historyRef.current.length - 1) return;
    historyIndexRef.current += 1;
    const target = historyRef.current[historyIndexRef.current];
    setHistoryNav({
      back: historyIndexRef.current > 0,
      forward: historyIndexRef.current < historyRef.current.length - 1,
    });
    if (target) void loadDirectory(target, { recordHistory: false });
  }, [loadDirectory]);

  const isCurrentBookmarked = Boolean(currentPath && bookmarks.includes(currentPath));
  const toggleCurrentBookmark = useCallback(() => {
    if (!currentPath) return;
    setBookmarks((prev) => {
      const exists = prev.includes(currentPath);
      const next = exists
        ? prev.filter((item) => item !== currentPath)
        : [currentPath, ...prev].slice(0, 12);
      saveBookmarks(uuid, next);
      toast.success(
        exists
          ? t("file_manager.bookmark_removed", "Bookmark removed")
          : t("file_manager.bookmark_added", "Directory bookmarked"),
      );
      return next;
    });
  }, [currentPath, t, uuid]);

  useEffect(() => {
    if (!uuid) {
      loadedUuidRef.current = null;
      requestVersionRef.current += 1;
      setBookmarks([]);
      setPathEditing(false);
      historyRef.current = [];
      historyIndexRef.current = -1;
      setHistoryNav({ back: false, forward: false });
      setCurrentPath("");
      setFiles([]);
      selectedPathsRef.current = new Set();
      setSelectedPath(null);
      setSearchResult(null);
      return;
    }

    // 侧边栏尚未为当前主机首次打开时暂不预加载 `/`（避免提前锁定 pathCacheRef）
    if (!open) {
      if (!openedUuidsRef.current.has(uuid)) {
        loadedUuidRef.current = null;
        requestVersionRef.current += 1;
        setBookmarks(loadBookmarks(uuid));
        setPathEditing(false);
        historyRef.current = [];
        historyIndexRef.current = -1;
        setHistoryNav({ back: false, forward: false });
        setCurrentPath("");
        setFiles([]);
        selectedPathsRef.current = new Set();
        setSelectedPath(null);
        setSearchResult(null);
      }
      return;
    }

    if (loadedUuidRef.current === uuid) {
      return;
    }
    loadedUuidRef.current = uuid;

    requestVersionRef.current += 1;
    setBookmarks(loadBookmarks(uuid));
    setPathEditing(false);
    historyRef.current = [];
    historyIndexRef.current = -1;
    setHistoryNav({ back: false, forward: false });
    const cachedPath = pathCacheRef.current.get(uuid);
    if (cachedPath) {
      setCurrentPath(cachedPath);
      setFiles([]);
      selectedPathsRef.current = new Set();
      setSelectedPath(null);
      setSearchResult(null);
      void loadDirectory(cachedPath);
      return;
    }

    openedUuidsRef.current.add(uuid);
    const candidateCwd = initialCwdRef.current?.trim() ?? "";
    const hasValidCwd =
      candidateCwd.startsWith("/") || /^[A-Za-z]:[\\/]/.test(candidateCwd);
    setCurrentPath("");
    setFiles([]);
    selectedPathsRef.current = new Set();
    setSelectedPath(null);
    setSearchResult(null);

    if (hasValidCwd) {
      const normalizedCwd = normalizeRemotePath(candidateCwd);
      void loadDirectory(normalizedCwd, { silentError: true }).then((status) => {
        if (status === "error") {
          void loadDirectory("/");
        }
      });
      return;
    }
    void loadDirectory("/");
  }, [loadDirectory, open, uuid]);

  const refreshCurrentDirectory = useCallback(async () => {
    const targetPath = normalizeRemotePath(currentPath || "/");
    await loadDirectory(targetPath, { recordHistory: false });
  }, [currentPath, loadDirectory]);

  const refresh = useCallback(async () => {
    await refreshCurrentDirectory();
    setRefreshToken((value) => value + 1);
  }, [refreshCurrentDirectory]);

  const { uploadProgress, uploadFiles, uploadBlob, cancelUpload } = useRemoteFileUpload(
    uuid,
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  const openFile = useCallback(async (file: RemoteFileInfo, line = 1, depth = 0) => {
    if (!uuid) return;
    if (depth > 4) return;
    if (file.is_symlink && file.target) {
      const targetPath = resolveSymlinkTargetPath(file);
      if (!targetPath) return;
      try {
        const target = await fileService.stat(targetPath);
        await openFile(target, line, depth + 1);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t("file_manager.load_failed", "Failed to load file"));
      }
      return;
    }
    if (file.is_dir) {
      await loadDirectory(file.path);
      return;
    }
    setEditorFile(file);
    setEditorLine(line);
    setEditorOpen(true);
  }, [fileService, loadDirectory, t, uuid]);

  const beginAction = useCallback((nextAction: FileAction, explicitFile: RemoteFileInfo | null = selectedFile) => {
    setAction(nextAction);
    setActionFile(
      nextAction === "permissions" ? explicitFile : null,
    );
    if (nextAction === "permissions" && explicitFile) {
      setModeValue(explicitFile.mode_octal || "0755");
      setOwnerValue(explicitFile.owner || (explicitFile.uid >= 0 ? String(explicitFile.uid) : ""));
      setGroupValue(explicitFile.group || (explicitFile.gid >= 0 ? String(explicitFile.gid) : ""));
    }
  }, [selectedFile]);

  const beginClipboard = useCallback((filesToCopy: RemoteFileInfo[], cut: boolean) => {
    if (filesToCopy.length === 0) return;
    setClipboardSource({ paths: filesToCopy.map((file) => file.path), cut });
  }, []);

  const downloadFiles = useCallback((filesToDownload: RemoteFileInfo[]) => {
    filesToDownload
      .filter((file) => !file.is_dir)
      .forEach((file, index) => {
        window.setTimeout(() => downloadFile(file), index * 180);
      });
  }, [downloadFile]);

  const moveSelectedPaths = useCallback(async (sourcePaths: string[], destination: string) => {
    const movedPaths = sourcePaths.filter((source) => {
      const targetPath = joinRemotePath(destination, remoteBasename(source));
      return targetPath !== source && !isInvalidMoveDestination(source, destination);
    });
    if (movedPaths.length === 0) {
      setInternalDrag(null);
      setDragTarget(null);
      return;
    }

    setSubmitting(true);
    try {
      for (const source of movedPaths) {
        const targetPath = joinRemotePath(destination, remoteBasename(source));
        await fileService.move(source, targetPath);
      }
      if (clipboardSource?.cut) {
        const remaining = clipboardSource.paths.filter((source) => !movedPaths.includes(source));
        setClipboardSource(remaining.length > 0 ? { ...clipboardSource, paths: remaining } : null);
      }
      await refresh();
      selectedPathsRef.current = new Set();
      setSelectedPath(null);
      toast.success(t("file_manager.action_success", "File operation completed"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("file_manager.action_failed", "File operation failed"));
      await refresh();
    } finally {
      setSubmitting(false);
      setInternalDrag(null);
      setDragTarget(null);
    }
    internalDragPathsRef.current = null;
  }, [clipboardSource, fileService, refresh, t]);

  const renameSelected = useCallback(() => {
    if (!selectedFile) return;
    setRenamingPath(selectedFile.path);
    setRenameValue(selectedFile.name);
  }, [selectedFile]);

  const submitInlineRename = useCallback(async () => {
    const file = files.find((item) => item.path === renamingPath);
    const name = renameValue.trim();
    setRenamingPath(null);
    if (!uuid || !file || !name || name === file.name) return;
    setSubmitting(true);
    try {
      await fileService.move(file.path, joinRemotePath(remoteDirname(file.path), name));
      await refresh();
      toast.success(t("file_manager.action_success", "File operation completed"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("file_manager.action_failed", "File operation failed"));
      await refresh();
    } finally {
      setSubmitting(false);
    }
  }, [fileService, files, refresh, renameValue, renamingPath, t, uuid]);

  const cancelInlineRename = useCallback(() => {
    setRenamingPath(null);
    setRenameValue("");
  }, []);

  const pasteClipboard = useCallback(async () => {
    if (!uuid || !clipboardSource) return;
    setSubmitting(true);
    try {
      for (const source of clipboardSource.paths) {
        const target = joinRemotePath(currentPath, remoteBasename(source));
        if (target.toLowerCase() === source.toLowerCase()) continue;
        if (clipboardSource.cut) {
          await fileService.move(source, target);
        } else {
          await fileService.copy(source, target);
        }
      }
      if (clipboardSource.cut) setClipboardSource(null);
      await refresh();
      toast.success(t("file_manager.action_success", "File operation completed"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("file_manager.action_failed", "File operation failed"));
      await refresh();
    } finally {
      setSubmitting(false);
    }
  }, [clipboardSource, currentPath, fileService, refresh, t, uuid]);

  // 在文件管理区域使用 Ctrl/Cmd+V 粘贴系统剪贴板中的文件或图像，直接上传到当前目录
  useEffect(() => {
    if (!uuid || editorOpen || action !== null || pendingDeleteFiles.length > 0) return;
    const handlePaste = (event: ClipboardEvent) => {
      if (event.defaultPrevented) return;
      const panel = panelRef.current;
      if (!panel) return;
      const rect = panel.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      const activeEl = document.activeElement;
      if (isEditableEventTarget(event.target) || isEditableEventTarget(activeEl)) return;

      const focusedInside = Boolean(activeEl && panel.contains(activeEl));
      const bodyFocused =
        !activeEl || activeEl === document.body || activeEl === document.documentElement;
      if (!focusedInside && !(isHoveredRef.current && bodyFocused)) return;

      const existingNames = new Set(files.map((item) => item.name));
      const pastedFiles = getClipboardUploadFiles(event.clipboardData, existingNames);
      if (pastedFiles.length > 0) {
        event.preventDefault();
        closeContextMenu();
        const targetDir = normalizeRemotePath(currentPath || "/");
        if (pastedFiles.length === 1) {
          toast.info(
            t("file_manager.paste_uploading", {
              name: pastedFiles[0].name,
              defaultValue: `Uploading ${pastedFiles[0].name}`,
            }),
          );
        } else {
          toast.info(
            t("file_manager.paste_uploading_multiple", {
              count: pastedFiles.length,
              defaultValue: `Uploading ${pastedFiles.length} pasted files`,
            }),
          );
        }
        void uploadFiles(pastedFiles, targetDir);
        return;
      }

      if (clipboardSource) {
        event.preventDefault();
        closeContextMenu();
        void pasteClipboard();
      }
    };
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [
    action,
    clipboardSource,
    closeContextMenu,
    currentPath,
    editorOpen,
    files,
    pasteClipboard,
    pendingDeleteFiles.length,
    t,
    uploadFiles,
    uuid,
  ]);

  const startCreate = useCallback((kind: "file" | "folder") => {
    setAction(null);
    setActionFile(null);
    setCreatingEntry({ kind, name: "" });
  }, []);

  const openUpload = useCallback((destination: string) => {
    uploadTargetRef.current = destination;
    uploadInputRef.current?.click();
  }, []);

  const submitCreate = useCallback(async () => {
    const entry = creatingEntry;
    const name = entry?.name.trim();
    setCreatingEntry(null);
    if (!uuid || !entry || !name || !currentPath) return;
    const path = joinRemotePath(currentPath, name);
    setSubmitting(true);
    try {
      if (entry.kind === "file") {
        if (!(await uploadBlob(new Blob(), path, { silent: true }))) {
          throw new Error(t("file_manager.upload_failed", "Upload failed"));
        }
      } else {
        await fileService.mkdir(path);
      }
      await refresh();
      selectedPathsRef.current = new Set([path]);
      setSelectedPath(path);
      toast.success(t("file_manager.action_success", "File operation completed"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("file_manager.action_failed", "File operation failed"));
      await refresh();
    } finally {
      setSubmitting(false);
    }
  }, [creatingEntry, currentPath, fileService, refresh, t, uploadBlob, uuid]);

  const cancelCreate = useCallback(() => {
    setCreatingEntry(null);
  }, []);

  const copySelectedPaths = useCallback(async (files: RemoteFileInfo[]) => {
    const copied = await copyTextToClipboard(files.map((file) => formatClipboardPath(file.path)).join("\n"));
    if (copied) {
      toast.success(t("file_manager.copy_path_success", "Path copied"));
    } else {
      toast.error(t("file_manager.copy_path_failed", "Could not copy path"));
    }
  }, [t]);

  const buildContextMenuItems = useCallback(
    (file: RemoteFileInfo | null): ContextMenuItemConfig[] => {
      if (!file) {
        return [
          { key: "new-file", label: t("file_manager.new_file", "New File"), icon: <FilePlus2 size={14} />, onSelect: () => startCreate("file") },
          { key: "new-folder", label: t("file_manager.new_folder", "New Folder"), icon: <FolderPlus size={14} />, onSelect: () => startCreate("folder") },
          { key: "upload", label: t("file_manager.upload", "Upload"), icon: <Upload size={14} />, onSelect: () => openUpload(currentPath) },
          { key: "paste", label: clipboardSource ? (clipboardSource.cut ? t("file_manager.move_here", "Move here") : t("file_manager.copy_here", "Copy here")) : t("file_manager.paste", "Paste"), icon: <ClipboardCopy size={14} />, disabled: !clipboardSource, onSelect: () => void pasteClipboard() },
          { key: "refresh", label: t("common.refresh", "Refresh"), icon: <RefreshCw size={14} />, separatorBefore: true, onSelect: () => void refresh() },
        ];
      }
      const activeSelection = selectedPathsRef.current.has(file.path)
        ? selectedFiles
        : [file];
      const multiple = activeSelection.length > 1;
      return [
        ...(file.is_dir
          ? [
              { key: "open-folder", label: t("file_manager.open", "Open"), icon: <FolderOpen size={14} />, onSelect: () => void loadDirectory(file.path) },
              { key: "upload", label: t("file_manager.upload", "Upload"), icon: <Upload size={14} />, onSelect: () => openUpload(file.path) },
              { key: "refresh-directory", label: t("common.refresh", "Refresh"), icon: <RefreshCw size={14} />, separatorBefore: true, onSelect: () => void loadDirectory(file.path) },
            ]
          : [
              ...(multiple ? [] : [
                { key: "open-editor", label: t("file_manager.open_in_editor", "Open in editor"), icon: <FileCode2 size={14} />, onSelect: () => openFile(file) },
              ]),
              { key: "download", label: multiple ? `${t("file_manager.download", "Download")} (${activeSelection.filter((item) => !item.is_dir).length})` : t("file_manager.download", "Download"), icon: <Download size={14} />, disabled: !activeSelection.some((item) => !item.is_dir), onSelect: () => downloadFiles(activeSelection) },
            ]),
        { key: "copy", label: multiple ? `${t("file_manager.copy", "Copy")} (${activeSelection.length})` : t("file_manager.copy", "Copy"), icon: <ClipboardCopy size={14} />, separatorBefore: true, onSelect: () => beginClipboard(activeSelection, false) },
        { key: "copy-path", label: multiple ? t("file_manager.copy_paths", "Copy paths") : t("file_manager.copy_path", "Copy path"), icon: <Copy size={14} />, onSelect: () => void copySelectedPaths(activeSelection) },
        { key: "cut", label: multiple ? `${t("file_manager.cut", "Cut")} (${activeSelection.length})` : t("file_manager.cut", "Cut"), icon: <Scissors size={14} />, onSelect: () => beginClipboard(activeSelection, true) },
        ...(!file.is_dir ? [] : [
          { key: "paste", label: clipboardSource ? (clipboardSource.cut ? t("file_manager.move_here", "Move here") : t("file_manager.copy_here", "Copy here")) : t("file_manager.paste", "Paste"), icon: <FolderInput size={14} />, disabled: !clipboardSource, onSelect: () => void pasteClipboard() },
        ]),
        ...(multiple ? [] : [
          { key: "rename", label: t("file_manager.rename", "Rename"), icon: <Pencil size={14} />, separatorBefore: true, onSelect: () => {
            setRenamingPath(file.path);
            setRenameValue(file.name);
          } },
          { key: "permissions", label: t("file_manager.permissions", "Permissions"), icon: <KeyRound size={14} />, onSelect: () => beginAction("permissions", file) },
        ]),
        { key: "delete", label: multiple ? `${t("file_manager.delete", "Delete")} (${activeSelection.length})` : t("file_manager.delete", "Delete"), icon: <Trash2 size={14} />, destructive: true, separatorBefore: true, onSelect: () => setPendingDeleteFiles(activeSelection) },
      ];
    },
    [beginAction, beginClipboard, clipboardSource, copySelectedPaths, currentPath, downloadFiles, loadDirectory, openFile, openUpload, pasteClipboard, refresh, selectedFiles, startCreate, t]);

  const runAction = useCallback(async () => {
    if (!uuid || !action) return;
    setSubmitting(true);
    try {
      if (action === "permissions" && actionFile) {
        if (modeValue.trim()) {
          await fileService.chmod(actionFile.path, modeValue.trim());
        }
        if (ownerValue.trim() || groupValue.trim()) {
          await fileService.chown(actionFile.path, ownerValue.trim(), groupValue.trim());
        }
        await refresh();
      }
      toast.success(t("file_manager.action_success", "File operation completed"));
      setAction(null);
      setActionFile(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("file_manager.action_failed", "File operation failed"));
      await refresh();
    } finally {
      setSubmitting(false);
    }
  }, [
    action,
    actionFile,
    fileService,
    groupValue,
    modeValue,
    ownerValue,
    refresh,
    t,
    uuid,
  ]);

  const runPendingDelete = useCallback(async () => {
    if (!uuid || pendingDeleteFiles.length === 0) return;
    setSubmitting(true);
    try {
      await Promise.all(pendingDeleteFiles.map((file) => fileService.remove(file.path)));
      await refresh();
      toast.success(t("file_manager.action_success", "File operation completed"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("file_manager.action_failed", "File operation failed"));
      await refresh();
    } finally {
      setPendingDeleteFiles([]);
      setSubmitting(false);
    }
  }, [fileService, pendingDeleteFiles, refresh, t, uuid]);

  const runSearch = useCallback(async () => {
    if (!uuid || !searchQuery.trim()) {
      setSearchResult(null);
      return;
    }
    setSearching(true);
    try {
      const result = await fileService.search(currentPath, searchQuery.trim(), searchContent);
      setSearchResult(result);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("file_manager.search_failed", "Search failed"));
    } finally {
      setSearching(false);
    }
  }, [currentPath, fileService, searchContent, searchQuery, t, uuid]);

  const openSearchMatch = useCallback(
    async (match: RemoteSearchMatch) => {
      if (!uuid) return;
      if (match.is_dir) {
        await loadDirectory(match.path);
        return;
      }
      try {
        const file = await fileService.stat(match.path);
        openFile(file, Math.max(match.line, 1));
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t("file_manager.load_failed", "Failed to load file"));
      }
    },
    [fileService, loadDirectory, openFile, t, uuid],
  );

  const handleDragOver = (event: ReactDragEvent<HTMLDivElement>, target: DragTarget) => {
    const isBrowserUpload = event.dataTransfer.types.includes("Files");
    const isInternalMove = internalDragPathsRef.current !== null
      || event.dataTransfer.types.includes("text/plain");
    if (!isBrowserUpload && !isInternalMove && !internalDrag) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = isBrowserUpload ? "copy" : "move";
    setDragTarget(target);
  };

  const handleDrop = async (event: ReactDragEvent<HTMLDivElement>, target: DragTarget) => {
    const draggedPaths = decodeRemoteDragPaths(event.dataTransfer.getData("text/plain"));
    const sourcePaths = draggedPaths ?? (internalDragPathsRef.current !== null ? internalDragPathsRef.current : null);
    if (sourcePaths?.length) {
      event.preventDefault();
      await moveSelectedPaths(sourcePaths, target.kind === "directory" ? target.path : currentPath);
      return;
    }
    if (!event.dataTransfer.files.length) return;
    event.preventDefault();
    const droppedFiles = getDroppedUploadFiles(event.dataTransfer);
    if (droppedFiles.length === 0) {
      setDragTarget(null);
      return;
    }
    setDragTarget(null);
    closeContextMenu();
    await uploadFiles(droppedFiles, target.kind === "directory" ? target.path : currentPath);
  };

  const startInternalDrag = (file: RemoteFileInfo): string[] => {
    const sourcePaths =
      selectedPathsRef.current.has(file.path)
        ? selectedFiles.map((item) => item.path)
        : [file.path];
    internalDragPathsRef.current = sourcePaths;
    setInternalDrag(sourcePaths);
    return sourcePaths;
  };

  const clearInternalDrag = () => {
    internalDragPathsRef.current = null;
    setInternalDrag(null);
    setDragTarget(null);
  };

  const actionTitle =
    action === "rename"
          ? t("file_manager.rename", "Rename")
          : action === "permissions"
            ? t("file_manager.permissions", "Permissions")
            : t("file_manager.delete", "Delete");

  const handlePanelKeyDown = useCallback(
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
      if (mod && key === "l") {
        event.preventDefault();
        setPathEditing(true);
        return;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (visibleFiles.length === 0) return;
        event.preventDefault();
        const curIdx = selectedPath
          ? visibleFiles.findIndex((item) => item.path === selectedPath)
          : -1;
        const delta = event.key === "ArrowDown" ? 1 : -1;
        const nextIdx =
          curIdx < 0
            ? event.key === "ArrowDown"
              ? 0
              : visibleFiles.length - 1
            : Math.max(0, Math.min(visibleFiles.length - 1, curIdx + delta));
        const nextFile = visibleFiles[nextIdx];
        if (!nextFile) return;
        if (event.shiftKey && lastSelectedIndexRef.current >= 0) {
          const [start, end] =
            nextIdx < lastSelectedIndexRef.current
              ? [nextIdx, lastSelectedIndexRef.current]
              : [lastSelectedIndexRef.current, nextIdx];
          const next = new Set<string>();
          for (let i = start; i <= end; i += 1) next.add(visibleFiles[i].path);
          selectedPathsRef.current = next;
          setSelectedPath(nextFile.path);
        } else {
          setSelectedOnly(nextFile.path);
        }
        const el = listRef.current?.querySelector<HTMLElement>(
          `[data-file-path="${CSS.escape(nextFile.path)}"]`,
        );
        el?.scrollIntoView({ block: "nearest" });
        return;
      }
      if (event.key === "Enter" && selectedFile) {
        event.preventDefault();
        void openFile(selectedFile);
        return;
      }
      if (event.key === "Backspace" && currentPath && currentPath !== "/") {
        event.preventDefault();
        void loadDirectory(remoteDirname(currentPath));
        return;
      }
      if (event.key === "F2" && selectedFile) {
        event.preventDefault();
        renameSelected();
        return;
      }
      if (event.key === "Delete" && selectedFiles.length > 0) {
        event.preventDefault();
        setPendingDeleteFiles(selectedFiles);
        return;
      }
      if (mod && key === "a") {
        event.preventDefault();
        const next = new Set(visibleFiles.map((item) => item.path));
        selectedPathsRef.current = next;
        setSelectedPath(visibleFiles[0]?.path ?? null);
        return;
      }
      if (mod && (key === "c" || key === "x") && selectedFiles.length > 0) {
        event.preventDefault();
        const cut = key === "x";
        beginClipboard(selectedFiles, cut);
        toast.info(
          cut
            ? t("file_manager.cut_to_clipboard", { count: selectedFiles.length, defaultValue: `Cut ${selectedFiles.length} item(s)` })
            : t("file_manager.copied_to_clipboard", { count: selectedFiles.length, defaultValue: `Copied ${selectedFiles.length} item(s)` }),
        );
        return;
      }
      if (event.key === "Escape") {
        if (selectedFiles.length > 0) clearSelection();
        else if (searchResult) setSearchResult(null);
      }
    },
    [
      beginClipboard,
      clearSelection,
      currentPath,
      loadDirectory,
      navigateBack,
      navigateForward,
      openFile,
      renameSelected,
      searchResult,
      selectedFile,
      selectedFiles,
      selectedPath,
      setSelectedOnly,
      t,
      visibleFiles,
    ],
  );

  if (!uuid) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-neutral-400">
        <HardDrive size={34} strokeWidth={1.25} />
        <span className="text-xs">{t("file_manager.no_server", "Open a terminal tab to browse its files")}</span>
      </div>
    );
  }

  const displayServerName = serverName?.trim() || uuid;

  return (
    <div
      ref={panelRef}
      className="relative flex h-full min-h-0 flex-col bg-transparent text-[#cccccc] outline-none"
      onMouseEnter={() => { isHoveredRef.current = true; }}
      onMouseLeave={() => { isHoveredRef.current = false; }}
      onMouseDown={(event) => {
        if (!isEditableEventTarget(event.target)) {
          panelRef.current?.focus({ preventScroll: true });
        }
      }}
      onClick={closeContextMenu}
      tabIndex={0}
      onKeyDown={handlePanelKeyDown}
    >
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-white/[0.08] px-3">
        {serverOs ? (
          <img
            src={getOSImage(serverOs)}
            alt=""
            draggable={false}
            className="h-3.5 w-3.5 shrink-0 object-contain"
          />
        ) : (
          <Server size={14} className="shrink-0 text-neutral-400" />
        )}
        <span
          className="min-w-0 flex-1 truncate text-xs font-medium text-neutral-100"
          title={displayServerName}
        >
          {displayServerName}
        </span>
        <button
          type="button"
          className={toolbarButton}
          onPointerEnter={() => void preloadFileEditorDialog()}
          onFocus={() => void preloadFileEditorDialog()}
          onClick={() => {
            setEditorFile(null);
            setEditorLine(1);
            setEditorOpen(true);
          }}
          title={t("terminal.tabs.open_workbench", "Open workbench")}
          aria-label={t("terminal.tabs.open_workbench", "Open workbench")}
        >
          <Code2 size={15} className="text-[#55a7e0]" />
        </button>
      </div>

      {/* 导航栏：后退 / 前进 / 上级 + 可交互面包屑 + 目录收藏 + 刷新 */}
      <div className="flex h-9 shrink-0 items-center gap-0.5 border-b border-white/[0.08] px-1.5">
        <button
          type="button"
          onClick={navigateBack}
          title={t("file_manager.back", "Back (Alt+Left)")}
          className={toolbarButton}
          disabled={!historyNav.back}
        >
          <ArrowLeft size={14} />
        </button>
        <button
          type="button"
          onClick={navigateForward}
          title={t("file_manager.forward", "Forward (Alt+Right)")}
          className={toolbarButton}
          disabled={!historyNav.forward}
        >
          <ArrowRight size={14} />
        </button>
        <button
          type="button"
          onClick={() => void loadDirectory(remoteDirname(currentPath))}
          title={t("file_manager.parent", "Parent directory")}
          className={toolbarButton}
          disabled={!currentPath || currentPath === "/"}
        >
          <ArrowUp size={14} />
        </button>
        <PathBreadcrumbs
          mode="browser"
          path={currentPath || "/"}
          editable
          editing={pathEditing}
          onEditingChange={setPathEditing}
          listDirectory={fileService.list}
          onNavigateDirectory={(dir) => void loadDirectory(dir)}
          onSelectFile={(file) => void openFile(file)}
        />
        <DropdownMenu.Root>
          <DropdownMenu.Trigger>
            <button
              type="button"
              className={`${toolbarButton} ${isCurrentBookmarked ? "!text-[#e5c07b]" : ""}`}
              title={t("file_manager.bookmarks", "Bookmarks")}
              aria-label={t("file_manager.bookmarks", "Bookmarks")}
            >
              <Bookmark size={14} className={isCurrentBookmarked ? "fill-current" : ""} />
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Content size="1" color="gray" highContrast>
            <DropdownMenu.Item onSelect={toggleCurrentBookmark}>
              <Star size={13} className={isCurrentBookmarked ? "fill-[#e5c07b] text-[#e5c07b]" : ""} />
              {isCurrentBookmarked
                ? t("file_manager.remove_bookmark", "Remove current bookmark")
                : t("file_manager.add_bookmark", "Bookmark current directory")}
            </DropdownMenu.Item>
            {bookmarks.length > 0 && (
              <>
                <DropdownMenu.Separator />
                {bookmarks.map((savedPath) => (
                  <DropdownMenu.Item
                    key={savedPath}
                    onSelect={() => void loadDirectory(savedPath)}
                  >
                    <Folder size={13} className="text-[#dcb67a]" />
                    <span className="max-w-[200px] truncate font-mono text-xs">
                      {savedPath}
                    </span>
                  </DropdownMenu.Item>
                ))}
              </>
            )}
          </DropdownMenu.Content>
        </DropdownMenu.Root>
        <button type="button" className={toolbarButton} onClick={() => void refresh()} title={t("common.refresh", "Refresh")}>
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
        </button>
      </div>

      <div className="flex h-9 shrink-0 items-center gap-0.5 border-b border-white/[0.08] px-1.5">
        <button type="button" className={toolbarButton} onClick={() => startCreate("file")} title={t("file_manager.new_file", "New File")}>
          <FilePlus2 size={15} />
        </button>
        <button type="button" className={toolbarButton} onClick={() => startCreate("folder")} title={t("file_manager.new_folder", "New Folder")}>
          <FolderPlus size={15} />
        </button>
        <button type="button" className={toolbarButton} onClick={() => openUpload(currentPath)} title={t("file_manager.upload", "Upload")}>
          <Upload size={15} />
        </button>
        <button
          type="button"
          className={toolbarButton}
          disabled={!selectedFiles.some((item) => !item.is_dir)}
          onClick={() => downloadFiles(selectedFiles)}
          title={t("file_manager.download", "Download")}
        >
          <Download size={15} />
        </button>
        <div className="mx-1 h-4 w-px bg-white/15" />
        <button type="button" className={toolbarButton} disabled={!selectedFile} onClick={renameSelected} title={t("file_manager.rename", "Rename")}>
          <Pencil size={14} />
        </button>
        <button type="button" className={toolbarButton} disabled={!selectedFile} onClick={() => beginAction("permissions")} title={t("file_manager.permissions", "Permissions")}>
          <KeyRound size={14} />
        </button>
        <button type="button" className={`${toolbarButton} hover:!text-[#f48771]`} disabled={selectedFiles.length === 0} onClick={() => setPendingDeleteFiles(selectedFiles)} title={t("file_manager.delete", "Delete")}>
          <Trash2 size={14} />
        </button>
        <div className="ml-auto flex items-center gap-0.5">
          <DropdownMenu.Root>
            <DropdownMenu.Trigger>
              <button
                type="button"
                className={toolbarButton}
                title={t("file_manager.sort", "Sort")}
                aria-label={t("file_manager.sort", "Sort")}
              >
                <ArrowUpDown size={14} />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Content size="1" color="gray" highContrast>
              {(["name", "modified", "size"] as FileSortField[]).map((field) => (
                <DropdownMenu.Item
                  key={field}
                  onSelect={() =>
                    setSortConfig((prev) =>
                      prev.field === field
                        ? { field, direction: prev.direction === "asc" ? "desc" : "asc" }
                        : { field, direction: field === "name" ? "asc" : "desc" },
                    )
                  }
                >
                  <span className="inline-flex w-3.5 items-center justify-center">
                    {sortConfig.field === field ? <Check size={12} /> : null}
                  </span>
                  {field === "name"
                    ? t("file_manager.sort_name", "Name")
                    : field === "modified"
                      ? t("file_manager.sort_modified", "Modified")
                      : t("file_manager.sort_size", "Size")}
                  {sortConfig.field === field && (
                    <span className="ml-auto pl-2 text-[10px] opacity-65">
                      {sortConfig.direction === "asc" ? "↑" : "↓"}
                    </span>
                  )}
                </DropdownMenu.Item>
              ))}
            </DropdownMenu.Content>
          </DropdownMenu.Root>
          <button
            type="button"
            className={toolbarButton}
            onClick={() => setShowHidden((v) => !v)}
            title={
              showHidden
                ? t("file_manager.hide_hidden", "Hide hidden files")
                : t("file_manager.show_hidden", "Show hidden files")
            }
          >
            {showHidden ? <Eye size={14} /> : <EyeOff size={14} />}
          </button>
        </div>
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
      </div>

      <div className="flex shrink-0 items-center gap-1.5 border-b border-white/[0.08] px-2 py-1.5">
        <div className="relative min-w-0 flex-1">
          <Search size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-neutral-400" />
          <input
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void runSearch();
            }}
            placeholder={t("file_manager.search_placeholder", "Search files")}
            className="h-7 w-full rounded-[4px] border border-white/15 bg-black/35 pl-7 pr-7 text-xs text-neutral-100 outline-none focus:border-[#007acc]"
          />
          {(searchQuery || searchResult) && (
            <button
              type="button"
              className="absolute right-1 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center text-neutral-400 hover:text-white"
              onClick={() => {
                setSearchQuery("");
                setSearchResult(null);
              }}
              title={t("common.close", "Close")}
            >
              <X size={12} />
            </button>
          )}
        </div>
        <label className="flex shrink-0 items-center gap-1 text-[10px] text-neutral-300" title={t("file_manager.search_content", "Search file contents")}>
          <Checkbox size="1" checked={searchContent} onCheckedChange={(checked) => setSearchContent(checked === true)} />
          {t("file_manager.content", "Content")}
        </label>
        <button type="button" className={toolbarButton} onClick={() => void runSearch()} disabled={searching || !searchQuery.trim()} title={t("file_manager.search", "Search")}>
          <Search size={14} className={searching ? "animate-pulse" : ""} />
        </button>
      </div>

      <div
        ref={listRef}
        onDragOver={(event) => handleDragOver(event, { kind: "blank" })}
        onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragTarget(null); }}
        onDrop={(event) => { void handleDrop(event, { kind: "blank" }); }}
        className={`relative min-h-0 flex-1 overflow-auto ${searchResult ? "" : "select-none"} ${dragTarget?.kind === "blank" ? "ring-1 ring-inset ring-[#55a7e0]" : ""}`}
        onMouseDown={startMarqueeSelection}
        onClick={(event) => {
          if (consumeJustMarqueeSelected()) {
            return;
          }
          if (!(event.target as HTMLElement).closest("[data-file-path],[data-parent-entry],[data-create-entry]")) {
            selectedPathsRef.current = new Set();
            setSelectedPath(null);
            lastSelectedIndexRef.current = -1;
          }
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          setContextTarget(null);
          openContextMenu(event);
        }}
      >
        {searchResult ? (
          <div className="min-h-full pt-1 pb-8 pl-4 pr-1">
            <div className="px-2 py-1 text-[10px] uppercase text-neutral-400">
              {t("file_manager.search_results", {
                count: searchResult.matches.length,
                defaultValue: `${searchResult.matches.length} results`,
              })}
              {searchResult.limited ? " +" : ""}
            </div>
            {searchResult.matches.map((match) => (
              <button
                type="button"
                key={`${match.path}:${match.line}`}
                className="flex w-full min-w-0 flex-col gap-0.5 rounded-[4px] border-0 bg-transparent px-2 py-2 text-left hover:bg-white/[0.08]"
                onClick={() => void openSearchMatch(match)}
                title={match.path}
              >
                <span className="w-full truncate text-xs text-[#e2e2e2]">{remoteBasename(match.path)}</span>
                <span className="w-full truncate text-[10px] text-neutral-400">
                  {match.path}{match.line > 0 ? `:${match.line}` : ""}
                </span>
                {match.text && <span className="line-clamp-2 text-[10px] text-neutral-300">{match.text}</span>}
              </button>
            ))}
            {searchResult.matches.length === 0 && (
              <div className="px-4 py-8 text-center text-xs text-neutral-400">{t("file_manager.no_results", "No results")}</div>
            )}
          </div>
        ) : (
          /*
            content 层：目录还没列出来（首次打开 / 切换节点后为空）时，用与真实行同高同结构的占位行骨架化；
            Skeletonize 常驻挂载，真实行到达时同一容器揭开，文字随之淡入。已有内容的刷新不进骨架（原地更新）。
            正在新建条目时不进骨架（inert 会让输入框失焦并触发提交）。
            最左侧留出 pl-4 (16px) 空白带，方便在条目填满视图时仍可右键调出空白处菜单。
          */
          <Skeletonize
            loading={loading && files.length === 0 && !creatingEntry}
            className="min-h-full pt-1 pb-8 pl-4 pr-1"
          >
            {loading && files.length === 0 && !creatingEntry && FILE_PLACEHOLDER_ROWS.map((width, index) => (
              <div key={index} className="my-0.5 flex h-11 min-w-0 items-center gap-2 rounded-[4px] px-2">
                <span className="h-[17px] w-[17px] shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs">{skeletonText(width)}</div>
                  <div className="flex gap-2 text-[10px]">
                    <span>{skeletonText(5)}</span>
                    <span>{skeletonText(10)}</span>
                  </div>
                </div>
              </div>
            ))}
            <AnimatePresence initial={false}>
            {creatingEntry && (
              <motion.div
                key="creating-entry"
                data-create-entry=""
                initial={CONTENT_MOTION.item.initial}
                animate={CONTENT_MOTION.item.animate}
                exit={CONTENT_MOTION.item.exit}
                transition={MOTION_SPRING.snappy}
                className="my-0.5 flex h-11 min-w-0 items-center gap-2 rounded-[4px] bg-white/[0.14] px-2"
              >
                <span className="shrink-0">
                  {creatingEntry.kind === "folder" ? <Folder size={17} className="text-[#dcb67a]" /> : <FilePlus2 size={17} className="text-[#a7a7a7]" />}
                </span>
                <input
                  autoFocus
                  value={creatingEntry.name}
                  onChange={(event) => setCreatingEntry({ ...creatingEntry, name: event.target.value })}
                  onBlur={() => void submitCreate()}
                  onKeyDown={(event) => {
                    event.stopPropagation();
                    if (event.key === "Enter") {
                      event.preventDefault();
                      void submitCreate();
                    } else if (event.key === "Escape") {
                      event.preventDefault();
                      cancelCreate();
                    }
                  }}
                  className="h-6 min-w-0 flex-1 rounded-[4px] border border-[#007acc] bg-black/50 px-1 text-xs text-[#eeeeee] outline-none"
                />
              </motion.div>
            )}
            </AnimatePresence>
            {currentPath && remoteDirname(currentPath) !== currentPath && (
              <div
                data-parent-entry=""
                className={`my-0.5 flex h-8 min-w-0 items-center gap-2 rounded-[4px] px-2 text-xs ${
                  dragTarget?.kind === "blank" && internalDrag ? "bg-sky-500/20 text-[#eeeeee]" : "text-neutral-200 hover:bg-white/[0.08]"
                }`}
                onClick={() => void loadDirectory(remoteDirname(currentPath))}
                onDragOver={(event) => {
                  const isInternalMove = internalDragPathsRef.current !== null
                    || event.dataTransfer.types.includes("text/plain");
                  if (!isInternalMove && !internalDrag) return;
                  event.preventDefault();
                  event.stopPropagation();
                  event.dataTransfer.dropEffect = "move";
                  setDragTarget({ kind: "blank" });
                }}
                onDrop={(event) => {
                  const draggedPaths = decodeRemoteDragPaths(event.dataTransfer.getData("text/plain"));
                  const sourcePaths = draggedPaths ?? (internalDragPathsRef.current !== null ? internalDragPathsRef.current : null);
                  if (!sourcePaths?.length) return;
                  event.preventDefault();
                  event.stopPropagation();
                  void moveSelectedPaths(sourcePaths, remoteDirname(currentPath));
                }}
                title={remoteDirname(currentPath)}
              >
                <ArrowUp size={15} className="shrink-0" />
                <span className="min-w-0 truncate">..</span>
              </div>
            )}
            <AnimatePresence initial={false}>
            {visibleFiles.map((file) => {
              const selected = selectedPathsRef.current.has(file.path);
              const isCut = Boolean(cutPathsSet?.has(file.path));
              const isHidden = isHiddenFileName(file.name);
              return (
                <motion.div
                  key={file.path}
                  layout
                  initial={CONTENT_MOTION.item.initial}
                  animate={CONTENT_MOTION.item.animate}
                  exit={CONTENT_MOTION.item.exit}
                  transition={{
                    layout: MOTION_SPRING.layout,
                    y: MOTION_SPRING.snappy,
                    scale: MOTION_SPRING.snappy,
                    opacity: MOTION_TRANSITION.fade,
                  }}
                >
                <div
                  data-file-path={file.path}
                  draggable={!marqueeActiveRef.current && marqueeRect === null && renamingPath !== file.path}
                  className={`group my-0.5 w-full flex h-11 min-w-0 items-center gap-2 rounded-[4px] px-2 transition-colors ${
                    isCut ? "opacity-45" : isHidden ? "opacity-75" : ""
                  } ${
                    selected ? "bg-white/[0.15]" : dragTarget?.kind === "directory" && dragTarget.path === file.path ? "bg-sky-500/20" : "hover:bg-white/[0.08]"
                  }`}
                  onDragStart={(event) => {
                    if (marqueeTrackingRef.current) {
                      event.preventDefault();
                      return;
                    }
                    event.dataTransfer.effectAllowed = "move";
                    const sourcePaths = startInternalDrag(file);
                    event.dataTransfer.setData("text/plain", encodeRemoteDragPaths(sourcePaths));
                  }}
                  onDragOver={(event) => {
                    if (file.is_dir) {
                      event.stopPropagation();
                      handleDragOver(event, { kind: "directory", path: file.path });
                    }
                  }}
                  onDragEnd={() => {
                    clearInternalDrag();
                  }}
                  onDoubleClick={() => openFile(file)}
                  onClick={(event) => {
                    handleSelect(file, event);
                    closeContextMenu();
                    if (!file.is_dir) void preloadFileEditorDialog();
                  }}
                  onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragTarget(null); }}
                  onDrop={(event) => {
                    if (file.is_dir) {
                      event.stopPropagation();
                      void handleDrop(event, { kind: "directory", path: file.path });
                    } else if (internalDragPathsRef.current || event.dataTransfer.types.includes("text/plain")) {
                      event.preventDefault();
                    }
                  }}
                  onContextMenu={(event) => {
                    event.stopPropagation();
                    if (!selectedPathsRef.current.has(file.path)) setSelectedOnly(file.path);
                    setContextTarget(file);
                    openContextMenu(event);
                  }}
                  title={file.path}
                >
                  <span className="shrink-0">
                    <FileTypeIcon name={file.name} isDir={file.is_dir} size={17} />
                  </span>
                  <div className="min-w-0 flex-1">
                  {renamingPath === file.path ? (
                    <input
                      autoFocus
                      ref={(el) => {
                        if (el && document.activeElement !== el) {
                          el.focus();
                          selectFilenameStem(el, file.is_dir);
                        }
                      }}
                      value={renameValue}
                      onChange={(event) => setRenameValue(event.target.value)}
                      onBlur={submitInlineRename}
                      onClick={(event) => event.stopPropagation()}
                      onDoubleClick={(event) => event.stopPropagation()}
                      onKeyDown={(event) => {
                        event.stopPropagation();
                        if (event.key === "Enter") {
                          event.preventDefault();
                          void submitInlineRename();
                        } else if (event.key === "Escape") {
                          event.preventDefault();
                          cancelInlineRename();
                        }
                      }}
                      className="h-6 min-w-0 flex-1 rounded-[4px] border border-[#007acc] bg-black/50 px-1 text-xs text-[#eeeeee] outline-none"
                    />
                  ) : (
                    <div className="flex min-w-0 items-center gap-1 truncate text-xs text-[#e6e6e6]">
                      <span className="min-w-0 truncate">{file.name}</span>
                      {file.is_symlink && file.target && (
                        <span className="shrink-0 text-[10px] text-[#6a9955]">
                          {`-> ${file.target}`}
                        </span>
                      )}
                    </div>
                  )}
                    <div className="flex min-w-0 gap-2 text-[10px] text-neutral-400">
                      <span className="shrink-0">{file.is_dir ? file.mode_octal : formatFileSize(file.size)}</span>
                      <span className="shrink-0">{file.is_dir ? "" : file.mode_octal}</span>
                      <span className="min-w-0 truncate">{formatFileDate(file.modified_at)}</span>
                    </div>
                  </div>
                  {file.is_symlink && (
                    <Link2 size={12} className="shrink-0 text-[#6a9955]" />
                  )}
                  <DropdownMenu.Root>
                    <DropdownMenu.Trigger>
                      <motion.button
                        type="button"
                        whileTap={CONTROL_MOTION.tap}
                        transition={CONTROL_MOTION.transition}
                        className={`${toolbarButton} opacity-0 group-hover:opacity-100 ${selected ? "opacity-100" : ""}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          setSelectedOnly(file.path);
                        }}
                        title={t("common.more", "More")}
                      >
                        <Ellipsis size={15} />
                      </motion.button>
                    </DropdownMenu.Trigger>
                    <DropdownMenu.Content size="1" color="gray" highContrast>
                      {!file.is_dir && (
                        <DropdownMenu.Item onSelect={() => openFile(file)}>
                          <FileCode2 size={14} /> {t("file_manager.open", "Open")}
                        </DropdownMenu.Item>
                      )}
                      {file.is_dir && (
                        <DropdownMenu.Item onSelect={() => void loadDirectory(file.path)}>
                          <Folder size={14} /> {t("file_manager.open", "Open")}
                        </DropdownMenu.Item>
                      )}
                      {!file.is_dir && (
                        <DropdownMenu.Item onSelect={() => downloadFile(file)}>
                          <Download size={14} /> {t("file_manager.download", "Download")}
                        </DropdownMenu.Item>
                      )}
                      <DropdownMenu.Separator />
                      <DropdownMenu.Item onSelect={() => {
                        setRenamingPath(file.path);
                        setRenameValue(file.name);
                      }}>
                        <Pencil size={14} /> {t("file_manager.rename", "Rename")}
                      </DropdownMenu.Item>
                      <DropdownMenu.Item onSelect={() => beginAction("permissions", file)}>
                        <KeyRound size={14} /> {t("file_manager.permissions", "Permissions")}
                      </DropdownMenu.Item>
                      <DropdownMenu.Item color="red" onSelect={() => setPendingDeleteFiles([file])}>
                        <Trash2 size={14} /> {t("file_manager.delete", "Delete")}
                      </DropdownMenu.Item>
                    </DropdownMenu.Content>
                  </DropdownMenu.Root>
                </div>
                </motion.div>
              );
            })}
            </AnimatePresence>
            {!loading && visibleFiles.length === 0 && (
              <div className="px-4 py-10 text-center text-xs text-neutral-400">
                {searchQuery.trim()
                  ? t("file_manager.filter_empty_hint", "No matching items in this folder — press Enter to search recursively")
                  : t("file_manager.empty", "This directory is empty")}
              </div>
            )}
          </Skeletonize>
        )}
        {marqueeRect && (
          <div
            aria-hidden
            className="pointer-events-none absolute z-10 border border-[#55a7e0] bg-[#55a7e0]/15"
            style={{
              left: `${marqueeRect.left}px`,
              top: `${marqueeRect.top}px`,
              width: `${marqueeRect.width}px`,
              height: `${marqueeRect.height}px`,
            }}
          />
        )}
      </div>

      {/* 多选上下文悬浮操作胶囊：框选/多选 2 项以上时从底部弹簧浮起 */}
      <AnimatePresence initial={false}>
        {selectedFiles.length >= 2 && (
          <motion.div
            key="file-manager-bulk-bar"
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.97 }}
            transition={{
              y: MOTION_SPRING.snappy,
              scale: MOTION_SPRING.snappy,
              opacity: MOTION_TRANSITION.fade,
            }}
            className="pointer-events-auto absolute inset-x-2 bottom-2 z-20 flex items-center gap-1 rounded-lg border border-white/[0.14] bg-[#181818]/92 px-2.5 py-1.5 text-xs text-neutral-100 shadow-2xl backdrop-blur-md"
            onClick={(event) => event.stopPropagation()}
          >
            <span className="mr-auto inline-flex items-center gap-1 font-medium tabular-nums text-neutral-200">
              <AnimatedNumber value={selectedFiles.length} />
              <span className="text-[11px] text-neutral-400">
                {t("file_manager.selected_items", "selected")}
              </span>
            </span>
            {selectedFiles.some((item) => !item.is_dir) && (
              <button
                type="button"
                onClick={() => downloadFiles(selectedFiles)}
                title={t("file_manager.download", "Download")}
                className={toolbarButton}
              >
                <Download size={14} />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                beginClipboard(selectedFiles, false);
                toast.info(
                  t("file_manager.copied_to_clipboard", {
                    count: selectedFiles.length,
                    defaultValue: `Copied ${selectedFiles.length} item(s)`,
                  }),
                );
              }}
              title={t("file_manager.copy", "Copy")}
              className={toolbarButton}
            >
              <ClipboardCopy size={14} />
            </button>
            <button
              type="button"
              onClick={() => {
                beginClipboard(selectedFiles, true);
                toast.info(
                  t("file_manager.cut_to_clipboard", {
                    count: selectedFiles.length,
                    defaultValue: `Cut ${selectedFiles.length} item(s)`,
                  }),
                );
              }}
              title={t("file_manager.cut", "Cut")}
              className={toolbarButton}
            >
              <Scissors size={14} />
            </button>
            <button
              type="button"
              onClick={() => setPendingDeleteFiles(selectedFiles)}
              title={t("file_manager.delete", "Delete")}
              className={`${toolbarButton} text-[#f48771] hover:!bg-[#f48771]/15 hover:!text-[#ff9c8a]`}
            >
              <Trash2 size={14} />
            </button>
            <div className="mx-0.5 h-4 w-px bg-white/15" />
            <button
              type="button"
              onClick={clearSelection}
              title={t("common.cancel", "Cancel")}
              className={toolbarButton}
            >
              <X size={13} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence initial={false}>
        {loading && (
          <motion.div
            key="file-manager-loading"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={MOTION_SPRING.snappy}
            className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center bg-[#181818]/75 py-1 text-xs text-neutral-200 backdrop-blur-sm"
          >
            <Loading compact />
          </motion.div>
        )}
      </AnimatePresence>
      {/* 常驻挂载：TerminalUploadProgress 内部用 AnimatePresence 收起，外面再条件渲染会把退场动画截掉 */}
      <TerminalUploadProgress progress={uploadProgress} onCancel={cancelUpload} />

      <TerminalDialog
        open={action !== null}
        title={actionTitle}
        description={undefined}
        fields={action === "permissions" ? [
          { key: "mode", label: t("file_manager.mode", "Mode"), value: modeValue, onChange: setModeValue },
          { key: "owner", label: t("file_manager.owner", "Owner"), value: ownerValue, onChange: setOwnerValue },
          { key: "group", label: t("file_manager.group", "Group"), value: groupValue, onChange: setGroupValue },
        ] : []}
        confirmLabel={t("common.confirm", "Confirm")}
        submitting={submitting}
        onSubmit={() => void runAction()}
        onCancel={() => {
          setAction(null);
          setActionFile(null);
        }}
      />
      <ConfirmDialog
        open={pendingDeleteFiles.length > 0}
        title={t("file_manager.delete", "Delete")}
        description={pendingDeleteFiles.length > 1
          ? t("file_manager.confirm_delete_multiple", {
              count: pendingDeleteFiles.length,
              defaultValue: `Delete ${pendingDeleteFiles.length} items?`,
            })
          : t("file_manager.confirm_delete", {
              name: pendingDeleteFiles[0]?.name ?? "",
              defaultValue: `Delete ${pendingDeleteFiles[0]?.name ?? "this item"}?`,
            })}
        confirmLabel={t("common.delete", "Delete")}
        cancelLabel={t("common.cancel", "Cancel")}
        destructive
        submitting={submitting}
        onConfirm={() => void runPendingDelete()}
        onCancel={() => {
          setPendingDeleteFiles([]);
        }}
      />
      {editorOpen && (
        <Suspense
          fallback={
            <WorkbenchLoadingShell
              title={editorFile?.path || serverName}
              onClose={() => setEditorOpen(false)}
            />
          }
        >
          <FileEditorDialog
            open
            uuid={uuid}
            serverName={serverName}
            serverOs={serverOs}
            initialFile={editorFile}
            initialLine={editorLine}
            initialDirectory={currentPath || "/"}
            refreshToken={refreshToken}
            fontFamily={terminalSettings?.fontFamily}
            terminalSettings={terminalSettings}
            onOpenChange={setEditorOpen}
            onSaved={() => void refreshCurrentDirectory()}
            onChanged={() => void refreshCurrentDirectory()}
          />
        </Suspense>
      )}
      <FileContextMenu
        open={contextMenuOpen}
        position={contextMenuPosition}
        items={buildContextMenuItems(contextTarget)}
        onOpenChange={(open) => {
          if (!open) closeContextMenu();
        }}
      />
    </div>
  );
};

export default FileManagerPanel;
