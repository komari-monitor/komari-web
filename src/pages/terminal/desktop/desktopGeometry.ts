export type DesktopAppId =
  | "terminal"
  | "files"
  | "editor"
  | "monitor"
  | "settings";

export interface WindowRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ResizeHandle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
export type SnapRegion = "left" | "right" | "maximize" | null;

export interface StackableWindow {
  id: string;
  pinned: boolean;
  minimized: boolean;
  zIndex: number;
}

export const TASKBAR_HEIGHT = 44;
export const WINDOW_EDGE_GAP = 12;
export const DEFAULT_MIN_WINDOW_WIDTH = 340;
export const DEFAULT_MIN_WINDOW_HEIGHT = 240;
export const NARROW_VIEWPORT_BREAKPOINT = 768;

export const DEFAULT_WINDOW_SIZES: Record<DesktopAppId, { width: number; height: number }> = {
  terminal: { width: 920, height: 580 },
  files: { width: 1040, height: 680 },
  editor: { width: 1080, height: 680 },
  monitor: { width: 460, height: 500 },
  settings: { width: 880, height: 620 },
};

export const APP_MIN_SIZES: Record<DesktopAppId, { width: number; height: number }> = {
  terminal: { width: 380, height: 260 },
  files: { width: 520, height: 380 },
  editor: { width: 460, height: 320 },
  monitor: { width: 300, height: 220 },
  settings: { width: 460, height: 360 },
};

export const getUsableViewportHeight = (
  viewportHeight: number,
  taskbarHeight = TASKBAR_HEIGHT,
) => Math.max(200, Math.round(viewportHeight - taskbarHeight));

export const isNarrowViewport = (viewportWidth: number) =>
  viewportWidth <= NARROW_VIEWPORT_BREAKPOINT;

export const MIN_VISIBLE_WINDOW_X = 80;
export const WINDOW_TITLEBAR_HEIGHT = 36;

/**
 * Clamps a window strictly inside the visible desktop above the taskbar
 * (used when spawning or cascading new windows).
 */
export const clampWindowInsideViewport = (
  rect: WindowRect,
  viewportWidth: number,
  viewportHeight: number,
  taskbarHeight = TASKBAR_HEIGHT,
  minWidth = DEFAULT_MIN_WINDOW_WIDTH,
  minHeight = DEFAULT_MIN_WINDOW_HEIGHT,
): WindowRect => {
  const usableHeight = getUsableViewportHeight(viewportHeight, taskbarHeight);
  const safeViewportWidth = Math.max(240, Math.round(viewportWidth));
  const effectiveMinW = Math.min(minWidth, safeViewportWidth);
  const effectiveMinH = Math.min(minHeight, usableHeight);

  const width = Math.round(
    Math.min(safeViewportWidth, Math.max(effectiveMinW, rect.width)),
  );
  const height = Math.round(
    Math.min(usableHeight, Math.max(effectiveMinH, rect.height)),
  );

  const maxX = Math.max(0, safeViewportWidth - width);
  const maxY = Math.max(0, usableHeight - height);
  const x = Math.round(Math.min(Math.max(0, rect.x), maxX));
  const y = Math.round(Math.min(Math.max(0, rect.y), maxY));

  return { x, y, width, height };
};

/**
 * Windows-style window clamping for dragging: allows sliding past the bottom, left,
 * and right edges of the viewport while keeping the titlebar grab area reachable.
 */
export const clampWindowRect = (
  rect: WindowRect,
  viewportWidth: number,
  viewportHeight: number,
  taskbarHeight = TASKBAR_HEIGHT,
  minWidth = DEFAULT_MIN_WINDOW_WIDTH,
  minHeight = DEFAULT_MIN_WINDOW_HEIGHT,
): WindowRect => {
  const usableHeight = getUsableViewportHeight(viewportHeight, taskbarHeight);
  const safeViewportWidth = Math.max(240, Math.round(viewportWidth));
  const effectiveMinW = Math.min(minWidth, safeViewportWidth);
  const effectiveMinH = Math.min(minHeight, usableHeight);

  const width = Math.round(
    Math.min(safeViewportWidth, Math.max(effectiveMinW, rect.width)),
  );
  const height = Math.round(
    Math.min(usableHeight, Math.max(effectiveMinH, rect.height)),
  );

  const minX = Math.min(0, MIN_VISIBLE_WINDOW_X - width);
  const maxX = Math.max(0, safeViewportWidth - MIN_VISIBLE_WINDOW_X);
  const maxY = Math.max(0, usableHeight - WINDOW_TITLEBAR_HEIGHT);
  const x = Math.round(Math.min(Math.max(minX, rect.x), maxX));
  const y = Math.round(Math.min(Math.max(0, rect.y), maxY));

  return { x, y, width, height };
};

export const computeCascadeRect = (
  appId: DesktopAppId,
  existingCount: number,
  viewportWidth: number,
  viewportHeight: number,
  savedRect?: WindowRect | null,
  taskbarHeight = TASKBAR_HEIGHT,
  cascadeStep = 40,
): WindowRect => {
  const usableHeight = getUsableViewportHeight(viewportHeight, taskbarHeight);
  const minSize = APP_MIN_SIZES[appId];
  const baseSize = savedRect
    ? { width: savedRect.width, height: savedRect.height }
    : DEFAULT_WINDOW_SIZES[appId];

  const width = Math.min(Math.max(minSize.width, baseSize.width), Math.max(minSize.width, viewportWidth - 48));
  const height = Math.min(Math.max(minSize.height, baseSize.height), Math.max(minSize.height, usableHeight - 36));

  if (savedRect && existingCount === 0) {
    return clampWindowInsideViewport(
      { x: savedRect.x, y: savedRect.y, width, height },
      viewportWidth,
      viewportHeight,
      taskbarHeight,
      minSize.width,
      minSize.height,
    );
  }

  const slot = existingCount % 7;
  const baseX = savedRect
    ? savedRect.x + cascadeStep * (slot === 0 ? 1 : slot)
    : Math.max(36, Math.round((viewportWidth - width) / 2)) + (slot - 1) * cascadeStep;
  const baseY = savedRect
    ? savedRect.y + cascadeStep * (slot === 0 ? 1 : slot)
    : Math.max(24, Math.round((usableHeight - height) / 2)) + (slot - 1) * cascadeStep;

  return clampWindowInsideViewport(
    { x: baseX, y: baseY, width, height },
    viewportWidth,
    viewportHeight,
    taskbarHeight,
    minSize.width,
    minSize.height,
  );
};

export const computeSnapRegion = (
  clientX: number,
  clientY: number,
  viewportWidth: number,
  viewportHeight: number,
  taskbarHeight = TASKBAR_HEIGHT,
  enabled = true,
): SnapRegion => {
  if (!enabled) return null;
  const usableHeight = getUsableViewportHeight(viewportHeight, taskbarHeight);
  if (clientY < 0 || clientY > usableHeight + 8) return null;
  if (clientY <= 10) return "maximize";
  if (clientX <= WINDOW_EDGE_GAP) return "left";
  if (clientX >= viewportWidth - WINDOW_EDGE_GAP) return "right";
  return null;
};

export const getSnapRect = (
  region: Exclude<SnapRegion, null>,
  viewportWidth: number,
  viewportHeight: number,
  taskbarHeight = TASKBAR_HEIGHT,
): WindowRect => {
  const usableHeight = getUsableViewportHeight(viewportHeight, taskbarHeight);
  if (region === "maximize") {
    return { x: 0, y: 0, width: Math.round(viewportWidth), height: usableHeight };
  }
  const halfWidth = Math.round(viewportWidth / 2);
  if (region === "left") {
    return { x: 0, y: 0, width: halfWidth, height: usableHeight };
  }
  return {
    x: halfWidth,
    y: 0,
    width: Math.round(viewportWidth - halfWidth),
    height: usableHeight,
  };
};

export const resizeRectByHandle = (
  startRect: WindowRect,
  handle: ResizeHandle,
  dx: number,
  dy: number,
  viewportWidth: number,
  viewportHeight: number,
  taskbarHeight = TASKBAR_HEIGHT,
  minWidth = DEFAULT_MIN_WINDOW_WIDTH,
  minHeight = DEFAULT_MIN_WINDOW_HEIGHT,
): WindowRect => {
  const usableHeight = getUsableViewportHeight(viewportHeight, taskbarHeight);
  let { x, y, width, height } = startRect;
  const right = startRect.x + startRect.width;
  const bottom = startRect.y + startRect.height;
  const effMinW = Math.min(minWidth, viewportWidth);
  const effMinH = Math.min(minHeight, usableHeight);

  if (handle.includes("e")) {
    const maxW = Math.max(effMinW, viewportWidth - startRect.x);
    width = Math.min(maxW, Math.max(effMinW, startRect.width + dx));
  }
  if (handle.includes("s")) {
    const maxH = Math.max(effMinH, usableHeight - startRect.y);
    height = Math.min(maxH, Math.max(effMinH, startRect.height + dy));
  }
  if (handle.includes("w")) {
    const clampedX = Math.max(0, Math.min(right - effMinW, startRect.x + dx));
    x = clampedX;
    width = right - clampedX;
  }
  if (handle.includes("n")) {
    const clampedY = Math.max(0, Math.min(bottom - effMinH, startRect.y + dy));
    y = clampedY;
    height = bottom - clampedY;
  }

  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  };
};

export interface TaskbarTabLayout {
  tabWidth: number;
  hasOverflow: boolean;
  effectiveAvailableWidth: number;
}

/**
 * Reuses the TerminalTabBar horizontal sizing algorithm:
 * - When few items fit comfortably, cap each item at `maxWidth` (default 260px).
 * - When more items are open, equally compress down to `minWidth` (default 120px).
 * - When overflowing, reserve `scrollButtonsWidth` (default 56px) for left/right scroll buttons.
 */
export const computeTaskbarTabLayout = (
  containerWidth: number,
  count: number,
  minWidth = 120,
  maxWidth = 260,
  scrollButtonsWidth = 56,
  gapPx = 4,
): TaskbarTabLayout => {
  const safeMin = Math.max(64, Math.min(minWidth, maxWidth));
  const safeMax = Math.max(safeMin, maxWidth);
  const safeContainer = Math.max(0, containerWidth);

  if (count <= 0) {
    return {
      tabWidth: safeMin,
      hasOverflow: false,
      effectiveAvailableWidth: safeContainer,
    };
  }

  const totalGap = Math.max(0, count - 1) * gapPx;
  const minRequired = count * safeMin + totalGap;
  const hasOverflow = minRequired > safeContainer;
  const effectiveAvailableWidth = hasOverflow
    ? Math.max(0, safeContainer - scrollButtonsWidth)
    : safeContainer;

  const widthPerTab = hasOverflow
    ? safeMin
    : Math.min(
        safeMax,
        Math.max(safeMin, (effectiveAvailableWidth - totalGap) / count),
      );

  return {
    tabWidth: Math.floor(widthPerTab),
    hasOverflow,
    effectiveAvailableWidth,
  };
};

/**
 * Returns windows sorted bottom-to-top: unpinned by zIndex first, then pinned by zIndex.
 */
export const sortWindowsByStack = <T extends StackableWindow>(windows: T[]): T[] =>
  [...windows].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? 1 : -1;
    return a.zIndex - b.zIndex;
  });

export const getTopmostVisibleWindowId = <T extends StackableWindow>(
  windows: T[],
): string | null => {
  const visible = sortWindowsByStack(windows.filter((w) => !w.minimized));
  return visible.length > 0 ? visible[visible.length - 1].id : null;
};

export const bringWindowToFront = <T extends StackableWindow>(
  windows: T[],
  targetId: string,
): T[] => {
  const target = windows.find((w) => w.id === targetId);
  if (!target) return windows;
  const maxZ = windows.reduce((max, w) => Math.max(max, w.zIndex), 0);
  if (target.zIndex === maxZ) return windows;
  return windows.map((w) => (w.id === targetId ? { ...w, zIndex: maxZ + 1 } : w));
};

export const reorderIds = (
  ids: string[],
  sourceId: string,
  targetId: string,
): string[] => {
  const from = ids.indexOf(sourceId);
  const to = ids.indexOf(targetId);
  if (from < 0 || to < 0 || from === to) return ids;
  const next = [...ids];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
};

/**
 * Computes a clean non-overlapping grid layout for tiling `ids` inside the desktop above the taskbar.
 */
export const computeTileRects = (
  ids: string[],
  viewportWidth: number,
  viewportHeight: number,
  taskbarHeight = TASKBAR_HEIGHT,
  gap = 8,
): Record<string, WindowRect> => {
  const count = ids.length;
  const result: Record<string, WindowRect> = {};
  if (count === 0) return result;

  const usableW = Math.max(240, Math.round(viewportWidth));
  const usableH = getUsableViewportHeight(viewportHeight, taskbarHeight);
  const cols = count === 1 ? 1 : count === 2 ? 2 : Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);
  const cellH = Math.floor((usableH - gap * (rows + 1)) / rows);

  ids.forEach((id, index) => {
    const row = Math.floor(index / cols);
    const col = index % cols;
    const isLastRow = row === rows - 1;
    const itemsInRow = isLastRow ? count - row * cols : cols;
    const rowCellW = Math.floor((usableW - gap * (itemsInRow + 1)) / itemsInRow);
    const x = gap + col * (rowCellW + gap);
    const y = gap + row * (cellH + gap);
    const width = col === itemsInRow - 1 ? Math.max(120, usableW - gap - x) : Math.max(120, rowCellW);
    const height = row === rows - 1 ? Math.max(120, usableH - gap - y) : Math.max(120, cellH);
    result[id] = { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
  });

  return result;
};

/**
 * Computes neatly cascaded bounds for a list of windows inside the usable viewport above the taskbar.
 */
export const computeCascadeAllRects = (
  items: Array<{ id: string; appId: DesktopAppId }>,
  viewportWidth: number,
  viewportHeight: number,
  taskbarHeight = TASKBAR_HEIGHT,
  step = 36,
): Record<string, WindowRect> => {
  const result: Record<string, WindowRect> = {};
  const usableW = Math.max(240, Math.round(viewportWidth));
  const usableH = getUsableViewportHeight(viewportHeight, taskbarHeight);
  items.forEach(({ id, appId }, index) => {
    const base = DEFAULT_WINDOW_SIZES[appId];
    const minSize = APP_MIN_SIZES[appId];
    const width = Math.min(Math.max(minSize.width, base.width), Math.max(minSize.width, usableW - 80));
    const height = Math.min(Math.max(minSize.height, base.height), Math.max(minSize.height, usableH - 64));
    const slot = index % 8;
    result[id] = clampWindowInsideViewport(
      {
        x: 24 + slot * step,
        y: 20 + slot * step,
        width,
        height,
      },
      viewportWidth,
      viewportHeight,
      taskbarHeight,
      minSize.width,
      minSize.height,
    );
  });
  return result;
};
