import { useCallback, useRef } from "react";
import type {
  DragEvent as ReactDragEvent,
  MouseEvent as ReactMouseEvent,
} from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  FilePlus2,
  Folder,
  FolderOpen,
  Link2,
  Minus,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Skeletonize, skeletonText } from "@/components/ui/skeleton";
import { FileTypeIcon } from "../fileIcons";
import { isHiddenFileName, selectFilenameStem } from "../fileBrowserUtils";
import {
  clearActiveRemoteFileDrag,
  getActiveRemoteFileDrag,
  hideNativeDragImage,
  setRemoteDropIndicator,
  setRemoteFileDragData,
} from "../desktop/remoteFileDrag";
import {
  fileDownloadUrl,
  formatFileSize,
  previewKindForFile,
  type RemoteFileInfo,
  type RemoteSearchMatch,
  type RemoteSearchResult,
} from "../fileManagerApi";
import type {
  ExplorerColumnKey,
  ExplorerColumnVisibility,
  ExplorerColumnWidths,
  ExplorerCreatingEntry,
  ExplorerDragTarget,
  ExplorerSortConfig,
  ExplorerSortField,
  ExplorerViewMode,
} from "./explorerTypes";
import {
  canMovePathsToDir,
  decodeDragPaths,
  encodeDragPaths,
  formatExplorerDate,
  getFileExtension,
  getTabDisplayLabel,
  pathBasename,
} from "./explorerUtils";

const PLACEHOLDER_ROWS = [18, 12, 22, 14, 10, 20, 15];

interface ExplorerContentViewProps {
  uuid: string;
  serverName?: string;
  serverOs?: string;
  currentPath: string;
  files: RemoteFileInfo[];
  loading: boolean;
  viewMode: ExplorerViewMode;
  sortConfig: ExplorerSortConfig;
  columnWidths: ExplorerColumnWidths;
  columnVisibility: ExplorerColumnVisibility;
  selectedPathsSet: ReadonlySet<string>;
  showCheckboxes: boolean;
  cutPathsSet: ReadonlySet<string> | null;
  creatingEntry: ExplorerCreatingEntry | null;
  renamingPath: string | null;
  renameValue: string;
  searchQuery: string;
  searchResult: RemoteSearchResult | null;
  dragTarget: ExplorerDragTarget | null;
  internalDragActive: boolean;
  marqueeRect: { left: number; top: number; width: number; height: number } | null;
  marqueeActiveRef: React.MutableRefObject<boolean>;
  marqueeTrackingRef: React.MutableRefObject<boolean>;
  containerRef: React.RefObject<HTMLDivElement | null>;
  onStartMarquee: (event: ReactMouseEvent<HTMLDivElement>) => void;
  onConsumeMarqueeClick: () => boolean;
  onClearSelection: () => void;
  onSelectFile: (file: RemoteFileInfo, event: ReactMouseEvent<HTMLElement>) => void;
  onToggleSelectFile: (file: RemoteFileInfo) => void;
  onToggleSelectAll: () => void;
  onOpenFile: (file: RemoteFileInfo) => void;
  onOpenSearchMatch: (match: RemoteSearchMatch) => void;
  onSortChange: (field: ExplorerSortField) => void;
  onColumnResize: (key: keyof ExplorerColumnWidths, width: number) => void;
  onCreatingNameChange: (name: string) => void;
  onSubmitCreate: () => void;
  onCancelCreate: () => void;
  onRenameValueChange: (val: string) => void;
  onSubmitRename: () => void;
  onCancelRename: () => void;
  onStartInternalDrag: (file: RemoteFileInfo, pointer: { x: number; y: number }) => string[];
  onGetDragFiles?: (file: RemoteFileInfo) => RemoteFileInfo[];
  onClearInternalDrag: () => void;
  onDragTargetChange: (target: ExplorerDragTarget | null) => void;
  onDropMove: (sourcePaths: string[], destDir: string) => void;
  onDropUpload: (transfer: DataTransfer, destDir: string) => void;
  onContextMenuItem: (event: ReactMouseEvent<HTMLElement>, file: RemoteFileInfo) => void;
  onContextMenuBlank: (event: ReactMouseEvent<HTMLElement>) => void;
  onNavigateParent: () => void;
  onPreloadEditor: () => void;
}

const getReadableType = (
  file: RemoteFileInfo,
  t: (key: string, fallback: string) => string,
) => {
  if (file.is_symlink) return t("file_manager.explorer.type_symlink", "Symbolic Link");
  if (file.is_dir) return t("file_manager.explorer.type_folder", "Folder");
  const ext = getFileExtension(file.name);
  if (ext) return `${ext.toUpperCase()} ${t("file_manager.explorer.type_file_suffix", "File")}`;
  return t("file_manager.explorer.type_file", "File");
};

export function ExplorerContentView({
  uuid,
  serverName,
  serverOs,
  currentPath,
  files,
  loading,
  viewMode,
  sortConfig,
  columnWidths,
  columnVisibility,
  selectedPathsSet,
  showCheckboxes,
  cutPathsSet,
  creatingEntry,
  renamingPath,
  renameValue,
  searchQuery,
  searchResult,
  dragTarget,
  internalDragActive,
  marqueeRect,
  marqueeActiveRef,
  marqueeTrackingRef,
  containerRef,
  onStartMarquee,
  onConsumeMarqueeClick,
  onClearSelection,
  onSelectFile,
  onToggleSelectFile,
  onToggleSelectAll,
  onOpenFile,
  onOpenSearchMatch,
  onSortChange,
  onColumnResize,
  onCreatingNameChange,
  onSubmitCreate,
  onCancelCreate,
  onRenameValueChange,
  onSubmitRename,
  onCancelRename,
  onStartInternalDrag,
  onGetDragFiles,
  onClearInternalDrag,
  onDragTargetChange,
  onDropMove,
  onDropUpload,
  onContextMenuItem,
  onContextMenuBlank,
  onNavigateParent,
  onPreloadEditor,
}: ExplorerContentViewProps) {
  const { t } = useTranslation();
  const resizeRef = useRef<{
    col: keyof ExplorerColumnWidths;
    startX: number;
    startWidth: number;
  } | null>(null);

  const beginColumnResize = useCallback(
    (event: ReactMouseEvent, col: keyof ExplorerColumnWidths) => {
      event.preventDefault();
      event.stopPropagation();
      const startWidth = columnWidths[col];
      resizeRef.current = { col, startX: event.clientX, startWidth };
      const onMove = (moveEvt: MouseEvent) => {
        const cur = resizeRef.current;
        if (!cur) return;
        const minW = col === "name" ? 150 : 64;
        const nextW = Math.max(minW, Math.min(640, Math.round(cur.startWidth + (moveEvt.clientX - cur.startX))));
        onColumnResize(cur.col, nextW);
      };
      const onUp = () => {
        resizeRef.current = null;
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [columnWidths, onColumnResize],
  );

  const handleFileDragStart = (event: ReactDragEvent<HTMLElement>, file: RemoteFileInfo) => {
    if (marqueeTrackingRef.current) {
      event.preventDefault();
      return;
    }
    hideNativeDragImage(event.dataTransfer);
    event.dataTransfer.effectAllowed = "copyMove";
    const sourcePaths = onStartInternalDrag(file, { x: event.clientX, y: event.clientY });
    event.dataTransfer.setData("text/plain", encodeDragPaths(sourcePaths));
    setRemoteFileDragData(event.dataTransfer, {
      uuid,
      serverName,
      serverOs,
      files: onGetDragFiles ? onGetDragFiles(file) : [file],
    });
  };

  const handleFileDragEnd = () => {
    clearActiveRemoteFileDrag();
    onClearInternalDrag();
  };

  const handleDragOver = (event: ReactDragEvent<HTMLElement>, target: ExplorerDragTarget) => {
    const activePayload = getActiveRemoteFileDrag();
    const isBrowserUpload = event.dataTransfer.types.includes("Files") && !activePayload;
    if (isBrowserUpload) {
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      onDragTargetChange(target);
      return;
    }

    const isSameServerInternal = activePayload
      ? activePayload.uuid === uuid
      : internalDragActive || event.dataTransfer.types.includes("text/plain");
    if (!isSameServerInternal) return;

    if (target.kind === "directory") {
      event.preventDefault();
      const valid = !activePayload
        || canMovePathsToDir(
          activePayload.files.map((item) => item.path),
          target.path,
        );
      if (valid) {
        event.dataTransfer.dropEffect = "move";
        onDragTargetChange(target);
        setRemoteDropIndicator({ kind: "move", label: pathBasename(target.path) });
      } else {
        event.dataTransfer.dropEffect = "none";
        onDragTargetChange(null);
        setRemoteDropIndicator({ kind: "blocked" });
      }
      return;
    }

    if (target.kind === "blank") {
      const canDropHere = Boolean(
        activePayload &&
          canMovePathsToDir(
            activePayload.files.map((item) => item.path),
            currentPath,
          ),
      );
      if (canDropHere) {
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        onDragTargetChange(target);
        setRemoteDropIndicator({ kind: "move", label: getTabDisplayLabel(currentPath) });
      } else {
        onDragTargetChange(null);
        setRemoteDropIndicator(null);
      }
    }
  };

  const handleDrop = (event: ReactDragEvent<HTMLElement>, destDir: string) => {
    onDragTargetChange(null);
    setRemoteDropIndicator(null);
    const activePayload = getActiveRemoteFileDrag();
    if (activePayload && activePayload.uuid !== uuid) return;
    const decoded = decodeDragPaths(event.dataTransfer.getData("text/plain"));
    const draggedPaths =
      decoded?.length
        ? decoded
        : activePayload?.uuid === uuid
          ? activePayload.files.map((item) => item.path)
          : null;
    if (draggedPaths?.length) {
      event.preventDefault();
      event.stopPropagation();
      if (canMovePathsToDir(draggedPaths, destDir)) {
        onDropMove(draggedPaths, destDir);
      }
      return;
    }
    if (event.dataTransfer.files.length > 0) {
      event.preventDefault();
      event.stopPropagation();
      onDropUpload(event.dataTransfer, destDir);
    }
  };

  const visibleColumns: Array<{
    key: ExplorerColumnKey;
    label: string;
    sortField: ExplorerSortField;
    align?: "right" | "left";
  }> = [
    { key: "modified", label: t("file_manager.explorer.col_modified", "Date modified"), sortField: "modified" },
    { key: "type", label: t("file_manager.explorer.col_type", "Type"), sortField: "type" },
    { key: "size", label: t("file_manager.explorer.col_size", "Size"), sortField: "size", align: "right" },
    { key: "permissions", label: t("file_manager.mode", "Permissions"), sortField: "permissions" },
    { key: "owner", label: t("file_manager.owner", "Owner"), sortField: "owner" },
  ].filter((col) => columnVisibility[col.key as ExplorerColumnKey]) as Array<{
    key: ExplorerColumnKey;
    label: string;
    sortField: ExplorerSortField;
    align?: "right" | "left";
  }>;

  const renderSortIcon = (field: ExplorerSortField) => {
    if (sortConfig.field !== field) return null;
    return sortConfig.direction === "asc" ? (
      <ArrowUp size={11} className="shrink-0 text-[#55a7e0]" />
    ) : (
      <ArrowDown size={11} className="shrink-0 text-[#55a7e0]" />
    );
  };

  const renderInlineRename = (file: RemoteFileInfo, centered = false) => (
    <input
      autoFocus
      ref={(el) => {
        if (el && document.activeElement !== el) {
          el.focus();
          selectFilenameStem(el, file.is_dir);
        }
      }}
      value={renameValue}
      onChange={(event) => onRenameValueChange(event.target.value)}
      onBlur={onSubmitRename}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") {
          event.preventDefault();
          onSubmitRename();
        } else if (event.key === "Escape") {
          event.preventDefault();
          onCancelRename();
        }
      }}
      className={`h-6 w-full min-w-0 rounded-[4px] border border-[#55a7e0] bg-black/65 px-1.5 text-xs text-white outline-none ${
        centered ? "text-center" : ""
      }`}
    />
  );

  // Search Results Mode
  if (searchResult) {
    return (
      <div
        ref={containerRef}
        data-explorer-content="true"
        className="relative min-h-0 min-w-0 flex-1 overflow-auto bg-[#16181d]/60"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-white/[0.08] bg-[#1e2026]/95 px-3 py-1.5 text-[11px] text-neutral-300 backdrop-blur-sm">
          <span>
            {t("file_manager.search_results", {
              count: searchResult.matches.length,
              defaultValue: `${searchResult.matches.length} results`,
            })}
            {searchResult.limited ? " +" : ""}
          </span>
          <span className="truncate font-mono text-[10px] text-neutral-500">
            {currentPath}
          </span>
        </div>
        {searchResult.matches.length === 0 ? (
          <div className="flex h-48 items-center justify-center text-xs text-neutral-400">
            {t("file_manager.no_results", "No results")}
          </div>
        ) : (
          <div className="divide-y divide-white/[0.04]">
            {searchResult.matches.map((match) => (
              <button
                key={`${match.path}:${match.line}`}
                type="button"
                onClick={() => onOpenSearchMatch(match)}
                className="flex w-full cursor-pointer items-start gap-2.5 border-0 bg-transparent px-3 py-2 text-left transition-colors hover:bg-white/[0.07]"
              >
                <FileTypeIcon
                  name={pathBasename(match.path)}
                  isDir={match.is_dir}
                  size={16}
                  className="mt-0.5"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-xs font-medium text-neutral-100">
                      {pathBasename(match.path)}
                    </span>
                    {match.line > 0 && (
                      <span className="shrink-0 rounded bg-[#55a7e0]/15 px-1.5 py-px font-mono text-[10px] text-[#6cb6ff]">
                        L{match.line}
                      </span>
                    )}
                  </div>
                  <div className="truncate font-mono text-[10px] text-neutral-400">
                    {match.path}
                  </div>
                  {match.text && (
                    <div className="mt-0.5 line-clamp-2 font-mono text-[10.5px] text-neutral-300">
                      {match.text}
                    </div>
                  )}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  const visibleSelectedCount = files.reduce(
    (count, file) => count + (selectedPathsSet.has(file.path) ? 1 : 0),
    0,
  );
  const allVisibleSelected = files.length > 0 && visibleSelectedCount === files.length;
  const someVisibleSelected = visibleSelectedCount > 0 && !allVisibleSelected;

  return (
    <div
      ref={containerRef}
      data-explorer-content="true"
      data-explorer-view={viewMode}
      onDragOver={(event) => handleDragOver(event, { kind: "blank" })}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) {
          onDragTargetChange(null);
          setRemoteDropIndicator(null);
        }
      }}
      onDrop={(event) => handleDrop(event, currentPath)}
      onMouseDown={onStartMarquee}
      onClick={(event) => {
        if (onConsumeMarqueeClick()) return;
        if (!(event.target as HTMLElement).closest("[data-file-path],[data-create-entry]")) {
          onClearSelection();
        }
      }}
      onContextMenu={(event) => {
        if ((event.target as HTMLElement).closest("[data-file-path]")) return;
        event.preventDefault();
        onContextMenuBlank(event);
      }}
      className={`relative min-h-0 min-w-0 flex-1 overflow-auto bg-[#16181d]/50 select-none ${
        dragTarget?.kind === "blank" ? "ring-2 ring-inset ring-[#55a7e0]/70" : ""
      }`}
    >
      {/* DETAILS VIEW (Windows Explorer Table) */}
      {viewMode === "details" && (
        <div className="min-w-fit">
          {/* Sticky Column Header */}
          <div className="sticky top-0 z-10 flex h-8 items-center border-b border-white/[0.08] bg-[#1e2026]/95 px-2 text-[11px] font-medium text-neutral-400 backdrop-blur-sm">
            {/* Name Column */}
            <div
              style={{ width: columnWidths.name }}
              className="relative flex h-full shrink-0 items-center pr-2"
            >
              {showCheckboxes && (
                <button
                  type="button"
                  role="checkbox"
                  data-explorer-select-all="true"
                  aria-checked={
                    allVisibleSelected
                      ? true
                      : someVisibleSelected
                        ? "mixed"
                        : false
                  }
                  aria-label={t("file_manager.explorer.select_all", "Select all")}
                  onClick={(event) => {
                    event.stopPropagation();
                    onToggleSelectAll();
                  }}
                  className={`mr-1 ml-1 inline-flex h-3.5 w-3.5 shrink-0 cursor-pointer items-center justify-center rounded-[3px] border transition-opacity ${
                    allVisibleSelected || someVisibleSelected
                      ? "border-[#55a7e0] bg-[#55a7e0] text-[#08121c] opacity-100"
                      : "border-white/25 bg-transparent opacity-0 hover:border-white/60 hover:opacity-100 focus-visible:opacity-100"
                  }`}
                >
                  {allVisibleSelected && <Check size={10} strokeWidth={3} />}
                  {someVisibleSelected && <Minus size={10} strokeWidth={3} />}
                </button>
              )}
              <button
                type="button"
                onClick={() => onSortChange("name")}
                className="flex h-full w-full cursor-pointer items-center gap-1 border-0 bg-transparent px-1.5 text-left text-[11px] font-medium text-neutral-300 hover:text-white"
              >
                <span className="truncate">{t("file_manager.explorer.col_name", "Name")}</span>
                {renderSortIcon("name")}
              </button>
              <span
                onMouseDown={(event) => beginColumnResize(event, "name")}
                className="absolute right-0 top-1 bottom-1 w-1.5 cursor-col-resize rounded hover:bg-[#55a7e0]/60"
                aria-hidden="true"
              />
            </div>

            {visibleColumns.map((col) => (
              <div
                key={col.key}
                style={{ width: columnWidths[col.key] }}
                className="relative flex h-full shrink-0 items-center border-l border-white/[0.05] pr-1.5"
              >
                <button
                  type="button"
                  onClick={() => onSortChange(col.sortField)}
                  className={`flex h-full w-full cursor-pointer items-center gap-1 border-0 bg-transparent px-2 text-[11px] font-medium text-neutral-400 hover:text-white ${
                    col.align === "right" ? "justify-end text-right" : "text-left"
                  }`}
                >
                  <span className="truncate">{col.label}</span>
                  {renderSortIcon(col.sortField)}
                </button>
                <span
                  onMouseDown={(event) => beginColumnResize(event, col.key)}
                  className="absolute right-0 top-1 bottom-1 w-1.5 cursor-col-resize rounded hover:bg-[#55a7e0]/60"
                  aria-hidden="true"
                />
              </div>
            ))}
          </div>

          <Skeletonize
            loading={loading && files.length === 0 && !creatingEntry}
            className="flex min-h-[200px] flex-col gap-1 px-2 pt-1.5 pb-12"
          >
            {loading && files.length === 0 && !creatingEntry && PLACEHOLDER_ROWS.map((w, idx) => (
              <div key={idx} className="flex h-8 items-center gap-2 px-1.5">
                <span className="h-4 w-4 shrink-0" />
                <span className="text-xs">{skeletonText(w)}</span>
              </div>
            ))}

            {/* Inline Create Row */}
            {creatingEntry && (
              <div
                data-create-entry=""
                className="flex h-8 items-center gap-2 rounded-[5px] bg-[#55a7e0]/15 px-1.5 ring-1 ring-[#55a7e0]/50"
              >
                {creatingEntry.kind === "folder" ? (
                  <Folder size={15} className="shrink-0 text-[#e5b567]" />
                ) : (
                  <FilePlus2 size={15} className="shrink-0 text-[#6cb6ff]" />
                )}
                <input
                  autoFocus
                  value={creatingEntry.name}
                  onChange={(event) => onCreatingNameChange(event.target.value)}
                  onBlur={onSubmitCreate}
                  onKeyDown={(event) => {
                    event.stopPropagation();
                    if (event.key === "Enter") {
                      event.preventDefault();
                      onSubmitCreate();
                    } else if (event.key === "Escape") {
                      event.preventDefault();
                      onCancelCreate();
                    }
                  }}
                  style={{ width: Math.max(160, columnWidths.name - 40) }}
                  className="h-6 rounded-[4px] border border-[#55a7e0] bg-black/60 px-1.5 text-xs text-white outline-none"
                />
              </div>
            )}

            {/* File Rows */}
            {files.map((file) => {
              const selected = selectedPathsSet.has(file.path);
              const isCut = Boolean(cutPathsSet?.has(file.path));
              const isHidden = isHiddenFileName(file.name);
              const isDropDir = dragTarget?.kind === "directory" && dragTarget.path === file.path;

              return (
                <div
                  key={file.path}
                  data-file-path={file.path}
                  draggable={!marqueeActiveRef.current && marqueeRect === null && renamingPath !== file.path}
                  onDragStart={(event) => handleFileDragStart(event, file)}
                  onDragOver={(event) => {
                    if (file.is_dir) {
                      event.stopPropagation();
                      handleDragOver(event, { kind: "directory", path: file.path });
                    }
                  }}
                  onDragLeave={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node)) {
                      onDragTargetChange(null);
                      setRemoteDropIndicator(null);
                    }
                  }}
                  onDrop={(event) => {
                    if (file.is_dir) {
                      handleDrop(event, file.path);
                    }
                  }}
                  onDragEnd={handleFileDragEnd}
                  onClick={(event) => {
                    event.stopPropagation();
                    onSelectFile(file, event);
                    if (!file.is_dir) onPreloadEditor();
                  }}
                  onDoubleClick={(event) => {
                    event.stopPropagation();
                    onOpenFile(file);
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    onContextMenuItem(event, file);
                  }}
                  title={file.path}
                  className={`group flex h-[34px] cursor-default items-center rounded-[5px] text-xs transition-colors ${
                    isCut ? "opacity-45" : isHidden ? "opacity-75" : ""
                  } ${
                    isDropDir
                      ? "bg-[#55a7e0]/25 text-white ring-1 ring-inset ring-[#55a7e0]"
                      : selected
                        ? "bg-[#55a7e0]/22 text-white"
                        : "text-neutral-200 hover:bg-white/[0.06]"
                  }`}
                >
                  {/* Name Cell */}
                  <div
                    style={{ width: columnWidths.name }}
                    className="flex min-w-0 shrink-0 items-center gap-2 px-2 pr-3"
                  >
                    {showCheckboxes && (
                      <button
                        type="button"
                        role="checkbox"
                        data-explorer-checkbox={file.path}
                        aria-checked={selected}
                        aria-label={file.name}
                        onClick={(event) => {
                          event.stopPropagation();
                          onToggleSelectFile(file);
                        }}
                        onDoubleClick={(event) => event.stopPropagation()}
                        className={`inline-flex h-3.5 w-3.5 shrink-0 cursor-pointer items-center justify-center rounded-[3px] border transition-opacity ${
                          selected
                            ? "border-[#55a7e0] bg-[#55a7e0] text-[#08121c] opacity-100"
                            : visibleSelectedCount > 0
                              ? "border-white/25 bg-black/20 opacity-80 hover:border-white/60 hover:opacity-100"
                              : "border-white/25 bg-black/20 opacity-0 hover:border-white/60 hover:opacity-100 focus-visible:opacity-100"
                        }`}
                      >
                        {selected && <Check size={10} strokeWidth={3} />}
                      </button>
                    )}
                    <FileTypeIcon name={file.name} isDir={file.is_dir} size={15} />
                    {renamingPath === file.path ? (
                      renderInlineRename(file, false)
                    ) : (
                      <span className="flex min-w-0 flex-1 items-center gap-1.5">
                        <span className="truncate">{file.name}</span>
                        {file.is_symlink && (
                          <Link2 size={11} className="shrink-0 text-[#6a9955]" />
                        )}
                      </span>
                    )}
                  </div>

                  {visibleColumns.map((col) => {
                    let content: React.ReactNode = null;
                    switch (col.key) {
                      case "modified":
                        content = formatExplorerDate(file.modified_at);
                        break;
                      case "type":
                        content = getReadableType(file, t);
                        break;
                      case "size":
                        content = file.is_dir ? "" : formatFileSize(file.size);
                        break;
                      case "permissions":
                        content = (
                          <span className="font-mono text-[10.5px]">
                            {file.mode_octal || "-"}
                          </span>
                        );
                        break;
                      case "owner":
                        content = (
                          <span className="font-mono text-[10.5px]">
                            {file.owner || file.uid}:{file.group || file.gid}
                          </span>
                        );
                        break;
                    }
                    return (
                      <div
                        key={col.key}
                        style={{ width: columnWidths[col.key] }}
                        className={`shrink-0 truncate px-2 text-[11px] tabular-nums text-neutral-400 ${
                          col.align === "right" ? "text-right" : "text-left"
                        }`}
                      >
                        {content}
                      </div>
                    );
                  })}
                </div>
              );
            })}

            {!loading && files.length === 0 && !creatingEntry && (
              <div className="flex flex-col items-center justify-center gap-2 py-16 text-xs text-neutral-400">
                <FolderOpen size={34} strokeWidth={1.25} className="text-neutral-500" />
                <span>
                  {searchQuery.trim()
                    ? t("file_manager.filter_empty_hint", "No matching items — press Enter to search recursively")
                    : t("file_manager.empty", "This folder is empty.")}
                </span>
                {!searchQuery.trim() && currentPath !== "/" && (
                  <button
                    type="button"
                    onClick={onNavigateParent}
                    className="mt-1 inline-flex h-7 cursor-pointer items-center gap-1 rounded-[5px] border border-white/[0.10] bg-white/[0.05] px-2.5 text-[11px] text-neutral-200 hover:bg-white/[0.10]"
                  >
                    <ArrowUp size={12} />
                    {t("file_manager.parent", "Parent directory")}
                  </button>
                )}
              </div>
            )}
          </Skeletonize>
        </div>
      )}

      {/* LIST VIEW (Compact multi-column) */}
      {viewMode === "list" && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-x-2 gap-y-1.5 p-2.5 pb-12">
          {creatingEntry && (
            <div data-create-entry="" className="flex h-8 items-center gap-2 rounded-[5px] bg-[#55a7e0]/15 px-2 ring-1 ring-[#55a7e0]/50">
              {creatingEntry.kind === "folder" ? (
                <Folder size={15} className="shrink-0 text-[#e5b567]" />
              ) : (
                <FilePlus2 size={15} className="shrink-0 text-[#6cb6ff]" />
              )}
              <input
                autoFocus
                value={creatingEntry.name}
                onChange={(event) => onCreatingNameChange(event.target.value)}
                onBlur={onSubmitCreate}
                onKeyDown={(event) => {
                  event.stopPropagation();
                  if (event.key === "Enter") { event.preventDefault(); onSubmitCreate(); }
                  else if (event.key === "Escape") { event.preventDefault(); onCancelCreate(); }
                }}
                className="h-5 min-w-0 flex-1 rounded border border-[#55a7e0] bg-black/60 px-1 text-xs text-white outline-none"
              />
            </div>
          )}
          {files.map((file) => {
            const selected = selectedPathsSet.has(file.path);
            const isCut = Boolean(cutPathsSet?.has(file.path));
            const isDropDir = dragTarget?.kind === "directory" && dragTarget.path === file.path;
            return (
              <div
                key={file.path}
                data-file-path={file.path}
                draggable={!marqueeActiveRef.current && marqueeRect === null && renamingPath !== file.path}
                onDragStart={(event) => handleFileDragStart(event, file)}
                onDragOver={(event) => {
                  if (file.is_dir) {
                    event.stopPropagation();
                    handleDragOver(event, { kind: "directory", path: file.path });
                  }
                }}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node)) {
                    onDragTargetChange(null);
                    setRemoteDropIndicator(null);
                  }
                }}
                onDrop={(event) => { if (file.is_dir) handleDrop(event, file.path); }}
                onDragEnd={handleFileDragEnd}
                onClick={(event) => {
                  event.stopPropagation();
                  onSelectFile(file, event);
                  if (!file.is_dir) onPreloadEditor();
                }}
                onDoubleClick={(event) => { event.stopPropagation(); onOpenFile(file); }}
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  onContextMenuItem(event, file);
                }}
                title={file.path}
                className={`group flex h-[34px] cursor-default items-center gap-2 rounded-[5px] px-2 text-xs transition-colors ${
                  isCut ? "opacity-45" : ""
                } ${
                  isDropDir
                    ? "bg-[#55a7e0]/25 text-white ring-1 ring-[#55a7e0]"
                    : selected
                      ? "bg-[#55a7e0]/22 text-white"
                      : "text-neutral-200 hover:bg-white/[0.06]"
                }`}
              >
                {showCheckboxes && (
                  <button
                    type="button"
                    role="checkbox"
                    data-explorer-checkbox={file.path}
                    aria-checked={selected}
                    aria-label={file.name}
                    onClick={(event) => {
                      event.stopPropagation();
                      onToggleSelectFile(file);
                    }}
                    onDoubleClick={(event) => event.stopPropagation()}
                    className={`inline-flex h-3.5 w-3.5 shrink-0 cursor-pointer items-center justify-center rounded-[3px] border transition-opacity ${
                      selected
                        ? "border-[#55a7e0] bg-[#55a7e0] text-[#08121c] opacity-100"
                        : visibleSelectedCount > 0
                          ? "border-white/25 bg-black/20 opacity-80 hover:border-white/60 hover:opacity-100"
                          : "border-white/25 bg-black/20 opacity-0 hover:border-white/60 hover:opacity-100 focus-visible:opacity-100"
                    }`}
                  >
                    {selected && <Check size={10} strokeWidth={3} />}
                  </button>
                )}
                <FileTypeIcon name={file.name} isDir={file.is_dir} size={15} />
                {renamingPath === file.path ? (
                  renderInlineRename(file, false)
                ) : (
                  <span className="truncate">{file.name}</span>
                )}
              </div>
            );
          })}
          {!loading && files.length === 0 && !creatingEntry && (
            <div className="col-span-full py-16 text-center text-xs text-neutral-400">
              {t("file_manager.empty", "This folder is empty.")}
            </div>
          )}
        </div>
      )}

      {/* GRID VIEWS (Medium / Large Icons) */}
      {(viewMode === "grid-md" || viewMode === "grid-lg") && (
        <div
          className={`grid gap-3 p-3 pb-12 ${
            viewMode === "grid-lg"
              ? "grid-cols-[repeat(auto-fill,minmax(128px,1fr))]"
              : "grid-cols-[repeat(auto-fill,minmax(96px,1fr))]"
          }`}
        >
          {creatingEntry && (
            <div
              data-create-entry=""
              className="flex flex-col items-center gap-1.5 rounded-[7px] bg-[#55a7e0]/15 p-2.5 ring-1 ring-[#55a7e0]/50"
            >
              {creatingEntry.kind === "folder" ? (
                <Folder size={viewMode === "grid-lg" ? 44 : 32} className="text-[#e5b567]" />
              ) : (
                <FilePlus2 size={viewMode === "grid-lg" ? 44 : 32} className="text-[#6cb6ff]" />
              )}
              <input
                autoFocus
                value={creatingEntry.name}
                onChange={(event) => onCreatingNameChange(event.target.value)}
                onBlur={onSubmitCreate}
                onKeyDown={(event) => {
                  event.stopPropagation();
                  if (event.key === "Enter") { event.preventDefault(); onSubmitCreate(); }
                  else if (event.key === "Escape") { event.preventDefault(); onCancelCreate(); }
                }}
                className="h-6 w-full rounded border border-[#55a7e0] bg-black/60 px-1 text-center text-[11px] text-white outline-none"
              />
            </div>
          )}
          {files.map((file) => {
            const selected = selectedPathsSet.has(file.path);
            const isCut = Boolean(cutPathsSet?.has(file.path));
            const isHidden = isHiddenFileName(file.name);
            const isDropDir = dragTarget?.kind === "directory" && dragTarget.path === file.path;
            const showThumb =
              viewMode === "grid-lg" && !file.is_dir && previewKindForFile(file.path) === "image";

            return (
              <div
                key={file.path}
                data-file-path={file.path}
                draggable={!marqueeActiveRef.current && marqueeRect === null && renamingPath !== file.path}
                onDragStart={(event) => handleFileDragStart(event, file)}
                onDragOver={(event) => {
                  if (file.is_dir) {
                    event.stopPropagation();
                    handleDragOver(event, { kind: "directory", path: file.path });
                  }
                }}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node)) {
                    onDragTargetChange(null);
                    setRemoteDropIndicator(null);
                  }
                }}
                onDrop={(event) => { if (file.is_dir) handleDrop(event, file.path); }}
                onDragEnd={handleFileDragEnd}
                onClick={(event) => {
                  event.stopPropagation();
                  onSelectFile(file, event);
                  if (!file.is_dir) onPreloadEditor();
                }}
                onDoubleClick={(event) => { event.stopPropagation(); onOpenFile(file); }}
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  onContextMenuItem(event, file);
                }}
                title={file.path}
                className={`group relative flex cursor-default flex-col items-center gap-1.5 rounded-[7px] p-2.5 text-center transition-colors ${
                  isCut ? "opacity-45" : isHidden ? "opacity-75" : ""
                } ${
                  isDropDir
                    ? "bg-[#55a7e0]/25 text-white ring-1 ring-[#55a7e0]"
                    : selected
                      ? "bg-[#55a7e0]/22 text-white ring-1 ring-[#55a7e0]/50"
                      : "text-neutral-200 hover:bg-white/[0.06]"
                }`}
              >
                {showCheckboxes && (
                  <button
                    type="button"
                    role="checkbox"
                    data-explorer-checkbox={file.path}
                    aria-checked={selected}
                    aria-label={file.name}
                    onClick={(event) => {
                      event.stopPropagation();
                      onToggleSelectFile(file);
                    }}
                    onDoubleClick={(event) => event.stopPropagation()}
                    className={`absolute left-1.5 top-1.5 z-10 inline-flex h-4 w-4 cursor-pointer items-center justify-center rounded-[4px] border transition-opacity ${
                      selected
                        ? "border-[#55a7e0] bg-[#55a7e0] text-[#08121c] opacity-100"
                        : visibleSelectedCount > 0
                          ? "border-white/25 bg-black/35 opacity-80 hover:border-white/60 hover:opacity-100"
                          : "border-white/25 bg-black/35 opacity-0 hover:border-white/60 hover:opacity-100 focus-visible:opacity-100"
                    }`}
                  >
                    {selected && <Check size={11} strokeWidth={3} />}
                  </button>
                )}
                <div
                  className={`flex items-center justify-center overflow-hidden rounded-[6px] ${
                    viewMode === "grid-lg" ? "h-16 w-20" : "h-10 w-10"
                  }`}
                >
                  {showThumb ? (
                    <img
                      src={fileDownloadUrl(uuid, file.path, true)}
                      alt=""
                      loading="lazy"
                      draggable={false}
                      className="max-h-full max-w-full rounded object-contain"
                    />
                  ) : (
                    <FileTypeIcon
                      name={file.name}
                      isDir={file.is_dir}
                      size={viewMode === "grid-lg" ? 44 : 32}
                    />
                  )}
                </div>
                {renamingPath === file.path ? (
                  renderInlineRename(file, true)
                ) : (
                  <span className="line-clamp-2 w-full break-words text-[11px] leading-tight">
                    {file.name}
                  </span>
                )}
              </div>
            );
          })}
          {!loading && files.length === 0 && !creatingEntry && (
            <div className="col-span-full flex flex-col items-center justify-center gap-2 py-16 text-xs text-neutral-400">
              <FolderOpen size={34} strokeWidth={1.25} className="text-neutral-500" />
              <span>{t("file_manager.empty", "This folder is empty.")}</span>
            </div>
          )}
        </div>
      )}

      {/* Marquee Selection Rect */}
      {marqueeRect && (
        <div
          aria-hidden
          className="pointer-events-none absolute z-20 border border-[#55a7e0] bg-[#55a7e0]/16"
          style={{
            left: `${marqueeRect.left}px`,
            top: `${marqueeRect.top}px`,
            width: `${marqueeRect.width}px`,
            height: `${marqueeRect.height}px`,
          }}
        />
      )}
    </div>
  );
}

export default ExplorerContentView;
