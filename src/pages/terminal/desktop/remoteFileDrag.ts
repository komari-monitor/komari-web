import type { RemoteFileInfo } from "../fileManagerApi";

export const REMOTE_FILE_DRAG_MIME = "application/x-komari-remote-files";

export interface RemoteFileDragPayload {
  uuid: string;
  serverName?: string;
  serverOs?: string;
  files: RemoteFileInfo[];
}

export interface RemoteDropIndicator {
  kind: "move" | "pin" | "blocked";
  label?: string;
}

// HTML5 DnD forbids reading dataTransfer.getData() during dragover.
// Keep a synchronous module-level mirror so Terminal/Editor overlays can show
// exact filenames, counts, and cross-server badges as you hover.
let activePayload: RemoteFileDragPayload | null = null;
let activeDropIndicator: RemoteDropIndicator | null = null;
const dropIndicatorListeners = new Set<(indicator: RemoteDropIndicator | null) => void>();

let blankDragImage: HTMLImageElement | null = null;

const getBlankDragImage = (): HTMLImageElement | null => {
  if (typeof Image === "undefined") return null;
  if (!blankDragImage) {
    blankDragImage = new Image();
    blankDragImage.src =
      "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
  }
  return blankDragImage;
};

/** Pre-warm the 1x1 transparent image so the first drag suppresses native row snapshots. */
export const preloadBlankDragImage = (): void => {
  void getBlankDragImage();
};

/** Replace the browser's full-row translucent snapshot with a 1x1 transparent image. */
export const hideNativeDragImage = (dataTransfer: DataTransfer): void => {
  const img = getBlankDragImage();
  if (!img) return;
  try {
    dataTransfer.setDragImage(img, 0, 0);
  } catch {
    // Ignore restricted synthetic DataTransfer objects
  }
};

export const getActiveRemoteFileDrag = (): RemoteFileDragPayload | null => activePayload;

export const getRemoteDropIndicator = (): RemoteDropIndicator | null => activeDropIndicator;

export const setRemoteDropIndicator = (next: RemoteDropIndicator | null): void => {
  if (
    activeDropIndicator?.kind === next?.kind &&
    activeDropIndicator?.label === next?.label
  ) {
    return;
  }
  activeDropIndicator = next;
  for (const listener of dropIndicatorListeners) {
    listener(activeDropIndicator);
  }
};

export const subscribeRemoteDropIndicator = (
  listener: (indicator: RemoteDropIndicator | null) => void,
): (() => void) => {
  dropIndicatorListeners.add(listener);
  return () => {
    dropIndicatorListeners.delete(listener);
  };
};

export const clearActiveRemoteFileDrag = (): void => {
  activePayload = null;
  setRemoteDropIndicator(null);
};

export const setRemoteFileDragData = (
  dataTransfer: DataTransfer,
  payload: RemoteFileDragPayload,
): void => {
  activePayload = payload;
  try {
    dataTransfer.setData(REMOTE_FILE_DRAG_MIME, JSON.stringify(payload));
  } catch {
    // Ignore restricted synthetic DataTransfer objects
  }
};

export const hasRemoteFileDragData = (dataTransfer: DataTransfer | null): boolean => {
  if (activePayload) return true;
  if (!dataTransfer) return false;
  return Array.from(dataTransfer.types ?? []).includes(REMOTE_FILE_DRAG_MIME);
};

export const readRemoteFileDragData = (
  dataTransfer: DataTransfer | null,
): RemoteFileDragPayload | null => {
  if (dataTransfer) {
    try {
      const raw = dataTransfer.getData(REMOTE_FILE_DRAG_MIME);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<RemoteFileDragPayload>;
        if (parsed && typeof parsed.uuid === "string" && Array.isArray(parsed.files)) {
          return {
            uuid: parsed.uuid,
            serverName: parsed.serverName,
            serverOs: parsed.serverOs,
            files: parsed.files,
          };
        }
      }
    } catch {
      // Fallback to activePayload
    }
  }
  return activePayload;
};

export const isWindowsOs = (os?: string): boolean => /windows/i.test(os || "");

export const quoteShellPath = (path: string, serverOs?: string): string => {
  if (isWindowsOs(serverOs)) {
    return `'${path.replace(/'/g, "''")}'`;
  }
  return `'${path.replace(/'/g, "'\\''")}'`;
};

export const formatShellPathsForTerminal = (
  files: readonly Pick<RemoteFileInfo, "path">[],
  serverOs?: string,
): string => files.map((file) => quoteShellPath(file.path, serverOs)).join(" ");

export const formatCdCommandForTerminal = (
  dirPath: string,
  serverOs?: string,
): string => {
  const quoted = quoteShellPath(dirPath, serverOs);
  if (isWindowsOs(serverOs)) {
    return `Set-Location -LiteralPath ${quoted}\r`;
  }
  return `cd ${quoted}\r`;
};
