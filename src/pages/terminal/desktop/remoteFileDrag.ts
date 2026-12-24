import type { RemoteFileInfo } from "../fileManagerApi";

export const REMOTE_FILE_DRAG_MIME = "application/x-komari-remote-files";

export interface RemoteFileDragPayload {
  uuid: string;
  serverName?: string;
  serverOs?: string;
  files: RemoteFileInfo[];
}

// HTML5 DnD forbids reading dataTransfer.getData() during dragover.
// Keep a synchronous module-level mirror so Terminal/Editor overlays can show
// exact filenames, counts, and cross-server badges as you hover.
let activePayload: RemoteFileDragPayload | null = null;

export const getActiveRemoteFileDrag = (): RemoteFileDragPayload | null => activePayload;

export const clearActiveRemoteFileDrag = (): void => {
  activePayload = null;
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
