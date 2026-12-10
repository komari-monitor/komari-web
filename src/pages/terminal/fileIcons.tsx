import {
  Braces,
  Database,
  File,
  FileArchive,
  FileCode2,
  FileCog,
  FileImage,
  FileJson2,
  FileKey2,
  FileMusic,
  FileSpreadsheet,
  FileTerminal,
  FileText,
  FileVideo,
  Folder,
  FolderCog,
  FolderGit2,
  FolderOpen,
  Lock,
  Package,
  ScrollText,
} from "lucide-react";

const IMAGE_EXTS = new Set([
  "avif", "bmp", "gif", "heic", "heif", "ico", "jpeg", "jpg", "png", "svg", "tif", "tiff", "webp",
]);
const AUDIO_EXTS = new Set(["aac", "flac", "m4a", "mp3", "ogg", "opus", "wav"]);
const VIDEO_EXTS = new Set(["3gp", "avi", "flv", "m4v", "mkv", "mov", "mp4", "mpeg", "mpg", "ogv", "webm", "wmv"]);
const ARCHIVE_EXTS = new Set(["7z", "bz2", "gz", "rar", "tar", "tgz", "xz", "zip", "zst"]);
const SHELL_EXTS = new Set(["bash", "bat", "cmd", "fish", "ps1", "sh", "zsh"]);
const CONFIG_EXTS = new Set(["cfg", "conf", "env", "ini", "properties", "service", "socket", "toml", "yaml", "yml"]);
const DATA_EXTS = new Set(["csv", "tsv", "xls", "xlsx"]);
const DB_EXTS = new Set(["db", "db3", "sqlite", "sqlite3", "sql"]);
const KEY_EXTS = new Set(["cer", "crt", "key", "pem", "pub", "p12"]);
const LOG_EXTS = new Set(["log", "out"]);
const DOC_EXTS = new Set(["doc", "docx", "md", "mdx", "pdf", "rtf", "txt"]);
const LOCK_NAMES = new Set([
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
  "cargo.lock",
  "go.sum",
  "poetry.lock",
  "uv.lock",
  "composer.lock",
]);

const CODE_COLOR_BY_EXT: Record<string, string> = {
  ts: "text-[#4fa3e3]",
  tsx: "text-[#4fa3e3]",
  mts: "text-[#4fa3e3]",
  cts: "text-[#4fa3e3]",
  js: "text-[#f1d55b]",
  jsx: "text-[#f1d55b]",
  mjs: "text-[#f1d55b]",
  cjs: "text-[#f1d55b]",
  go: "text-[#38bdf8]",
  py: "text-[#5b9bd5]",
  rs: "text-[#e59866]",
  java: "text-[#e06c75]",
  kt: "text-[#b58ad7]",
  c: "text-[#6fa8dc]",
  h: "text-[#8eaadb]",
  cpp: "text-[#6fa8dc]",
  cc: "text-[#6fa8dc]",
  hpp: "text-[#8eaadb]",
  cs: "text-[#73c991]",
  php: "text-[#9b8ad6]",
  rb: "text-[#e06c75]",
  vue: "text-[#42b883]",
  svelte: "text-[#ff6f43]",
  html: "text-[#e47a4c]",
  htm: "text-[#e47a4c]",
  css: "text-[#569cd6]",
  scss: "text-[#d47ca8]",
  less: "text-[#6fa8dc]",
  xml: "text-[#d19a66]",
  lua: "text-[#569cd6]",
};

export interface FileTypeIconProps {
  name: string;
  isDir?: boolean;
  expanded?: boolean;
  size?: number;
  className?: string;
}

/**
 * 统一语义文件图标（覆盖资源管理器、文件浏览面板、编辑器标签、面包屑、快速打开与全局搜索）。
 */
export function FileTypeIcon({
  name,
  isDir = false,
  expanded = false,
  size = 15,
  className = "",
}: FileTypeIconProps) {
  const lower = name.toLowerCase();

  if (isDir) {
    if (lower === ".git") {
      return <FolderGit2 size={size} className={`shrink-0 text-[#e06c75] ${className}`} />;
    }
    if (lower === "etc" || lower === ".config" || lower === "config" || lower === "conf" || lower === "conf.d") {
      return <FolderCog size={size} className={`shrink-0 text-[#73b3e6] ${className}`} />;
    }
    return expanded ? (
      <FolderOpen size={size} className={`shrink-0 text-[#dcb67a] ${className}`} />
    ) : (
      <Folder size={size} className={`shrink-0 text-[#dcb67a] ${className}`} />
    );
  }

  if (LOCK_NAMES.has(lower) || lower.endsWith(".lock")) {
    return <Lock size={size} className={`shrink-0 text-[#8b949e] ${className}`} />;
  }
  if (lower === "package.json" || lower === "cargo.toml" || lower === "go.mod" || lower === "pyproject.toml") {
    return <Package size={size} className={`shrink-0 text-[#73c991] ${className}`} />;
  }
  if (lower === "dockerfile" || lower.startsWith("dockerfile.") || lower.startsWith("docker-compose")) {
    return <FileCog size={size} className={`shrink-0 text-[#38bdf8] ${className}`} />;
  }
  if (lower === "makefile" || lower.startsWith(".env")) {
    return <FileCog size={size} className={`shrink-0 text-[#e5c07b] ${className}`} />;
  }
  if (lower === ".gitignore" || lower === ".dockerignore" || lower === ".editorconfig") {
    return <FileCog size={size} className={`shrink-0 text-[#8b949e] ${className}`} />;
  }

  const dotIdx = lower.lastIndexOf(".");
  const ext = dotIdx > 0 ? lower.slice(dotIdx + 1) : "";

  if (ext === "json" || ext === "jsonc" || ext === "json5") {
    return <FileJson2 size={size} className={`shrink-0 text-[#e5c07b] ${className}`} />;
  }
  if (IMAGE_EXTS.has(ext)) {
    return <FileImage size={size} className={`shrink-0 text-[#b58ad7] ${className}`} />;
  }
  if (AUDIO_EXTS.has(ext)) {
    return <FileMusic size={size} className={`shrink-0 text-[#d19a66] ${className}`} />;
  }
  if (VIDEO_EXTS.has(ext)) {
    return <FileVideo size={size} className={`shrink-0 text-[#e06c75] ${className}`} />;
  }
  if (ARCHIVE_EXTS.has(ext)) {
    return <FileArchive size={size} className={`shrink-0 text-[#c6b569] ${className}`} />;
  }
  if (SHELL_EXTS.has(ext)) {
    return <FileTerminal size={size} className={`shrink-0 text-[#73c991] ${className}`} />;
  }
  if (KEY_EXTS.has(ext)) {
    return <FileKey2 size={size} className={`shrink-0 text-[#e5c07b] ${className}`} />;
  }
  if (DB_EXTS.has(ext)) {
    return <Database size={size} className={`shrink-0 text-[#61afef] ${className}`} />;
  }
  if (DATA_EXTS.has(ext)) {
    return <FileSpreadsheet size={size} className={`shrink-0 text-[#73c991] ${className}`} />;
  }
  if (CONFIG_EXTS.has(ext)) {
    return <FileCog size={size} className={`shrink-0 text-[#b58ad7] ${className}`} />;
  }
  if (LOG_EXTS.has(ext)) {
    return <ScrollText size={size} className={`shrink-0 text-[#98a2b3] ${className}`} />;
  }
  if (ext === "pdf") {
    return <FileText size={size} className={`shrink-0 text-[#e06c75] ${className}`} />;
  }
  if (ext === "md" || ext === "mdx") {
    return <FileText size={size} className={`shrink-0 text-[#56b6c2] ${className}`} />;
  }
  if (DOC_EXTS.has(ext)) {
    return <FileText size={size} className={`shrink-0 text-[#9ab4cf] ${className}`} />;
  }
  if (ext && CODE_COLOR_BY_EXT[ext]) {
    return <FileCode2 size={size} className={`shrink-0 ${CODE_COLOR_BY_EXT[ext]} ${className}`} />;
  }
  if (ext === "wasm" || ext === "bin" || ext === "so" || ext === "dll" || ext === "exe") {
    return <Braces size={size} className={`shrink-0 text-[#8b949e] ${className}`} />;
  }
  return <File size={size} className={`shrink-0 text-[#9ea7b3] ${className}`} />;
}
