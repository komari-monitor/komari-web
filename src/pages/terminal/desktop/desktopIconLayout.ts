import { TASKBAR_HEIGHT } from "./desktopGeometry.ts";

export type DesktopShortcutKind =
  | "file"
  | "folder"
  | "editor"
  | "terminal"
  | "files"
  | "monitor";

export interface DesktopShortcut {
  id: string;
  kind: DesktopShortcutKind;
  label: string;
  serverUuid: string;
  serverName?: string;
  serverOs?: string;
  path?: string;
}

export interface DesktopIconPosition {
  x: number;
  y: number;
}

export type DesktopIconPositions = Record<string, DesktopIconPosition>;
export type DesktopIconArrangeMode = "column" | "row";

export const DESKTOP_ICON_WIDTH = 84;
export const DESKTOP_ICON_HEIGHT = 88;
export const DESKTOP_ICON_CELL_WIDTH = 92;
export const DESKTOP_ICON_CELL_HEIGHT = 96;
export const DESKTOP_ICON_MARGIN = 16;

const VALID_SHORTCUT_KINDS = new Set<string>([
  "file",
  "folder",
  "editor",
  "terminal",
  "files",
  "monitor",
]);

export interface DesktopIconBounds {
  usableHeight: number;
  maxX: number;
  maxY: number;
  cols: number;
  rows: number;
}

export const getDesktopIconBounds = (
  viewportWidth: number,
  viewportHeight: number,
  taskbarHeight = TASKBAR_HEIGHT,
): DesktopIconBounds => {
  const safeW = Math.max(DESKTOP_ICON_WIDTH + DESKTOP_ICON_MARGIN * 2, Math.round(viewportWidth));
  const usableHeight = Math.max(
    DESKTOP_ICON_HEIGHT + DESKTOP_ICON_MARGIN * 2,
    Math.round(viewportHeight - taskbarHeight),
  );
  const maxX = Math.max(0, safeW - DESKTOP_ICON_WIDTH);
  const maxY = Math.max(0, usableHeight - DESKTOP_ICON_HEIGHT);
  const cols = Math.max(
    1,
    Math.floor((safeW - DESKTOP_ICON_MARGIN * 2 + (DESKTOP_ICON_CELL_WIDTH - DESKTOP_ICON_WIDTH)) / DESKTOP_ICON_CELL_WIDTH),
  );
  const rows = Math.max(
    1,
    Math.floor((usableHeight - DESKTOP_ICON_MARGIN * 2 + (DESKTOP_ICON_CELL_HEIGHT - DESKTOP_ICON_HEIGHT)) / DESKTOP_ICON_CELL_HEIGHT),
  );
  return { usableHeight, maxX, maxY, cols, rows };
};

export const clampIconPosition = (
  pos: DesktopIconPosition,
  viewportWidth: number,
  viewportHeight: number,
  taskbarHeight = TASKBAR_HEIGHT,
): DesktopIconPosition => {
  const { maxX, maxY } = getDesktopIconBounds(viewportWidth, viewportHeight, taskbarHeight);
  return {
    x: Math.round(Math.min(maxX, Math.max(0, pos.x))),
    y: Math.round(Math.min(maxY, Math.max(0, pos.y))),
  };
};

export const getGridCellPosition = (col: number, row: number): DesktopIconPosition => ({
  x: Math.round(DESKTOP_ICON_MARGIN + Math.max(0, col) * DESKTOP_ICON_CELL_WIDTH),
  y: Math.round(DESKTOP_ICON_MARGIN + Math.max(0, row) * DESKTOP_ICON_CELL_HEIGHT),
});

export const getNearestGridCell = (
  pos: DesktopIconPosition,
  viewportWidth: number,
  viewportHeight: number,
  taskbarHeight = TASKBAR_HEIGHT,
): { col: number; row: number } => {
  const { cols, rows } = getDesktopIconBounds(viewportWidth, viewportHeight, taskbarHeight);
  const rawCol = Math.round((pos.x - DESKTOP_ICON_MARGIN) / DESKTOP_ICON_CELL_WIDTH);
  const rawRow = Math.round((pos.y - DESKTOP_ICON_MARGIN) / DESKTOP_ICON_CELL_HEIGHT);
  return {
    col: Math.min(cols - 1, Math.max(0, rawCol)),
    row: Math.min(rows - 1, Math.max(0, rawRow)),
  };
};

const cellKey = (col: number, row: number) => `${col},${row}`;

const findNearestFreeCell = (
  preferredCol: number,
  preferredRow: number,
  occupied: Set<string>,
  cols: number,
  rows: number,
): { col: number; row: number } => {
  if (!occupied.has(cellKey(preferredCol, preferredRow))) {
    return { col: preferredCol, row: preferredRow };
  }
  let best: { col: number; row: number } | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let c = 0; c < cols; c += 1) {
    for (let r = 0; r < rows; r += 1) {
      if (occupied.has(cellKey(c, r))) continue;
      const dist = (c - preferredCol) ** 2 + (r - preferredRow) ** 2;
      if (dist < bestDist) {
        bestDist = dist;
        best = { col: c, row: r };
      }
    }
  }
  return best ?? { col: preferredCol, row: preferredRow };
};

export const getDefaultIconPositions = (
  itemIds: readonly string[],
  viewportWidth: number,
  viewportHeight: number,
  mode: DesktopIconArrangeMode = "column",
  taskbarHeight = TASKBAR_HEIGHT,
): Record<string, DesktopIconPosition> => {
  const { cols, rows } = getDesktopIconBounds(viewportWidth, viewportHeight, taskbarHeight);
  const result: Record<string, DesktopIconPosition> = {};
  itemIds.forEach((id, index) => {
    const col = mode === "column" ? Math.floor(index / rows) : index % cols;
    const row = mode === "column" ? index % rows : Math.floor(index / cols);
    const clampedCol = Math.min(cols - 1, col);
    const clampedRow = Math.min(rows - 1, row);
    result[id] = clampIconPosition(
      getGridCellPosition(clampedCol, clampedRow),
      viewportWidth,
      viewportHeight,
      taskbarHeight,
    );
  });
  return result;
};

export const parseDesktopIconPositions = (raw: unknown): DesktopIconPositions => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }
  const source = raw as Record<string, unknown>;
  const result: DesktopIconPositions = {};
  for (const [id, entry] of Object.entries(source)) {
    if (!id || id.length > 128) continue;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const candidate = entry as { x?: unknown; y?: unknown };
    if (
      typeof candidate.x === "number" &&
      typeof candidate.y === "number" &&
      Number.isFinite(candidate.x) &&
      Number.isFinite(candidate.y)
    ) {
      result[id] = {
        x: Math.round(Math.max(0, Math.min(10000, candidate.x))),
        y: Math.round(Math.max(0, Math.min(10000, candidate.y))),
      };
    }
  }
  return result;
};

export const parseDesktopShortcuts = (raw: unknown): DesktopShortcut[] => {
  if (!Array.isArray(raw)) return [];
  const result: DesktopShortcut[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const item = entry as Partial<DesktopShortcut>;
    if (
      typeof item.id !== "string" ||
      !item.id.trim() ||
      seen.has(item.id) ||
      typeof item.kind !== "string" ||
      !VALID_SHORTCUT_KINDS.has(item.kind) ||
      typeof item.serverUuid !== "string" ||
      !item.serverUuid.trim() ||
      typeof item.label !== "string" ||
      !item.label.trim()
    ) {
      continue;
    }
    seen.add(item.id);
    result.push({
      id: item.id.trim(),
      kind: item.kind as DesktopShortcutKind,
      label: item.label.trim().slice(0, 80),
      serverUuid: item.serverUuid.trim(),
      ...(typeof item.serverName === "string" && item.serverName.trim()
        ? { serverName: item.serverName.trim() }
        : {}),
      ...(typeof item.serverOs === "string" && item.serverOs.trim()
        ? { serverOs: item.serverOs.trim() }
        : {}),
      ...(typeof item.path === "string" && item.path.trim()
        ? { path: item.path.trim() }
        : {}),
    });
    if (result.length >= 100) break;
  }
  return result;
};

export const resolveIconPositions = (
  itemIds: readonly string[],
  savedPositions: DesktopIconPositions,
  viewportWidth: number,
  viewportHeight: number,
  snapToGrid: boolean,
  taskbarHeight = TASKBAR_HEIGHT,
): Record<string, DesktopIconPosition> => {
  const defaults = getDefaultIconPositions(itemIds, viewportWidth, viewportHeight, "column", taskbarHeight);
  const { cols, rows } = getDesktopIconBounds(viewportWidth, viewportHeight, taskbarHeight);
  const resolved: Record<string, DesktopIconPosition> = {};
  const occupied = new Set<string>();

  if (!snapToGrid) {
    for (const id of itemIds) {
      const saved = savedPositions[id];
      resolved[id] = clampIconPosition(saved ?? defaults[id], viewportWidth, viewportHeight, taskbarHeight);
    }
    return resolved;
  }

  const missing: string[] = [];
  for (const id of itemIds) {
    const saved = savedPositions[id];
    if (!saved) {
      missing.push(id);
      continue;
    }
    const clamped = clampIconPosition(saved, viewportWidth, viewportHeight, taskbarHeight);
    const nearest = getNearestGridCell(clamped, viewportWidth, viewportHeight, taskbarHeight);
    const free = findNearestFreeCell(nearest.col, nearest.row, occupied, cols, rows);
    occupied.add(cellKey(free.col, free.row));
    resolved[id] = clampIconPosition(
      getGridCellPosition(free.col, free.row),
      viewportWidth,
      viewportHeight,
      taskbarHeight,
    );
  }

  for (const id of missing) {
    let placed = false;
    for (let c = 0; c < cols && !placed; c += 1) {
      for (let r = 0; r < rows && !placed; r += 1) {
        if (!occupied.has(cellKey(c, r))) {
          occupied.add(cellKey(c, r));
          resolved[id] = clampIconPosition(
            getGridCellPosition(c, r),
            viewportWidth,
            viewportHeight,
            taskbarHeight,
          );
          placed = true;
        }
      }
    }
    if (!placed) {
      resolved[id] = defaults[id];
    }
  }

  return resolved;
};

export const clampGroupDelta = (
  currentPositions: Record<string, DesktopIconPosition>,
  movedIds: readonly string[],
  delta: DesktopIconPosition,
  viewportWidth: number,
  viewportHeight: number,
  taskbarHeight = TASKBAR_HEIGHT,
): DesktopIconPosition => {
  const { maxX, maxY } = getDesktopIconBounds(viewportWidth, viewportHeight, taskbarHeight);
  let minDx = -Infinity;
  let maxDx = Infinity;
  let minDy = -Infinity;
  let maxDy = Infinity;
  for (const id of movedIds) {
    const pos = currentPositions[id];
    if (!pos) continue;
    minDx = Math.max(minDx, -pos.x);
    maxDx = Math.min(maxDx, maxX - pos.x);
    minDy = Math.max(minDy, -pos.y);
    maxDy = Math.min(maxDy, maxY - pos.y);
  }
  return {
    x: Math.round(Math.min(maxDx, Math.max(minDx, delta.x))),
    y: Math.round(Math.min(maxDy, Math.max(minDy, delta.y))),
  };
};

export const moveIconsWithSnap = (
  itemIds: readonly string[],
  currentPositions: Record<string, DesktopIconPosition>,
  movedIds: readonly string[],
  delta: DesktopIconPosition,
  viewportWidth: number,
  viewportHeight: number,
  snapToGrid: boolean,
  taskbarHeight = TASKBAR_HEIGHT,
): Record<string, DesktopIconPosition> => {
  const uniqueMoved = Array.from(new Set(movedIds.filter((id) => itemIds.includes(id))));
  if (uniqueMoved.length === 0) return { ...currentPositions };

  const clampedDelta = clampGroupDelta(
    currentPositions,
    uniqueMoved,
    delta,
    viewportWidth,
    viewportHeight,
    taskbarHeight,
  );

  if (!snapToGrid) {
    const next = { ...currentPositions };
    for (const id of uniqueMoved) {
      next[id] = clampIconPosition(
        {
          x: currentPositions[id].x + clampedDelta.x,
          y: currentPositions[id].y + clampedDelta.y,
        },
        viewportWidth,
        viewportHeight,
        taskbarHeight,
      );
    }
    return next;
  }

  const { cols, rows } = getDesktopIconBounds(viewportWidth, viewportHeight, taskbarHeight);
  const movedSet = new Set(uniqueMoved);

  if (uniqueMoved.length === 1) {
    const draggedId = uniqueMoved[0];
    const originPos = currentPositions[draggedId];
    const originCell = getNearestGridCell(originPos, viewportWidth, viewportHeight, taskbarHeight);
    const rawTarget = clampIconPosition(
      { x: originPos.x + clampedDelta.x, y: originPos.y + clampedDelta.y },
      viewportWidth,
      viewportHeight,
      taskbarHeight,
    );
    const targetCell = getNearestGridCell(rawTarget, viewportWidth, viewportHeight, taskbarHeight);
    const next = { ...currentPositions };

    if (targetCell.col === originCell.col && targetCell.row === originCell.row) {
      next[draggedId] = clampIconPosition(
        getGridCellPosition(originCell.col, originCell.row),
        viewportWidth,
        viewportHeight,
        taskbarHeight,
      );
      return next;
    }

    const occupant = itemIds.find((id) => {
      if (id === draggedId) return false;
      const cell = getNearestGridCell(currentPositions[id], viewportWidth, viewportHeight, taskbarHeight);
      return cell.col === targetCell.col && cell.row === targetCell.row;
    });

    next[draggedId] = clampIconPosition(
      getGridCellPosition(targetCell.col, targetCell.row),
      viewportWidth,
      viewportHeight,
      taskbarHeight,
    );
    if (occupant) {
      next[occupant] = clampIconPosition(
        getGridCellPosition(originCell.col, originCell.row),
        viewportWidth,
        viewportHeight,
        taskbarHeight,
      );
    }
    return next;
  }

  const occupied = new Set<string>();
  const next: Record<string, DesktopIconPosition> = {};

  for (const id of uniqueMoved) {
    const target = clampIconPosition(
      {
        x: currentPositions[id].x + clampedDelta.x,
        y: currentPositions[id].y + clampedDelta.y,
      },
      viewportWidth,
      viewportHeight,
      taskbarHeight,
    );
    const preferred = getNearestGridCell(target, viewportWidth, viewportHeight, taskbarHeight);
    const free = findNearestFreeCell(preferred.col, preferred.row, occupied, cols, rows);
    occupied.add(cellKey(free.col, free.row));
    next[id] = clampIconPosition(
      getGridCellPosition(free.col, free.row),
      viewportWidth,
      viewportHeight,
      taskbarHeight,
    );
  }

  for (const id of itemIds) {
    if (movedSet.has(id)) continue;
    const preferred = getNearestGridCell(currentPositions[id], viewportWidth, viewportHeight, taskbarHeight);
    const free = findNearestFreeCell(preferred.col, preferred.row, occupied, cols, rows);
    occupied.add(cellKey(free.col, free.row));
    next[id] = clampIconPosition(
      getGridCellPosition(free.col, free.row),
      viewportWidth,
      viewportHeight,
      taskbarHeight,
    );
  }

  return next;
};
