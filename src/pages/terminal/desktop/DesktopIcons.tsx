import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  AlignStartVertical,
  ArrowDownAZ,
  ArrowUpRight,
  Check,
  Code2,
  ExternalLink,
  Eye,
  FolderOpen,
  Gauge,
  Grid3X3,
  LayoutGrid,
  Pencil,
  RotateCcw,
  Settings,
  SquareTerminal,
  Trash2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { motion } from "motion/react";
import { CONTROL_MOTION } from "@/lib/motion";
import { FileTypeIcon } from "../fileIcons";
import { TASKBAR_HEIGHT, type DesktopAppId } from "./desktopGeometry";
import {
  clampGroupDelta,
  DESKTOP_ICON_HEIGHT,
  DESKTOP_ICON_WIDTH,
  getDefaultIconPositions,
  moveIconsWithSnap,
  resolveIconPositions,
  type DesktopIconArrangeMode,
  type DesktopIconPosition,
  type DesktopIconPositions,
  type DesktopShortcut,
} from "./desktopIconLayout";

export interface DesktopAppMeta {
  id: DesktopAppId;
  labelKey: string;
  fallbackLabel: string;
  accentClass: string;
  badgeBgClass: string;
  icon: typeof SquareTerminal;
}

export const DESKTOP_APPS: DesktopAppMeta[] = [
  {
    id: "terminal",
    labelKey: "terminal.desktop.app_terminal",
    fallbackLabel: "Terminal",
    accentClass: "text-[#55a7e0]",
    badgeBgClass: "from-[#122638]/90 to-[#0e1b29]/95 border-[#55a7e0]/35",
    icon: SquareTerminal,
  },
  {
    id: "files",
    labelKey: "terminal.desktop.app_files",
    fallbackLabel: "Files",
    accentClass: "text-[#e5b567]",
    badgeBgClass: "from-[#2d2415]/90 to-[#1e180f]/95 border-[#e5b567]/35",
    icon: FolderOpen,
  },
  {
    id: "editor",
    labelKey: "terminal.desktop.app_editor",
    fallbackLabel: "Editor",
    accentClass: "text-[#6cb6ff]",
    badgeBgClass: "from-[#14233a]/90 to-[#0f1928]/95 border-[#6cb6ff]/35",
    icon: Code2,
  },
  {
    id: "monitor",
    labelKey: "terminal.desktop.app_monitor",
    fallbackLabel: "Monitor",
    accentClass: "text-[#57c785]",
    badgeBgClass: "from-[#13291e]/90 to-[#0e1d15]/95 border-[#57c785]/35",
    icon: Gauge,
  },
  {
    id: "settings",
    labelKey: "terminal.desktop.app_settings",
    fallbackLabel: "Settings",
    accentClass: "text-[#c4b5fd]",
    badgeBgClass: "from-[#231f33]/90 to-[#181524]/95 border-[#c4b5fd]/35",
    icon: Settings,
  },
];

const BUILTIN_APP_ID_SET = new Set<string>(DESKTOP_APPS.map((a) => a.id));

export const getDesktopAppMeta = (appId: DesktopAppId): DesktopAppMeta =>
  DESKTOP_APPS.find((item) => item.id === appId) ?? DESKTOP_APPS[0];

const DRAG_THRESHOLD_PX = 5;

export interface DesktopContextMenuState {
  x: number;
  y: number;
  /** Built-in DesktopAppId or custom shortcut id; null when right-clicking empty desktop */
  itemId: string | null;
}

interface DragState {
  pointerId: number;
  anchorId: string;
  movedIds: string[];
  startX: number;
  startY: number;
  basePositions: Record<string, DesktopIconPosition>;
  deltaX: number;
  deltaY: number;
  active: boolean;
}

interface DesktopIconsProps {
  visible: boolean;
  showCheckboxes?: boolean;
  shortcuts: DesktopShortcut[];
  positions: DesktopIconPositions;
  snapToGrid: boolean;
  viewportWidth: number;
  viewportHeight: number;
  reducedMotion?: boolean;
  contextMenu: DesktopContextMenuState | null;
  onContextMenuChange: (menu: DesktopContextMenuState | null) => void;
  onPositionsChange: (next: DesktopIconPositions) => void;
  onToggleShowIcons: () => void;
  onToggleSnapToGrid: () => void;
  onLaunch: (appId: DesktopAppId) => void;
  onLaunchShortcut: (shortcut: DesktopShortcut) => void;
  onRenameShortcut: (shortcutId: string, nextLabel: string) => void;
  onDeleteShortcuts: (shortcutIds: string[]) => void;
  onPreloadApp?: (appId: DesktopAppId) => void;
  clearSelectionSignal?: number;
  desktopSurfaceRef?: React.RefObject<HTMLDivElement | null>;
}

const getShortcutBadgeStyle = (kind: DesktopShortcut["kind"]): string => {
  switch (kind) {
    case "terminal":
      return "from-[#122638]/90 to-[#0e1b29]/95 border-[#55a7e0]/35";
    case "folder":
    case "files":
      return "from-[#2d2415]/90 to-[#1e180f]/95 border-[#e5b567]/35";
    case "editor":
      return "from-[#14233a]/90 to-[#0f1928]/95 border-[#6cb6ff]/35";
    case "monitor":
      return "from-[#13291e]/90 to-[#0e1d15]/95 border-[#57c785]/35";
    case "file":
    default:
      return "from-[#1d222c]/92 to-[#14171f]/96 border-white/[0.16]";
  }
};

const DesktopIcons = ({
  visible,
  showCheckboxes = true,
  shortcuts,
  positions,
  snapToGrid,
  viewportWidth,
  viewportHeight,
  reducedMotion = false,
  contextMenu,
  onContextMenuChange,
  onPositionsChange,
  onToggleShowIcons,
  onToggleSnapToGrid,
  onLaunch,
  onLaunchShortcut,
  onRenameShortcut,
  onDeleteShortcuts,
  onPreloadApp,
  clearSelectionSignal = 0,
  desktopSurfaceRef,
}: DesktopIconsProps) => {
  const { t } = useTranslation();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [marqueeRect, setMarqueeRect] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [dragState, setDragState] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const justDraggedRef = useRef(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const selectedIdsRef = useRef<string[]>([]);
  selectedIdsRef.current = selectedIds;
  const resolvedPositionsRef = useRef<Record<string, DesktopIconPosition>>({});

  const shortcutById = useMemo(
    () => new Map(shortcuts.map((s) => [s.id, s])),
    [shortcuts],
  );

  const allItemIds = useMemo(
    () => [...DESKTOP_APPS.map((a) => a.id), ...shortcuts.map((s) => s.id)],
    [shortcuts],
  );
  const allItemIdSet = useMemo(() => new Set(allItemIds), [allItemIds]);

  // 快捷方式被删除或外部变更后，清理已失效的选中项
  useEffect(() => {
    setSelectedIds((prev) => {
      const next = prev.filter((id) => allItemIdSet.has(id));
      return next.length === prev.length ? prev : next;
    });
    if (renamingId && !allItemIdSet.has(renamingId)) {
      setRenamingId(null);
    }
  }, [allItemIdSet, renamingId]);

  const openItemById = useCallback(
    (itemId: string) => {
      const shortcut = shortcutById.get(itemId);
      if (shortcut) {
        onLaunchShortcut(shortcut);
        return;
      }
      if (BUILTIN_APP_ID_SET.has(itemId)) {
        onLaunch(itemId as DesktopAppId);
      }
    },
    [onLaunch, onLaunchShortcut, shortcutById],
  );

  // 焦点离开桌面（点击窗口、任务栏、开始菜单、弹窗或键盘焦点移出）时取消桌面图标选择
  useEffect(() => {
    if (selectedIds.length === 0 && !renamingId) return;

    const isInsideDesktopInteraction = (target: EventTarget | null): boolean => {
      if (!(target instanceof Node)) return false;
      if (desktopSurfaceRef?.current && target === desktopSurfaceRef.current) {
        return true;
      }
      if (target instanceof Element) {
        if (target.closest("[data-desktop-icon]") || target.closest("[data-desktop-context-menu]")) {
          return true;
        }
      }
      return false;
    };

    const clearIfOutside = (event: Event) => {
      if (isInsideDesktopInteraction(event.target)) return;
      setSelectedIds([]);
      setRenamingId(null);
    };

    window.addEventListener("pointerdown", clearIfOutside, true);
    document.addEventListener("focusin", clearIfOutside, true);
    return () => {
      window.removeEventListener("pointerdown", clearIfOutside, true);
      document.removeEventListener("focusin", clearIfOutside, true);
    };
  }, [desktopSurfaceRef, renamingId, selectedIds.length]);

  useEffect(() => {
    if (clearSelectionSignal > 0) {
      setSelectedIds([]);
      setRenamingId(null);
    }
  }, [clearSelectionSignal]);

  const resolvedPositions = useMemo(
    () =>
      resolveIconPositions(
        allItemIds,
        positions,
        viewportWidth,
        viewportHeight,
        snapToGrid,
        TASKBAR_HEIGHT,
      ),
    [allItemIds, positions, snapToGrid, viewportHeight, viewportWidth],
  );
  resolvedPositionsRef.current = resolvedPositions;

  // Rubber-band marquee drag-select on empty desktop background
  useEffect(() => {
    const surface = desktopSurfaceRef?.current;
    if (!surface || !visible) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || event.target !== surface) return;
      const startX = event.clientX;
      const startY = event.clientY;
      const additive = event.ctrlKey || event.metaKey || event.shiftKey;
      const baseSelection = new Set(additive ? selectedIdsRef.current : []);
      let active = false;

      const handleMove = (moveEvent: PointerEvent) => {
        const dx = moveEvent.clientX - startX;
        const dy = moveEvent.clientY - startY;
        if (!active && Math.hypot(dx, dy) < 5) return;
        active = true;
        window.getSelection()?.removeAllRanges();
        const left = Math.min(startX, moveEvent.clientX);
        const top = Math.min(startY, moveEvent.clientY);
        const width = Math.abs(dx);
        const height = Math.abs(dy);
        const maxBottom = window.innerHeight - TASKBAR_HEIGHT;
        const clampedHeight = Math.max(0, Math.min(top + height, maxBottom) - top);
        setMarqueeRect({ left, top, width, height: clampedHeight });

        const boxRight = left + width;
        const boxBottom = top + clampedHeight;
        const next = new Set(baseSelection);
        for (const [id, pos] of Object.entries(resolvedPositionsRef.current)) {
          const itemRight = pos.x + DESKTOP_ICON_WIDTH;
          const itemBottom = pos.y + DESKTOP_ICON_HEIGHT;
          const intersects =
            itemRight > left &&
            pos.x < boxRight &&
            itemBottom > top &&
            pos.y < boxBottom;
          if (intersects) {
            next.add(id);
          } else if (!additive) {
            next.delete(id);
          }
        }
        setSelectedIds(Array.from(next));
      };

      const handleUp = () => {
        window.removeEventListener("pointermove", handleMove);
        window.removeEventListener("pointerup", handleUp);
        window.removeEventListener("pointercancel", handleUp);
        setMarqueeRect(null);
      };

      window.addEventListener("pointermove", handleMove);
      window.addEventListener("pointerup", handleUp);
      window.addEventListener("pointercancel", handleUp);
    };

    surface.addEventListener("pointerdown", handlePointerDown);
    return () => {
      surface.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [desktopSurfaceRef, visible]);

  const previewPositions = useMemo(() => {
    if (!dragState || !dragState.active) return null;
    return moveIconsWithSnap(
      allItemIds,
      dragState.basePositions,
      dragState.movedIds,
      { x: dragState.deltaX, y: dragState.deltaY },
      viewportWidth,
      viewportHeight,
      snapToGrid,
      TASKBAR_HEIGHT,
    );
  }, [allItemIds, dragState, snapToGrid, viewportHeight, viewportWidth]);

  useEffect(() => {
    if (!contextMenu) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return;
      onContextMenuChange(null);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onContextMenuChange(null);
      }
    };
    window.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [contextMenu, onContextMenuChange]);

  const handleArrange = useCallback(
    (mode: DesktopIconArrangeMode) => {
      onPositionsChange(
        getDefaultIconPositions(
          allItemIds,
          viewportWidth,
          viewportHeight,
          mode,
          TASKBAR_HEIGHT,
        ),
      );
      onContextMenuChange(null);
    },
    [allItemIds, onContextMenuChange, onPositionsChange, viewportHeight, viewportWidth],
  );

  const handleSortByName = useCallback(() => {
    const getLabel = (id: string) => {
      if (BUILTIN_APP_ID_SET.has(id)) {
        const meta = getDesktopAppMeta(id as DesktopAppId);
        return t(meta.labelKey, meta.fallbackLabel);
      }
      return shortcutById.get(id)?.label ?? id;
    };
    const sortedIds = [...allItemIds].sort((a, b) => getLabel(a).localeCompare(getLabel(b)));
    onPositionsChange(
      getDefaultIconPositions(
        sortedIds,
        viewportWidth,
        viewportHeight,
        "column",
        TASKBAR_HEIGHT,
      ),
    );
    onContextMenuChange(null);
  }, [allItemIds, onContextMenuChange, onPositionsChange, shortcutById, t, viewportHeight, viewportWidth]);

  const handleResetPositions = useCallback(() => {
    onPositionsChange({});
    onContextMenuChange(null);
  }, [onContextMenuChange, onPositionsChange]);

  const handlePointerDown = (
    event: ReactPointerEvent<HTMLElement>,
    itemId: string,
  ) => {
    if (event.button !== 0 || renamingId === itemId) return;
    event.stopPropagation();
    onContextMenuChange(null);

    const isToggle = event.ctrlKey || event.metaKey || event.shiftKey;
    let nextMoved: string[];
    if (isToggle) {
      nextMoved = selectedIds.includes(itemId)
        ? selectedIds
        : [...selectedIds, itemId];
    } else if (selectedIds.includes(itemId) && selectedIds.length > 1) {
      nextMoved = selectedIds;
    } else {
      nextMoved = [itemId];
    }

    const nextDrag: DragState = {
      pointerId: event.pointerId,
      anchorId: itemId,
      movedIds: nextMoved,
      startX: event.clientX,
      startY: event.clientY,
      basePositions: resolvedPositions,
      deltaX: 0,
      deltaY: 0,
      active: false,
    };
    dragRef.current = nextDrag;
    setDragState(nextDrag);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Ignore synthetic events without pointer capture support
    }
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const current = dragRef.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const rawDx = event.clientX - current.startX;
    const rawDy = event.clientY - current.startY;
    const active = current.active || Math.hypot(rawDx, rawDy) >= DRAG_THRESHOLD_PX;
    if (!active) return;

    const clamped = clampGroupDelta(
      current.basePositions,
      current.movedIds,
      { x: rawDx, y: rawDy },
      viewportWidth,
      viewportHeight,
      TASKBAR_HEIGHT,
    );
    const updated: DragState = {
      ...current,
      deltaX: clamped.x,
      deltaY: clamped.y,
      active: true,
    };
    dragRef.current = updated;
    setDragState(updated);
    if (!selectedIds.includes(current.anchorId)) {
      setSelectedIds(current.movedIds);
    }
  };

  const finishDrag = (event: ReactPointerEvent<HTMLElement>, cancelled: boolean) => {
    const current = dragRef.current;
    if (!current || current.pointerId !== event.pointerId) return;
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore release errors
    }
    dragRef.current = null;
    setDragState(null);

    if (current.active && !cancelled) {
      justDraggedRef.current = true;
      window.setTimeout(() => {
        justDraggedRef.current = false;
      }, 0);
      const next = moveIconsWithSnap(
        allItemIds,
        current.basePositions,
        current.movedIds,
        { x: current.deltaX, y: current.deltaY },
        viewportWidth,
        viewportHeight,
        snapToGrid,
        TASKBAR_HEIGHT,
      );
      onPositionsChange(next);
    }
  };

  const commitRename = (shortcutId: string) => {
    const trimmed = renameDraft.trim();
    if (trimmed) {
      onRenameShortcut(shortcutId, trimmed);
    }
    setRenamingId(null);
  };

  const contextMenuSelectionIds = useMemo(() => {
    if (!contextMenu?.itemId) return [];
    if (selectedIds.includes(contextMenu.itemId)) {
      return selectedIds.filter((id) => allItemIdSet.has(id));
    }
    return allItemIdSet.has(contextMenu.itemId) ? [contextMenu.itemId] : [];
  }, [allItemIdSet, contextMenu, selectedIds]);

  const contextMenuDeletableShortcutIds = useMemo(
    () => contextMenuSelectionIds.filter((id) => shortcutById.has(id)),
    [contextMenuSelectionIds, shortcutById],
  );

  const isMultiContext = contextMenuSelectionIds.length > 1;

  const menuStyle = useMemo(() => {
    if (!contextMenu) return undefined;
    const hasOpen = contextMenuSelectionIds.length > 0;
    const hasRename = !isMultiContext && Boolean(contextMenu.itemId && shortcutById.has(contextMenu.itemId));
    const hasDelete = contextMenuDeletableShortcutIds.length > 0;
    const menuW = 232;
    const extraH = (hasOpen ? 42 : 0) + (hasRename ? 30 : 0) + (hasDelete ? 30 : 0);
    const menuH = 244 + extraH;
    const left = Math.max(8, Math.min(contextMenu.x, viewportWidth - menuW - 8));
    const top = Math.max(8, Math.min(contextMenu.y, viewportHeight - TASKBAR_HEIGHT - menuH - 8));
    return { left, top, width: menuW };
  }, [
    contextMenu,
    contextMenuDeletableShortcutIds.length,
    contextMenuSelectionIds.length,
    isMultiContext,
    shortcutById,
    viewportHeight,
    viewportWidth,
  ]);

  const contextMenuApp =
    contextMenu?.itemId && BUILTIN_APP_ID_SET.has(contextMenu.itemId)
      ? getDesktopAppMeta(contextMenu.itemId as DesktopAppId)
      : null;
  const contextMenuShortcut =
    contextMenu?.itemId ? shortcutById.get(contextMenu.itemId) ?? null : null;

  const renderIconNode = (itemId: string) => {
    const shortcut = shortcutById.get(itemId);
    const appMeta = !shortcut ? getDesktopAppMeta(itemId as DesktopAppId) : null;
    const label = shortcut
      ? shortcut.label
      : t(appMeta!.labelKey, appMeta!.fallbackLabel);
    const titleText = shortcut
      ? [shortcut.label, shortcut.serverName || shortcut.serverUuid, shortcut.path]
          .filter(Boolean)
          .join("\n")
      : label;

    const selected = selectedIds.includes(itemId);
    const basePos = resolvedPositions[itemId];
    if (!basePos) return null;

    const isBeingDragged = Boolean(dragState?.active && dragState.movedIds.includes(itemId));
    const isDisplacedPreview = Boolean(
      dragState?.active &&
        snapToGrid &&
        !isBeingDragged &&
        previewPositions &&
        previewPositions[itemId] &&
        (previewPositions[itemId].x !== basePos.x ||
          previewPositions[itemId].y !== basePos.y),
    );
    const displayLeft =
      isDisplacedPreview && previewPositions ? previewPositions[itemId].x : basePos.x;
    const displayTop =
      isDisplacedPreview && previewPositions ? previewPositions[itemId].y : basePos.y;
    const dragTransform =
      isBeingDragged && dragState
        ? `translate3d(${dragState.deltaX}px, ${dragState.deltaY}px, 0) scale(1.03)`
        : undefined;

    const openItem = () => {
      if (shortcut) {
        onLaunchShortcut(shortcut);
      } else if (appMeta) {
        onLaunch(appMeta.id);
      }
    };

    const renderGraphic = () => {
      if (shortcut) {
        if (shortcut.kind === "file") {
          return <FileTypeIcon name={shortcut.path || shortcut.label} size={22} />;
        }
        if (shortcut.kind === "folder" || shortcut.kind === "files") {
          return <FolderOpen size={22} strokeWidth={1.75} className="text-[#e5b567]" />;
        }
        if (shortcut.kind === "terminal") {
          return <SquareTerminal size={22} strokeWidth={1.75} className="text-[#55a7e0]" />;
        }
        if (shortcut.kind === "editor") {
          return <Code2 size={22} strokeWidth={1.75} className="text-[#6cb6ff]" />;
        }
        return <Gauge size={22} strokeWidth={1.75} className="text-[#57c785]" />;
      }
      const Icon = appMeta!.icon;
      return <Icon size={22} strokeWidth={1.75} className={appMeta!.accentClass} />;
    };

    return (
      <motion.button
        key={itemId}
        type="button"
        data-desktop-icon={itemId}
        data-desktop-shortcut={shortcut ? shortcut.kind : undefined}
        data-desktop-icon-pos={`${basePos.x},${basePos.y}`}
        data-desktop-icon-selected={selected ? "true" : undefined}
        data-desktop-icon-dragging={isBeingDragged ? "true" : undefined}
        whileTap={dragState?.active ? undefined : CONTROL_MOTION.tap}
        transition={CONTROL_MOTION.transition}
        onPointerEnter={() => {
          if (appMeta) onPreloadApp?.(appMeta.id);
          else if (shortcut?.kind === "file" || shortcut?.kind === "editor") {
            onPreloadApp?.("editor");
          }
        }}
        onFocus={() => {
          if (appMeta) onPreloadApp?.(appMeta.id);
        }}
        onPointerDown={(event) => handlePointerDown(event, itemId)}
        onPointerMove={handlePointerMove}
        onPointerUp={(event) => finishDrag(event, false)}
        onPointerCancel={(event) => finishDrag(event, true)}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (!selectedIds.includes(itemId)) {
            setSelectedIds([itemId]);
          }
          onContextMenuChange({
            x: event.clientX,
            y: event.clientY,
            itemId,
          });
        }}
        onClick={(event) => {
          event.stopPropagation();
          if (justDraggedRef.current) {
            justDraggedRef.current = false;
            return;
          }
          if (event.ctrlKey || event.metaKey || event.shiftKey) {
            setSelectedIds((prev) =>
              prev.includes(itemId)
                ? prev.filter((id) => id !== itemId)
                : [...prev, itemId],
            );
            return;
          }
          setSelectedIds([itemId]);
          const isTouch =
            typeof window !== "undefined" &&
            window.matchMedia?.("(pointer: coarse)").matches;
          if (isTouch) {
            openItem();
          }
        }}
        onDoubleClick={(event) => {
          event.stopPropagation();
          if (justDraggedRef.current) {
            justDraggedRef.current = false;
            return;
          }
          setSelectedIds([itemId]);
          openItem();
        }}
        onKeyDown={(event) => {
          if (renamingId === itemId) return;
          if (event.key === "Delete" || event.key === "Backspace") {
            const targetIds = selectedIds.includes(itemId) ? selectedIds : [itemId];
            const deletable = targetIds.filter((id) => shortcutById.has(id));
            if (deletable.length > 0) {
              event.preventDefault();
              event.stopPropagation();
              const deletableSet = new Set(deletable);
              onDeleteShortcuts(deletable);
              setSelectedIds((prev) => prev.filter((id) => !deletableSet.has(id)));
            }
            return;
          }
          if (event.key === "F2" && shortcut && selectedIds.length <= 1) {
            event.preventDefault();
            event.stopPropagation();
            setRenamingId(shortcut.id);
            setRenameDraft(shortcut.label);
            return;
          }
          if (event.altKey && event.key.startsWith("Arrow")) {
            event.preventDefault();
            event.stopPropagation();
            const stepX = snapToGrid ? 92 : 12;
            const stepY = snapToGrid ? 96 : 12;
            const dx =
              event.key === "ArrowLeft" ? -stepX : event.key === "ArrowRight" ? stepX : 0;
            const dy =
              event.key === "ArrowUp" ? -stepY : event.key === "ArrowDown" ? stepY : 0;
            const moved = selectedIds.includes(itemId) ? selectedIds : [itemId];
            onPositionsChange(
              moveIconsWithSnap(
                allItemIds,
                resolvedPositions,
                moved,
                { x: dx, y: dy },
                viewportWidth,
                viewportHeight,
                snapToGrid,
                TASKBAR_HEIGHT,
              ),
            );
            return;
          }
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            const toOpen =
              selectedIds.includes(itemId) && selectedIds.length > 1
                ? selectedIds
                : [itemId];
            for (const id of toOpen) openItemById(id);
          }
        }}
        style={{
          left: displayLeft,
          top: displayTop,
          width: DESKTOP_ICON_WIDTH,
          minHeight: DESKTOP_ICON_HEIGHT,
          transform: dragTransform,
          zIndex: isBeingDragged ? 20 : selected ? 3 : 1,
          touchAction: "none",
        }}
        className={`pointer-events-auto group absolute flex cursor-grab flex-col items-center gap-1.5 rounded-[10px] border px-1.5 py-2 text-center outline-none select-none active:cursor-grabbing ${
          isBeingDragged
            ? "border-[#55a7e0]/70 bg-[#55a7e0]/22 opacity-90 shadow-[0_14px_28px_rgba(0,0,0,0.5)] backdrop-blur-md"
            : selected
              ? "border-[#55a7e0]/55 bg-[#55a7e0]/18 shadow-[0_6px_18px_rgba(0,0,0,0.35)] backdrop-blur-md"
              : "border-transparent bg-transparent hover:border-white/[0.12] hover:bg-white/[0.08] hover:backdrop-blur-md focus-visible:border-[#55a7e0]/60 focus-visible:bg-[#55a7e0]/15"
        } ${
          isBeingDragged || reducedMotion
            ? "transition-none"
            : "transition-[left,top,background-color,border-color,box-shadow] duration-150 ease-out"
        }`}
        title={titleText}
        aria-label={label}
      >
        {/* Optional item checkbox following Explorer preference (hidden when nothing is selected unless hovered) */}
        {showCheckboxes && (
          <span
            role="checkbox"
            data-desktop-icon-checkbox={itemId}
            aria-checked={selected}
            aria-label={label}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              setSelectedIds((prev) =>
                prev.includes(itemId)
                  ? prev.filter((id) => id !== itemId)
                  : [...prev, itemId],
              );
            }}
            onDoubleClick={(e) => e.stopPropagation()}
            className={`absolute left-1 top-1 z-10 inline-flex h-4 w-4 cursor-pointer items-center justify-center rounded-[4px] border backdrop-blur-sm transition-[opacity,background-color,border-color,transform] duration-150 ${
              selected
                ? "border-[#55a7e0] bg-[#55a7e0] text-[#08121c] opacity-100 shadow-sm"
                : selectedIds.length > 0
                  ? "border-white/35 bg-black/50 opacity-85 hover:border-white/80 hover:opacity-100"
                  : "border-white/35 bg-black/50 opacity-0 group-hover:opacity-85 group-focus-visible:opacity-85 hover:!border-white/80 hover:!opacity-100"
            }`}
          >
            {selected && <Check size={11} strokeWidth={3} />}
          </span>
        )}
        <span
          className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] border bg-gradient-to-br shadow-[0_6px_16px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.12)] transition-transform duration-150 ${
            isBeingDragged ? "scale-105" : "group-hover:-translate-y-0.5"
          } ${shortcut ? getShortcutBadgeStyle(shortcut.kind) : appMeta!.badgeBgClass}`}
        >
          {renderGraphic()}
          {/* Windows-style shortcut arrow overlay */}
          {shortcut && (
            <span
              aria-hidden="true"
              className="absolute -bottom-1 -left-1 flex h-4 w-4 items-center justify-center rounded-[4px] border border-white/20 bg-[#1a1c22]/95 text-[#55a7e0] shadow"
            >
              <ArrowUpRight size={10} strokeWidth={2.6} />
            </span>
          )}
        </span>
        {shortcut && renamingId === shortcut.id ? (
          <input
            autoFocus
            value={renameDraft}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onChange={(e) => setRenameDraft(e.target.value)}
            onBlur={() => commitRename(shortcut.id)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") {
                e.preventDefault();
                commitRename(shortcut.id);
              } else if (e.key === "Escape") {
                e.preventDefault();
                setRenamingId(null);
              }
            }}
            className="w-full rounded border border-[#55a7e0] bg-black/75 px-1 py-0.5 text-center text-[11px] text-white outline-none"
          />
        ) : (
          <span className="line-clamp-2 max-w-full rounded px-1 text-[11px] font-medium leading-[1.25] text-neutral-100 [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]">
            {label}
          </span>
        )}
      </motion.button>
    );
  };

  return (
    <>
      {visible && (
        <div
          data-desktop-icons="true"
          data-desktop-icons-snap={snapToGrid ? "true" : "false"}
          className="pointer-events-none fixed inset-x-0 top-0 z-[1]"
          style={{ bottom: TASKBAR_HEIGHT }}
        >
          {dragState?.active &&
            snapToGrid &&
            previewPositions &&
            dragState.movedIds.map((id) => {
              const target = previewPositions[id];
              if (!target) return null;
              return (
                <div
                  key={`ghost-${id}`}
                  aria-hidden="true"
                  data-desktop-icon-ghost={id}
                  style={{
                    left: target.x,
                    top: target.y,
                    width: DESKTOP_ICON_WIDTH,
                    height: DESKTOP_ICON_HEIGHT,
                  }}
                  className="pointer-events-none absolute rounded-[10px] border border-dashed border-[#55a7e0]/65 bg-[#55a7e0]/12"
                />
              );
            })}

          {allItemIds.map(renderIconNode)}

          {/* Desktop Rubber-Band Marquee Selection Box */}
          {marqueeRect && (
            <div
              aria-hidden="true"
              data-desktop-marquee="true"
              style={{
                left: marqueeRect.left,
                top: marqueeRect.top,
                width: marqueeRect.width,
                height: marqueeRect.height,
              }}
              className="pointer-events-none fixed z-[15] rounded-[2px] border border-[#55a7e0] bg-[#55a7e0]/18"
            />
          )}
        </div>
      )}

      {contextMenu &&
        menuStyle &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            data-desktop-context-menu="true"
            style={menuStyle}
            onContextMenu={(e) => e.preventDefault()}
            className="fixed z-[100030] rounded-[10px] border border-white/[0.14] bg-[#1a1c22]/92 p-1.5 text-xs text-neutral-100 shadow-[0_18px_42px_rgba(0,0,0,0.58)] backdrop-blur-xl"
          >
            {(contextMenuSelectionIds.length > 0) && (
              <>
                <button
                  type="button"
                  role="menuitem"
                  data-desktop-menu-action="open"
                  onClick={() => {
                    onContextMenuChange(null);
                    for (const id of contextMenuSelectionIds) {
                      openItemById(id);
                    }
                  }}
                  className="flex w-full cursor-pointer items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-left font-medium text-white hover:bg-[#55a7e0]/22"
                >
                  <ExternalLink size={13} className="text-[#55a7e0]" />
                  <span className="truncate">
                    {isMultiContext
                      ? t("terminal.desktop.icons.open_multiple", "Open ({{count}})", {
                          count: contextMenuSelectionIds.length,
                        })
                      : t("terminal.desktop.icons.open_app", "Open {{name}}", {
                          name: contextMenuShortcut
                            ? contextMenuShortcut.label
                            : contextMenuApp
                              ? t(contextMenuApp.labelKey, contextMenuApp.fallbackLabel)
                              : "",
                        })}
                  </span>
                </button>
                {!isMultiContext && contextMenuShortcut && (
                  <button
                    type="button"
                    role="menuitem"
                    data-desktop-menu-action="rename-shortcut"
                    onClick={() => {
                      onContextMenuChange(null);
                      setRenamingId(contextMenuShortcut.id);
                      setRenameDraft(contextMenuShortcut.label);
                    }}
                    className="flex w-full cursor-pointer items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-left text-neutral-200 hover:bg-white/[0.09]"
                  >
                    <Pencil size={13} className="text-neutral-400" />
                    {t("terminal.desktop.icons.rename_shortcut", "Rename shortcut")}
                  </button>
                )}
                {contextMenuDeletableShortcutIds.length > 0 && (
                  <button
                    type="button"
                    role="menuitem"
                    data-desktop-menu-action="delete-shortcut"
                    onClick={() => {
                      const idsToDelete = contextMenuDeletableShortcutIds;
                      const deleteSet = new Set(idsToDelete);
                      onContextMenuChange(null);
                      onDeleteShortcuts(idsToDelete);
                      setSelectedIds((prev) => prev.filter((id) => !deleteSet.has(id)));
                    }}
                    className="flex w-full cursor-pointer items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-left text-[#f48771] hover:bg-red-500/15"
                  >
                    <Trash2 size={13} />
                    {contextMenuDeletableShortcutIds.length > 1
                      ? t(
                          "terminal.desktop.icons.delete_shortcuts",
                          "Delete shortcuts ({{count}})",
                          { count: contextMenuDeletableShortcutIds.length },
                        )
                      : t("terminal.desktop.icons.delete_shortcut", "Delete shortcut")}
                  </button>
                )}
                <div className="my-1 h-px bg-white/[0.08]" />
              </>
            )}

            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={visible}
              data-desktop-menu-action="toggle-visible"
              onClick={() => {
                onToggleShowIcons();
                onContextMenuChange(null);
              }}
              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-neutral-200 hover:bg-white/[0.09]"
            >
              <span className="flex items-center gap-2.5">
                <Eye size={13} className="text-neutral-400" />
                {t("terminal.desktop.prefs.show_icons", "Show desktop icons")}
              </span>
              {visible && <Check size={13} className="text-[#55a7e0]" />}
            </button>

            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={snapToGrid}
              data-desktop-menu-action="toggle-snap"
              onClick={() => {
                onToggleSnapToGrid();
                onContextMenuChange(null);
              }}
              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-neutral-200 hover:bg-white/[0.09]"
            >
              <span className="flex items-center gap-2.5">
                <Grid3X3 size={13} className="text-neutral-400" />
                {t("terminal.desktop.icons.align_grid", "Align icons to grid")}
              </span>
              {snapToGrid && <Check size={13} className="text-[#55a7e0]" />}
            </button>

            <div className="my-1 h-px bg-white/[0.08]" />

            <button
              type="button"
              role="menuitem"
              data-desktop-menu-action="arrange-column"
              onClick={() => handleArrange("column")}
              className="flex w-full cursor-pointer items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-left text-neutral-200 hover:bg-white/[0.09]"
            >
              <AlignStartVertical size={13} className="text-neutral-400" />
              {t("terminal.desktop.icons.arrange_column", "Arrange vertically")}
            </button>

            <button
              type="button"
              role="menuitem"
              data-desktop-menu-action="arrange-row"
              onClick={() => handleArrange("row")}
              className="flex w-full cursor-pointer items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-left text-neutral-200 hover:bg-white/[0.09]"
            >
              <LayoutGrid size={13} className="text-neutral-400" />
              {t("terminal.desktop.icons.arrange_row", "Arrange horizontally")}
            </button>

            <button
              type="button"
              role="menuitem"
              data-desktop-menu-action="sort-name"
              onClick={handleSortByName}
              className="flex w-full cursor-pointer items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-left text-neutral-200 hover:bg-white/[0.09]"
            >
              <ArrowDownAZ size={13} className="text-neutral-400" />
              {t("terminal.desktop.icons.sort_name", "Sort by name")}
            </button>

            <div className="my-1 h-px bg-white/[0.08]" />

            <button
              type="button"
              role="menuitem"
              data-desktop-menu-action="reset"
              onClick={handleResetPositions}
              className="flex w-full cursor-pointer items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-left text-neutral-200 hover:bg-white/[0.09]"
            >
              <RotateCcw size={13} className="text-neutral-400" />
              {t("terminal.desktop.icons.reset_positions", "Reset icon layout")}
            </button>
          </div>,
          document.body,
        )}
    </>
  );
};

export default DesktopIcons;
