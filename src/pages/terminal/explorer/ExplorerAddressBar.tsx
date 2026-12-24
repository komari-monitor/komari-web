import { useCallback, useEffect, useState } from "react";
import { DropdownMenu } from "@radix-ui/themes";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  Copy,
  FileText,
  Folder,
  RefreshCw,
  Search,
  Star,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import PathBreadcrumbs from "../PathBreadcrumbs";
import {
  getActiveRemoteFileDrag,
  setRemoteDropIndicator,
} from "../desktop/remoteFileDrag";
import type { RemoteFileInfo } from "../fileManagerApi";
import {
  canMovePathsToDir,
  decodeDragPaths,
  pathDirname,
} from "./explorerUtils";

interface ExplorerAddressBarProps {
  uuid: string;
  path: string;
  history: string[];
  historyIndex: number;
  loading: boolean;
  pathEditing: boolean;
  isBookmarked: boolean;
  searchQuery: string;
  searchContent: boolean;
  searching: boolean;
  hasSearchResult: boolean;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  listDirectory: (dirPath: string) => Promise<RemoteFileInfo[]>;
  onPathEditingChange: (editing: boolean) => void;
  onNavigate: (path: string) => void;
  onJumpHistory: (index: number) => void;
  onBack: () => void;
  onForward: () => void;
  onRefresh: () => void;
  onCopyPath: () => void;
  onToggleBookmark: () => void;
  onSelectFile: (file: RemoteFileInfo) => void;
  onSearchQueryChange: (query: string) => void;
  onSearchContentChange: (content: boolean) => void;
  onRunSearch: () => void;
  onClearSearch: () => void;
  onDropMove?: (sourcePaths: string[], destDir: string) => void;
  onDropUpload?: (transfer: DataTransfer, destDir: string) => void;
}

const navBtnClass =
  "inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[5px] border-0 bg-transparent text-neutral-300 transition-colors hover:bg-white/[0.10] hover:text-white disabled:cursor-default disabled:opacity-30";

export function ExplorerAddressBar({
  uuid,
  path,
  history,
  historyIndex,
  loading,
  pathEditing,
  isBookmarked,
  searchQuery,
  searchContent,
  searching,
  hasSearchResult,
  searchInputRef,
  listDirectory,
  onPathEditingChange,
  onNavigate,
  onJumpHistory,
  onBack,
  onForward,
  onRefresh,
  onCopyPath,
  onToggleBookmark,
  onSelectFile,
  onSearchQueryChange,
  onSearchContentChange,
  onRunSearch,
  onClearSearch,
  onDropMove,
  onDropUpload,
}: ExplorerAddressBarProps) {
  const { t } = useTranslation();
  const [dropHoverPath, setDropHoverPath] = useState<string | null>(null);
  const canBack = historyIndex > 0;
  const canForward = historyIndex < history.length - 1;
  const parentPath = pathDirname(path);
  const canUp = Boolean(path && parentPath !== path);

  useEffect(() => {
    const clearHover = () => setDropHoverPath(null);
    window.addEventListener("dragend", clearHover, true);
    window.addEventListener("drop", clearHover, true);
    return () => {
      window.removeEventListener("dragend", clearHover, true);
      window.removeEventListener("drop", clearHover, true);
    };
  }, []);

  const handleSegmentDragOver = useCallback(
    (event: React.DragEvent<HTMLButtonElement>, dirPath: string, label: string) => {
      const activePayload = getActiveRemoteFileDrag();
      const isBrowserUpload = event.dataTransfer.types.includes("Files") && !activePayload;
      if (isBrowserUpload && onDropUpload) {
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = "copy";
        setDropHoverPath(dirPath);
        return;
      }
      if (!onDropMove) return;
      if (activePayload) {
        if (activePayload.uuid !== uuid) return;
        event.preventDefault();
        event.stopPropagation();
        const valid = canMovePathsToDir(
          activePayload.files.map((item) => item.path),
          dirPath,
        );
        if (valid) {
          event.dataTransfer.dropEffect = "move";
          setDropHoverPath(dirPath);
          setRemoteDropIndicator({ kind: "move", label });
        } else {
          event.dataTransfer.dropEffect = "none";
          setDropHoverPath(null);
          setRemoteDropIndicator({ kind: "blocked" });
        }
        return;
      }
      if (event.dataTransfer.types.includes("text/plain")) {
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = "move";
        setDropHoverPath(dirPath);
        setRemoteDropIndicator({ kind: "move", label });
      }
    },
    [onDropMove, onDropUpload, uuid],
  );

  const handleSegmentDragLeave = useCallback(
    (event: React.DragEvent<HTMLButtonElement>, dirPath: string) => {
      if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
      setDropHoverPath((prev) => (prev === dirPath ? null : prev));
      setRemoteDropIndicator(null);
    },
    [],
  );

  const handleSegmentDrop = useCallback(
    (event: React.DragEvent<HTMLButtonElement>, dirPath: string) => {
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
      if (paths?.length && onDropMove) {
        event.preventDefault();
        event.stopPropagation();
        if (canMovePathsToDir(paths, dirPath)) {
          onDropMove(paths, dirPath);
        }
        return;
      }
      if (event.dataTransfer.files.length > 0 && onDropUpload) {
        event.preventDefault();
        event.stopPropagation();
        onDropUpload(event.dataTransfer, dirPath);
      }
    },
    [onDropMove, onDropUpload, uuid],
  );

  return (
    <div
      data-explorer-addressbar="true"
      className="flex h-11 shrink-0 items-center gap-1 border-b border-white/[0.08] bg-[#1e2026]/85 px-2"
    >
      {/* Back / Forward / History Dropdown / Up / Refresh */}
      <div className="flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          className={navBtnClass}
          onClick={onBack}
          disabled={!canBack}
          title={t("file_manager.back", "Back (Alt+Left)")}
          aria-label={t("file_manager.back", "Back (Alt+Left)")}
        >
          <ArrowLeft size={14} />
        </button>
        <button
          type="button"
          className={navBtnClass}
          onClick={onForward}
          disabled={!canForward}
          title={t("file_manager.forward", "Forward (Alt+Right)")}
          aria-label={t("file_manager.forward", "Forward (Alt+Right)")}
        >
          <ArrowRight size={14} />
        </button>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger>
            <button
              type="button"
              disabled={history.length <= 1}
              className="inline-flex h-7 w-4 shrink-0 cursor-pointer items-center justify-center rounded-[4px] border-0 bg-transparent text-neutral-400 hover:bg-white/[0.10] hover:text-white disabled:cursor-default disabled:opacity-30"
              title={t("file_manager.explorer.recent_locations", "Recent locations")}
              aria-label={t("file_manager.explorer.recent_locations", "Recent locations")}
            >
              <ChevronDown size={11} />
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Content size="1" color="gray" highContrast>
            {history
              .map((item, idx) => ({ item, idx }))
              .reverse()
              .slice(0, 15)
              .map(({ item, idx }) => (
                <DropdownMenu.Item
                  key={`${idx}-${item}`}
                  onSelect={() => onJumpHistory(idx)}
                >
                  <Folder size={13} className={idx === historyIndex ? "text-[#55a7e0]" : "text-[#dcb67a]"} />
                  <span
                    className={`max-w-[260px] truncate font-mono text-xs ${
                      idx === historyIndex ? "font-semibold text-white" : ""
                    }`}
                  >
                    {item}
                  </span>
                </DropdownMenu.Item>
              ))}
          </DropdownMenu.Content>
        </DropdownMenu.Root>
        <button
          type="button"
          className={navBtnClass}
          onClick={() => onNavigate(parentPath)}
          disabled={!canUp}
          title={t("file_manager.parent", "Parent directory (Alt+Up)")}
          aria-label={t("file_manager.parent", "Parent directory")}
        >
          <ArrowUp size={14} />
        </button>
        <button
          type="button"
          className={navBtnClass}
          onClick={onRefresh}
          title={t("common.refresh", "Refresh (F5)")}
          aria-label={t("common.refresh", "Refresh")}
        >
          <RefreshCw size={13.5} className={loading ? "animate-spin" : ""} />
        </button>
      </div>

      {/* Address Bar (Breadcrumbs + Copy + Bookmark Star) */}
      <div className="flex h-8 min-w-0 flex-1 items-center gap-0.5 rounded-[6px] border border-white/[0.10] bg-black/35 px-1 transition-colors focus-within:border-[#55a7e0]/80">
        <PathBreadcrumbs
          mode="browser"
          path={path || "/"}
          editable
          editing={pathEditing}
          onEditingChange={onPathEditingChange}
          listDirectory={listDirectory}
          onNavigateDirectory={onNavigate}
          onSelectFile={onSelectFile}
          dropHoverPath={dropHoverPath}
          onSegmentDragOver={handleSegmentDragOver}
          onSegmentDragLeave={handleSegmentDragLeave}
          onSegmentDrop={handleSegmentDrop}
          className="!border-0 !bg-transparent !px-1"
        />
        <button
          type="button"
          onClick={onCopyPath}
          title={t("file_manager.copy_path", "Copy path")}
          aria-label={t("file_manager.copy_path", "Copy path")}
          className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[4px] border-0 bg-transparent text-neutral-400 hover:bg-white/[0.10] hover:text-white"
        >
          <Copy size={12} />
        </button>
        <button
          type="button"
          onClick={onToggleBookmark}
          title={
            isBookmarked
              ? t("file_manager.remove_bookmark", "Remove bookmark")
              : t("file_manager.add_bookmark", "Bookmark current directory")
          }
          aria-label={
            isBookmarked
              ? t("file_manager.remove_bookmark", "Remove bookmark")
              : t("file_manager.add_bookmark", "Bookmark current directory")
          }
          className={`inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[4px] border-0 bg-transparent hover:bg-white/[0.10] ${
            isBookmarked ? "text-[#e5c07b]" : "text-neutral-400 hover:text-white"
          }`}
        >
          <Star size={12.5} className={isBookmarked ? "fill-current" : ""} />
        </button>
      </div>

      {/* Right Search Box */}
      <div className="relative flex h-8 w-[clamp(140px,24%,260px)] shrink-0 items-center rounded-[6px] border border-white/[0.10] bg-black/35 px-2 transition-colors focus-within:border-[#55a7e0]/80">
        <Search
          size={12.5}
          className={`mr-1.5 shrink-0 ${searching ? "animate-pulse text-[#55a7e0]" : "text-neutral-400"}`}
        />
        <input
          ref={searchInputRef}
          data-explorer-search="true"
          value={searchQuery}
          onChange={(event) => onSearchQueryChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              onRunSearch();
            } else if (event.key === "Escape") {
              event.stopPropagation();
              onClearSearch();
              event.currentTarget.blur();
            }
          }}
          placeholder={t("file_manager.explorer.search_placeholder", "Search (Enter = recursive)")}
          className="min-w-0 flex-1 border-0 bg-transparent text-xs text-neutral-100 placeholder-neutral-500 outline-none"
        />
        {(searchQuery || hasSearchResult) && (
          <button
            type="button"
            onClick={onClearSearch}
            title={t("common.close", "Clear")}
            aria-label={t("common.close", "Clear")}
            className="inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-neutral-400 hover:text-white"
          >
            <X size={11.5} />
          </button>
        )}
        <button
          type="button"
          onClick={() => onSearchContentChange(!searchContent)}
          title={t("file_manager.search_content", "Search file contents")}
          aria-pressed={searchContent}
          className={`ml-0.5 inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-[4px] border-0 transition-colors ${
            searchContent
              ? "bg-[#55a7e0]/25 text-[#55a7e0]"
              : "bg-transparent text-neutral-500 hover:bg-white/[0.08] hover:text-neutral-200"
          }`}
        >
          <FileText size={11.5} />
        </button>
      </div>
    </div>
  );
}

export default ExplorerAddressBar;
