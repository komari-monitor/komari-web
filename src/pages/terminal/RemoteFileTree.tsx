import type {
  DragEvent as ReactDragEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
} from "react";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
  ChevronRight,
  Copy,
  ClipboardCopy,
  Download,
  FileCode2,
  FilePlus2,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  KeyRound,
  Link2,
  Loader2,
  Pencil,
  RefreshCw,
  Scissors,
  Trash2,
  Upload,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { Collapse, PressableButton } from "@/components/motion";
import { Skeletonize, skeletonText } from "@/components/ui/skeleton";

/** 目录第一次列出前的占位行（文件名宽度，按数字宽计） */
const TREE_PLACEHOLDER_ROWS = [12, 9, 15, 10, 13, 8];
import {
  CONTENT_MOTION,
  MOTION_SPRING,
  MOTION_TRANSITION,
} from "@/lib/motion";
import { useRemoteFileService } from "./useRemoteFileService";
import {
  FileContextMenu,
  useContextMenu,
  type ContextMenuItemConfig,
} from "./FileContextMenu";
import {
  fileDownloadUrl,
  copyTextToClipboard,
  formatClipboardPath,
  getClipboardUploadFiles,
  getDroppedUploadFiles,
  isEditableEventTarget,
  joinRemotePath,
  normalizeRemotePath,
  remoteAncestors,
  remoteBasename,
  remoteDirname,
  sortRemoteFiles,
  type RemoteFileInfo,
} from "./fileManagerApi";
import { useRemoteFileUpload } from "./useRemoteFileUpload";
import { useMarqueeSelection } from "./useMarqueeSelection";
import ConfirmDialog from "./ConfirmDialog";
import TerminalDialog from "./TerminalDialog";
import TerminalUploadProgress from "./TerminalUploadProgress";
import { FileTypeIcon } from "./fileIcons";
import {
  isHiddenFileName,
  selectFilenameStem,
  sortRemoteFilesBy,
  type FileSortConfig,
} from "./fileBrowserUtils";
import {
  dedupeDeleteTargets,
  getDeleteRefreshParents,
  isSameOrDescendantTreePath,
  normalizeTreePath,
  pruneChildrenAfterDelete,
  prunePathsAfterDelete,
} from "./remoteFileTreeState";

export interface RemoteFileTreeHandle {
  createFile: () => void;
  createFolder: () => void;
  collapseAll: () => void;
  refreshAll: () => void;
  reveal: (path: string) => void;
  getLoadedFiles: () => RemoteFileInfo[];
}

interface RemoteFileTreeProps {
  uuid: string;
  rootPath: string;
  activePath?: string;
  refreshToken?: number;
  revealPath?: string | null;
  showHidden?: boolean;
  sortConfig?: FileSortConfig;
  filterQuery?: string;
  onOpenFile: (file: RemoteFileInfo) => void;
  onFileCreated?: (file: RemoteFileInfo) => void;
  onFilesRemoved?: (paths: string[]) => void;
  onFileRenamed?: (source: string, destination: string) => void;
  onChanged?: () => void;
}

type TreeAction = "permissions";

type CreatingEntry = {
  kind: "file" | "folder";
  parentPath: string;
  name: string;
};

type ClipboardState = {
  paths: string[];
  cut: boolean;
} | null;

type DragTarget =
  | { kind: "root" }
  | { kind: "directory"; path: string }
  | { kind: "file"; path: string };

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

const findTreeFile = (
  rootPath: string,
  path: string,
  children: Record<string, RemoteFileInfo[]>,
): RemoteFileInfo | null => {
  const normalizedPath = normalizeTreePath(path);
  if (!normalizedPath || normalizedPath === normalizeTreePath(rootPath)) return null;
  const parent = normalizeTreePath(remoteDirname(normalizedPath));
  return (
    children[parent]?.find((item) => normalizeTreePath(item.path) === normalizedPath) ?? null
  );
};

const DEFAULT_SORT: FileSortConfig = { field: "name", direction: "asc" };

export const RemoteFileTree = forwardRef<RemoteFileTreeHandle, RemoteFileTreeProps>(function RemoteFileTree({
  uuid,
  rootPath,
  activePath,
  refreshToken = 0,
  revealPath,
  showHidden = true,
  sortConfig = DEFAULT_SORT,
  filterQuery = "",
  onOpenFile,
  onFileCreated,
  onFilesRemoved,
  onFileRenamed,
  onChanged,
}, ref) {
  const { t } = useTranslation();
  const fileService = useRemoteFileService(uuid);
  const [children, setChildren] = useState<Record<string, RemoteFileInfo[]>>({});
  const childrenRef = useRef<Record<string, RemoteFileInfo[]>>({});
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const expandedRef = useRef<Set<string>>(expanded);
  expandedRef.current = expanded;
  const [loading, setLoading] = useState<Set<string>>(new Set());
  const treeEpochRef = useRef(0);
  const dirRequestVersionsRef = useRef<Map<string, number>>(new Map());
  const [contextTarget, setContextTarget] = useState<RemoteFileInfo | null>(null);
  const selectedPathsRef = useRef<Set<string>>(new Set());
  const [, setSelectedPath] = useState<string | null>(null);
  const lastSelectedPathRef = useRef<string | null>(null);
  const internalDragPathsRef = useRef<string[] | null>(null);
  const [clipboardSource, setClipboardSource] = useState<ClipboardState>(null);
  const [dragTarget, setDragTarget] = useState<DragTarget | null>(null);
  const [internalDrag, setInternalDrag] = useState<string[] | null>(null);
  const [action, setAction] = useState<TreeAction | null>(null);
  const [actionFile, setActionFile] = useState<RemoteFileInfo | null>(null);
  const [pendingDeleteFiles, setPendingDeleteFiles] = useState<RemoteFileInfo[]>([]);
  const [creatingEntry, setCreatingEntry] = useState<CreatingEntry | null>(null);
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [modeValue, setModeValue] = useState("0755");
  const [ownerValue, setOwnerValue] = useState("");
  const [groupValue, setGroupValue] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const treePanelRef = useRef<HTMLDivElement | null>(null);
  const isHoveredRef = useRef(false);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const uploadTargetRef = useRef(rootPath);
  const treeScrollRef = useRef<HTMLDivElement | null>(null);
  const { contextMenuPosition, contextMenuOpen, openContextMenu, closeContextMenu } = useContextMenu();

  const loadDirectory = useCallback(
    async (path: string, force = false) => {
      const key = normalizeTreePath(path);
      if (!key) {
        return;
      }
      if (!force && childrenRef.current[key]) {
        return;
      }
      const epoch = treeEpochRef.current;
      const version = (dirRequestVersionsRef.current.get(key) ?? 0) + 1;
      dirRequestVersionsRef.current.set(key, version);
      setLoading((current) => new Set(current).add(key));
      try {
        // "/" is the virtual root on Windows; listing it returns mounted drives.
        const items = await fileService.list(key);
        if (
          treeEpochRef.current !== epoch ||
          dirRequestVersionsRef.current.get(key) !== version
        ) {
          return;
        }
        const resolvedItems = sortRemoteFiles(items);
        setChildren((current) => {
          const next = { ...current, [key]: resolvedItems };
          childrenRef.current = next;
          return next;
        });
      } catch (error) {
        if (
          treeEpochRef.current === epoch &&
          dirRequestVersionsRef.current.get(key) === version
        ) {
          toast.error(error instanceof Error ? error.message : "Failed to load directory");
        }
      } finally {
        if (
          treeEpochRef.current === epoch &&
          dirRequestVersionsRef.current.get(key) === version
        ) {
          setLoading((current) => {
            const next = new Set(current);
            next.delete(key);
            return next;
          });
        }
      }
    },
    [fileService],
  );

  const { uploadProgress, uploadFiles, uploadBlob, cancelUpload } = useRemoteFileUpload(
    uuid,
    useCallback(
      (destination: string) => {
        void loadDirectory(destination, true);
        onChanged?.();
      },
      [loadDirectory, onChanged],
    ),
  );

  const prevIdentityRef = useRef<{ uuid: string; rootPath: string } | null>(null);
  const prevRefreshTokenRef = useRef(refreshToken);

  useEffect(() => {
    const normalizedRoot = normalizeTreePath(rootPath);
    const prevIdentity = prevIdentityRef.current;
    const identityChanged =
      !prevIdentity || prevIdentity.uuid !== uuid || prevIdentity.rootPath !== normalizedRoot;

    if (identityChanged) {
      prevIdentityRef.current = { uuid, rootPath: normalizedRoot };
      prevRefreshTokenRef.current = refreshToken;
      treeEpochRef.current += 1;
      dirRequestVersionsRef.current.clear();
      childrenRef.current = {};
      setChildren({});
      setLoading(new Set());
      const initialExpanded = new Set(normalizedRoot ? [normalizedRoot] : []);
      expandedRef.current = initialExpanded;
      setExpanded(initialExpanded);
      selectedPathsRef.current = new Set();
      setSelectedPath(null);
      lastSelectedPathRef.current = null;
      setPendingDeleteFiles([]);
      setDeleting(false);
      if (normalizedRoot) {
        void loadDirectory(normalizedRoot, true);
      }
      return;
    }

    if (prevRefreshTokenRef.current !== refreshToken) {
      prevRefreshTokenRef.current = refreshToken;
      if (normalizedRoot) {
        const dirsToRefresh = new Set<string>([normalizedRoot]);
        expandedRef.current.forEach((dir) => {
          const normalizedDir = normalizeTreePath(dir);
          if (
            normalizedDir === normalizedRoot ||
            childrenRef.current[normalizedDir] !== undefined
          ) {
            dirsToRefresh.add(normalizedDir);
          }
        });
        dirsToRefresh.forEach((dir) => {
          void loadDirectory(dir, true);
        });
      }
    }
  }, [loadDirectory, refreshToken, rootPath, uuid]);

  const revealTreePath = useCallback(
    (targetPath: string, scrollIntoView = false) => {
      if (!rootPath || !targetPath) return;
      const normalizedRoot = normalizeTreePath(rootPath);
      const normalizedReveal = normalizeTreePath(targetPath);
      const ancestors = remoteAncestors(normalizedReveal)
        .map(normalizeTreePath)
        .filter(
          (path) =>
            path !== normalizedRoot &&
            path !== normalizedReveal &&
            (normalizedRoot === "/" || isSameOrDescendantTreePath(path, normalizedRoot)),
        );
      if (ancestors.length > 0) {
        setExpanded((current) => {
          const next = new Set(current);
          ancestors.forEach((path) => next.add(path));
          return next;
        });
        ancestors.forEach((path) => void loadDirectory(path));
      }
      if (scrollIntoView) {
        selectedPathsRef.current = new Set([normalizedReveal]);
        setSelectedPath(normalizedReveal);
        lastSelectedPathRef.current = normalizedReveal;
        window.setTimeout(() => {
          const targetEl = treeScrollRef.current?.querySelector<HTMLElement>(
            `[data-tree-path="${CSS.escape(normalizedReveal)}"]`,
          );
          targetEl?.scrollIntoView({ block: "nearest", behavior: "smooth" });
        }, 120);
      }
    },
    [loadDirectory, rootPath],
  );

  useEffect(() => {
    if (!revealPath) return;
    revealTreePath(revealPath, false);
  }, [revealPath, revealTreePath]);

  const setSelectedOnly = useCallback((file: RemoteFileInfo) => {
    const normalized = normalizeTreePath(file.path);
    selectedPathsRef.current = new Set([normalized]);
    setSelectedPath(normalized);
    lastSelectedPathRef.current = normalized;
  }, []);

  const normalizedRootPath = normalizeTreePath(rootPath);
  const {
    marqueeRect,
    marqueeActiveRef,
    marqueeTrackingRef,
    startMarqueeSelection,
    consumeJustMarqueeSelected,
  } = useMarqueeSelection({
    containerRef: treeScrollRef,
    itemSelector: "[data-tree-path]",
    ignoreSelector: "[data-tree-path],[data-tree-spacer],input,textarea,select",
    getItemKey: (element) => {
      const path = element.dataset.treePath;
      if (!path || path === rootPath || path === normalizedRootPath) return null;
      return path;
    },
    getSelectedPaths: () => selectedPathsRef.current,
    onDragStart: closeContextMenu,
    onSelectionChange: (next) => {
      selectedPathsRef.current = next;
      const firstPath = next.size ? String(next.values().next().value) : null;
      setSelectedPath(firstPath);
      lastSelectedPathRef.current = firstPath;
    },
  });

  const handleSelect = useCallback((file: RemoteFileInfo, event: ReactMouseEvent<HTMLElement>) => {
    const normalizedFilePath = normalizeTreePath(file.path);
    const orderedPaths = Array.from(treeScrollRef.current?.querySelectorAll<HTMLElement>("[data-tree-path]") ?? [])
      .map((element) => element.dataset.treePath)
      .filter((path): path is string => Boolean(path) && path !== normalizedRootPath);
    const index = orderedPaths.indexOf(normalizedFilePath);
    const toggle = event.ctrlKey || event.metaKey;
    if (event.shiftKey && lastSelectedPathRef.current) {
      const anchorIndex = orderedPaths.indexOf(lastSelectedPathRef.current);
      if (index >= 0 && anchorIndex >= 0) {
        const [start, end] = index < anchorIndex ? [index, anchorIndex] : [anchorIndex, index];
        const next = new Set(toggle ? selectedPathsRef.current : []);
        for (let pathIndex = start; pathIndex <= end; pathIndex++) {
          next.add(orderedPaths[pathIndex]);
        }
        selectedPathsRef.current = next;
        setSelectedPath(normalizedFilePath);
        return;
      }
    }
    if (toggle) {
      const next = new Set(selectedPathsRef.current);
      if (!next.delete(normalizedFilePath)) next.add(normalizedFilePath);
      selectedPathsRef.current = next;
      setSelectedPath(next.size ? normalizedFilePath : null);
      lastSelectedPathRef.current = normalizedFilePath;
      return;
    }
    setSelectedOnly(file);
  }, [normalizedRootPath, setSelectedOnly]);

  const toggleDirectory = useCallback(
    (path: string) => {
      const key = normalizeTreePath(path);
      setExpanded((current) => {
        const next = new Set(current);
        if (next.has(key)) {
          next.delete(key);
        } else {
          next.add(key);
          void loadDirectory(key);
        }
        return next;
      });
    },
    [loadDirectory],
  );

  const root = useMemo<RemoteFileInfo>(
    () => ({
      name: remoteBasename(rootPath),
      path: rootPath,
      is_dir: true,
      is_symlink: false,
      size: 0,
      mode: "",
      mode_octal: "",
      uid: -1,
      gid: -1,
      owner: "",
      group: "",
      modified_at: "",
    }),
    [rootPath],
  );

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

  const openUpload = useCallback((destination: string) => {
    uploadTargetRef.current = destination;
    uploadInputRef.current?.click();
  }, []);

  const beginAction = useCallback(
    (nextAction: TreeAction, file: RemoteFileInfo | null) => {
      setAction(nextAction);
      setActionFile(file);
      if (nextAction === "permissions" && file) {
        setModeValue(file.mode_octal || "0755");
        setOwnerValue(file.owner || (file.uid >= 0 ? String(file.uid) : ""));
        setGroupValue(file.group || (file.gid >= 0 ? String(file.gid) : ""));
      }
      closeContextMenu();
    },
    [closeContextMenu],
  );

  const pasteInto = useCallback(
    async (destination: string) => {
      if (!uuid || !clipboardSource) return;
      const sourceParents = new Set(clipboardSource.paths.map((source) => remoteDirname(source)));
      const refreshPaths = Array.from(new Set([destination, ...sourceParents]));
      setSubmitting(true);
      try {
        for (const source of clipboardSource.paths) {
          const target = joinRemotePath(destination, remoteBasename(source));
          if (target.toLowerCase() === source.toLowerCase()) continue;
          if (clipboardSource.cut) {
            await fileService.move(source, target);
            onFileRenamed?.(source, target);
          } else {
            await fileService.copy(source, target);
          }
        }
        setClipboardSource(null);
        await Promise.all(refreshPaths.map((path) => loadDirectory(path, true)));
        toast.success(t("file_manager.action_success", "File operation completed"));
        onChanged?.();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t("file_manager.action_failed", "File operation failed"));
        await Promise.all(refreshPaths.map((path) => loadDirectory(path, true)));
      } finally {
        setSubmitting(false);
      }
    },
    [clipboardSource, fileService, loadDirectory, onChanged, onFileRenamed, t, uuid],
  );

  const startCreate = useCallback((kind: "file" | "folder", parentPath: string) => {
    const key = normalizeTreePath(parentPath);
    setAction(null);
    setActionFile(null);
    setCreatingEntry({ kind, parentPath: key, name: "" });
    if (key !== normalizedRootPath) {
      setExpanded((current) => new Set(current).add(key));
      void loadDirectory(key);
    }
  }, [loadDirectory, normalizedRootPath]);

  const submitCreate = useCallback(async () => {
    const entry = creatingEntry;
    const rawName = entry?.name.trim().replace(/^\/+|\/+$/g, "") ?? "";
    setCreatingEntry(null);
    if (!uuid || !entry || !rawName) return;
    const segments = rawName.split("/").filter(Boolean);
    if (segments.length === 0) return;
    const path = joinRemotePath(entry.parentPath, segments.join("/"));
    setSubmitting(true);
    try {
      // 支持 VS Code 风格输入嵌套路径（如 src/utils/foo.ts），自动逐级创建父目录
      if (segments.length > 1) {
        const dirsToEnsure = entry.kind === "folder" ? segments : segments.slice(0, -1);
        let acc = entry.parentPath;
        const expandedDirs: string[] = [];
        for (const seg of dirsToEnsure) {
          acc = joinRemotePath(acc, seg);
          try {
            await fileService.mkdir(acc);
          } catch {
            // 中间目录若已存在则继续往下创建
          }
          expandedDirs.push(normalizeTreePath(acc));
        }
        setExpanded((current) => {
          const next = new Set(current);
          expandedDirs.forEach((dir) => next.add(dir));
          return next;
        });
      }
      if (entry.kind === "file") {
        if (!(await uploadBlob(new Blob(), path, { silent: true }))) {
          throw new Error(t("file_manager.upload_failed", "Upload failed"));
        }
      } else if (segments.length === 1) {
        await fileService.mkdir(path);
      }
      await loadDirectory(entry.parentPath, true);
      if (segments.length > 1) {
        const finalParent = normalizeTreePath(remoteDirname(path));
        if (finalParent && finalParent !== entry.parentPath) {
          await loadDirectory(finalParent, true);
        }
      }
      toast.success(t("file_manager.action_success", "File operation completed"));
      onChanged?.();
      if (entry.kind === "file" && onFileCreated) {
        try {
          const created = await fileService.stat(path);
          onFileCreated(created);
        } catch {
          // 即使 stat 失败也保留创建成功结果
        }
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("file_manager.action_failed", "File operation failed"));
      await loadDirectory(entry.parentPath, true);
    } finally {
      setSubmitting(false);
    }
  }, [creatingEntry, fileService, loadDirectory, onChanged, onFileCreated, t, uploadBlob, uuid]);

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
        await loadDirectory(remoteDirname(actionFile.path), true);
      }
      toast.success(t("file_manager.action_success", "File operation completed"));
      setAction(null);
      setActionFile(null);
      onChanged?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("file_manager.action_failed", "File operation failed"));
      if (actionFile) {
        await loadDirectory(remoteDirname(actionFile.path), true);
      }
      onChanged?.();
    } finally {
      setSubmitting(false);
    }
  }, [
    action,
    actionFile,
    fileService,
    groupValue,
    loadDirectory,
    modeValue,
    onChanged,
    ownerValue,
    t,
    uuid,
  ]);

  const pruneRemovedState = useCallback((removedPaths: string[]) => {
    if (removedPaths.length === 0) return;
    const isRemoved = (path: string) =>
      removedPaths.some((target) => isSameOrDescendantTreePath(path, target));

    for (const [key, version] of dirRequestVersionsRef.current.entries()) {
      if (isRemoved(key)) {
        dirRequestVersionsRef.current.set(key, version + 1);
      }
    }

    childrenRef.current = pruneChildrenAfterDelete(childrenRef.current, removedPaths);
    setChildren((current) => {
      const next = pruneChildrenAfterDelete(current, removedPaths);
      childrenRef.current = next;
      return next;
    });

    setExpanded((current) => prunePathsAfterDelete(current, removedPaths));
    setLoading((current) => prunePathsAfterDelete(current, removedPaths));

    const nextSelected = prunePathsAfterDelete(selectedPathsRef.current, removedPaths);
    selectedPathsRef.current = nextSelected;
    const firstSelected = nextSelected.size ? String(nextSelected.values().next().value) : null;
    setSelectedPath(firstSelected);
    if (lastSelectedPathRef.current && isRemoved(lastSelectedPathRef.current)) {
      lastSelectedPathRef.current = firstSelected;
    }

    setContextTarget((current) => (current && isRemoved(current.path) ? null : current));
    setRenamingPath((current) => (current && isRemoved(current) ? null : current));
    setCreatingEntry((current) => (current && isRemoved(current.parentPath) ? null : current));
    setClipboardSource((current) => {
      if (!current) return null;
      const remaining = current.paths.filter((path) => !isRemoved(path));
      return remaining.length > 0 ? { ...current, paths: remaining } : null;
    });
  }, []);

  const runPendingDelete = useCallback(async () => {
    if (!uuid || pendingDeleteFiles.length === 0 || deleting) return;
    const targets = dedupeDeleteTargets(pendingDeleteFiles);
    if (targets.length === 0) {
      setPendingDeleteFiles([]);
      return;
    }
    setDeleting(true);
    try {
      const results = await Promise.allSettled(
        targets.map((file) => fileService.remove(file.path)),
      );
      const removedPaths: string[] = [];
      let firstError: unknown = null;
      results.forEach((result, index) => {
        if (result.status === "fulfilled") {
          removedPaths.push(targets[index].path);
        } else if (firstError === null) {
          firstError = result.reason;
        }
      });

      if (removedPaths.length > 0) {
        pruneRemovedState(removedPaths);
        onFilesRemoved?.(removedPaths);
      }

      setPendingDeleteFiles([]);
      setDeleting(false);

      const refreshParents = getDeleteRefreshParents(targets, removedPaths);
      await Promise.all(refreshParents.map((parent) => loadDirectory(parent, true)));
      onChanged?.();

      if (firstError !== null) {
        toast.error(
          firstError instanceof Error
            ? firstError.message
            : t("file_manager.action_failed", "File operation failed"),
        );
      } else {
        toast.success(t("file_manager.action_success", "File operation completed"));
      }
    } finally {
      setPendingDeleteFiles([]);
      setDeleting(false);
    }
  }, [
    deleting,
    fileService,
    loadDirectory,
    onChanged,
    onFilesRemoved,
    pendingDeleteFiles,
    pruneRemovedState,
    t,
    uuid,
  ]);

  const buildContextMenuItems = useCallback(
    (file: RemoteFileInfo | null): ContextMenuItemConfig[] => {
      if (!file || normalizeTreePath(file.path) === normalizedRootPath) {
        return [
          { key: "new-file", label: t("file_manager.new_file", "New File"), icon: <FilePlus2 size={14} />, onSelect: () => startCreate("file", normalizedRootPath) },
          { key: "new-folder", label: t("file_manager.new_folder", "New Folder"), icon: <FolderPlus size={14} />, onSelect: () => startCreate("folder", normalizedRootPath) },
          { key: "upload", label: t("file_manager.upload", "Upload"), icon: <Upload size={14} />, onSelect: () => openUpload(normalizedRootPath) },
          { key: "paste", label: clipboardSource ? (clipboardSource.cut ? t("file_manager.move_here", "Move here") : t("file_manager.copy_here", "Copy here")) : t("file_manager.paste", "Paste"), icon: <FolderInput size={14} />, disabled: !clipboardSource, onSelect: () => void pasteInto(normalizedRootPath) },
          { key: "refresh", label: t("common.refresh", "Refresh"), icon: <RefreshCw size={14} />, separatorBefore: true, onSelect: () => void loadDirectory(normalizedRootPath, true) },
        ];
      }

      const items: ContextMenuItemConfig[] = file.is_dir
        ? [
            { key: "open-folder", label: t("file_manager.open", "Open"), icon: <FolderOpen size={14} />, onSelect: () => toggleDirectory(file.path) },
            { key: "new-file", label: t("file_manager.new_file", "New File"), icon: <FilePlus2 size={14} />, onSelect: () => startCreate("file", file.path) },
            { key: "new-folder", label: t("file_manager.new_folder", "New Folder"), icon: <FolderPlus size={14} />, onSelect: () => startCreate("folder", file.path) },
            { key: "upload", label: t("file_manager.upload", "Upload"), icon: <Upload size={14} />, onSelect: () => openUpload(file.path) },
            {
              key: "refresh-directory",
              label: t("common.refresh", "Refresh"),
              icon: <RefreshCw size={14} />,
              separatorBefore: true,
              onSelect: () => void loadDirectory(file.path, true),
            },
          ]
        : [
            { key: "open-editor", label: t("file_manager.open_in_editor", "Open in editor"), icon: <FileCode2 size={14} />, onSelect: () => onOpenFile(file) },
            { key: "download", label: t("file_manager.download", "Download"), icon: <Download size={14} />, onSelect: () => downloadFile(file) },
            { key: "upload", label: t("file_manager.upload", "Upload"), icon: <Upload size={14} />, onSelect: () => openUpload(remoteDirname(file.path)) },
          ];

      items.push(
        { key: "copy", label: t("file_manager.copy", "Copy"), icon: <ClipboardCopy size={14} />, separatorBefore: true, onSelect: () => setClipboardSource({ paths: [file.path], cut: false }) },
        { key: "copy-path", label: t("file_manager.copy_path", "Copy path"), icon: <Copy size={14} />, onSelect: () => void copySelectedPaths([file]) },
        { key: "cut", label: t("file_manager.cut", "Cut"), icon: <Scissors size={14} />, onSelect: () => setClipboardSource({ paths: [file.path], cut: true }) },
        { key: "paste", label: clipboardSource ? (clipboardSource.cut ? t("file_manager.move_here", "Move here") : t("file_manager.copy_here", "Copy here")) : t("file_manager.paste", "Paste"), icon: <FolderInput size={14} />, disabled: !clipboardSource || !file.is_dir, onSelect: () => void pasteInto(file.path) },
        { key: "rename", label: t("file_manager.rename", "Rename"), icon: <Pencil size={14} />, separatorBefore: true, onSelect: () => {
          setRenamingPath(file.path);
          setRenameValue(file.name);
        } },
        { key: "permissions", label: t("file_manager.permissions", "Permissions"), icon: <KeyRound size={14} />, onSelect: () => beginAction("permissions", file) },
        { key: "delete", label: t("file_manager.delete", "Delete"), icon: <Trash2 size={14} />, destructive: true, separatorBefore: true, onSelect: () => setPendingDeleteFiles([file]) },
      );
      return items;
    },
    [beginAction, clipboardSource, copySelectedPaths, downloadFile, loadDirectory, normalizedRootPath, onOpenFile, openUpload, pasteInto, startCreate, t, toggleDirectory],
  );

  const resolveActiveSelection = useCallback((file: RemoteFileInfo): RemoteFileInfo[] => {
    if (!selectedPathsRef.current.has(normalizeTreePath(file.path))) return [file];
    const selected = Array.from(selectedPathsRef.current)
      .map((path) => findTreeFile(rootPath, path, children))
      .filter((item): item is RemoteFileInfo => Boolean(item));
    return selected.length > 0 ? selected : [file];
  }, [children, rootPath]);

  const moveSelectedPaths = useCallback(async (sourcePaths: string[], destination: string) => {
    const movedPaths = sourcePaths.filter((source) => {
      const targetPath = joinRemotePath(destination, remoteBasename(source));
      return targetPath !== source && !isInvalidMoveDestination(source, destination);
    });
    if (movedPaths.length === 0) {
      setInternalDrag(null);
      setDragTarget(null);
      internalDragPathsRef.current = null;
      return;
    }

    setSubmitting(true);
    const sourceParents = new Set(movedPaths.map((source) => remoteDirname(source)));
    const refreshPaths = Array.from(new Set([destination, ...sourceParents]));
    try {
      for (const source of movedPaths) {
        const targetPath = joinRemotePath(destination, remoteBasename(source));
        await fileService.move(source, targetPath);
        onFileRenamed?.(source, targetPath);
      }
      if (clipboardSource?.cut) {
        const remaining = clipboardSource.paths.filter((source) => !movedPaths.includes(source));
        setClipboardSource(remaining.length > 0 ? { ...clipboardSource, paths: remaining } : null);
      }
      await Promise.all(refreshPaths.map((path) => loadDirectory(path, true)));
      selectedPathsRef.current = new Set();
      setSelectedPath(null);
      toast.success(t("file_manager.action_success", "File operation completed"));
      onChanged?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("file_manager.action_failed", "File operation failed"));
      await Promise.all(refreshPaths.map((path) => loadDirectory(path, true)));
    } finally {
      setSubmitting(false);
      setInternalDrag(null);
      setDragTarget(null);
    }
    internalDragPathsRef.current = null;
  }, [clipboardSource, fileService, loadDirectory, onChanged, onFileRenamed, t]);

  const buildMultipleTreeMenuItems = useCallback((activeSelection: RemoteFileInfo[]): ContextMenuItemConfig[] => {
    if (activeSelection.length <= 1) return [];
    return [
      { key: "download", label: `${t("file_manager.download", "Download")} (${activeSelection.filter((item) => !item.is_dir).length})`, icon: <Download size={14} />, disabled: !activeSelection.some((item) => !item.is_dir), onSelect: () => activeSelection.filter((item) => !item.is_dir).forEach((item, index) => window.setTimeout(() => downloadFile(item), index * 180)) },
      { key: "copy", label: `${t("file_manager.copy", "Copy")} (${activeSelection.length})`, icon: <ClipboardCopy size={14} />, separatorBefore: true, onSelect: () => setClipboardSource({ paths: activeSelection.map((item) => item.path), cut: false }) },
      { key: "cut", label: `${t("file_manager.cut", "Cut")} (${activeSelection.length})`, icon: <Scissors size={14} />, onSelect: () => setClipboardSource({ paths: activeSelection.map((item) => item.path), cut: true }) },
      { key: "delete", label: `${t("file_manager.delete", "Delete")} (${activeSelection.length})`, icon: <Trash2 size={14} />, destructive: true, separatorBefore: true, onSelect: () => setPendingDeleteFiles(activeSelection) },
    ];
  }, [downloadFile, t]);

  const buildTreeContextMenuItems = useCallback(
    (file: RemoteFileInfo | null): ContextMenuItemConfig[] => {
      if (!file) return buildContextMenuItems(file);
      const multipleItems = buildMultipleTreeMenuItems(resolveActiveSelection(file));
      return multipleItems.length > 0 ? multipleItems : buildContextMenuItems(file);
    },
    [buildContextMenuItems, buildMultipleTreeMenuItems, resolveActiveSelection],
  );

  const handleDragOver = (event: ReactDragEvent<HTMLElement>, target: DragTarget) => {
    const isBrowserUpload = event.dataTransfer.types.includes("Files");
    const isInternalMove = internalDragPathsRef.current !== null
      || event.dataTransfer.types.includes("text/plain");
    if (!isBrowserUpload && !isInternalMove && !internalDrag) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = isBrowserUpload ? "copy" : "move";
    setDragTarget(target);
  };

  const handleDrop = async (event: ReactDragEvent<HTMLElement>, target: DragTarget) => {
    const draggedPaths = decodeRemoteDragPaths(event.dataTransfer.getData("text/plain"));
    const sourcePaths = draggedPaths ?? (internalDragPathsRef.current !== null ? internalDragPathsRef.current : null);
    if (sourcePaths?.length) {
      event.preventDefault();
      const destination =
        target.kind === "root"
          ? rootPath
          : target.kind === "file"
            ? remoteDirname(target.path)
            : target.path;
      await moveSelectedPaths(sourcePaths, destination);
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
    const destination =
      target.kind === "root"
        ? rootPath
        : target.kind === "file"
          ? remoteDirname(target.path)
          : target.path;
    await uploadFiles(droppedFiles, destination);
  };

  const startInternalDrag = (file: RemoteFileInfo) => {
    const sourcePaths =
      selectedPathsRef.current.has(normalizeTreePath(file.path))
        ? resolveActiveSelection(file).map((item) => item.path)
      : [file.path];
    internalDragPathsRef.current = sourcePaths;
    setInternalDrag(sourcePaths);
    return sourcePaths;
  };

  const renameSelected = useCallback(() => {
    if (selectedPathsRef.current.size !== 1) return;
    const selectedPath = String(selectedPathsRef.current.values().next().value);
    const selectedFile = findTreeFile(rootPath, selectedPath, children);
    if (!selectedFile) return;
    setRenamingPath(selectedPath);
    setRenameValue(selectedFile.name);
  }, [children, rootPath]);

  const submitInlineRename = useCallback(async () => {
    const file = findTreeFile(rootPath, renamingPath ?? "", children);
    const name = renameValue.trim();
    setRenamingPath(null);
    if (!uuid || !file || !name || name === file.name) return;
    setSubmitting(true);
    try {
      await fileService.move(file.path, joinRemotePath(remoteDirname(file.path), name));
      await loadDirectory(remoteDirname(file.path), true);
      onFileRenamed?.(file.path, joinRemotePath(remoteDirname(file.path), name));
      toast.success(t("file_manager.action_success", "File operation completed"));
      onChanged?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("file_manager.action_failed", "File operation failed"));
      await loadDirectory(remoteDirname(file.path), true);
    } finally {
      setSubmitting(false);
    }
  }, [children, fileService, loadDirectory, onChanged, onFileRenamed, renameValue, renamingPath, rootPath, t, uuid]);

  const cancelInlineRename = useCallback(() => {
    setRenamingPath(null);
    setRenameValue("");
  }, []);

  // 在编辑器左侧远程文件树区域使用 Ctrl/Cmd+V 粘贴剪贴板文件或图像，上传到所选目录（或根目录）
  useEffect(() => {
    if (!uuid || !rootPath || action !== null) return;
    const handlePaste = (event: ClipboardEvent) => {
      if (event.defaultPrevented) return;
      const panel = treePanelRef.current;
      if (!panel) return;
      const rect = panel.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      const activeEl = document.activeElement;
      if (isEditableEventTarget(event.target) || isEditableEventTarget(activeEl)) return;

      const focusedInside = Boolean(activeEl && panel.contains(activeEl));
      const bodyFocused =
        !activeEl || activeEl === document.body || activeEl === document.documentElement;
      if (!focusedInside && !(isHoveredRef.current && bodyFocused)) return;

      let targetDir = normalizedRootPath;
      if (selectedPathsRef.current.size === 1) {
        const onlyPath = String(selectedPathsRef.current.values().next().value);
        const selectedEntry = findTreeFile(rootPath, onlyPath, childrenRef.current);
        if (selectedEntry) {
          targetDir = normalizeTreePath(selectedEntry.is_dir ? selectedEntry.path : remoteDirname(selectedEntry.path));
        }
      }

      const existingNames = new Set((childrenRef.current[targetDir] ?? []).map((item) => item.name));
      const pastedFiles = getClipboardUploadFiles(event.clipboardData, existingNames);
      if (pastedFiles.length > 0) {
        event.preventDefault();
        closeContextMenu();
        if (targetDir !== normalizedRootPath) {
          setExpanded((current) => new Set(current).add(targetDir));
        }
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
        void pasteInto(targetDir);
      }
    };
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [action, clipboardSource, closeContextMenu, normalizedRootPath, pasteInto, rootPath, t, uploadFiles, uuid]);

  const resolveActionDirectory = useCallback(() => {
    if (selectedPathsRef.current.size === 1) {
      const onlyPath = String(selectedPathsRef.current.values().next().value);
      const entry = findTreeFile(rootPath, onlyPath, childrenRef.current);
      if (entry) {
        return normalizeTreePath(entry.is_dir ? entry.path : remoteDirname(entry.path));
      }
    }
    if (activePath) {
      return normalizeTreePath(remoteDirname(activePath));
    }
    return normalizedRootPath;
  }, [activePath, normalizedRootPath, rootPath]);

  const collapseAll = useCallback(() => {
    const next = new Set(normalizedRootPath ? [normalizedRootPath] : []);
    expandedRef.current = next;
    setExpanded(next);
  }, [normalizedRootPath]);

  const refreshAll = useCallback(() => {
    if (!normalizedRootPath) return;
    const dirsToRefresh = new Set<string>([normalizedRootPath]);
    expandedRef.current.forEach((dir) => {
      const normalizedDir = normalizeTreePath(dir);
      if (normalizedDir === normalizedRootPath || childrenRef.current[normalizedDir] !== undefined) {
        dirsToRefresh.add(normalizedDir);
      }
    });
    dirsToRefresh.forEach((dir) => {
      void loadDirectory(dir, true);
    });
  }, [loadDirectory, normalizedRootPath]);

  useImperativeHandle(
    ref,
    () => ({
      createFile: () => startCreate("file", resolveActionDirectory()),
      createFolder: () => startCreate("folder", resolveActionDirectory()),
      collapseAll,
      refreshAll,
      reveal: (path: string) => revealTreePath(path, true),
      getLoadedFiles: () => Object.values(childrenRef.current).flat(),
    }),
    [collapseAll, refreshAll, resolveActionDirectory, revealTreePath, startCreate],
  );

  const normalizedFilter = filterQuery.trim().toLowerCase();

  const sortedChildren = useMemo(() => {
    const map: Record<string, RemoteFileInfo[]> = {};
    for (const [dir, items] of Object.entries(children)) {
      const visible = showHidden ? items : items.filter((item) => !isHiddenFileName(item.name));
      map[dir] = sortRemoteFilesBy(visible, sortConfig);
    }
    return map;
  }, [children, showHidden, sortConfig]);

  const matchingTreePaths = useMemo(() => {
    if (!normalizedFilter) return null;
    const matched = new Set<string>();
    const visit = (dirKey: string): boolean => {
      const items = sortedChildren[dirKey] ?? [];
      let anyMatch = false;
      for (const item of items) {
        const key = normalizeTreePath(item.path);
        const selfMatch = item.name.toLowerCase().includes(normalizedFilter);
        const childMatch = item.is_dir ? visit(key) : false;
        if (selfMatch || childMatch) {
          matched.add(key);
          anyMatch = true;
        }
      }
      return anyMatch;
    };
    if (normalizedRootPath) {
      matched.add(normalizedRootPath);
      visit(normalizedRootPath);
    }
    return matched;
  }, [normalizedFilter, normalizedRootPath, sortedChildren]);

  const cutPathsSet = useMemo(
    () =>
      clipboardSource?.cut
        ? new Set(clipboardSource.paths.map(normalizeTreePath))
        : null,
    [clipboardSource],
  );

  const handleTreeKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (isEditableEventTarget(event.target)) return;
      const orderedPaths = Array.from(
        treeScrollRef.current?.querySelectorAll<HTMLElement>("[data-tree-path]") ?? [],
      )
        .map((el) => el.dataset.treePath)
        .filter((p): p is string => Boolean(p) && p !== normalizedRootPath);

      const currentPath =
        lastSelectedPathRef.current ??
        (selectedPathsRef.current.size > 0
          ? String(selectedPathsRef.current.values().next().value)
          : null);
      const currentIdx = currentPath ? orderedPaths.indexOf(currentPath) : -1;

      const selectByIndex = (nextIdx: number, extend: boolean) => {
        if (orderedPaths.length === 0) return;
        const clamped = Math.max(0, Math.min(orderedPaths.length - 1, nextIdx));
        const targetPath = orderedPaths[clamped];
        if (extend && lastSelectedPathRef.current) {
          const anchor = orderedPaths.indexOf(lastSelectedPathRef.current);
          const start = Math.min(anchor >= 0 ? anchor : clamped, clamped);
          const end = Math.max(anchor >= 0 ? anchor : clamped, clamped);
          const next = new Set<string>();
          for (let i = start; i <= end; i += 1) next.add(orderedPaths[i]);
          selectedPathsRef.current = next;
          setSelectedPath(targetPath);
        } else {
          selectedPathsRef.current = new Set([targetPath]);
          setSelectedPath(targetPath);
          lastSelectedPathRef.current = targetPath;
        }
        const el = treeScrollRef.current?.querySelector<HTMLElement>(
          `[data-tree-path="${CSS.escape(targetPath)}"]`,
        );
        el?.scrollIntoView({ block: "nearest" });
      };

      if (event.key === "ArrowDown") {
        event.preventDefault();
        selectByIndex(currentIdx < 0 ? 0 : currentIdx + 1, event.shiftKey);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        selectByIndex(currentIdx < 0 ? orderedPaths.length - 1 : currentIdx - 1, event.shiftKey);
        return;
      }
      if (event.key === "ArrowRight" && currentPath) {
        const entry = findTreeFile(rootPath, currentPath, childrenRef.current);
        if (entry?.is_dir) {
          event.preventDefault();
          if (!expandedRef.current.has(currentPath)) {
            toggleDirectory(entry.path);
          } else if (currentIdx >= 0 && currentIdx + 1 < orderedPaths.length) {
            selectByIndex(currentIdx + 1, false);
          }
        }
        return;
      }
      if (event.key === "ArrowLeft" && currentPath) {
        event.preventDefault();
        const entry = findTreeFile(rootPath, currentPath, childrenRef.current);
        if (entry?.is_dir && expandedRef.current.has(currentPath)) {
          toggleDirectory(entry.path);
        } else {
          const parent = normalizeTreePath(remoteDirname(currentPath));
          const parentIdx = orderedPaths.indexOf(parent);
          if (parentIdx >= 0) selectByIndex(parentIdx, false);
        }
        return;
      }
      if (event.key === "Enter" && currentPath) {
        const entry = findTreeFile(rootPath, currentPath, childrenRef.current);
        if (entry) {
          event.preventDefault();
          if (entry.is_dir) toggleDirectory(entry.path);
          else onOpenFile(entry);
        }
        return;
      }
      if (event.key === "F2") {
        event.preventDefault();
        renameSelected();
        return;
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        if (selectedPathsRef.current.size > 0) {
          event.preventDefault();
          const files = Array.from(selectedPathsRef.current)
            .map((p) => findTreeFile(rootPath, p, childrenRef.current))
            .filter((item): item is RemoteFileInfo => Boolean(item));
          if (files.length > 0) setPendingDeleteFiles(files);
        }
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
        event.preventDefault();
        const next = new Set(orderedPaths);
        selectedPathsRef.current = next;
        setSelectedPath(orderedPaths[0] ?? null);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && (event.key.toLowerCase() === "c" || event.key.toLowerCase() === "x")) {
        if (selectedPathsRef.current.size > 0) {
          event.preventDefault();
          const cut = event.key.toLowerCase() === "x";
          const paths = Array.from(selectedPathsRef.current);
          setClipboardSource({ paths, cut });
          toast.info(
            cut
              ? t("file_manager.cut_to_clipboard", { count: paths.length, defaultValue: `Cut ${paths.length} item(s)` })
              : t("file_manager.copied_to_clipboard", { count: paths.length, defaultValue: `Copied ${paths.length} item(s)` }),
          );
        }
        return;
      }
      if (event.key === "Escape") {
        if (selectedPathsRef.current.size > 0 || clipboardSource) {
          selectedPathsRef.current = new Set();
          setSelectedPath(null);
          setClipboardSource(null);
        }
      }
    },
    [clipboardSource, normalizedRootPath, onOpenFile, renameSelected, rootPath, t, toggleDirectory],
  );

  const renderNode = (file: RemoteFileInfo, depth: number, ancestors = new Set<string>()) => {
    const normalizedPath = normalizeTreePath(file.path);
    const isRootNode = normalizedPath === normalizedRootPath;
    const isExpanded = expanded.has(normalizedPath) || Boolean(normalizedFilter && matchingTreePaths?.has(normalizedPath));
    const isLoading = loading.has(normalizedPath);
    const rawNested = isExpanded ? sortedChildren[normalizedPath] ?? [] : [];
    const nested = matchingTreePaths
      ? rawNested.filter((child) => matchingTreePaths.has(normalizeTreePath(child.path)))
      : rawNested;
    const isContextTarget = contextTarget?.path === file.path;
    const isDropTarget =
      (dragTarget?.kind === "directory" && dragTarget.path === file.path) ||
      (dragTarget?.kind === "file" && dragTarget.path === file.path);
    const isCut = Boolean(cutPathsSet?.has(normalizedPath));
    const isHidden = !isRootNode && isHiddenFileName(file.name);
    return (
      /*
        注意两个「不要」：
        1) 不要在这一层写 whileTap —— 这一层是「节点 + 其全部子节点」的容器，
           按压反馈会把整棵子树一起缩放，看起来像资源管理器整体抖了一下。
           按压反馈只给下面那一行按钮。
        2) 不要在这一层写 layout —— 同理，它会监听整棵子树的高度变化，
           展开/收起时父节点会跟着做位移动画，出现层层错位的抖动。
           子项增删的补位交给 Collapse 的高度弹簧就够了。
      */
      <motion.div
        key={file.path}
        initial={CONTENT_MOTION.item.initial}
        animate={CONTENT_MOTION.item.animate}
        exit={CONTENT_MOTION.item.exit}
        transition={{
          y: MOTION_SPRING.snappy,
          scale: MOTION_SPRING.snappy,
          opacity: MOTION_TRANSITION.fade,
        }}
      >
        {/*
          按压反馈只作用在这一行按钮上（而不是外层子树容器），
          所以点哪一项就只有哪一项轻微压扁。
        */}
        <PressableButton
          type="button"
          data-tree-path={normalizedPath}
          draggable={!marqueeActiveRef.current && marqueeRect === null && renamingPath !== file.path}
          tapScale={0.985}
          className={`group/tree-row relative my-0.5 flex h-6 w-full items-center gap-1 rounded-[4px] border-0 pr-1 text-left text-xs transition-colors ${
            isCut ? "opacity-45" : isHidden ? "opacity-75" : ""
          } ${
            activePath && normalizeTreePath(activePath) === normalizedPath
              ? "bg-white/[0.16] text-white"
              : selectedPathsRef.current.has(normalizedPath)
                ? "bg-sky-500/25 text-white"
              : isContextTarget
                ? "bg-white/[0.1] text-[#eeeeee]"
                : isDropTarget
                  ? "bg-sky-500/20 text-[#eeeeee]"
                  : "bg-transparent text-[#d4d4d4] hover:bg-white/[0.08]"
          }`}
          style={{ paddingLeft: `${Math.max(4, depth * 12 + 4)}px`, transformOrigin: "left center" }}
          onDragStart={(event) => {
            if (marqueeTrackingRef.current) {
              event.preventDefault();
              return;
            }
            event.dataTransfer.effectAllowed = "move";
            const sourcePaths = startInternalDrag(file);
            event.dataTransfer.setData("text/plain", encodeRemoteDragPaths(sourcePaths));
          }}
          onDragEnd={() => {
            internalDragPathsRef.current = null;
            setInternalDrag(null);
            setDragTarget(null);
          }}
          onClick={(event) => {
            if (renamingPath === file.path) return;
            closeContextMenu();
            handleSelect(file, event);
            const plainClick = !event.ctrlKey && !event.metaKey && !event.shiftKey;
            if (plainClick && file.is_dir) toggleDirectory(file.path);
            if (plainClick && !file.is_dir) onOpenFile(file);
          }}
          onContextMenu={(event) => {
            event.stopPropagation();
            if (!selectedPathsRef.current.has(normalizedPath)) setSelectedOnly(file);
            setContextTarget(file);
            openContextMenu(event);
          }}
          onDragOver={(event) => {
            event.stopPropagation();
            const dropTarget = file.is_dir
              ? { kind: "directory" as const, path: file.path }
              : { kind: "file" as const, path: file.path };
            handleDragOver(event, dropTarget);
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragTarget(null);
          }}
          onDrop={(event) => {
            event.stopPropagation();
            if (file.is_dir) {
              void handleDrop(event, { kind: "directory", path: file.path });
            } else {
              void handleDrop(event, { kind: "file", path: file.path });
            }
          }}
          title={file.path}
        >
          {/* VS Code 风格垂直缩进参考线 */}
          {depth > 0 &&
            Array.from({ length: depth }, (_, level) => (
              <span
                key={level}
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 w-px bg-white/[0.06] transition-colors group-hover/tree:bg-white/[0.12]"
                style={{ left: `${level * 12 + 10}px` }}
              />
            ))}
          {file.is_dir ? (
            <ChevronRight
              size={13}
              className={`shrink-0 transition-transform ${isExpanded ? "rotate-90" : ""}`}
            />
          ) : (
            <span className="w-[13px] shrink-0" />
          )}
          <FileTypeIcon name={file.name} isDir={file.is_dir} expanded={isExpanded} size={14} />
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
              className="h-5 min-w-0 flex-1 rounded-[4px] border border-[#007acc] bg-black/50 px-1 text-xs text-[#eeeeee] outline-none"
            />
          ) : (
            <span className="min-w-0 whitespace-nowrap">
              {file.name}
              {file.is_symlink && file.target && (
                <span className="ml-1 text-[10px] text-[#6a9955]">
                  {`-> ${file.target}`}
                </span>
              )}
            </span>
          )}
          {file.is_symlink && (
            <Link2 size={11} className="ml-auto mr-1 shrink-0 text-[#6a9955]" />
          )}
          {file.is_dir && renamingPath !== file.path && (
            <span className="ml-auto flex shrink-0 items-center gap-0.5 pl-1 opacity-0 transition-opacity group-hover/tree-row:opacity-100">
              <span
                role="button"
                tabIndex={-1}
                onClick={(event) => {
                  event.stopPropagation();
                  startCreate("file", file.path);
                }}
                title={t("file_manager.new_file", "New File")}
                className="inline-flex h-4 w-4 items-center justify-center rounded-[3px] text-neutral-400 hover:bg-white/[0.15] hover:text-white"
              >
                <FilePlus2 size={11} />
              </span>
              <span
                role="button"
                tabIndex={-1}
                onClick={(event) => {
                  event.stopPropagation();
                  startCreate("folder", file.path);
                }}
                title={t("file_manager.new_folder", "New Folder")}
                className="inline-flex h-4 w-4 items-center justify-center rounded-[3px] text-neutral-400 hover:bg-white/[0.15] hover:text-white"
              >
                <FolderPlus size={11} />
              </span>
            </span>
          )}
          {/* 已有子项的刷新才显示行内转圈；第一次展开由下方占位行骨架表示 */}
          {isLoading && children[normalizedPath] !== undefined && (
            <Loader2 size={12} className="ml-1 shrink-0 animate-spin text-[#55a7e0]" />
          )}
        </PressableButton>
        {file.is_dir && (
          // content 层：目录展开用高度弹簧，收起时保留当前速度顺势转向
          <Collapse open={isExpanded} style={{ overflow: "hidden" }}>
            {/*
              第一次展开、子项还没到：先按目录形状放几行占位（同行高、同缩进），Collapse 立即有高度可展开；
              Skeletonize 常驻，子项到达时同一容器揭开。正在此目录下新建时不进骨架（inert 会让输入框失焦）。
            */}
            <Skeletonize
              loading={isExpanded && isLoading && children[normalizedPath] === undefined && creatingEntry?.parentPath !== normalizedPath}
            >
            {isExpanded && isLoading && children[normalizedPath] === undefined && creatingEntry?.parentPath !== normalizedPath &&
              TREE_PLACEHOLDER_ROWS.slice(0, depth === 0 ? 6 : 3).map((width, index) => (
                <div
                  key={`placeholder-${index}`}
                  className="my-0.5 flex h-6 items-center gap-1 text-xs"
                  style={{ paddingLeft: `${Math.max(4, (depth + 1) * 12 + 4)}px` }}
                >
                  <span className="w-[13px] shrink-0" />
                  <span className="h-[15px] w-[15px] shrink-0" />
                  <span className="whitespace-nowrap">{skeletonText(width)}</span>
                </div>
              ))}
            <AnimatePresence initial={false}>
              {isExpanded &&
                nested
                  .filter((child) => !ancestors.has(normalizeTreePath(child.path)))
                  .map((child) => renderNode(child, depth + 1, new Set(ancestors).add(normalizedPath)))}
              {isExpanded && creatingEntry?.parentPath === normalizedPath && (
                <motion.div
                  key={`${file.path}-creating`}
                  initial={CONTENT_MOTION.item.initial}
                  animate={CONTENT_MOTION.item.animate}
                  exit={CONTENT_MOTION.item.exit}
                  transition={MOTION_SPRING.snappy}
                  data-tree-spacer=""
                  className="my-0.5 flex h-6 items-center gap-1"
                  style={{ paddingLeft: `${Math.max(4, (depth + 1) * 12 + 4)}px` }}
                >
                  <span className="w-[13px] shrink-0" />
                  {creatingEntry.kind === "folder"
                    ? <Folder size={15} className="shrink-0 text-[#dcb67a]" />
                    : <FileCode2 size={14} className="shrink-0 text-[#8da9c4]" />}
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
                    className="h-5 min-w-0 flex-1 rounded-[4px] border border-[#007acc] bg-black/50 px-1 text-xs text-[#eeeeee] outline-none"
                  />
                </motion.div>
              )}
            </AnimatePresence>
            </Skeletonize>
          </Collapse>
        )}
      </motion.div>
    );
  };

  if (!rootPath) {
    return null;
  }

  const actionTitle =
    action === "permissions"
            ? t("file_manager.permissions", "Permissions")
            : t("file_manager.new_file", "New File");

  return (
    <div
      ref={treePanelRef}
      className="group/tree relative flex h-full min-h-0 flex-col outline-none"
      onMouseEnter={() => { isHoveredRef.current = true; }}
      onMouseLeave={() => { isHoveredRef.current = false; }}
      onMouseDown={(event) => {
        if (!isEditableEventTarget(event.target)) {
          treePanelRef.current?.focus({ preventScroll: true });
        }
      }}
      onClick={closeContextMenu}
      tabIndex={0}
      onKeyDown={handleTreeKeyDown}
    >
      <div
        ref={treeScrollRef}
        className={`relative min-h-0 flex-1 select-none overflow-auto pt-1 pb-8 pl-4 pr-1 ${
          dragTarget?.kind === "root" ? "ring-1 ring-inset ring-[#55a7e0]" : ""
        }`}
        onDragOver={(event) => handleDragOver(event, { kind: "root" })}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragTarget(null);
        }}
        onDrop={(event) => void handleDrop(event, { kind: "root" })}
        onMouseDown={startMarqueeSelection}
        onClick={(event) => {
          if (consumeJustMarqueeSelected()) {
            return;
          }
          if (!(event.target as HTMLElement).closest("[data-tree-path],[data-tree-spacer]")) {
            selectedPathsRef.current = new Set();
            setSelectedPath(null);
            lastSelectedPathRef.current = null;
          }
        }}
        onContextMenu={(event) => {
          setContextTarget(null);
          openContextMenu(event);
        }}
      >
        <div className="relative w-max min-w-full" style={{ width: "max-content", minWidth: "100%" }}>
          {renderNode(root, 0)}
        </div>
        {marqueeRect && (
          <div
            aria-hidden
            className="pointer-events-none absolute z-10 border border-[#55a7e0] bg-[#55a7e0]/12"
            style={{
              left: `${marqueeRect.left}px`,
              top: `${marqueeRect.top}px`,
              width: `${marqueeRect.width}px`,
              height: `${marqueeRect.height}px`,
            }}
          />
        )}
      </div>
      <input
		ref={uploadInputRef}
		type="file"
		className="hidden"
		multiple
		onChange={(event) => {
		  const files = Array.from(event.currentTarget.files ?? []);
		  event.currentTarget.value = "";
		  if (files.length) void uploadFiles(files, uploadTargetRef.current || rootPath);
		}}
	  />
      {/* 常驻挂载：TerminalUploadProgress 内部用 AnimatePresence 收起，外面再条件渲染会把退场动画截掉 */}
      <TerminalUploadProgress progress={uploadProgress} onCancel={cancelUpload} />

      <FileContextMenu
        open={contextMenuOpen}
        position={contextMenuPosition}
        items={buildTreeContextMenuItems(contextTarget)}
        onOpenChange={(open) => {
          if (!open) {
            closeContextMenu();
            setContextTarget(null);
          }
        }}
      />

      <TerminalDialog
        open={action !== null}
        title={actionTitle}
        description={actionFile ? `${t("file_manager.path", "Path")}: ${actionFile.path}` : undefined}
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
        submitting={deleting}
        onConfirm={() => void runPendingDelete()}
        onCancel={() => {
          if (!deleting) setPendingDeleteFiles([]);
        }}
      />
    </div>
  );
});

export default RemoteFileTree;
