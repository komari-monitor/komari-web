import chardet from "chardet";
export const MAX_EDITABLE_FILE_SIZE = 2 * 1024 * 1024;
/** Default logical block size for both file uploads and downloads. */
export const TRANSFER_CHUNK_SIZE = 25 * 1024 * 1024;
/** Lowest block size used when a proxy rejects a request with HTTP 413. */
export const MIN_TRANSFER_CHUNK_SIZE = 1 * 1024 * 1024;
export const MAX_TRANSFER_CHUNK_SIZE = 128 * 1024 * 1024;

export type TransferChunkDirection = "upload" | "download";

const TRANSFER_CHUNK_SIZE_CACHE_KEY = "komari:file-transfer:chunk-size:v1";
const transferChunkSizeMemoryCache = new Map<string, number>();

const isValidTransferChunkSize = (value: number): value is number =>
  Number.isSafeInteger(value) &&
  value >= MIN_TRANSFER_CHUNK_SIZE &&
  value <= MAX_TRANSFER_CHUNK_SIZE;

const transferChunkSizeCacheEntryKey = (uuid: string, direction: TransferChunkDirection) => {
  let origin = "local";
  try {
    origin = typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "local";
  } catch {
    // Access to browser globals can be restricted in embedded/private views.
  }
  return `${origin}|${direction}|${uuid}`;
};

/** Read a previously successful chunk size from memory or browser storage. */
export const getCachedTransferChunkSize = (uuid: string, direction: TransferChunkDirection) => {
  if (!uuid) return null;
  const key = transferChunkSizeCacheEntryKey(uuid, direction);
  const memoryValue = transferChunkSizeMemoryCache.get(key);
  if (memoryValue !== undefined && isValidTransferChunkSize(memoryValue)) {
    return memoryValue;
  }
  if (typeof window === "undefined") return null;
  try {
    const stored = window.localStorage.getItem(TRANSFER_CHUNK_SIZE_CACHE_KEY);
    if (!stored) return null;
    const values = JSON.parse(stored) as Record<string, unknown>;
    const value = Number(values[key]);
    if (!isValidTransferChunkSize(value)) return null;
    transferChunkSizeMemoryCache.set(key, value);
    return value;
  } catch {
    return null;
  }
};

/** Persist the final successful chunk size for this Agent and transfer direction. */
export const cacheTransferChunkSize = (
  uuid: string,
  direction: TransferChunkDirection,
  value: number,
) => {
  if (!uuid || !isValidTransferChunkSize(value)) return;
  const key = transferChunkSizeCacheEntryKey(uuid, direction);
  let valueToStore = value;
  const memoryValue = transferChunkSizeMemoryCache.get(key);
  if (memoryValue !== undefined && isValidTransferChunkSize(memoryValue)) {
    valueToStore = Math.min(valueToStore, memoryValue);
  }
  if (typeof window === "undefined") {
    transferChunkSizeMemoryCache.set(key, valueToStore);
    return;
  }
  try {
    const stored = window.localStorage.getItem(TRANSFER_CHUNK_SIZE_CACHE_KEY);
    const values = stored ? JSON.parse(stored) as Record<string, unknown> : {};
    const storedValue = Number(values[key]);
    if (isValidTransferChunkSize(storedValue)) {
      valueToStore = Math.min(valueToStore, storedValue);
    }
    values[key] = valueToStore;
    window.localStorage.setItem(TRANSFER_CHUNK_SIZE_CACHE_KEY, JSON.stringify(values));
  } catch {
    // Private browsing and storage-quota errors must not interrupt transfers.
  }
  transferChunkSizeMemoryCache.set(key, valueToStore);
};

export interface RemoteFileInfo {
  name: string;
  path: string;
  is_dir: boolean;
  is_symlink: boolean;
  size: number;
  mode: string;
  mode_octal: string;
  uid: number;
  gid: number;
  owner: string;
  group: string;
  modified_at: string;
  target?: string;
}

export interface RemoteFileReadResult {
  bytes: Uint8Array;
  size: number;
  modified_at: string;
  content_type: string;
}

export const REMOTE_TEXT_ENCODINGS = [
  { value: "utf-8", label: "UTF-8" },
  { value: "gb18030", label: "GB18030 / GBK" },
  { value: "big5", label: "Big5" },
] as const;

export type RemoteTextEncoding = (typeof REMOTE_TEXT_ENCODINGS)[number]["value"];

export interface RemoteSearchMatch {
  path: string;
  line: number;
  text?: string;
  is_dir: boolean;
}

export interface RemoteSearchResult {
  matches: RemoteSearchMatch[];
  limited: boolean;
}

export const normalizeRemotePath = (value: string) =>
  value.replace(/\\/g, "/").replace(/\/{2,}/g, "/");

export const remoteBasename = (value: string) => {
  const source = normalizeRemotePath(value);
  if (source === "/") {
    return "/";
  }
  const normalized = source.replace(/\/$/, "");
  if (/^[A-Za-z]:$/.test(normalized)) {
    return `${normalized}/`;
  }
  const index = normalized.lastIndexOf("/");
  return index >= 0 ? normalized.slice(index + 1) || "/" : normalized;
};

export const remoteDirname = (value: string) => {
  const normalized = normalizeRemotePath(value).replace(/\/$/, "");
  if (normalized === "" || normalized === "/") {
    return "/";
  }
  if (/^[A-Za-z]:$/.test(normalized)) {
    return `${normalized}/`;
  }
  const index = normalized.lastIndexOf("/");
  if (index < 0) {
    return ".";
  }
  if (index === 0) {
    return "/";
  }
  const parent = normalized.slice(0, index);
  return /^[A-Za-z]:$/.test(parent) ? `${parent}/` : parent;
};

export const joinRemotePath = (directory: string, name: string) => {
  const base = normalizeRemotePath(directory);
  const separator = base.endsWith("/") ? "" : "/";
  return normalizeRemotePath(`${base}${separator}${name}`);
};

export const resolveSymlinkTargetPath = (file: RemoteFileInfo) => {
  if (!file.is_symlink || !file.target) {
    return null;
  }
  const target = normalizeRemotePath(file.target);
  if (/^[A-Za-z]:\//.test(target) || target.startsWith("/")) {
    return target;
  }
  return joinRemotePath(remoteDirname(file.path), target);
};

export const sortRemoteFiles = <T extends RemoteFileInfo>(files: T[]) =>
  [...(Array.isArray(files) ? files : [])].sort((left, right) => {
    if (left.is_dir !== right.is_dir) {
      return left.is_dir ? -1 : 1;
    }
    return left.name.localeCompare(right.name, undefined, { sensitivity: "base" });
  });

export const formatFileSize = (bytes: number) => {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return "-";
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value >= 10 ? value.toFixed(1) : value.toFixed(2)} ${units[index]}`;
};

export const copyTextToClipboard = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "true");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand("copy");
    textarea.remove();
    return copied;
  }
};

type DroppedFileSystemEntry = {
  isDirectory?: boolean;
  name?: string;
};

type DroppedDataTransferItem = DataTransferItem & {
  webkitGetAsEntry?: () => DroppedFileSystemEntry | null;
};

type DroppedFile = File & {
  webkitRelativePath?: string;
};

/**
 * Browsers may expose a dropped directory as a zero-byte File alongside the
 * files inside it. Keep genuine empty files, but discard only placeholders
 * backed by a directory entry.
 */
export const getDroppedUploadFiles = (transfer: DataTransfer): File[] => {
  const directoryPlaceholders = new WeakSet<File>();
  const directoryNames = new Set<string>();

  for (const rawItem of Array.from(transfer.items ?? [])) {
    if (rawItem.kind !== "file") continue;
    const item = rawItem as DroppedDataTransferItem;
    let entry: DroppedFileSystemEntry | null = null;
    try {
      entry = item.webkitGetAsEntry?.() ?? null;
    } catch {
      continue;
    }
    if (!entry?.isDirectory) continue;
    if (entry.name) directoryNames.add(entry.name);
    let placeholder: File | null = null;
    try {
      placeholder = item.getAsFile();
    } catch {
      placeholder = null;
    }
    if (placeholder) directoryPlaceholders.add(placeholder);
  }

  return Array.from(transfer.files ?? []).filter((file) => {
    if (directoryPlaceholders.has(file)) return false;
    const relativePath = (file as DroppedFile).webkitRelativePath;
    if (relativePath && relativePath !== file.name && !relativePath.endsWith("/")) return true;
    if (directoryNames.has(file.name) && (!relativePath || relativePath === file.name || relativePath.endsWith("/"))) {
      return false;
    }
    return file.size !== 0 || !directoryNames.has(file.name);
  });
};

const MIME_TO_EXTENSION: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/bmp": "bmp",
  "image/avif": "avif",
  "image/svg+xml": "svg",
  "image/tiff": "tiff",
  "image/x-icon": "ico",
  "image/vnd.microsoft.icon": "ico",
  "image/heic": "heic",
  "image/heif": "heif",
  "application/pdf": "pdf",
  "application/zip": "zip",
  "application/x-zip-compressed": "zip",
  "application/gzip": "gz",
  "application/json": "json",
  "text/plain": "txt",
  "text/html": "html",
  "text/csv": "csv",
  "text/markdown": "md",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/ogg": "ogg",
  "audio/flac": "flac",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
};

const SYNTHETIC_IMAGE_NAME_RE =
  /^(?:image|pasted[-_ ]?image)\.(?:png|jpe?g|webp|gif|bmp|avif|tiff?|svg)$/i;
const GENERIC_UNNAMED_RE = /^(?:blob|file|clipboard|untitled)$/i;

const pad2 = (value: number) => String(value).padStart(2, "0");

export const formatPasteTimestamp = (date = new Date()) =>
  `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}_${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`;

const extensionFromMimeType = (mimeType: string, fallbackName = ""): string => {
  const normalizedMime = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (normalizedMime && MIME_TO_EXTENSION[normalizedMime]) {
    return MIME_TO_EXTENSION[normalizedMime];
  }
  const nameExtMatch = fallbackName.trim().match(/\.([A-Za-z0-9]{1,10})$/);
  if (nameExtMatch) {
    const ext = nameExtMatch[1].toLowerCase();
    return ext === "jpeg" ? "jpg" : ext;
  }
  const slashIndex = normalizedMime.indexOf("/");
  if (slashIndex >= 0) {
    let subtype = normalizedMime.slice(slashIndex + 1);
    if (subtype.startsWith("x-")) subtype = subtype.slice(2);
    const plusIndex = subtype.indexOf("+");
    if (plusIndex >= 0) subtype = subtype.slice(0, plusIndex);
    if (
      subtype &&
      subtype !== "octet-stream" &&
      /^[a-z0-9]{1,10}$/.test(subtype)
    ) {
      return subtype === "jpeg" ? "jpg" : subtype;
    }
  }
  return "bin";
};

const shouldGeneratePasteFilename = (file: File, nowMs: number) => {
  const rawName = file.name?.trim() ?? "";
  if (!rawName || GENERIC_UNNAMED_RE.test(rawName)) return true;
  // 浏览器从截图/复制图片生成的剪贴板对象常带合成名 "image.png"，且 lastModified 就在粘贴当下
  if (
    SYNTHETIC_IMAGE_NAME_RE.test(rawName) &&
    (!file.lastModified || Math.abs(nowMs - file.lastModified) < 15_000)
  ) {
    return true;
  }
  return false;
};

/** 判断事件源或当前焦点是否位于可编辑控件/终端/代码编辑器内，避免误拦截文本粘贴。 */
export const isEditableEventTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return Boolean(target.closest("[contenteditable='true'], .xterm, .monaco-editor"));
};

/**
 * 从剪贴板提取可上传的文件或图像列表：
 * - 真实复制的本地文件保留原文件名；
 * - 无名称文件或浏览器合成的截图/图像自动命名为 `Paste_YYYYMMDD_HHmmss.xxx`，同秒多张自动追加 `_2`/`_3` 防冲突。
 */
export const getClipboardUploadFiles = (
  clipboardData: DataTransfer | null | undefined,
  existingNames?: ReadonlySet<string>,
  now = new Date(),
): File[] => {
  if (!clipboardData) return [];

  const rawFiles: File[] = [];
  const items = Array.from(clipboardData.items ?? []);
  let sawFileItem = false;
  for (const rawItem of items) {
    if (rawItem.kind !== "file") continue;
    sawFileItem = true;
    const item = rawItem as DroppedDataTransferItem;
    try {
      if (item.webkitGetAsEntry?.()?.isDirectory) continue;
    } catch {
      // ignore entry probe errors
    }
    const file = item.getAsFile();
    if (file) rawFiles.push(file);
  }

  if (!sawFileItem && rawFiles.length === 0) {
    for (const file of Array.from(clipboardData.files ?? [])) {
      rawFiles.push(file);
    }
  }

  if (rawFiles.length === 0) return [];

  const nowMs = now.getTime();
  const stamp = formatPasteTimestamp(now);
  const usedLowerNames = new Set<string>(
    Array.from(existingNames ?? [], (name) => name.toLowerCase()),
  );

  const reserveUniqueName = (stem: string, ext: string) => {
    const suffix = ext ? `.${ext}` : "";
    let candidate = `${stem}${suffix}`;
    let counter = 2;
    while (usedLowerNames.has(candidate.toLowerCase())) {
      candidate = `${stem}_${counter}${suffix}`;
      counter += 1;
    }
    usedLowerNames.add(candidate.toLowerCase());
    return candidate;
  };

  return rawFiles.map((file) => {
    if (!shouldGeneratePasteFilename(file, nowMs)) {
      usedLowerNames.add(file.name.toLowerCase());
      return file;
    }
    const ext = extensionFromMimeType(file.type, file.name);
    const nextName = reserveUniqueName(`Paste_${stamp}`, ext);
    return new File([file], nextName, {
      type: file.type || "application/octet-stream",
      lastModified: file.lastModified || nowMs,
    });
  });
};

export const formatClipboardPath = (value: string) => {
  const normalized = normalizeRemotePath(value);
  const windowsPath = normalized.replace(/^\/([A-Za-z])(?:\/|$)/, (_match, drive: string) => `${drive}:\\`);
  const converted = windowsPath.replace(/^([A-Za-z]:\\.*)$/, (path) => path.replace(/\//g, "\\"));
  return /\s/.test(converted) ? `"${converted.replace(/"/g, '\\"')}"` : converted;
};

export const formatFileDate = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "-";
  }
  return new Intl.DateTimeFormat(undefined, {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
};

const isSupportedRemoteTextEncoding = (value: string): value is RemoteTextEncoding =>
  REMOTE_TEXT_ENCODINGS.some((encoding) => encoding.value === value);

export const normalizeRemoteTextEncoding = (value: string | null | undefined): RemoteTextEncoding | null => {
  const normalized = value?.trim().toLowerCase().replace(/[_\s]/g, "-") ?? "";
  if (["utf-8", "utf8", "unicode"].includes(normalized)) return "utf-8";
  if (["gb18030", "gbk", "gb2312", "gb-2312"].includes(normalized)) return "gb18030";
  if (["big5", "big-5", "big5-hkscs"].includes(normalized)) return "big5";
  return isSupportedRemoteTextEncoding(normalized) ? normalized : null;
};

export const decodeRemoteTextBytes = (bytes: Uint8Array, encoding: RemoteTextEncoding = "utf-8") =>
  new TextDecoder(encoding).decode(bytes);

const textQualityScore = (value: string) => {
  let score = 0;
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (character === "\uFFFD") {
      score -= 18;
    } else if (character === "\n" || character === "\r" || character === "\t" || character === "\f") {
      score += 1;
    } else if (codePoint < 0x20 || (codePoint >= 0x7f && codePoint <= 0x9f)) {
      score -= 14;
    } else if ((codePoint >= 0x3400 && codePoint <= 0x9fff) || (codePoint >= 0xf900 && codePoint <= 0xfaff)) {
      score += 3;
    } else {
      score += 1;
    }
  }
  return score;
};

const detectByCandidateScore = (bytes: Uint8Array): RemoteTextEncoding => {
  const candidates = REMOTE_TEXT_ENCODINGS.filter(({ value }) => value !== "utf-8");
  let best = candidates[0]?.value ?? "gb18030";
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const candidate of candidates) {
    const score = textQualityScore(decodeRemoteTextBytes(bytes, candidate.value));
    if (score > bestScore) {
      best = candidate.value;
      bestScore = score;
    }
  }
  return best;
};

export const detectRemoteTextEncoding = (bytes: Uint8Array): RemoteTextEncoding => {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return "utf-8";
  }

  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return "utf-8";
  } catch {
    const detected = normalizeRemoteTextEncoding(chardet.detect(bytes));
    return detected && detected !== "utf-8" ? detected : detectByCandidateScore(bytes);
  }
};

let legacyEncoderModulePromise: Promise<typeof import("@zxing/text-encoding/es2015/encoding")> | null = null;

const loadLegacyTextEncoder = async () => {
  legacyEncoderModulePromise ??= (async () => {
    const [encodingModule, indexesModule] = await Promise.all([
      import("@zxing/text-encoding/es2015/encoding"),
      import("@zxing/text-encoding/es2015/encoding-indexes"),
    ]);
    const scope = globalThis as typeof globalThis & {
      TextEncodingIndexes?: { encodingIndexes: typeof indexesModule.encodingIndexes };
    };
    scope.TextEncodingIndexes ??= { encodingIndexes: indexesModule.encodingIndexes };
    return encodingModule;
  })().catch((error) => {
    legacyEncoderModulePromise = null;
    throw error;
  });
  const module = await legacyEncoderModulePromise;
  return module.TextEncoder;
};

export const encodeRemoteTextBytes = async (value: string, encoding: RemoteTextEncoding = "utf-8") => {
  if (encoding === "utf-8") {
    return new TextEncoder().encode(value);
  }
  const LegacyTextEncoder = await loadLegacyTextEncoder();
  return new LegacyTextEncoder(encoding, {
    NONSTANDARD_allowLegacyEncoding: true,
    fatal: true,
  }).encode(value);
};

export const encodeRemoteTextBlob = async (value: string, encoding: RemoteTextEncoding = "utf-8") =>
  new Blob([await encodeRemoteTextBytes(value, encoding)], { type: "application/octet-stream" });

export const remoteAncestors = (path: string) => {
  const normalizedPath = normalizeRemotePath(path);
  const segments: string[] = [];
  const driveMatch = normalizedPath.match(/^([A-Za-z]:)(?:\/|$)/);
  let rest = driveMatch ? normalizedPath.slice(driveMatch[0].length) : normalizedPath.replace(/^\//, "");
  let current = driveMatch ? `${driveMatch[1]}/` : "/";
  segments.push(current);
  for (const segment of rest.split("/")) {
    if (!segment) continue;
    current = current.endsWith("/") ? `${current}${segment}` : `${current}/${segment}`;
    segments.push(current);
  }
  return segments;
};

export const languageFromPath = (path: string) => {
  const name = remoteBasename(path).toLowerCase();
  if (name === "dockerfile") return "dockerfile";
  if (name === "makefile") return "shell";
  const extension = name.includes(".") ? name.split(".").pop() ?? "" : "";
  const languages: Record<string, string> = {
    bash: "shell",
    c: "c",
    cc: "cpp",
    conf: "ini",
    cpp: "cpp",
    cs: "csharp",
    css: "css",
    csv: "plaintext",
    env: "ini",
    go: "go",
    h: "c",
    hpp: "cpp",
    htm: "html",
    html: "html",
    ini: "ini",
    java: "java",
    js: "javascript",
    json: "json",
    jsonc: "json",
    jsx: "javascript",
    log: "plaintext",
    lua: "lua",
    md: "markdown",
    php: "php",
    ps1: "powershell",
    py: "python",
    rb: "ruby",
    rs: "rust",
    sh: "shell",
    sql: "sql",
    toml: "ini",
    ts: "typescript",
    tsx: "typescript",
    txt: "plaintext",
    vue: "html",
    xml: "xml",
    yaml: "yaml",
    yml: "yaml",
  };
  return languages[extension] ?? "plaintext";
};

export type FilePreviewKind = "image" | "audio" | "video" | "pdf" | "office" | "html" | "markdown" | "text";

export const previewKindForFile = (
  path: string,
  contentType = "",
): FilePreviewKind => {
  const extension = remoteBasename(path).toLowerCase().split(".").pop() ?? "";
  if (
    contentType.startsWith("image/") ||
    ["avif", "bmp", "gif", "heic", "heif", "ico", "jpeg", "jpg", "png", "svg", "tif", "tiff", "webp"].includes(extension)
  ) {
    return "image";
  }
  if (contentType.startsWith("audio/") || ["aac", "flac", "m4a", "mp3", "ogg", "wav"].includes(extension)) {
    return "audio";
  }
  if (
    contentType.startsWith("video/") ||
    ["3gp", "avi", "flv", "m4v", "mkv", "mov", "mp4", "mpeg", "mpg", "ogv", "webm", "wmv"].includes(extension)
  ) {
    return "video";
  }
  if (contentType === "application/pdf" || extension === "pdf") {
    return "pdf";
  }
  if (["doc", "docx", "ppt", "pptx", "xls", "xlsx"].includes(extension)) {
    return "office";
  }
  return "text";
};

export const maxPreviewSizeForFile = (path: string) => {
  return previewKindForFile(path) === "text"
    ? MAX_EDITABLE_FILE_SIZE
    : Number.POSITIVE_INFINITY;
};

export const fileDownloadUrl = (uuid: string, path: string, inline = false) => {
  const params = new URLSearchParams({ path });
  if (inline) {
    params.set("inline", "1");
  }
  const cachedChunkSize = getCachedTransferChunkSize(uuid, "download");
  if (cachedChunkSize) {
    params.set("chunk_size", String(cachedChunkSize));
  }
  return `/api/admin/client/${encodeURIComponent(uuid)}/file/download?${params.toString()}`;
};

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

// Office Online fetches the source from its own servers. During local Vite
// development, localhost is not reachable there, so prefer the configured
// proxy target when it provides a usable external origin.
const officePreviewSourceOrigin = () => {
  const browserOrigin = window.location.origin;
  if (!LOCAL_HOSTNAMES.has(window.location.hostname) || !import.meta.env.VITE_API_TARGET) {
    return browserOrigin;
  }
  try {
    const configuredOrigin = new URL(import.meta.env.VITE_API_TARGET, browserOrigin);
    if (
      (configuredOrigin.protocol === "http:" || configuredOrigin.protocol === "https:") &&
      !LOCAL_HOSTNAMES.has(configuredOrigin.hostname)
    ) {
      return configuredOrigin.origin;
    }
  } catch {
    // Keep the browser origin when the development proxy target is invalid.
  }
  return browserOrigin;
};

export const fetchOfficePreviewUrl = async (uuid: string, path: string) => {
  const tokenParams = new URLSearchParams({ path });
  const tokenResponse = await fetch(
    `/api/admin/client/${encodeURIComponent(uuid)}/file/preview-token?${tokenParams.toString()}`,
    { credentials: "include" },
  );
  const tokenPayload = await tokenResponse.json().catch(() => null) as
    | { message?: string; data?: { token?: string } }
    | null;
  if (!tokenResponse.ok || !tokenPayload?.data?.token) {
    throw new Error(tokenPayload?.message || "Failed to create preview token");
  }
  // Keep the externally fetched URL opaque. Office Online has to decode the
  // `src` parameter before requesting it, so embedding a percent-encoded file
  // path here makes non-ASCII paths prone to double-decoding issues. The
  // preview token already binds the client and path on the server.
  const extension = remoteBasename(path).match(/\.([A-Za-z0-9]+)$/)?.[1]?.toLowerCase() || "bin";
  const downloadParams = new URLSearchParams({
    inline: "1",
    preview_token: tokenPayload.data.token,
    // Keep an ASCII filename (and its extension) in the URL as well as in
    // the response headers. Office Online uses it as a fallback when the
    // original filename contains non-ASCII characters.
    filename: `komari-preview.${extension}`,
  });
  const cachedChunkSize = getCachedTransferChunkSize(uuid, "download");
  if (cachedChunkSize) {
    downloadParams.set("chunk_size", String(cachedChunkSize));
  }
  // Office Online fetches the source from its own servers. During local Vite
  // development, localhost is not reachable there, so prefer the configured
  // proxy target when it provides a usable external origin.
  const sourceOrigin = officePreviewSourceOrigin();
  const source = `${sourceOrigin}/api/preview/client/${encodeURIComponent(uuid)}/file/download?${downloadParams.toString()}`;
  return `https://view.officeapps.live.com/op/view.aspx?src=${encodeURIComponent(source)}`;
};
