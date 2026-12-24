import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, Ellipsis, Folder, Loader2, Pencil, Search } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useTranslation } from "react-i18next";
import { MOTION_DURATION, MOTION_EASE, MOTION_SPRING } from "@/lib/motion";
import { FileTypeIcon } from "./fileIcons";
import { buildBreadcrumbSegments, type BreadcrumbSegment } from "./fileBrowserUtils";
import {
  normalizeRemotePath,
  remoteDirname,
  sortRemoteFiles,
  type RemoteFileInfo,
} from "./fileManagerApi";

interface PathBreadcrumbsProps {
  path: string;
  /** "editor": 点击目录段弹出同级文件/子目录选择器；"browser": 点击目录段直接跳转，点击空白/编辑切手输路径 */
  mode: "editor" | "browser";
  /** 可选：用于拉取目录子项以支持 VS Code 风格同级文件下拉切换 */
  listDirectory?: (dirPath: string) => Promise<RemoteFileInfo[]>;
  onSelectFile?: (file: RemoteFileInfo) => void;
  onNavigateDirectory?: (dirPath: string) => void;
  /** 仅 browser 模式：允许手动输入路径 */
  editable?: boolean;
  /** 外部受控进入手输模式（例如 Ctrl+L） */
  editing?: boolean;
  onEditingChange?: (editing: boolean) => void;
  /** 编辑器模式右侧附带的上下文信息（如当前符号路径） */
  trailing?: React.ReactNode;
  /** 仅 browser 模式：允许拖拽文件到面包屑目录段 */
  dropHoverPath?: string | null;
  onSegmentDragOver?: (
    event: React.DragEvent<HTMLButtonElement>,
    dirPath: string,
    label: string,
  ) => void;
  onSegmentDragLeave?: (
    event: React.DragEvent<HTMLButtonElement>,
    dirPath: string,
  ) => void;
  onSegmentDrop?: (
    event: React.DragEvent<HTMLButtonElement>,
    dirPath: string,
  ) => void;
  className?: string;
}

type PopoverState =
  | { kind: "overflow"; anchorRect: DOMRect; segments: BreadcrumbSegment[] }
  | { kind: "siblings"; anchorRect: DOMRect; dirPath: string; highlightPath?: string }
  | null;

const MAX_VISIBLE_SEGMENTS = 4;

export function PathBreadcrumbs({
  path,
  mode,
  listDirectory,
  onSelectFile,
  onNavigateDirectory,
  editable = false,
  editing: controlledEditing,
  onEditingChange,
  trailing,
  dropHoverPath = null,
  onSegmentDragOver,
  onSegmentDragLeave,
  onSegmentDrop,
  className = "",
}: PathBreadcrumbsProps) {
  const { t } = useTranslation();
  const [internalEditing, setInternalEditing] = useState(false);
  const isEditing = controlledEditing ?? internalEditing;
  const setEditing = useCallback(
    (next: boolean) => {
      if (controlledEditing === undefined) setInternalEditing(next);
      onEditingChange?.(next);
    },
    [controlledEditing, onEditingChange],
  );

  const [draft, setDraft] = useState(path);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [popover, setPopover] = useState<PopoverState>(null);
  const [popoverPos, setPopoverPos] = useState<{ x: number; y: number } | null>(null);
  const [siblingItems, setSiblingItems] = useState<RemoteFileInfo[]>([]);
  const [siblingLoading, setSiblingLoading] = useState(false);
  const [siblingFilter, setSiblingFilter] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const loadTokenRef = useRef(0);

  useEffect(() => {
    setDraft(path);
  }, [path]);

  useEffect(() => {
    if (isEditing) {
      setPopover(null);
      window.requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
  }, [isEditing]);

  const segments = useMemo(() => buildBreadcrumbSegments(path), [path]);

  const { leadingSegments, hiddenSegments, trailingSegments } = useMemo(() => {
    if (segments.length <= MAX_VISIBLE_SEGMENTS) {
      return {
        leadingSegments: segments,
        hiddenSegments: [] as BreadcrumbSegment[],
        trailingSegments: [] as BreadcrumbSegment[],
      };
    }
    return {
      leadingSegments: segments.slice(0, 1),
      hiddenSegments: segments.slice(1, segments.length - 2),
      trailingSegments: segments.slice(segments.length - 2),
    };
  }, [segments]);

  const openSiblingsPopover = useCallback(
    async (anchor: HTMLElement, dirPath: string, highlightPath?: string) => {
      if (!listDirectory) return;
      const rect = anchor.getBoundingClientRect();
      const token = ++loadTokenRef.current;
      setPopover({ kind: "siblings", anchorRect: rect, dirPath, highlightPath });
      setSiblingFilter("");
      setActiveIndex(0);
      setSiblingItems([]);
      setSiblingLoading(true);
      try {
        const items = await listDirectory(dirPath);
        if (loadTokenRef.current !== token) return;
        setSiblingItems(sortRemoteFiles(items));
      } catch {
        if (loadTokenRef.current === token) setSiblingItems([]);
      } finally {
        if (loadTokenRef.current === token) setSiblingLoading(false);
      }
    },
    [listDirectory],
  );

  const openOverflowPopover = useCallback(
    (anchor: HTMLElement) => {
      const rect = anchor.getBoundingClientRect();
      setPopover({ kind: "overflow", anchorRect: rect, segments: hiddenSegments });
    },
    [hiddenSegments],
  );

  useLayoutEffect(() => {
    if (!popover || !popoverRef.current) return;
    const { offsetWidth, offsetHeight } = popoverRef.current;
    const maxX = Math.max(6, window.innerWidth - offsetWidth - 8);
    const x = Math.max(6, Math.min(popover.anchorRect.left, maxX));
    const belowY = popover.anchorRect.bottom + 4;
    const fitsBelow = belowY + offsetHeight <= window.innerHeight - 8;
    const y = fitsBelow
      ? belowY
      : Math.max(8, popover.anchorRect.top - offsetHeight - 4);
    setPopoverPos({ x, y });
  }, [popover, siblingItems.length, siblingLoading, siblingFilter]);

  useEffect(() => {
    if (!popover) return;
    const handleOutside = (event: PointerEvent) => {
      if (!popoverRef.current?.contains(event.target as Node)) {
        setPopover(null);
      }
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setPopover(null);
      }
    };
    window.addEventListener("pointerdown", handleOutside);
    window.addEventListener("keydown", handleEsc, true);
    return () => {
      window.removeEventListener("pointerdown", handleOutside);
      window.removeEventListener("keydown", handleEsc, true);
    };
  }, [popover]);

  const filteredSiblings = useMemo(() => {
    const q = siblingFilter.trim().toLowerCase();
    if (!q) return siblingItems;
    return siblingItems.filter((item) => item.name.toLowerCase().includes(q));
  }, [siblingFilter, siblingItems]);

  useEffect(() => {
    setActiveIndex(0);
  }, [siblingFilter, popover?.kind]);

  const handleSegmentClick = (
    event: React.MouseEvent<HTMLButtonElement>,
    segment: BreadcrumbSegment,
    isLast: boolean,
  ) => {
    event.stopPropagation();
    if (mode === "browser") {
      if (isLast && listDirectory) {
        void openSiblingsPopover(event.currentTarget, segment.path);
      } else {
        setPopover(null);
        onNavigateDirectory?.(segment.path);
      }
      return;
    }
    // editor 模式：点击目录打开该目录内容；点击末尾文件名打开其父目录的同级文件列表
    const targetDir = isLast ? remoteDirname(segment.path) : segment.path;
    const highlight = isLast ? segment.path : undefined;
    void openSiblingsPopover(event.currentTarget, targetDir, highlight);
  };

  const handleSelectSibling = (item: RemoteFileInfo) => {
    if (item.is_dir) {
      if (mode === "browser") {
        setPopover(null);
        onNavigateDirectory?.(item.path);
      } else if (popover?.kind === "siblings" && listDirectory) {
        // 编辑器面包屑内点子目录：就地钻取进子目录方便连续选文件
        const anchorRect = popover.anchorRect;
        const token = ++loadTokenRef.current;
        setPopover({ kind: "siblings", anchorRect, dirPath: item.path });
        setSiblingFilter("");
        setSiblingLoading(true);
        void listDirectory(item.path)
          .then((children) => {
            if (loadTokenRef.current === token) {
              setSiblingItems(sortRemoteFiles(children));
            }
          })
          .catch(() => {
            if (loadTokenRef.current === token) setSiblingItems([]);
          })
          .finally(() => {
            if (loadTokenRef.current === token) setSiblingLoading(false);
          });
      }
      return;
    }
    setPopover(null);
    onSelectFile?.(item);
  };

  if (editable && isEditing) {
    return (
      <input
        ref={inputRef}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          setEditing(false);
          setDraft(path);
        }}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Enter" && draft.trim()) {
            event.preventDefault();
            const target = draft.trim();
            setEditing(false);
            onNavigateDirectory?.(target);
          } else if (event.key === "Escape") {
            event.preventDefault();
            setDraft(path);
            setEditing(false);
          }
        }}
        aria-label={t("file_manager.path", "Path")}
        className={`h-7 min-w-0 flex-1 rounded-[4px] border border-[#007acc] bg-black/45 px-2 text-xs text-neutral-100 placeholder-neutral-500 outline-none ${className}`}
      />
    );
  }

  const renderSegmentButton = (segment: BreadcrumbSegment, isLast: boolean) => {
    const isFileTail = mode === "editor" && isLast;
    const isDropHover = mode === "browser" && dropHoverPath === segment.path;
    const acceptDrop = mode === "browser" && Boolean(onSegmentDrop);
    return (
      <button
        key={segment.path}
        type="button"
        data-breadcrumb-path={mode === "browser" ? segment.path : undefined}
        onClick={(event) => handleSegmentClick(event, segment, isLast)}
        onDragOver={
          acceptDrop
            ? (event) => onSegmentDragOver?.(event, segment.path, segment.label)
            : undefined
        }
        onDragLeave={
          acceptDrop
            ? (event) => onSegmentDragLeave?.(event, segment.path)
            : undefined
        }
        onDrop={
          acceptDrop ? (event) => onSegmentDrop?.(event, segment.path) : undefined
        }
        title={segment.path}
        className={`inline-flex h-5 max-w-[160px] shrink-0 items-center gap-1 rounded-[3px] border-0 px-1 text-[11px] transition-colors ${
          isDropHover
            ? "bg-[#55a7e0]/25 font-medium text-white ring-1 ring-inset ring-[#55a7e0]/85"
            : isLast
              ? "bg-transparent font-medium text-[#e6e6e6] hover:bg-white/[0.09] hover:text-white"
              : "bg-transparent text-[#a6a6a6] hover:bg-white/[0.09] hover:text-white"
        }`}
      >
        {isFileTail && <FileTypeIcon name={segment.label} size={13} />}
        <span className="truncate">{segment.label}</span>
      </button>
    );
  };

  return (
    <>
      <div
        className={`group/bc flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
          editable ? "h-7 cursor-text rounded-[4px] border border-white/12 bg-black/30 px-1.5 hover:border-white/25" : ""
        } ${className}`}
        onClick={() => {
          if (editable) setEditing(true);
        }}
      >
        {leadingSegments.map((segment, index) => {
          const isLast = hiddenSegments.length === 0 && trailingSegments.length === 0 && index === leadingSegments.length - 1;
          return (
            <span key={segment.path} className="inline-flex shrink-0 items-center">
              {index > 0 && <ChevronRight size={11} className="mx-0.5 shrink-0 text-neutral-500" />}
              {renderSegmentButton(segment, isLast)}
            </span>
          );
        })}

        {hiddenSegments.length > 0 && (
          <span className="inline-flex shrink-0 items-center">
            <ChevronRight size={11} className="mx-0.5 shrink-0 text-neutral-500" />
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                openOverflowPopover(event.currentTarget);
              }}
              title={hiddenSegments.map((item) => item.label).join(" / ")}
              className="inline-flex h-5 items-center justify-center rounded-[3px] border-0 bg-transparent px-1 text-neutral-400 transition-colors hover:bg-white/[0.1] hover:text-white"
            >
              <Ellipsis size={13} />
            </button>
          </span>
        )}

        {trailingSegments.map((segment, index) => {
          const isLast = index === trailingSegments.length - 1;
          return (
            <span key={segment.path} className="inline-flex shrink-0 items-center">
              <ChevronRight size={11} className="mx-0.5 shrink-0 text-neutral-500" />
              {renderSegmentButton(segment, isLast)}
            </span>
          );
        })}

        {trailing}

        {editable && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              setEditing(true);
            }}
            title={t("file_manager.edit_path", "Edit path (Ctrl+L)")}
            aria-label={t("file_manager.edit_path", "Edit path (Ctrl+L)")}
            className="ml-auto inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[3px] border-0 bg-transparent text-neutral-500 opacity-0 transition-opacity group-hover/bc:opacity-100 hover:bg-white/[0.1] hover:text-neutral-200"
          >
            <Pencil size={11} />
          </button>
        )}
      </div>

      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence initial={false}>
            {popover && (
              <motion.div
                key={`bc-${popover.kind}-${popover.kind === "siblings" ? popover.dirPath : "overflow"}`}
                ref={popoverRef}
                initial={{ opacity: 0, scale: 0.96, y: -4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.97, y: -2 }}
                transition={{
                  scale: MOTION_SPRING.snappy,
                  y: MOTION_SPRING.snappy,
                  opacity: { duration: MOTION_DURATION.fast, ease: MOTION_EASE.standard },
                }}
                style={{
                  left: popoverPos?.x ?? popover.anchorRect.left,
                  top: popoverPos?.y ?? popover.anchorRect.bottom + 4,
                  transformOrigin: "top left",
                }}
                className="fixed z-[100001] flex max-h-[min(56vh,360px)] w-[250px] flex-col overflow-hidden rounded-md border border-white/[0.12] bg-[#1a1a1a]/95 text-[#d4d4d4] shadow-2xl backdrop-blur-md"
                onClick={(event) => event.stopPropagation()}
              >
                {popover.kind === "overflow" ? (
                  <div className="overflow-y-auto p-1">
                    {popover.segments.map((seg, idx) => (
                      <button
                        key={seg.path}
                        type="button"
                        style={{ paddingLeft: `${8 + idx * 12}px` }}
                        onClick={(event) => {
                          if (mode === "browser") {
                            setPopover(null);
                            onNavigateDirectory?.(seg.path);
                          } else {
                            void openSiblingsPopover(event.currentTarget, seg.path);
                          }
                        }}
                        className="flex w-full items-center gap-1.5 rounded-[4px] border-0 bg-transparent py-1 pr-2 text-left text-xs text-[#d4d4d4] transition-colors hover:bg-white/[0.1] hover:text-white"
                      >
                        <Folder size={13} className="shrink-0 text-[#dcb67a]" />
                        <span className="truncate">{seg.label}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-1.5 border-b border-white/[0.08] px-2 py-1.5">
                      <Search size={12} className="shrink-0 text-neutral-400" />
                      <input
                        autoFocus
                        value={siblingFilter}
                        onChange={(event) => setSiblingFilter(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "ArrowDown") {
                            event.preventDefault();
                            setActiveIndex((idx) =>
                              filteredSiblings.length ? (idx + 1) % filteredSiblings.length : 0,
                            );
                          } else if (event.key === "ArrowUp") {
                            event.preventDefault();
                            setActiveIndex((idx) =>
                              filteredSiblings.length
                                ? (idx - 1 + filteredSiblings.length) % filteredSiblings.length
                                : 0,
                            );
                          } else if (event.key === "Enter" && filteredSiblings[activeIndex]) {
                            event.preventDefault();
                            handleSelectSibling(filteredSiblings[activeIndex]);
                          }
                        }}
                        placeholder={popover.dirPath}
                        className="min-w-0 flex-1 border-0 bg-transparent text-xs text-neutral-100 placeholder-neutral-500 outline-none"
                      />
                    </div>
                    <div className="min-h-0 flex-1 overflow-y-auto p-1">
                      {siblingLoading ? (
                        <div className="flex items-center justify-center gap-1.5 py-4 text-xs text-neutral-400">
                          <Loader2 size={13} className="animate-spin text-[#55a7e0]" />
                          <span>{t("loading", "Loading...")}</span>
                        </div>
                      ) : filteredSiblings.length === 0 ? (
                        <div className="px-2 py-3 text-center text-xs text-neutral-500">
                          {t("file_manager.empty", "This directory is empty")}
                        </div>
                      ) : (
                        filteredSiblings.map((item, idx) => {
                          const isCurrent =
                            popover.highlightPath &&
                            normalizeRemotePath(popover.highlightPath) === normalizeRemotePath(item.path);
                          const isFocused = idx === activeIndex;
                          return (
                            <button
                              key={item.path}
                              type="button"
                              onMouseEnter={() => setActiveIndex(idx)}
                              onClick={() => handleSelectSibling(item)}
                              className={`flex w-full items-center gap-1.5 rounded-[4px] border-0 px-2 py-1 text-left text-xs transition-colors ${
                                isCurrent
                                  ? "bg-[#007acc]/30 text-white"
                                  : isFocused
                                    ? "bg-white/[0.1] text-white"
                                    : "bg-transparent text-[#d4d4d4] hover:bg-white/[0.08]"
                              }`}
                            >
                              <FileTypeIcon name={item.name} isDir={item.is_dir} size={14} />
                              <span className="min-w-0 flex-1 truncate">{item.name}</span>
                              {item.is_dir && (
                                <ChevronRight size={12} className="shrink-0 text-neutral-500" />
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </>
                )}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}

export default PathBreadcrumbs;
