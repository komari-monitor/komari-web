import {
  normalizeRemotePath,
  remoteBasename,
  type FilePreviewKind,
  type RemoteTextEncoding,
} from "../fileManagerApi";
import { disposeMonacoModelsIfLoaded } from "../preloadWorkbench";

export type SharedDocumentKind = FilePreviewKind | "too-large" | "error";

export interface SharedEditorDocument {
  key: string; // `${uuid}:${normalizedPath}`
  uuid: string;
  path: string;
  name: string;
  content: string;
  savedContent: string;
  language: string;
  contentType: string;
  encoding: RemoteTextEncoding;
  sourceBytes?: Uint8Array;
  kind: SharedDocumentKind;
  size: number;
  loading?: boolean;
  errorMessage?: string;
  saving?: boolean;
}

export type FileMutationEvent =
  | { type: "saved"; uuid: string; path: string; sourceWindowId?: string }
  | { type: "renamed"; uuid: string; source: string; destination: string; sourceWindowId?: string }
  | { type: "removed"; uuid: string; paths: string[]; sourceWindowId?: string }
  | { type: "changed"; uuid: string; path?: string; sourceWindowId?: string };

export const makeDocumentKey = (uuid: string, path: string): string =>
  `${uuid}:${normalizeRemotePath(path)}`;

type BufferListener = () => void;
type MutationListener = (event: FileMutationEvent) => void;

const buffers = new Map<string, SharedEditorDocument>();
const refHolders = new Map<string, Set<string>>(); // docKey -> Set<holderId>
const bufferListeners = new Map<string, Set<BufferListener>>();
const globalBufferListeners = new Set<BufferListener>();
const mutationListeners = new Set<MutationListener>();

const notifyDoc = (key: string) => {
  const set = bufferListeners.get(key);
  if (set) {
    for (const listener of set) listener();
  }
  for (const listener of globalBufferListeners) listener();
};

export const emitFileMutation = (event: FileMutationEvent) => {
  if (event.type === "renamed") {
    applyRenameToBuffers(event.uuid, event.source, event.destination);
  } else if (event.type === "removed") {
    applyRemoveToBuffers(event.uuid, event.paths);
  }
  for (const listener of mutationListeners) {
    listener(event);
  }
};

export const subscribeFileMutations = (listener: MutationListener): (() => void) => {
  mutationListeners.add(listener);
  return () => {
    mutationListeners.delete(listener);
  };
};

export const subscribeBuffer = (key: string, listener: BufferListener): (() => void) => {
  let set = bufferListeners.get(key);
  if (!set) {
    set = new Set();
    bufferListeners.set(key, set);
  }
  set.add(listener);
  return () => {
    const current = bufferListeners.get(key);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) bufferListeners.delete(key);
  };
};

export const subscribeAllBuffers = (listener: BufferListener): (() => void) => {
  globalBufferListeners.add(listener);
  return () => {
    globalBufferListeners.delete(listener);
  };
};

export const getSharedBuffer = (uuid: string, path: string): SharedEditorDocument | undefined =>
  buffers.get(makeDocumentKey(uuid, path));

export const getSharedBufferByKey = (key: string): SharedEditorDocument | undefined =>
  buffers.get(key);

export const getBufferHolderCount = (uuid: string, path: string): number =>
  refHolders.get(makeDocumentKey(uuid, path))?.size ?? 0;

export const getBufferHolders = (uuid: string, path: string): string[] =>
  Array.from(refHolders.get(makeDocumentKey(uuid, path)) ?? []);

export const acquireSharedBuffer = (
  holderId: string,
  uuid: string,
  path: string,
  initial: Omit<SharedEditorDocument, "key" | "uuid" | "path">,
): { doc: SharedEditorDocument; reused: boolean } => {
  const normalizedPath = normalizeRemotePath(path);
  const key = makeDocumentKey(uuid, normalizedPath);
  let holders = refHolders.get(key);
  if (!holders) {
    holders = new Set();
    refHolders.set(key, holders);
  }
  holders.add(holderId);

  const existing = buffers.get(key);
  if (existing) {
    return { doc: existing, reused: true };
  }
  const created: SharedEditorDocument = {
    ...initial,
    key,
    uuid,
    path: normalizedPath,
  };
  buffers.set(key, created);
  notifyDoc(key);
  return { doc: created, reused: false };
};

export const updateSharedBuffer = (
  uuid: string,
  path: string,
  updater: (current: SharedEditorDocument) => SharedEditorDocument,
): SharedEditorDocument | undefined => {
  const key = makeDocumentKey(uuid, path);
  const current = buffers.get(key);
  if (!current) return undefined;
  const next = updater(current);
  if (next === current) return current;
  buffers.set(key, next);
  notifyDoc(key);
  return next;
};

/**
 * Releases a window's reference to a shared document buffer.
 * Only disposes the buffer & Monaco model when NO holder references it anymore!
 */
export const releaseSharedBuffer = (
  holderId: string,
  uuid: string,
  path: string,
  options?: { disposeModel?: boolean },
): { remainingHolders: number; disposed: boolean } => {
  const normalizedPath = normalizeRemotePath(path);
  const key = makeDocumentKey(uuid, normalizedPath);
  const holders = refHolders.get(key);
  if (!holders) {
    return { remainingHolders: 0, disposed: false };
  }
  holders.delete(holderId);
  const remaining = holders.size;
  if (remaining > 0) {
    return { remainingHolders: remaining, disposed: false };
  }
  refHolders.delete(key);
  buffers.delete(key);
  notifyDoc(key);
  if (options?.disposeModel !== false) {
    const modelKey = `${uuid}:${normalizedPath}`;
    if (typeof window !== "undefined") {
      window.setTimeout(() => {
        if ((refHolders.get(key)?.size ?? 0) === 0) {
          disposeMonacoModelsIfLoaded([modelKey]);
        }
      }, 0);
    } else {
      disposeMonacoModelsIfLoaded([modelKey]);
    }
  }
  return { remainingHolders: 0, disposed: true };
};

export const hasAnyDirtySharedBuffer = (): boolean => {
  for (const doc of buffers.values()) {
    if (doc.content !== doc.savedContent) return true;
  }
  return false;
};

export const getDirtySharedBuffersForHolder = (holderId: string): SharedEditorDocument[] => {
  const dirty: SharedEditorDocument[] = [];
  for (const [key, holders] of refHolders.entries()) {
    if (!holders.has(holderId)) continue;
    const doc = buffers.get(key);
    if (doc && doc.content !== doc.savedContent) {
      dirty.push(doc);
    }
  }
  return dirty;
};

export const isSharedBufferDirty = (doc: Pick<SharedEditorDocument, "content" | "savedContent">): boolean =>
  doc.content !== doc.savedContent;

const applyRenameToBuffers = (uuid: string, source: string, destination: string) => {
  const normalizedSource = normalizeRemotePath(source);
  const normalizedDestination = normalizeRemotePath(destination);
  const prefix = normalizedSource.endsWith("/") ? normalizedSource : `${normalizedSource}/`;
  const moves: Array<{ oldKey: string; newKey: string; newPath: string }> = [];

  for (const [key, doc] of buffers.entries()) {
    if (doc.uuid !== uuid) continue;
    if (doc.path === normalizedSource || doc.path.startsWith(prefix)) {
      const suffix = doc.path.slice(normalizedSource.length);
      const newPath = normalizeRemotePath(`${normalizedDestination}${suffix}`);
      const newKey = makeDocumentKey(uuid, newPath);
      if (newKey !== key) {
        moves.push({ oldKey: key, newKey, newPath });
      }
    }
  }

  for (const move of moves) {
    const doc = buffers.get(move.oldKey);
    if (!doc) continue;
    buffers.delete(move.oldKey);
    buffers.set(move.newKey, {
      ...doc,
      key: move.newKey,
      path: move.newPath,
      name: remoteBasename(move.newPath),
    });
    const holders = refHolders.get(move.oldKey);
    if (holders) {
      refHolders.delete(move.oldKey);
      const existingNew = refHolders.get(move.newKey);
      if (existingNew) {
        for (const h of holders) existingNew.add(h);
      } else {
        refHolders.set(move.newKey, holders);
      }
    }
    notifyDoc(move.oldKey);
    notifyDoc(move.newKey);
    if (typeof window !== "undefined") {
      window.setTimeout(() => {
        if ((refHolders.get(move.oldKey)?.size ?? 0) === 0) {
          disposeMonacoModelsIfLoaded([move.oldKey]);
        }
      }, 0);
    }
  }
};

const applyRemoveToBuffers = (uuid: string, paths: string[]) => {
  const normalizedPaths = paths.map(normalizeRemotePath);
  const prefixes = normalizedPaths.map((p) => (p.endsWith("/") ? p : `${p}/`));
  const matches = (target: string) =>
    normalizedPaths.includes(target) || prefixes.some((prefix) => target.startsWith(prefix));

  const removedKeys: string[] = [];
  for (const [key, doc] of buffers.entries()) {
    if (doc.uuid === uuid && matches(doc.path)) {
      removedKeys.push(key);
    }
  }
  for (const key of removedKeys) {
    buffers.delete(key);
    refHolders.delete(key);
    notifyDoc(key);
  }
  if (removedKeys.length > 0 && typeof window !== "undefined") {
    window.setTimeout(() => {
      disposeMonacoModelsIfLoaded(removedKeys);
    }, 0);
  }
};

/**
 * Only for unit tests to reset module-level state cleanly.
 */
export const __resetEditorBufferStoreForTests = () => {
  buffers.clear();
  refHolders.clear();
  bufferListeners.clear();
  globalBufferListeners.clear();
  mutationListeners.clear();
};
