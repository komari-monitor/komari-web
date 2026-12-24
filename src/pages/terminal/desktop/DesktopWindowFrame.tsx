import { memo, useCallback, useEffect, useLayoutEffect, useRef } from "react";
import type { PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { motion } from "motion/react";
import { Maximize2, Minimize2, Minus, Pin, PinOff, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { CONTROL_MOTION, MOTION_DURATION, MOTION_EASE, MOTION_SPRING } from "@/lib/motion";
import { getOSImage } from "@/utils/osImageHelper";
import {
  APP_MIN_SIZES,
  clampWindowRect,
  computeSnapRegion,
  getSnapRect,
  resizeRectByHandle,
  TASKBAR_HEIGHT,
  type ResizeHandle,
  type SnapRegion,
  type WindowRect,
} from "./desktopGeometry";
import type { DesktopWindow } from "./desktopTypes";
import DesktopAppIcon from "./DesktopAppIcon";
import { beginDesktopInteraction, endDesktopInteraction } from "./desktopInteraction";

export interface DesktopWindowFrameProps {
  win: DesktopWindow;
  stackOrder: number;
  isFocused: boolean;
  isNarrow: boolean;
  hasBackground: boolean;
  windowOpacity: number;
  enableSnap: boolean;
  reducedMotion: boolean;
  viewportWidth: number;
  viewportHeight: number;
  getTaskbarItemRect?: (windowId: string) => DOMRect | null;
  onFocus: (id: string) => void;
  onRectCommit: (id: string, rect: WindowRect, snapped?: boolean) => void;
  onSnapPreviewChange: (region: SnapRegion) => void;
  onToggleMaximize: (id: string) => void;
  onRestoreFromDrag: (id: string, nextRect: WindowRect) => void;
  onMinimize: (id: string) => void;
  onTogglePin: (id: string) => void;
  onClose: (id: string) => void;
  useTitlebarSlot?: boolean;
  titlebarSlotRef?: (el: HTMLDivElement | null) => void;
  contentOverlay?: ReactNode;
  onContentDragOverCapture?: (event: DragEvent) => void;
  onContentDragLeave?: (event: DragEvent) => void;
  onContentDropCapture?: (event: DragEvent) => void;
  children: ReactNode;
}

const RESIZE_HANDLES: Array<{ handle: ResizeHandle; className: string }> = [
  { handle: "n", className: "inset-x-2 -top-1 h-2 cursor-ns-resize" },
  { handle: "s", className: "inset-x-2 -bottom-1 h-2 cursor-ns-resize" },
  { handle: "e", className: "inset-y-2 -right-1 w-2 cursor-ew-resize" },
  { handle: "w", className: "inset-y-2 -left-1 w-2 cursor-ew-resize" },
  { handle: "nw", className: "-left-1 -top-1 h-3.5 w-3.5 cursor-nwse-resize" },
  { handle: "ne", className: "-right-1 -top-1 h-3.5 w-3.5 cursor-nesw-resize" },
  { handle: "sw", className: "-left-1 -bottom-1 h-3.5 w-3.5 cursor-nesw-resize" },
  { handle: "se", className: "-right-1 -bottom-1 h-3.5 w-3.5 cursor-nwse-resize" },
];

const HEADER_NO_DRAG_SELECTOR =
  'button, input, a, [role="tab"], [role="menuitem"], [data-tab-id], [data-no-window-drag]';

const DesktopWindowFrame = ({
  win,
  stackOrder,
  isFocused,
  isNarrow,
  hasBackground,
  windowOpacity,
  enableSnap,
  reducedMotion,
  viewportWidth,
  viewportHeight,
  getTaskbarItemRect,
  onFocus,
  onRectCommit,
  onSnapPreviewChange,
  onToggleMaximize,
  onRestoreFromDrag,
  onMinimize,
  onTogglePin,
  onClose,
  useTitlebarSlot = false,
  titlebarSlotRef,
  contentOverlay,
  onContentDragOverCapture,
  onContentDragLeave,
  onContentDropCapture,
  children,
}: DesktopWindowFrameProps) => {
  const { t } = useTranslation();
  const shellRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const headerHandlersRef = useRef<{
    onPointerDown: (event: PointerEvent) => void;
    onPointerMove: (event: PointerEvent) => void;
    onPointerUp: (event: PointerEvent) => void;
    onLostPointerCapture: (event: PointerEvent) => void;
    onDoubleClick: (event: MouseEvent) => void;
  } | null>(null);
  const dragCallbacksRef = useRef({
    onDragOver: onContentDragOverCapture,
    onDragLeave: onContentDragLeave,
    onDrop: onContentDropCapture,
  });
  dragCallbacksRef.current = {
    onDragOver: onContentDragOverCapture,
    onDragLeave: onContentDragLeave,
    onDrop: onContentDropCapture,
  };

  // Attach NATIVE DOM drag listeners (capture phase) so drops onto portaled children
  // like xterm.js inside PersistentSessionPortal work reliably in real browsers!
  useEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    const handleEnter = (event: DragEvent) => dragCallbacksRef.current.onDragOver?.(event);
    const handleOver = (event: DragEvent) => dragCallbacksRef.current.onDragOver?.(event);
    const handleLeave = (event: DragEvent) => dragCallbacksRef.current.onDragLeave?.(event);
    const handleDrop = (event: DragEvent) => dragCallbacksRef.current.onDrop?.(event);
    el.addEventListener("dragenter", handleEnter, true);
    el.addEventListener("dragover", handleOver, true);
    el.addEventListener("dragleave", handleLeave, false);
    el.addEventListener("drop", handleDrop, true);
    return () => {
      el.removeEventListener("dragenter", handleEnter, true);
      el.removeEventListener("dragover", handleOver, true);
      el.removeEventListener("dragleave", handleLeave, false);
      el.removeEventListener("drop", handleDrop, true);
    };
  }, []);
  const wasMinimizedRef = useRef(win.minimized);
  const dragRef = useRef<{
    mode: "move" | "resize";
    handle?: ResizeHandle;
    pointerId: number;
    startX: number;
    startY: number;
    anchorX: number;
    anchorY: number;
    startRect: WindowRect;
    latestRect: WindowRect;
    rafId: number | null;
    startedFromMaximized: boolean;
    moved: boolean;
    snapRegion: SnapRegion;
  } | null>(null);
  const pendingClearTransformRef = useRef(false);
  const activeInteractionElRef = useRef<HTMLElement | null>(null);
  const endInteractionRef = useRef<() => void>(() => {});

  const stopDesktopInteraction = useCallback(() => {
    const desktopEl = activeInteractionElRef.current;
    if (!desktopEl) return;
    activeInteractionElRef.current = null;
    endDesktopInteraction(desktopEl);
    window.removeEventListener("blur", endInteractionRef.current);
    document.removeEventListener("visibilitychange", endInteractionRef.current);
  }, []);

  useEffect(() => {
    endInteractionRef.current = () => {
      if (document.hidden || !document.hasFocus()) {
        stopDesktopInteraction();
      }
    };
  }, [stopDesktopInteraction]);

  const startDesktopInteraction = useCallback(() => {
    if (activeInteractionElRef.current) return;
    const desktopEl = shellRef.current?.closest<HTMLElement>('[data-komari-desktop="true"]') ?? null;
    if (!desktopEl) return;
    if (beginDesktopInteraction(desktopEl)) {
      activeInteractionElRef.current = desktopEl;
      window.addEventListener("blur", endInteractionRef.current);
      document.addEventListener("visibilitychange", endInteractionRef.current);
    }
  }, []);

  const effectiveMaximized = isNarrow || win.maximized;
  const targetRect: WindowRect = effectiveMaximized
    ? {
        x: 0,
        y: 0,
        width: viewportWidth,
        height: Math.max(200, viewportHeight - TASKBAR_HEIGHT),
      }
    : clampWindowRect(
        win.rect,
        viewportWidth,
        viewportHeight,
        TASKBAR_HEIGHT,
        APP_MIN_SIZES[win.appId].width,
        APP_MIN_SIZES[win.appId].height,
      );

  // Sync inert so minimized/hidden windows never trap keyboard focus or screen readers
  useEffect(() => {
    if (shellRef.current) {
      shellRef.current.inert = win.minimized;
    }
  }, [win.minimized]);

  // Compute minimize/restore transform offset toward the corresponding taskbar button
  const getMinimizeTargetDelta = useCallback(() => {
    const itemRect = getTaskbarItemRect?.(win.id);
    if (!itemRect) {
      return {
        x: viewportWidth * 0.5 - (targetRect.x + targetRect.width * 0.5),
        y: viewportHeight - TASKBAR_HEIGHT * 0.5 - (targetRect.y + targetRect.height * 0.5),
      };
    }
    return {
      x: itemRect.left + itemRect.width * 0.5 - (targetRect.x + targetRect.width * 0.5),
      y: itemRect.top + itemRect.height * 0.5 - (targetRect.y + targetRect.height * 0.5),
    };
  }, [getTaskbarItemRect, targetRect.height, targetRect.width, targetRect.x, targetRect.y, viewportHeight, viewportWidth, win.id]);

  // Apply direct DOM geometry during pointer resize via rAF (mutates only changed axes)
  const applyLiveResizeRect = useCallback((rect: WindowRect) => {
    const el = shellRef.current;
    if (!el) return;
    const nextLeft = `${rect.x}px`;
    const nextTop = `${rect.y}px`;
    const nextWidth = `${rect.width}px`;
    const nextHeight = `${rect.height}px`;
    if (el.style.left !== nextLeft) el.style.left = nextLeft;
    if (el.style.top !== nextTop) el.style.top = nextTop;
    if (el.style.width !== nextWidth) el.style.width = nextWidth;
    if (el.style.height !== nextHeight) el.style.height = nextHeight;
  }, []);

  // Apply compositor-only translate3d during pure move drag (zero layout/reflow)
  const applyLiveDragTransform = useCallback((dx: number, dy: number) => {
    const el = shellRef.current;
    if (!el) return;
    el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
  }, []);

  const clearDragTransform = useCallback(() => {
    const el = shellRef.current;
    if (!el) return;
    el.style.transform = "";
    el.style.willChange = "";
    pendingClearTransformRef.current = false;
  }, []);

  // Re-sync DOM geometry cleanly whenever non-dragging state updates (clears transform in same paint)
  const { x: targetX, y: targetY, width: targetWidth, height: targetHeight } = targetRect;
  useLayoutEffect(() => {
    if (!dragRef.current) {
      applyLiveResizeRect({ x: targetX, y: targetY, width: targetWidth, height: targetHeight });
      if (pendingClearTransformRef.current || shellRef.current?.style.transform) {
        clearDragTransform();
      }
    }
  }, [
    applyLiveResizeRect,
    clearDragTransform,
    targetX,
    targetY,
    targetWidth,
    targetHeight,
  ]);

  useEffect(() => {
    wasMinimizedRef.current = win.minimized;
  }, [win.minimized]);

  // Ensure window cleans up any lingering rAF and interaction flag on unmount
  useEffect(() => {
    return () => {
      if (dragRef.current?.rafId != null) {
        cancelAnimationFrame(dragRef.current.rafId);
      }
      stopDesktopInteraction();
    };
  }, [stopDesktopInteraction]);

  const finishPointerOp = useCallback(
    (clientX: number, clientY: number, allowSnap = true) => {
      const state = dragRef.current;
      if (!state) return;
      if (state.rafId != null) {
        cancelAnimationFrame(state.rafId);
        state.rafId = null;
      }
      dragRef.current = null;
      document.body.style.userSelect = "";
      stopDesktopInteraction();
      onSnapPreviewChange(null);

      // Ignore plain clicks / double-clicks on titlebar without actual drag movement
      if (!state.moved) {
        clearDragTransform();
        return;
      }

      if (allowSnap && state.mode === "move" && enableSnap && !isNarrow) {
        const region = computeSnapRegion(
          clientX,
          clientY,
          viewportWidth,
          viewportHeight,
          TASKBAR_HEIGHT,
          true,
        );
        if (region === "maximize") {
          pendingClearTransformRef.current = true;
          onToggleMaximize(win.id);
          return;
        }
        if (region === "left" || region === "right") {
          const snapRect = getSnapRect(region, viewportWidth, viewportHeight, TASKBAR_HEIGHT);
          clearDragTransform();
          applyLiveResizeRect(snapRect);
          onRectCommit(win.id, snapRect, true);
          return;
        }
      }

      if (state.startedFromMaximized) {
        pendingClearTransformRef.current = true;
        onRestoreFromDrag(win.id, state.latestRect);
      } else if (
        state.mode === "move" &&
        (state.latestRect.x !== targetRect.x || state.latestRect.y !== targetRect.y)
      ) {
        // Keep GPU translate3d until React commits final left/top in useLayoutEffect (zero flicker)
        pendingClearTransformRef.current = true;
        onRectCommit(win.id, state.latestRect, false);
      } else {
        clearDragTransform();
        onRectCommit(win.id, state.latestRect, false);
      }
    },
    [
      applyLiveResizeRect,
      clearDragTransform,
      enableSnap,
      isNarrow,
      onRectCommit,
      onRestoreFromDrag,
      onSnapPreviewChange,
      onToggleMaximize,
      stopDesktopInteraction,
      targetRect.x,
      targetRect.y,
      viewportHeight,
      viewportWidth,
      win.id,
    ],
  );

  const handleHeaderPointerDown = (event: PointerEvent) => {
    if (
      event.button !== 0 ||
      (event.target instanceof Element &&
        event.target.closest(HEADER_NO_DRAG_SELECTOR))
    ) {
      return;
    }
    const headerEl = headerRef.current;
    if (!headerEl) return;
    onFocus(win.id);
    if (isNarrow) return;

    event.preventDefault();
    headerEl.setPointerCapture(event.pointerId);
    document.body.style.userSelect = "none";

    const shouldRestoreOnDrag =
      effectiveMaximized || (Boolean(win.snapped) && Boolean(win.restoreRect));
    const startRect = shouldRestoreOnDrag
      ? (() => {
          const restoreW =
            win.restoreRect?.width ?? Math.min(920, viewportWidth - 80);
          const restoreH =
            win.restoreRect?.height ??
            Math.min(580, viewportHeight - TASKBAR_HEIGHT - 60);
          const ratio = Math.max(
            0.1,
            Math.min(0.9, (event.clientX - targetRect.x) / Math.max(1, targetRect.width)),
          );
          return {
            x: Math.max(
              0,
              Math.min(viewportWidth - restoreW, event.clientX - restoreW * ratio),
            ),
            y: Math.max(0, event.clientY - 16),
            width: restoreW,
            height: restoreH,
          };
        })()
      : { ...targetRect };

    dragRef.current = {
      mode: "move",
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      anchorX: startRect.x,
      anchorY: startRect.y,
      startRect,
      latestRect: { ...startRect },
      rafId: null,
      startedFromMaximized: shouldRestoreOnDrag,
      moved: false,
      snapRegion: null,
    };
  };

  const handleHeaderPointerMove = (event: PointerEvent) => {
    const state = dragRef.current;
    if (!state || state.mode !== "move" || state.pointerId !== event.pointerId) return;

    const dx = event.clientX - state.startX;
    const dy = event.clientY - state.startY;
    if (!state.moved && Math.hypot(dx, dy) < 4) {
      return;
    }
    if (!state.moved) {
      state.moved = true;
      startDesktopInteraction();
      if (shellRef.current) {
        shellRef.current.style.willChange = "transform";
        // Restoring from maximized applies startRect geometry once; all subsequent frames stay compositor-only
        if (state.startedFromMaximized) {
          applyLiveResizeRect(state.startRect);
        }
      }
    }
    const nextRect = clampWindowRect(
      {
        x: state.startRect.x + dx,
        y: state.startRect.y + dy,
        width: state.startRect.width,
        height: state.startRect.height,
      },
      viewportWidth,
      viewportHeight,
      TASKBAR_HEIGHT,
      APP_MIN_SIZES[win.appId].width,
      APP_MIN_SIZES[win.appId].height,
    );
    state.latestRect = nextRect;

    const region = computeSnapRegion(
      event.clientX,
      event.clientY,
      viewportWidth,
      viewportHeight,
      TASKBAR_HEIGHT,
      enableSnap && !isNarrow,
    );
    if (region !== state.snapRegion) {
      state.snapRegion = region;
      onSnapPreviewChange(region);
    }

    if (state.rafId == null) {
      state.rafId = requestAnimationFrame(() => {
        const cur = dragRef.current;
        if (cur) {
          cur.rafId = null;
          applyLiveDragTransform(cur.latestRect.x - cur.anchorX, cur.latestRect.y - cur.anchorY);
        }
      });
    }
  };

  const handleHeaderPointerUp = (event: PointerEvent) => {
    const state = dragRef.current;
    if (!state || state.mode !== "move" || state.pointerId !== event.pointerId) return;
    const headerEl = headerRef.current;
    if (headerEl?.hasPointerCapture(event.pointerId)) {
      headerEl.releasePointerCapture(event.pointerId);
    }
    finishPointerOp(event.clientX, event.clientY, event.type === "pointerup");
  };

  const handleHeaderLostPointerCapture = (event: PointerEvent) => {
    const state = dragRef.current;
    if (!state || state.mode !== "move" || state.pointerId !== event.pointerId) return;
    finishPointerOp(event.clientX, event.clientY, false);
  };

  const handleHeaderDoubleClick = (event: MouseEvent) => {
    if (
      event.target instanceof Element &&
      event.target.closest(HEADER_NO_DRAG_SELECTOR)
    ) {
      return;
    }
    if (!isNarrow) onToggleMaximize(win.id);
  };

  headerHandlersRef.current = {
    onPointerDown: handleHeaderPointerDown,
    onPointerMove: handleHeaderPointerMove,
    onPointerUp: handleHeaderPointerUp,
    onLostPointerCapture: handleHeaderLostPointerCapture,
    onDoubleClick: handleHeaderDoubleClick,
  };

  // Attach NATIVE DOM pointer/dblclick listeners on the titlebar so dragging and
  // double-click maximize work over portaled children (e.g. TerminalTabBar in WT slot).
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const onDown = (event: PointerEvent) => headerHandlersRef.current?.onPointerDown(event);
    const onMove = (event: PointerEvent) => headerHandlersRef.current?.onPointerMove(event);
    const onUp = (event: PointerEvent) => headerHandlersRef.current?.onPointerUp(event);
    const onLost = (event: PointerEvent) => headerHandlersRef.current?.onLostPointerCapture(event);
    const onDbl = (event: MouseEvent) => headerHandlersRef.current?.onDoubleClick(event);
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("lostpointercapture", onLost);
    el.addEventListener("dblclick", onDbl);
    return () => {
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("lostpointercapture", onLost);
      el.removeEventListener("dblclick", onDbl);
    };
  }, []);

  const handleResizePointerDown = (
    handle: ResizeHandle,
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    if (event.button !== 0 || effectiveMaximized) return;
    event.preventDefault();
    event.stopPropagation();
    onFocus(win.id);
    event.currentTarget.setPointerCapture(event.pointerId);
    document.body.style.userSelect = "none";
    dragRef.current = {
      mode: "resize",
      handle,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      anchorX: targetRect.x,
      anchorY: targetRect.y,
      startRect: { ...targetRect },
      latestRect: { ...targetRect },
      rafId: null,
      startedFromMaximized: false,
      moved: false,
      snapRegion: null,
    };
  };

  const handleResizePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = dragRef.current;
    if (!state || state.mode !== "resize" || !state.handle || state.pointerId !== event.pointerId) {
      return;
    }
    const dx = event.clientX - state.startX;
    const dy = event.clientY - state.startY;
    if (!state.moved && Math.hypot(dx, dy) < 2) {
      return;
    }
    if (!state.moved) {
      state.moved = true;
      startDesktopInteraction();
    }
    const minSize = APP_MIN_SIZES[win.appId];
    const nextRect = resizeRectByHandle(
      state.startRect,
      state.handle,
      dx,
      dy,
      viewportWidth,
      viewportHeight,
      TASKBAR_HEIGHT,
      minSize.width,
      minSize.height,
    );
    state.latestRect = nextRect;
    if (state.rafId == null) {
      state.rafId = requestAnimationFrame(() => {
        if (dragRef.current) {
          dragRef.current.rafId = null;
          applyLiveResizeRect(dragRef.current.latestRect);
        }
      });
    }
  };

  const handleResizePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = dragRef.current;
    if (!state || state.mode !== "resize" || state.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    finishPointerOp(event.clientX, event.clientY, false);
  };

  const handleResizeLostPointerCapture = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = dragRef.current;
    if (!state || state.mode !== "resize" || state.pointerId !== event.pointerId) return;
    finishPointerOp(event.clientX, event.clientY, false);
  };

  const minDelta = win.minimized ? getMinimizeTargetDelta() : { x: 0, y: 0 };

  const opacityFraction = Math.min(1, Math.max(0, windowOpacity / 100));
  const bgAlpha = hasBackground ? opacityFraction * 0.88 : opacityFraction;
  const titleBgAlpha = hasBackground ? Math.min(0.95, opacityFraction * 0.92) : Math.min(0.98, opacityFraction);

  const zIndex = 100 + stackOrder * 2 + (win.pinned ? 500 : 0);

  return (
    <div
      ref={shellRef}
      data-desktop-window={win.id}
      data-window-app={win.appId}
      data-window-focused={isFocused ? "true" : "false"}
      data-window-minimized={win.minimized ? "true" : "false"}
      data-window-maximized={effectiveMaximized ? "true" : "false"}
      data-window-pinned={win.pinned ? "true" : "false"}
      role="region"
      aria-label={`${win.serverName ? `${win.serverName} - ` : ""}${win.title}`}
      onPointerDownCapture={() => {
        if (!isFocused && !win.minimized) {
          onFocus(win.id);
        }
      }}
      style={{
        left: targetRect.x,
        top: targetRect.y,
        width: targetRect.width,
        height: targetRect.height,
        zIndex,
        visibility: win.minimized ? "hidden" : "visible",
        transitionProperty: "visibility",
        transitionDuration: "0ms",
        transitionDelay: win.minimized ? "190ms" : "0ms",
        contain: "layout style",
      }}
      className={`fixed ${win.minimized ? "pointer-events-none" : "pointer-events-auto"}`}
    >
      <motion.div
        ref={frameRef}
        data-window-surface="true"
        initial={
          reducedMotion
            ? { opacity: 0 }
            : { opacity: 0, scale: 0.96, y: 10 }
        }
        animate={
          win.minimized
            ? reducedMotion
              ? { opacity: 0, scale: 1, x: 0, y: 0 }
              : { opacity: 0, scale: 0.18, x: minDelta.x, y: minDelta.y }
            : { opacity: 1, scale: 1, x: 0, y: 0 }
        }
        exit={
          reducedMotion
            ? { opacity: 0 }
            : { opacity: 0, scale: 0.95, y: 8 }
        }
        transition={
          reducedMotion
            ? { duration: 0.08 }
            : {
                scale: win.minimized ? { duration: MOTION_DURATION.base, ease: MOTION_EASE.in } : MOTION_SPRING.soft,
                x: win.minimized ? { duration: MOTION_DURATION.base, ease: MOTION_EASE.in } : MOTION_SPRING.soft,
                y: win.minimized ? { duration: MOTION_DURATION.base, ease: MOTION_EASE.in } : MOTION_SPRING.soft,
                opacity: {
                  duration: win.minimized ? MOTION_DURATION.fast : MOTION_DURATION.base,
                  ease: MOTION_EASE.out,
                },
              }
        }
        style={{
          backgroundColor: hasBackground
            ? `rgba(18, 19, 22, ${bgAlpha.toFixed(2)})`
            : `rgba(22, 23, 26, ${bgAlpha.toFixed(2)})`,
          ["--km-window-drag-bg" as string]: `rgba(18, 19, 22, ${Math.max(0.92, opacityFraction).toFixed(2)})`,
          transitionProperty: "box-shadow, border-color",
          transitionDuration: "180ms, 180ms",
        }}
        className={`relative flex h-full w-full flex-col overflow-hidden border ${
          effectiveMaximized ? "rounded-none" : "rounded-[10px]"
        } ${
          hasBackground ? "backdrop-blur-[16px]" : ""
        } ${
          isFocused
            ? win.pinned
              ? "border-[#55a7e0]/65 shadow-[0_24px_64px_rgba(0,0,0,0.68),0_0_0_1px_rgba(85,167,224,0.22)]"
              : "border-[#55a7e0]/50 shadow-[0_22px_58px_rgba(0,0,0,0.64),0_0_0_1px_rgba(85,167,224,0.16)]"
            : win.pinned
              ? "border-white/[0.18] shadow-[0_14px_38px_rgba(0,0,0,0.5)]"
              : "border-white/[0.10] shadow-[0_12px_32px_rgba(0,0,0,0.44)]"
        }`}
      >
      {/* Window Titlebar */}
      <div
        ref={headerRef}
        data-window-titlebar={win.id}
        style={{
          backgroundColor: useTitlebarSlot
            ? hasBackground
              ? `rgba(18, 18, 22, ${Math.min(0.88, opacityFraction * 0.72).toFixed(2)})`
              : "#181818"
            : `rgba(28, 29, 34, ${titleBgAlpha.toFixed(2)})`,
        }}
        className={`flex shrink-0 touch-none select-none items-center gap-2 transition-colors duration-150 ${
          useTitlebarSlot ? "h-10 pl-1.5 pr-2" : "h-9 border-b px-2.5"
        } ${
          isFocused
            ? useTitlebarSlot
              ? "text-neutral-100"
              : "border-white/[0.11] text-neutral-100"
            : useTitlebarSlot
              ? "text-neutral-400"
              : "border-white/[0.06] text-neutral-400"
        } ${isNarrow ? "cursor-default" : "cursor-grab active:cursor-grabbing"}`}
      >
        {useTitlebarSlot ? (
          <div
            ref={titlebarSlotRef}
            data-window-titlebar-slot={win.id}
            className="flex h-full min-w-0 flex-1 items-end"
          />
        ) : (
          <>
            {/* App Icon + Optional Server OS */}
            <div className="flex shrink-0 items-center gap-1.5">
              <DesktopAppIcon appId={win.appId} size={16} />
              {win.serverOs && (
                <img
                  src={getOSImage(win.serverOs)}
                  alt=""
                  draggable={false}
                  className="h-3.5 w-3.5 shrink-0 object-contain"
                />
              )}
            </div>

            {/* Title / Server / Content */}
            <div className="flex min-w-0 flex-1 items-center gap-1.5 text-xs">
              {win.serverName && (
                <span className="max-w-[160px] shrink-0 truncate font-medium">
                  {win.serverName}
                </span>
              )}
              {win.serverName && win.title && win.title !== win.serverName && (
                <span className="shrink-0 text-neutral-500">·</span>
              )}
              <span
                className={`min-w-0 truncate ${
                  win.serverName && win.title !== win.serverName
                    ? "font-normal text-neutral-300"
                    : "font-medium"
                }`}
                title={win.subtitle || win.title}
              >
                {win.title}
              </span>
              {win.dirty && (
                <span
                  className="h-2 w-2 shrink-0 rounded-full bg-[#e5c07b]"
                  title={t("terminal.desktop.unsaved", "有未保存更改")}
                  aria-label={t("terminal.desktop.unsaved", "有未保存更改")}
                />
              )}
            </div>
          </>
        )}

        {/* Window Controls: Pin, Minimize, Maximize/Restore, Close */}
        <div className="flex shrink-0 items-center gap-0.5">
          <motion.button
            type="button"
            whileTap={CONTROL_MOTION.tap}
            transition={CONTROL_MOTION.transition}
            onClick={() => onTogglePin(win.id)}
            aria-label={
              win.pinned
                ? t("terminal.desktop.unpin", "取消置顶")
                : t("terminal.desktop.pin", "置顶窗口")
            }
            title={
              win.pinned
                ? t("terminal.desktop.unpin", "取消置顶")
                : t("terminal.desktop.pin", "置顶窗口")
            }
            className={`inline-flex h-6 w-7 cursor-pointer items-center justify-center rounded-[5px] border-0 transition-colors ${
              win.pinned
                ? "bg-[#55a7e0]/20 text-[#55a7e0] hover:bg-[#55a7e0]/30"
                : "bg-transparent text-neutral-400 hover:bg-white/[0.1] hover:text-white"
            }`}
          >
            {win.pinned ? <PinOff size={12} /> : <Pin size={12} />}
          </motion.button>

          <motion.button
            type="button"
            whileTap={CONTROL_MOTION.tap}
            transition={CONTROL_MOTION.transition}
            onClick={() => onMinimize(win.id)}
            aria-label={t("terminal.desktop.minimize", "最小化")}
            title={t("terminal.desktop.minimize", "最小化")}
            className="inline-flex h-6 w-7 cursor-pointer items-center justify-center rounded-[5px] border-0 bg-transparent text-neutral-400 transition-colors hover:bg-white/[0.1] hover:text-white"
          >
            <Minus size={13} />
          </motion.button>

          {!isNarrow && (
            <motion.button
              type="button"
              whileTap={CONTROL_MOTION.tap}
              transition={CONTROL_MOTION.transition}
              onClick={() => onToggleMaximize(win.id)}
              aria-label={
                win.maximized
                  ? t("terminal.desktop.restore", "还原")
                  : t("terminal.desktop.maximize", "最大化")
              }
              title={
                win.maximized
                  ? t("terminal.desktop.restore", "还原")
                  : t("terminal.desktop.maximize", "最大化")
              }
              className="inline-flex h-6 w-7 cursor-pointer items-center justify-center rounded-[5px] border-0 bg-transparent text-neutral-400 transition-colors hover:bg-white/[0.1] hover:text-white"
            >
              {win.maximized ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
            </motion.button>
          )}

          <motion.button
            type="button"
            whileTap={CONTROL_MOTION.tap}
            transition={CONTROL_MOTION.transition}
            onClick={() => onClose(win.id)}
            aria-label={t("common.close", "关闭")}
            title={t("common.close", "关闭")}
            className="inline-flex h-6 w-7 cursor-pointer items-center justify-center rounded-[5px] border-0 bg-transparent text-neutral-400 transition-colors hover:bg-[#c42b1c] hover:text-white"
          >
            <X size={13} />
          </motion.button>
        </div>
      </div>

      {/* Window Content */}
      <div
        ref={contentRef}
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
        style={{ contain: "layout style paint" }}
      >
        {children}
        {contentOverlay}
      </div>

      {/* 8-Direction Resize Handles */}
      {!effectiveMaximized &&
        RESIZE_HANDLES.map(({ handle, className }) => (
          <div
            key={handle}
            data-resize-handle={handle}
            onPointerDown={(event) => handleResizePointerDown(handle, event)}
            onPointerMove={handleResizePointerMove}
            onPointerUp={handleResizePointerUp}
            onPointerCancel={handleResizePointerUp}
            onLostPointerCapture={handleResizeLostPointerCapture}
            className={`absolute z-30 touch-none ${className}`}
          />
        ))}
      </motion.div>
    </div>
  );
};

export default memo(DesktopWindowFrame);
