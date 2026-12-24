import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent, WheelEvent as ReactWheelEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Copy,
  Layers,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Minus,
  Pin,
  PinOff,
  Trash2,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { restrictToHorizontalAxis } from "@dnd-kit/modifiers";
import {
  SortableContext,
  horizontalListSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { HoverCard } from "@radix-ui/themes";
import { CONTENT_MOTION, CONTROL_MOTION, MOTION_SPRING, MOTION_TRANSITION } from "@/lib/motion";
import { getOSImage } from "@/utils/osImageHelper";
import { FileContextMenu, type ContextMenuItemConfig } from "../FileContextMenu";
import { SCROLL_BUTTONS_WIDTH, type ContextMenuPosition } from "../terminalTypes";
import { computeTaskbarTabLayout, TASKBAR_HEIGHT, type DesktopAppId } from "./desktopGeometry";
import type { DesktopPreferences, DesktopWindow } from "./desktopTypes";
import { getDesktopAppMeta } from "./DesktopIcons";
import DesktopAppIcon from "./DesktopAppIcon";
import komariBadge from "./komari-badge.png";

interface DesktopTaskbarProps {
  windows: DesktopWindow[];
  focusedWindowId: string | null;
  startMenuOpen: boolean;
  prefs: DesktopPreferences;
  reducedMotion: boolean;
  onItemRef: (windowId: string, el: HTMLButtonElement | null) => void;
  onToggleWindow: (windowId: string) => void;
  onFocusOrRestore: (windowId: string) => void;
  onMinimize: (windowId: string) => void;
  onToggleMaximize: (windowId: string) => void;
  onTogglePin: (windowId: string) => void;
  onDuplicateWindow?: (windowId: string) => void;
  onSendToDesktop?: (windowId: string) => void;
  onCloseWindow: (windowId: string) => void;
  onCloseSameApp?: (appId: DesktopAppId) => void;
  onTileWindows?: () => void;
  onCascadeWindows?: () => void;
  onReorderWindows: (sourceId: string, targetId: string) => void;
  onShowDesktop: () => void;
  onToggleStartMenu: () => void;
}

const TaskbarClock = () => {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const tick = () => setNow(new Date());
    const msToNextSecond = 1000 - (Date.now() % 1000);
    let intervalId: number | null = null;
    const timeoutId = window.setTimeout(() => {
      tick();
      intervalId = window.setInterval(tick, 15000);
    }, msToNextSecond);
    return () => {
      window.clearTimeout(timeoutId);
      if (intervalId !== null) window.clearInterval(intervalId);
    };
  }, []);

  const timeText = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  const dateText = now.toLocaleDateString([], { month: "2-digit", day: "2-digit" });
  const fullTitle = now.toLocaleString();

  return (
    <div
      className="flex h-8 shrink-0 flex-col items-end justify-center rounded-[6px] px-2 leading-none text-neutral-200 select-none hover:bg-white/[0.08]"
      title={fullTitle}
    >
      <span className="font-mono text-[11px] font-medium tabular-nums">{timeText}</span>
      <span className="mt-0.5 font-mono text-[10px] tabular-nums text-neutral-400">{dateText}</span>
    </div>
  );
};

interface SortableTaskbarItemProps {
  win: DesktopWindow;
  isFocused: boolean;
  showTitle: boolean;
  tabWidth: number;
  animateWidth: boolean;
  reducedMotion: boolean;
  onItemRef: (windowId: string, el: HTMLButtonElement | null) => void;
  onToggle: (windowId: string) => void;
  onContextMenu: (event: ReactMouseEvent<HTMLElement>, win: DesktopWindow) => void;
}

const SortableTaskbarItem = ({
  win,
  isFocused,
  showTitle,
  tabWidth,
  animateWidth,
  reducedMotion,
  onItemRef,
  onToggle,
  onContextMenu,
}: SortableTaskbarItemProps) => {
  const { t } = useTranslation();
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: win.id,
  });

  const appMeta = getDesktopAppMeta(win.appId);
  const displayTitle =
    win.serverName && win.title && win.title !== win.serverName
      ? `${win.serverName} · ${win.title}`
      : win.title || win.serverName || t(appMeta.labelKey, appMeta.fallbackLabel);

  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
    zIndex: isDragging ? 30 : isFocused ? 5 : 1,
  };

  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const onItemRefLatest = useRef(onItemRef);
  onItemRefLatest.current = onItemRef;

  useEffect(() => {
    const el = buttonRef.current;
    onItemRefLatest.current(win.id, el);
    return () => {
      onItemRefLatest.current(win.id, null);
    };
  }, [win.id]);

  return (
    <motion.div
      ref={setNodeRef}
      style={style}
      data-taskbar-item={win.id}
      data-taskbar-app={win.appId}
      initial={reducedMotion ? { opacity: 0 } : { width: 0, opacity: 0 }}
      animate={{ width: tabWidth, opacity: isDragging ? 0.55 : win.minimized ? 0.62 : 1 }}
      exit={reducedMotion ? { opacity: 0 } : { width: 0, opacity: 0 }}
      transition={{
        width: animateWidth ? MOTION_SPRING.layout : { duration: 0 },
        opacity: MOTION_TRANSITION.fade,
      }}
      className="relative h-8 shrink-0 overflow-hidden"
      {...attributes}
      {...listeners}
    >
      <HoverCard.Root openDelay={320} closeDelay={80}>
        <HoverCard.Trigger>
          <button
            ref={buttonRef}
            type="button"
            onClick={() => onToggle(win.id)}
            onContextMenu={(event) => onContextMenu(event, win)}
            aria-label={displayTitle}
            aria-pressed={isFocused && !win.minimized}
            className={`group relative flex h-full w-full min-w-0 cursor-pointer items-center gap-2 rounded-[7px] border px-2.5 text-left text-xs transition-colors duration-150 select-none ${
              isFocused && !win.minimized
                ? "border-white/[0.20] bg-white/[0.16] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]"
                : win.minimized
                  ? "border-white/[0.04] bg-white/[0.03] text-neutral-400 hover:bg-white/[0.08] hover:text-neutral-200"
                  : "border-white/[0.06] bg-white/[0.05] text-neutral-200 hover:border-white/[0.12] hover:bg-white/[0.10] hover:text-white"
            }`}
          >
            {/* App Icon + subtle OS corner icon */}
            <span className="relative flex h-4.5 w-4.5 shrink-0 items-center justify-center">
              <DesktopAppIcon appId={win.appId} size={17} />
              {win.serverOs && (
                <img
                  src={getOSImage(win.serverOs)}
                  alt=""
                  draggable={false}
                  className="absolute -bottom-0.5 -right-1 h-2.5 w-2.5 rounded-full bg-[#16171b] object-contain ring-1 ring-[#16171b]"
                />
              )}
            </span>

            {showTitle && (
              <span
                className={`min-w-0 flex-1 truncate ${
                  isFocused && !win.minimized ? "font-medium" : "font-normal"
                }`}
              >
                {displayTitle}
              </span>
            )}

            {/* Status indicators: unsaved amber dot & pinned indicator */}
            <span className="flex shrink-0 items-center gap-1">
              {win.dirty && (
                <span
                  className="h-1.5 w-1.5 rounded-full bg-[#e5c07b]"
                  aria-label={t("terminal.desktop.unsaved", "有未保存更改")}
                />
              )}
              {win.pinned && (
                <Pin size={10} className="text-[#55a7e0]" aria-hidden="true" />
              )}
            </span>
          </button>
        </HoverCard.Trigger>
        <HoverCard.Content
          side="top"
          align="center"
          sideOffset={8}
          className="!rounded-[8px] !border !border-white/[0.12] !bg-[#1c1d22]/96 !p-2.5 !text-xs !text-neutral-200 !shadow-[0_12px_32px_rgba(0,0,0,0.68)] !backdrop-blur-xl"
        >
          <div className="flex max-w-[260px] flex-col gap-1">
            <div className="flex items-center gap-1.5 font-medium text-white">
              <DesktopAppIcon appId={win.appId} size={15} />
              <span className="truncate">{t(appMeta.labelKey, appMeta.fallbackLabel)}</span>
              {win.pinned && (
                <span className="ml-auto rounded bg-[#55a7e0]/20 px-1 py-px text-[10px] text-[#55a7e0]">
                  {t("terminal.desktop.pinned", "置顶")}
                </span>
              )}
            </div>
            {win.serverName && (
              <div className="flex items-center gap-1.5 text-[11px] text-neutral-300">
                {win.serverOs && (
                  <img
                    src={getOSImage(win.serverOs)}
                    alt=""
                    draggable={false}
                    className="h-3 w-3 shrink-0 object-contain"
                  />
                )}
                <span className="truncate">{win.serverName}</span>
              </div>
            )}
            <div className="truncate text-[11px] text-neutral-400">
              {win.subtitle || win.title}
            </div>
            {(win.minimized || win.dirty) && (
              <div className="flex items-center gap-2 pt-0.5 text-[10px]">
                {win.minimized && (
                  <span className="text-neutral-400">
                    {t("terminal.desktop.minimized", "已最小化")}
                  </span>
                )}
                {win.dirty && (
                  <span className="text-[#e5c07b]">
                    {t("terminal.desktop.unsaved", "有未保存更改")}
                  </span>
                )}
              </div>
            )}
          </div>
        </HoverCard.Content>
      </HoverCard.Root>
    </motion.div>
  );
};

const DesktopTaskbar = ({
  windows,
  focusedWindowId,
  startMenuOpen,
  prefs,
  reducedMotion,
  onItemRef,
  onToggleWindow,
  onFocusOrRestore,
  onMinimize,
  onToggleMaximize,
  onTogglePin,
  onDuplicateWindow,
  onSendToDesktop,
  onCloseWindow,
  onCloseSameApp,
  onTileWindows,
  onCascadeWindows,
  onReorderWindows,
  onShowDesktop,
  onToggleStartMenu,
}: DesktopTaskbarProps) => {
  const { t } = useTranslation();
  const trackRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [availableWidth, setAvailableWidth] = useState(0);
  const [widthMeasured, setWidthMeasured] = useState(false);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState<ContextMenuPosition | null>(null);
  const [menuWindowId, setMenuWindowId] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 5 },
    }),
  );

  // Measure available width for taskbar items via ResizeObserver (reusing TerminalTabBar strategy)
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const measure = () => setAvailableWidth(el.clientWidth);
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (availableWidth <= 0 || widthMeasured) return;
    const frame = requestAnimationFrame(() => setWidthMeasured(true));
    return () => cancelAnimationFrame(frame);
  }, [availableWidth, widthMeasured]);

  const minWidth = prefs.taskbarShowTitle ? prefs.taskbarMinWidth : 44;
  const maxWidth = prefs.taskbarShowTitle ? prefs.taskbarMaxWidth : 48;
  const layout = useMemo(() => {
    if (!prefs.taskbarAdaptiveWidth) {
      const fixedW = prefs.taskbarShowTitle ? Math.min(200, maxWidth) : 44;
      const totalNeed = windows.length * fixedW + Math.max(0, windows.length - 1) * 4;
      return {
        tabWidth: fixedW,
        hasOverflow: totalNeed > availableWidth,
        effectiveAvailableWidth: availableWidth,
      };
    }
    return computeTaskbarTabLayout(
      availableWidth,
      windows.length,
      minWidth,
      maxWidth,
      SCROLL_BUTTONS_WIDTH,
      4,
    );
  }, [availableWidth, maxWidth, minWidth, prefs.taskbarAdaptiveWidth, prefs.taskbarShowTitle, windows.length]);

  const updateScrollState = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  }, []);

  useEffect(() => {
    if (!layout.hasOverflow) {
      setCanScrollLeft(false);
      setCanScrollRight(false);
      return;
    }
    const frame = requestAnimationFrame(updateScrollState);
    return () => cancelAnimationFrame(frame);
  }, [layout.hasOverflow, layout.tabWidth, windows.length, updateScrollState]);

  // Keep active taskbar tab visible when overflowing
  useEffect(() => {
    if (!layout.hasOverflow || !focusedWindowId) return;
    const index = windows.findIndex((w) => w.id === focusedWindowId);
    const el = scrollRef.current;
    if (index === -1 || !el) return;
    const step = layout.tabWidth + 4;
    const left = index * step;
    const right = left + layout.tabWidth;
    if (left < el.scrollLeft) {
      el.scrollTo({ left, behavior: reducedMotion ? "auto" : "smooth" });
    } else if (right > el.scrollLeft + el.clientWidth) {
      el.scrollTo({
        left: right - el.clientWidth,
        behavior: reducedMotion ? "auto" : "smooth",
      });
    }
  }, [focusedWindowId, layout.hasOverflow, layout.tabWidth, reducedMotion, windows]);

  const scrollByDir = useCallback(
    (dir: -1 | 1) => {
      const el = scrollRef.current;
      if (!el) return;
      el.scrollBy({
        left: dir * Math.max(el.clientWidth * 0.7, layout.tabWidth * 2),
        behavior: reducedMotion ? "auto" : "smooth",
      });
    },
    [layout.tabWidth, reducedMotion],
  );

  const handleWheel = useCallback(
    (event: ReactWheelEvent<HTMLDivElement>) => {
      if (!layout.hasOverflow || (event.deltaX === 0 && event.deltaY === 0)) return;
      event.preventDefault();
      scrollRef.current?.scrollBy({
        left: event.deltaX || event.deltaY,
        behavior: "auto",
      });
    },
    [layout.hasOverflow],
  );

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event;
      if (!over || active.id === over.id) return;
      onReorderWindows(String(active.id), String(over.id));
    },
    [onReorderWindows],
  );

  const menuWindow = menuWindowId
    ? windows.find((w) => w.id === menuWindowId) ?? null
    : null;

  const menuItems = useMemo<ContextMenuItemConfig[]>(() => {
    // Blank taskbar right-click menu: global window layout actions
    if (!menuWindow) {
      const globalItems: ContextMenuItemConfig[] = [];
      if (onTileWindows) {
        globalItems.push({
          key: "tile-windows",
          label: t("terminal.desktop.tile_windows", "平铺窗口"),
          icon: <LayoutGrid size={13} />,
          disabled: windows.length < 2,
          onSelect: onTileWindows,
        });
      }
      if (onCascadeWindows) {
        globalItems.push({
          key: "cascade-windows",
          label: t("terminal.desktop.cascade_windows", "层叠窗口"),
          icon: <Layers size={13} />,
          disabled: windows.length < 2,
          onSelect: onCascadeWindows,
        });
      }
      globalItems.push({
        key: "show-desktop",
        label: t("terminal.desktop.show_desktop", "显示桌面"),
        icon: <Minus size={13} />,
        separatorBefore: globalItems.length > 0,
        onSelect: onShowDesktop,
      });
      return globalItems;
    }

    const sameAppCount = windows.filter((w) => w.appId === menuWindow.appId).length;
    const appMeta = getDesktopAppMeta(menuWindow.appId);
    const items: ContextMenuItemConfig[] = [
      {
        key: "focus",
        label: menuWindow.minimized
          ? t("terminal.desktop.restore", "还原")
          : t("terminal.desktop.activate", "显示窗口"),
        onSelect: () => onFocusOrRestore(menuWindow.id),
      },
      {
        key: "minimize",
        label: t("terminal.desktop.minimize", "最小化"),
        icon: <Minus size={13} />,
        disabled: menuWindow.minimized,
        onSelect: () => onMinimize(menuWindow.id),
      },
      {
        key: "maximize",
        label: menuWindow.maximized
          ? t("terminal.desktop.restore", "还原大小")
          : t("terminal.desktop.maximize", "最大化"),
        icon: menuWindow.maximized ? <Minimize2 size={13} /> : <Maximize2 size={13} />,
        onSelect: () => onToggleMaximize(menuWindow.id),
      },
      {
        key: "pin",
        label: menuWindow.pinned
          ? t("terminal.desktop.unpin", "取消置顶")
          : t("terminal.desktop.pin", "置顶窗口"),
        icon: menuWindow.pinned ? <PinOff size={13} /> : <Pin size={13} />,
        onSelect: () => onTogglePin(menuWindow.id),
      },
    ];
    if (onTileWindows || onCascadeWindows) {
      if (onTileWindows) {
        items.push({
          key: "tile-windows",
          label: t("terminal.desktop.tile_windows", "平铺窗口"),
          icon: <LayoutGrid size={13} />,
          disabled: windows.length < 2,
          separatorBefore: true,
          onSelect: onTileWindows,
        });
      }
      if (onCascadeWindows) {
        items.push({
          key: "cascade-windows",
          label: t("terminal.desktop.cascade_windows", "层叠窗口"),
          icon: <Layers size={13} />,
          disabled: windows.length < 2,
          separatorBefore: !onTileWindows,
          onSelect: onCascadeWindows,
        });
      }
    }
    if (menuWindow.appId !== "settings" && onDuplicateWindow) {
      items.push({
        key: "duplicate",
        label: t("terminal.desktop.new_instance", "新建同类窗口"),
        icon: <Copy size={13} />,
        separatorBefore: true,
        onSelect: () => onDuplicateWindow(menuWindow.id),
      });
    }
    if (
      menuWindow.appId !== "settings" &&
      onSendToDesktop &&
      (menuWindow.serverUuid || (menuWindow.monitorServers?.length ?? 0) > 0)
    ) {
      items.push({
        key: "send-desktop-shortcut",
        label: t("terminal.desktop.shortcuts_action.send_to_desktop", "Send to desktop shortcut"),
        icon: <ArrowUpRight size={13} />,
        separatorBefore: !onDuplicateWindow,
        onSelect: () => onSendToDesktop(menuWindow.id),
      });
    }
    items.push({
      key: "close",
      label: t("common.close", "关闭"),
      icon: <X size={13} />,
      destructive: true,
      separatorBefore: true,
      onSelect: () => onCloseWindow(menuWindow.id),
    });
    if (sameAppCount > 1 && onCloseSameApp) {
      items.push({
        key: "close-same-app",
        label: t("terminal.desktop.close_same_app", "关闭所有 {{name}} 窗口 ({{count}})", {
          name: t(appMeta.labelKey, appMeta.fallbackLabel),
          count: sameAppCount,
        }),
        icon: <Trash2 size={13} />,
        destructive: true,
        onSelect: () => onCloseSameApp(menuWindow.appId),
      });
    }
    return items;
  }, [
    menuWindow,
    onCascadeWindows,
    onCloseSameApp,
    onCloseWindow,
    onDuplicateWindow,
    onSendToDesktop,
    onFocusOrRestore,
    onMinimize,
    onShowDesktop,
    onTileWindows,
    onToggleMaximize,
    onTogglePin,
    t,
    windows,
  ]);

  const opacity = Math.min(1, Math.max(0, prefs.taskbarOpacity / 100));
  const animateTabWidth = widthMeasured && !reducedMotion;

  return (
    <>
      <footer
        data-desktop-taskbar="true"
        role="navigation"
        aria-label={t("terminal.desktop.taskbar", "任务栏")}
        onContextMenu={(event) => {
          event.preventDefault();
          setMenuWindowId(null);
          setMenuPosition({ x: event.clientX, y: event.clientY });
          setMenuOpen(true);
        }}
        style={{
          height: TASKBAR_HEIGHT,
          backgroundColor: `rgba(18, 19, 23, ${opacity.toFixed(2)})`,
          backdropFilter: prefs.taskbarBlur > 0 ? `blur(${prefs.taskbarBlur}px)` : undefined,
          ["--km-taskbar-drag-bg" as string]: `rgba(18, 19, 23, ${Math.max(0.92, opacity).toFixed(2)})`,
        }}
        className="fixed inset-x-0 bottom-0 z-[9000] flex items-center gap-1.5 border-t border-white/[0.10] px-2 shadow-[0_-8px_28px_rgba(0,0,0,0.45)] select-none"
      >
        {/* Left: Start Menu (Komari logo bottom-left) */}
        <motion.button
          type="button"
          data-taskbar-start="true"
          whileTap={CONTROL_MOTION.tap}
          transition={CONTROL_MOTION.transition}
          onClick={onToggleStartMenu}
          aria-expanded={startMenuOpen}
          aria-label={t("terminal.desktop.start_menu", "开始菜单")}
          title={t("terminal.desktop.start_menu", "开始菜单")}
          className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-[7px] border px-2 text-xs font-medium transition-all duration-150 ${
            startMenuOpen
              ? "border-[#55a7e0]/60 bg-[#55a7e0]/22 text-white shadow-[0_0_12px_rgba(85,167,224,0.28)]"
              : "border-white/[0.08] bg-white/[0.06] text-neutral-100 hover:border-[#55a7e0]/40 hover:bg-white/[0.12]"
          }`}
        >
          <img
            src={komariBadge}
            alt="Komari"
            draggable={false}
            className="h-4 w-4 shrink-0 rounded-[3px] object-contain"
          />
          <span className="hidden text-[11px] font-semibold tracking-wide sm:inline">
            Komari
          </span>
        </motion.button>

        {/* Hairline Separator */}
        <div className="h-5 w-px shrink-0 bg-white/[0.10]" aria-hidden="true" />

        {/* Center Window Tab Strip (reusing TerminalTabBar horizontal algorithm) */}
        <div ref={trackRef} className="flex h-full min-w-0 flex-1 items-center gap-1 overflow-hidden">
          <AnimatePresence initial={false}>
            {layout.hasOverflow && (
              <motion.button
                key="taskbar-scroll-left"
                type="button"
                initial={CONTENT_MOTION.item.initial}
                animate={CONTENT_MOTION.item.animate}
                exit={CONTENT_MOTION.item.exit}
                transition={MOTION_SPRING.snappy}
                whileTap={CONTROL_MOTION.tap}
                onClick={() => scrollByDir(-1)}
                disabled={!canScrollLeft}
                aria-label={t("terminal.tabs.scroll_left", "向左滚动")}
                className="inline-flex h-7 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-white/[0.04] text-neutral-300 transition-colors hover:bg-white/[0.12] hover:text-white disabled:cursor-default disabled:opacity-25"
              >
                <ChevronLeft size={14} />
              </motion.button>
            )}
          </AnimatePresence>

          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            modifiers={[restrictToHorizontalAxis]}
            onDragEnd={handleDragEnd}
          >
            <SortableContext
              items={windows.map((w) => w.id)}
              strategy={horizontalListSortingStrategy}
            >
              <div
                ref={scrollRef}
                onScroll={updateScrollState}
                onWheel={handleWheel}
                className="flex h-full min-w-0 flex-1 items-center gap-1 overflow-x-auto overflow-y-hidden ![scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                <AnimatePresence initial={false}>
                  {windows.map((win) => (
                    <SortableTaskbarItem
                      key={win.id}
                      win={win}
                      isFocused={win.id === focusedWindowId}
                      showTitle={prefs.taskbarShowTitle}
                      tabWidth={layout.tabWidth}
                      animateWidth={animateTabWidth}
                      reducedMotion={reducedMotion}
                      onItemRef={onItemRef}
                      onToggle={onToggleWindow}
                      onContextMenu={(event, targetWin) => {
                        event.preventDefault();
                        event.stopPropagation();
                        setMenuWindowId(targetWin.id);
                        setMenuPosition({ x: event.clientX, y: event.clientY });
                        setMenuOpen(true);
                      }}
                    />
                  ))}
                </AnimatePresence>
              </div>
            </SortableContext>
          </DndContext>

          <AnimatePresence initial={false}>
            {layout.hasOverflow && (
              <motion.button
                key="taskbar-scroll-right"
                type="button"
                initial={CONTENT_MOTION.item.initial}
                animate={CONTENT_MOTION.item.animate}
                exit={CONTENT_MOTION.item.exit}
                transition={MOTION_SPRING.snappy}
                whileTap={CONTROL_MOTION.tap}
                onClick={() => scrollByDir(1)}
                disabled={!canScrollRight}
                aria-label={t("terminal.tabs.scroll_right", "向右滚动")}
                className="inline-flex h-7 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-white/[0.04] text-neutral-300 transition-colors hover:bg-white/[0.12] hover:text-white disabled:cursor-default disabled:opacity-25"
              >
                <ChevronRight size={14} />
              </motion.button>
            )}
          </AnimatePresence>
        </div>

        {/* Hairline Separator */}
        <div className="h-5 w-px shrink-0 bg-white/[0.10]" aria-hidden="true" />

        {/* Right Controls: Clock & Show Desktop (far-right edge) */}
        <div className="flex shrink-0 items-center gap-1">
          {prefs.taskbarShowClock && <TaskbarClock />}

          {prefs.taskbarShowDesktopButton && (
            <motion.button
              type="button"
              data-taskbar-show-desktop="true"
              whileTap={CONTROL_MOTION.tap}
              transition={CONTROL_MOTION.transition}
              onClick={onShowDesktop}
              title={t("terminal.desktop.show_desktop", "显示桌面")}
              aria-label={t("terminal.desktop.show_desktop", "显示桌面")}
              className="group relative flex h-8 w-3 shrink-0 cursor-pointer items-center justify-center rounded-[4px] border-0 bg-transparent transition-colors hover:bg-white/[0.12]"
            >
              <span className="h-4 w-[1.5px] rounded-full bg-white/30 transition-colors group-hover:bg-[#55a7e0]" />
            </motion.button>
          )}
        </div>
      </footer>

      <FileContextMenu
        open={menuOpen}
        position={menuPosition}
        items={menuItems}
        onOpenChange={(open) => {
          setMenuOpen(open);
          if (!open) setMenuWindowId(null);
        }}
      />
    </>
  );
};

export default DesktopTaskbar;
