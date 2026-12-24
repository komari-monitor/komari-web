import { useCallback, useEffect, useState } from "react";
import {
  ChevronRight,
  Folder,
  FolderOpen,
  HardDrive,
  Pin,
  PinOff,
  Server,
  Star,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { getOSImage } from "@/utils/osImageHelper";
import {
  getActiveRemoteFileDrag,
  setRemoteDropIndicator,
} from "../desktop/remoteFileDrag";
import type { RemoteFileInfo } from "../fileManagerApi";
import type { RemoteFileService } from "../useRemoteFileService";
import {
  canMovePathsToDir,
  decodeDragPaths,
  getTabDisplayLabel,
  normalizePath,
  pathBasename,
} from "./explorerUtils";

interface ExplorerNavPaneProps {
  uuid: string;
  serverName?: string;
  serverOs?: string;
  currentPath: string;
  bookmarks: string[];
  showHidden: boolean;
  refreshSignal: number;
  fileService: RemoteFileService;
  width: number;
  onNavigate: (path: string) => void;
  onOpenInNewTab: (path: string) => void;
  onAddBookmark: (path: string) => void;
  onRemoveBookmark: (path: string) => void;
  onMovePathsToDir: (sourcePaths: string[], destinationDir: string) => void;
}

interface TreeNodeState {
  path: string;
  name: string;
}

const isHiddenName = (name: string) =>
  name.startsWith(".") && name !== "." && name !== "..";

export function ExplorerNavPane({
  uuid,
  serverName,
  serverOs,
  currentPath,
  bookmarks,
  showHidden,
  refreshSignal,
  fileService,
  width,
  onNavigate,
  onOpenInNewTab,
  onAddBookmark,
  onRemoveBookmark,
  onMovePathsToDir,
}: ExplorerNavPaneProps) {
  const { t } = useTranslation();
  const [roots, setRoots] = useState<RemoteFileInfo[]>([]);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [childrenMap, setChildrenMap] = useState<Record<string, TreeNodeState[]>>({});
  const [loadingPaths, setLoadingPaths] = useState<Set<string>>(() => new Set());
  const [dropHoverPath, setDropHoverPath] = useState<string | null>(null);
  const [bookmarkDropHover, setBookmarkDropHover] = useState(false);

  const normalizedCurrent = normalizePath(currentPath);

  useEffect(() => {
    let cancelled = false;
    setRoots([]);
    setChildrenMap({});
    setExpanded(new Set());
    void fileService
      .roots()
      .then((items) => {
        if (cancelled) return;
        const dirs = items.filter((item) => item.is_dir || item.path === "/" || /^[A-Za-z]:[\\/]?$/.test(item.path));
        if (dirs.length > 0) {
          setRoots(dirs);
          setExpanded(new Set([normalizePath(dirs[0].path)]));
        } else {
          setRoots([
            {
              name: "/",
              path: "/",
              is_dir: true,
              is_symlink: false,
              size: 0,
              mode: "drwxr-xr-x",
              mode_octal: "0755",
              uid: 0,
              gid: 0,
              owner: "",
              group: "",
              modified_at: "",
            },
          ]);
          setExpanded(new Set(["/"]));
        }
      })
      .catch(() => {
        if (cancelled) return;
        setRoots([
          {
            name: "/",
            path: "/",
            is_dir: true,
            is_symlink: false,
            size: 0,
            mode: "drwxr-xr-x",
            mode_octal: "0755",
            uid: 0,
            gid: 0,
            owner: "",
            group: "",
            modified_at: "",
          },
        ]);
        setExpanded(new Set(["/"]));
      });
    return () => {
      cancelled = true;
    };
  }, [fileService, uuid]);

  const loadChildren = useCallback(
    async (dirPath: string) => {
      const normalized = normalizePath(dirPath);
      setLoadingPaths((prev) => {
        const next = new Set(prev);
        next.add(normalized);
        return next;
      });
      try {
        const items = await fileService.list(normalized);
        const dirs = items
          .filter((item) => item.is_dir)
          .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }))
          .map((item) => ({ path: normalizePath(item.path), name: item.name }));
        setChildrenMap((prev) => ({ ...prev, [normalized]: dirs }));
      } catch {
        setChildrenMap((prev) => ({ ...prev, [normalized]: [] }));
      } finally {
        setLoadingPaths((prev) => {
          const next = new Set(prev);
          next.delete(normalized);
          return next;
        });
      }
    },
    [fileService],
  );

  // Lazily load children for expanded nodes whenever expanded changes or refreshSignal bumps
  useEffect(() => {
    for (const dirPath of expanded) {
      if (!(dirPath in childrenMap) && !loadingPaths.has(dirPath)) {
        void loadChildren(dirPath);
      }
    }
  }, [childrenMap, expanded, loadChildren, loadingPaths]);

  useEffect(() => {
    if (refreshSignal <= 0) return;
    setChildrenMap((prev) => {
      const next = { ...prev };
      for (const key of expanded) delete next[key];
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshSignal]);

  const toggleExpand = (path: string) => {
    const normalized = normalizePath(path);
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(normalized)) next.delete(normalized);
      else next.add(normalized);
      return next;
    });
  };

  useEffect(() => {
    const clearHover = () => {
      setDropHoverPath(null);
      setBookmarkDropHover(false);
    };
    window.addEventListener("dragend", clearHover, true);
    window.addEventListener("drop", clearHover, true);
    return () => {
      window.removeEventListener("dragend", clearHover, true);
      window.removeEventListener("drop", clearHover, true);
    };
  }, []);

  const handleTreeDragOver = (event: React.DragEvent, targetPath: string, label: string) => {
    const activePayload = getActiveRemoteFileDrag();
    if (activePayload) {
      if (activePayload.uuid !== uuid) return;
      event.preventDefault();
      event.stopPropagation();
      const valid = canMovePathsToDir(
        activePayload.files.map((item) => item.path),
        targetPath,
      );
      if (valid) {
        event.dataTransfer.dropEffect = "move";
        setDropHoverPath(targetPath);
        setRemoteDropIndicator({ kind: "move", label });
      } else {
        event.dataTransfer.dropEffect = "none";
        setDropHoverPath(null);
        setRemoteDropIndicator({ kind: "blocked" });
      }
      return;
    }
    if (!event.dataTransfer.types.includes("text/plain")) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "move";
    setDropHoverPath(targetPath);
    setRemoteDropIndicator({ kind: "move", label });
  };

  const handleTreeDrop = (event: React.DragEvent, targetPath: string) => {
    setDropHoverPath(null);
    setRemoteDropIndicator(null);
    const activePayload = getActiveRemoteFileDrag();
    if (activePayload && activePayload.uuid !== uuid) return;
    const decoded = decodeDragPaths(event.dataTransfer.getData("text/plain"));
    const paths =
      decoded?.length
        ? decoded
        : activePayload?.uuid === uuid
          ? activePayload.files.map((item) => item.path)
          : null;
    if (!paths?.length) return;
    event.preventDefault();
    event.stopPropagation();
    if (canMovePathsToDir(paths, targetPath)) {
      onMovePathsToDir(paths, targetPath);
    }
  };

  const renderTreeNode = (nodePath: string, label: string, depth: number, isRoot = false) => {
    const normalized = normalizePath(nodePath);
    const isExpanded = expanded.has(normalized);
    const isActive = normalizedCurrent === normalized;
    const isHover = dropHoverPath === normalized;
    const rawChildren = childrenMap[normalized] ?? [];
    const visibleChildren = showHidden
      ? rawChildren
      : rawChildren.filter((child) => !isHiddenName(child.name));
    const isLoading = loadingPaths.has(normalized);

    return (
      <div key={normalized}>
        <div
          data-explorer-nav-node={normalized}
          style={{ paddingLeft: `${8 + depth * 12}px` }}
          onClick={() => onNavigate(normalized)}
          onMouseDown={(event) => {
            if (event.button === 1) {
              event.preventDefault();
              onOpenInNewTab(normalized);
            }
          }}
          onDragOver={(event) => handleTreeDragOver(event, normalized, normalized === "/" ? "/" : label)}
          onDragLeave={(event) => {
            if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
            setDropHoverPath((prev) => (prev === normalized ? null : prev));
            setRemoteDropIndicator(null);
          }}
          onDrop={(event) => handleTreeDrop(event, normalized)}
          title={normalized}
          className={`group flex h-7 cursor-pointer items-center gap-1 rounded-[5px] pr-2 text-xs transition-colors ${
            isHover
              ? "bg-[#55a7e0]/25 text-white ring-1 ring-inset ring-[#55a7e0]/70"
              : isActive
                ? "bg-white/[0.12] font-medium text-white"
                : "text-neutral-300 hover:bg-white/[0.07] hover:text-white"
          }`}
        >
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              toggleExpand(normalized);
            }}
            aria-label={isExpanded ? "Collapse" : "Expand"}
            className="inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-neutral-500 hover:text-neutral-200"
          >
            <ChevronRight
              size={12}
              className={`transition-transform duration-150 ${isExpanded ? "rotate-90" : ""}`}
            />
          </button>
          {isRoot ? (
            <HardDrive size={13.5} className="shrink-0 text-[#6cb6ff]" />
          ) : isExpanded ? (
            <FolderOpen size={13.5} className="shrink-0 text-[#e5b567]" />
          ) : (
            <Folder size={13.5} className="shrink-0 text-[#dcb67a]" />
          )}
          <span className="min-w-0 flex-1 truncate">{label}</span>
          {!isRoot && !bookmarks.includes(normalized) && (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onAddBookmark(normalized);
              }}
              title={t("file_manager.add_bookmark", "Bookmark")}
              className="hidden h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-neutral-400 hover:text-[#e5c07b] group-hover:inline-flex"
            >
              <Pin size={10} />
            </button>
          )}
        </div>
        {isExpanded && (
          <div>
            {isLoading && visibleChildren.length === 0 ? (
              <div
                style={{ paddingLeft: `${28 + depth * 12}px` }}
                className="py-1 text-[10px] text-neutral-500"
              >
                {t("file_manager.loading", "Loading...")}
              </div>
            ) : (
              visibleChildren.map((child) =>
                renderTreeNode(child.path, child.name, depth + 1, false),
              )
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside
      data-explorer-nav-pane="true"
      style={{ width }}
      className="flex h-full shrink-0 flex-col overflow-y-auto border-r border-white/[0.08] bg-black/18 p-2 select-none"
    >
      {/* Quick Access / Bookmarks */}
      <div
        onDragOver={(event) => {
          const activePayload = getActiveRemoteFileDrag();
          if (activePayload) {
            if (activePayload.uuid !== uuid) return;
            const hasDirs = activePayload.files.some((item) => item.is_dir);
            if (!hasDirs) return;
            event.preventDefault();
            event.stopPropagation();
            event.dataTransfer.dropEffect = "link";
            setBookmarkDropHover(true);
            setRemoteDropIndicator({ kind: "pin" });
            return;
          }
          if (!event.dataTransfer.types.includes("text/plain")) return;
          event.preventDefault();
          event.stopPropagation();
          setBookmarkDropHover(true);
          setRemoteDropIndicator({ kind: "pin" });
        }}
        onDragLeave={(event) => {
          if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
          setBookmarkDropHover(false);
          setRemoteDropIndicator(null);
        }}
        onDrop={(event) => {
          setBookmarkDropHover(false);
          setRemoteDropIndicator(null);
          const activePayload = getActiveRemoteFileDrag();
          if (activePayload && activePayload.uuid !== uuid) return;
          const dirPaths = activePayload
            ? activePayload.files.filter((item) => item.is_dir).map((item) => item.path)
            : decodeDragPaths(event.dataTransfer.getData("text/plain"));
          if (!dirPaths?.length) return;
          event.preventDefault();
          event.stopPropagation();
          for (const p of dirPaths) onAddBookmark(p);
        }}
        className={`mb-2 rounded-[6px] p-1 transition-colors ${
          bookmarkDropHover ? "bg-[#e5c07b]/15 ring-1 ring-inset ring-[#e5c07b]/60" : ""
        }`}
      >
        <div className="mb-1 flex items-center gap-1.5 px-1.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
          <Star size={11} className="text-[#e5c07b]" />
          <span>{t("file_manager.explorer.quick_access", "Quick access")}</span>
        </div>
        {bookmarks.length === 0 ? (
          <div className="px-2 py-1.5 text-[11px] text-neutral-500">
            {t("file_manager.explorer.quick_access_hint", "Star or drop folders here")}
          </div>
        ) : (
          <div className="space-y-0.5">
            {bookmarks.map((bmPath) => {
              const normalized = normalizePath(bmPath);
              const active = normalizedCurrent === normalized;
              return (
                <div
                  key={normalized}
                  onClick={() => onNavigate(normalized)}
                  onMouseDown={(event) => {
                    if (event.button === 1) {
                      event.preventDefault();
                      onOpenInNewTab(normalized);
                    }
                  }}
                  title={normalized}
                  className={`group flex h-7 cursor-pointer items-center gap-1.5 rounded-[5px] px-2 text-xs transition-colors ${
                    active
                      ? "bg-white/[0.12] font-medium text-white"
                      : "text-neutral-300 hover:bg-white/[0.07] hover:text-white"
                  }`}
                >
                  <Folder size={13} className="shrink-0 text-[#e5c07b]" />
                  <span className="min-w-0 flex-1 truncate">{getTabDisplayLabel(normalized)}</span>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      onRemoveBookmark(normalized);
                    }}
                    title={t("file_manager.remove_bookmark", "Unpin")}
                    className="hidden h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-neutral-400 hover:text-white group-hover:inline-flex"
                  >
                    <PinOff size={10} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="my-1 h-px bg-white/[0.06]" />

      {/* This Server + Roots + Lazy Folder Tree */}
      <div className="mt-1">
        <div className="mb-1 flex items-center gap-1.5 px-1.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
          {serverOs ? (
            <img
              src={getOSImage(serverOs)}
              alt=""
              draggable={false}
              className="h-3 w-3 shrink-0 object-contain"
            />
          ) : (
            <Server size={11} className="text-[#55a7e0]" />
          )}
          <span className="truncate">{serverName || t("file_manager.explorer.this_server", "This server")}</span>
        </div>
        <div className="space-y-0.5">
          {roots.map((root) => {
            const label =
              root.path === "/"
                ? t("file_manager.explorer.root_fs", "Root (/)")
                : root.name || pathBasename(root.path);
            return renderTreeNode(root.path, label, 0, true);
          })}
        </div>
      </div>
    </aside>
  );
}

export default ExplorerNavPane;
