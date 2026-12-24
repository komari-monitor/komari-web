import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, Code2, CornerDownLeft, Hash, Loader2, Search } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useTranslation } from "react-i18next";
import { MOTION_DURATION, MOTION_EASE, MOTION_SPRING } from "@/lib/motion";
import { FileTypeIcon } from "./fileIcons";
import {
  normalizeRemotePath,
  remoteBasename,
  remoteDirname,
  type RemoteFileInfo,
} from "./fileManagerApi";
import type { RemoteFileService } from "./useRemoteFileService";

export interface QuickOpenSymbolItem {
  label: string;
  detail: string;
  line: number;
}

export interface QuickOpenDocItem {
  path: string;
  name: string;
  dirty?: boolean;
}

interface WorkbenchQuickOpenProps {
  open: boolean;
  initialQuery?: string;
  fileService: RemoteFileService;
  openDocuments: QuickOpenDocItem[];
  recentPaths: string[];
  loadedFiles: RemoteFileInfo[];
  symbols: QuickOpenSymbolItem[];
  activePath: string | null;
  onOpenPath: (path: string) => void;
  onGoToLine: (line: number, column?: number) => void;
  onClose: () => void;
}

type PaletteEntry =
  | {
      kind: "file";
      key: string;
      path: string;
      name: string;
      dir: string;
      isDir: boolean;
      badge?: "open" | "recent";
      dirty?: boolean;
      score: number;
    }
  | {
      kind: "symbol";
      key: string;
      label: string;
      detail: string;
      line: number;
      score: number;
    }
  | {
      kind: "line";
      key: string;
      line: number;
      column: number;
    };

function fuzzyScore(haystack: string, needle: string): number {
  if (!needle) return 1;
  const h = haystack.toLowerCase();
  const n = needle.toLowerCase();
  const exactIdx = h.indexOf(n);
  if (exactIdx === 0) return 100 - h.length * 0.01;
  if (exactIdx > 0) return 80 - exactIdx * 0.2 - h.length * 0.01;

  // 子序列模糊匹配（如 "ngc" 匹配 "nginx.conf"）
  let hi = 0;
  let score = 0;
  let streak = 0;
  for (let ni = 0; ni < n.length; ni += 1) {
    const ch = n[ni];
    const found = h.indexOf(ch, hi);
    if (found === -1) return -1;
    if (found === hi) {
      streak += 1;
      score += 6 + streak * 2;
    } else {
      streak = 0;
      const boundary = found === 0 || "/._- ".includes(h[found - 1]);
      score += boundary ? 5 : 1;
    }
    hi = found + 1;
  }
  return Math.max(1, score - h.length * 0.05);
}

function HighlightMatch({ text, query }: { text: string; query: string }) {
  const needle = query.trim().toLowerCase();
  if (!needle) return <>{text}</>;
  const lower = text.toLowerCase();
  const idx = lower.indexOf(needle);
  if (idx >= 0) {
    return (
      <>
        {text.slice(0, idx)}
        <span className="font-semibold text-[#55a7e0]">
          {text.slice(idx, idx + needle.length)}
        </span>
        {text.slice(idx + needle.length)}
      </>
    );
  }
  // 高亮子序列命中字符
  const matched = new Set<number>();
  let pos = 0;
  for (const ch of needle) {
    const found = lower.indexOf(ch, pos);
    if (found === -1) return <>{text}</>;
    matched.add(found);
    pos = found + 1;
  }
  return (
    <>
      {Array.from(text).map((ch, i) =>
        matched.has(i) ? (
          <span key={i} className="font-semibold text-[#55a7e0]">
            {ch}
          </span>
        ) : (
          <span key={i}>{ch}</span>
        ),
      )}
    </>
  );
}

export function WorkbenchQuickOpen({
  open,
  initialQuery = "",
  fileService,
  openDocuments,
  recentPaths,
  loadedFiles,
  symbols,
  activePath,
  onOpenPath,
  onGoToLine,
  onClose,
}: WorkbenchQuickOpenProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState(initialQuery);
  const [activeIndex, setActiveIndex] = useState(0);
  const [remoteItems, setRemoteItems] = useState<RemoteFileInfo[]>([]);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const requestTokenRef = useRef(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery(initialQuery);
    setActiveIndex(0);
    setRemoteItems([]);
    window.requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
  }, [initialQuery, open]);

  const trimmed = query.trim();
  const mode: "line" | "symbol" | "path" | "file" = trimmed.startsWith(":")
    ? "line"
    : trimmed.startsWith("@")
      ? "symbol"
      : trimmed.startsWith("/") || /^[A-Za-z]:\//.test(trimmed)
        ? "path"
        : "file";

  // 远程路径补全模式：输入 "/etc/ng..." 时实时列举目标目录
  useEffect(() => {
    if (!open || mode !== "path") {
      setRemoteItems([]);
      setRemoteLoading(false);
      return;
    }
    const normalized = normalizeRemotePath(trimmed || "/");
    const directory = normalized.endsWith("/")
      ? normalized
      : remoteDirname(normalized);
    const token = ++requestTokenRef.current;
    setRemoteLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const items = await fileService.list(directory);
        if (requestTokenRef.current !== token) return;
        setRemoteItems(items);
      } catch {
        if (requestTokenRef.current === token) setRemoteItems([]);
      } finally {
        if (requestTokenRef.current === token) setRemoteLoading(false);
      }
    }, 100);
    return () => window.clearTimeout(timer);
  }, [fileService, mode, open, trimmed]);

  const entries = useMemo<PaletteEntry[]>(() => {
    if (mode === "line") {
      const match = trimmed.slice(1).match(/^(\d+)(?::(\d+))?/);
      const line = match ? Math.max(1, Number.parseInt(match[1], 10)) : 1;
      const column = match?.[2] ? Math.max(1, Number.parseInt(match[2], 10)) : 1;
      return [{ kind: "line", key: `line-${line}-${column}`, line, column }];
    }

    if (mode === "symbol") {
      const symQuery = trimmed.slice(1).trim();
      return symbols
        .map((sym, index) => ({
          kind: "symbol" as const,
          key: `sym-${index}-${sym.line}-${sym.label}`,
          label: sym.label,
          detail: sym.detail,
          line: sym.line,
          score: symQuery ? fuzzyScore(sym.label, symQuery) : 100 - index * 0.01,
        }))
        .filter((item) => item.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 40);
    }

    if (mode === "path") {
      const normalized = normalizeRemotePath(trimmed || "/");
      const fragment = normalized.endsWith("/")
        ? ""
        : remoteBasename(normalized).toLowerCase();
      return remoteItems
        .map((item) => ({
          kind: "file" as const,
          key: item.path,
          path: item.path,
          name: item.name,
          dir: remoteDirname(item.path),
          isDir: item.is_dir,
          score: fragment ? fuzzyScore(item.name, fragment) : item.is_dir ? 2 : 1,
        }))
        .filter((item) => item.score > 0)
        .sort((a, b) => b.score - a.score || Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name))
        .slice(0, 32);
    }

    // 默认文件搜索：合并已打开标签 + 最近打开 + 已加载资源管理器树文件
    const map = new Map<string, Extract<PaletteEntry, { kind: "file" }>>();
    const needle = trimmed;

    const addCandidate = (
      rawPath: string,
      name: string,
      isDir: boolean,
      badge?: "open" | "recent",
      dirty?: boolean,
      priorityBonus = 0,
    ) => {
      const path = normalizeRemotePath(rawPath);
      if (map.has(path)) return;
      const nameScore = needle ? fuzzyScore(name, needle) : 10;
      const pathScore = needle ? fuzzyScore(path, needle) * 0.75 : 5;
      const best = Math.max(nameScore, pathScore);
      if (needle && best <= 0) return;
      map.set(path, {
        kind: "file",
        key: path,
        path,
        name,
        dir: remoteDirname(path),
        isDir,
        badge,
        dirty,
        score: best + priorityBonus,
      });
    };

    for (const doc of openDocuments) {
      addCandidate(
        doc.path,
        doc.name,
        false,
        "open",
        doc.dirty,
        doc.path === activePath ? 15 : 25,
      );
    }
    for (let i = 0; i < recentPaths.length; i += 1) {
      const p = recentPaths[i];
      addCandidate(p, remoteBasename(p), false, "recent", false, 18 - i * 0.2);
    }
    for (const file of loadedFiles) {
      if (file.is_dir) continue;
      addCandidate(file.path, file.name, false, undefined, false, 0);
    }

    return Array.from(map.values())
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
      .slice(0, 32);
  }, [activePath, loadedFiles, mode, openDocuments, recentPaths, remoteItems, symbols, trimmed]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, mode]);

  useEffect(() => {
    const activeEl = listRef.current?.querySelector<HTMLElement>(
      `[data-quick-open-index="${activeIndex}"]`,
    );
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const activateEntry = useCallback(
    (entry: PaletteEntry | undefined) => {
      if (!entry) {
        if (mode === "path" && trimmed && !trimmed.endsWith("/")) {
          onOpenPath(trimmed);
          onClose();
        }
        return;
      }
      if (entry.kind === "line") {
        onGoToLine(entry.line, entry.column);
        onClose();
        return;
      }
      if (entry.kind === "symbol") {
        onGoToLine(entry.line, 1);
        onClose();
        return;
      }
      if (entry.isDir) {
        const next = entry.path.endsWith("/") ? entry.path : `${entry.path}/`;
        setQuery(next);
        inputRef.current?.focus();
        return;
      }
      onOpenPath(entry.path);
      onClose();
    },
    [mode, onClose, onGoToLine, onOpenPath, trimmed],
  );

  const highlightNeedle =
    mode === "symbol"
      ? trimmed.slice(1).trim()
      : mode === "path"
        ? (trimmed.endsWith("/") ? "" : remoteBasename(trimmed))
        : trimmed;

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          key="workbench-quick-open-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: MOTION_DURATION.fast, ease: MOTION_EASE.standard }}
          className="fixed inset-0 z-[100002] flex items-start justify-center bg-black/35 pt-[7vh]"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) onClose();
          }}
        >
          <motion.div
            initial={{ opacity: 0, y: -10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{
              y: MOTION_SPRING.snappy,
              scale: MOTION_SPRING.snappy,
              opacity: { duration: MOTION_DURATION.fast, ease: MOTION_EASE.standard },
            }}
            className="flex w-[min(580px,92vw)] flex-col overflow-hidden rounded-lg border border-white/[0.14] bg-[#1e1e1e]/98 text-[#d4d4d4] shadow-2xl backdrop-blur-md"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b border-white/[0.08] px-3 py-2.5">
              {mode === "line" ? (
                <Hash size={15} className="shrink-0 text-[#55a7e0]" />
              ) : mode === "symbol" ? (
                <Code2 size={15} className="shrink-0 text-[#b58ad7]" />
              ) : (
                <Search size={15} className="shrink-0 text-neutral-400" />
              )}
              <input
                ref={inputRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  event.stopPropagation();
                  if (event.key === "Escape") {
                    event.preventDefault();
                    onClose();
                  } else if (event.key === "ArrowDown") {
                    event.preventDefault();
                    setActiveIndex((idx) => (entries.length ? (idx + 1) % entries.length : 0));
                  } else if (event.key === "ArrowUp") {
                    event.preventDefault();
                    setActiveIndex((idx) =>
                      entries.length ? (idx - 1 + entries.length) % entries.length : 0,
                    );
                  } else if (event.key === "Tab") {
                    const current = entries[activeIndex];
                    if (current?.kind === "file" && current.isDir) {
                      event.preventDefault();
                      setQuery(current.path.endsWith("/") ? current.path : `${current.path}/`);
                    }
                  } else if (event.key === "Enter") {
                    event.preventDefault();
                    activateEntry(entries[activeIndex]);
                  }
                }}
                placeholder={t(
                  "file_manager.editor.quick_open_placeholder",
                  "Search files by name, /path, :line, or @symbol...",
                )}
                className="min-w-0 flex-1 border-0 bg-transparent text-sm text-white placeholder-neutral-500 outline-none"
              />
              {remoteLoading && <Loader2 size={14} className="shrink-0 animate-spin text-[#55a7e0]" />}
            </div>

            <div
              ref={listRef}
              className="max-h-[min(52vh,380px)] overflow-y-auto p-1.5"
            >
              {entries.length === 0 ? (
                <div className="px-3 py-6 text-center text-xs text-neutral-500">
                  {mode === "symbol"
                    ? t("file_manager.editor.no_symbols", "No symbols found")
                    : t("file_manager.no_results", "No results")}
                </div>
              ) : (
                entries.map((entry, idx) => {
                  const focused = idx === activeIndex;
                  if (entry.kind === "line") {
                    return (
                      <button
                        key={entry.key}
                        type="button"
                        data-quick-open-index={idx}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => activateEntry(entry)}
                        className="flex w-full items-center gap-2 rounded-[5px] border-0 bg-[#007acc]/25 px-2.5 py-2 text-left text-xs text-white"
                      >
                        <ArrowRight size={14} className="shrink-0 text-[#55a7e0]" />
                        <span>
                          {t("file_manager.editor.go_to_line_preview", {
                            line: entry.line,
                            column: entry.column,
                            defaultValue: `Go to line ${entry.line}, column ${entry.column}`,
                          })}
                        </span>
                      </button>
                    );
                  }
                  if (entry.kind === "symbol") {
                    return (
                      <button
                        key={entry.key}
                        type="button"
                        data-quick-open-index={idx}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => activateEntry(entry)}
                        className={`flex w-full items-center gap-2 rounded-[5px] border-0 px-2.5 py-1.5 text-left text-xs transition-colors ${
                          focused ? "bg-[#007acc]/30 text-white" : "bg-transparent text-[#d4d4d4] hover:bg-white/[0.06]"
                        }`}
                      >
                        <span className="w-14 shrink-0 rounded bg-white/[0.08] px-1.5 py-0.5 text-center text-[10px] text-[#b58ad7]">
                          {entry.detail}
                        </span>
                        <span className="min-w-0 flex-1 truncate font-medium">
                          <HighlightMatch text={entry.label} query={highlightNeedle} />
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-neutral-400">
                          :{entry.line}
                        </span>
                      </button>
                    );
                  }
                  return (
                    <button
                      key={entry.key}
                      type="button"
                      data-quick-open-index={idx}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => activateEntry(entry)}
                      className={`flex w-full items-center gap-2 rounded-[5px] border-0 px-2.5 py-1.5 text-left text-xs transition-colors ${
                        focused ? "bg-[#007acc]/30 text-white" : "bg-transparent text-[#d4d4d4] hover:bg-white/[0.06]"
                      }`}
                    >
                      <FileTypeIcon name={entry.name} isDir={entry.isDir} size={15} />
                      <span className="min-w-0 flex-1 truncate">
                        <span className="font-medium text-[#eeeeee]">
                          <HighlightMatch text={entry.name} query={highlightNeedle} />
                        </span>
                        {entry.dir && (
                          <span className="ml-2 text-[11px] text-neutral-500">
                            {entry.dir}
                          </span>
                        )}
                      </span>
                      {entry.dirty && (
                        <span className="h-2 w-2 shrink-0 rounded-full bg-[#e5c07b]" />
                      )}
                      {entry.badge && (
                        <span className="shrink-0 rounded bg-white/[0.08] px-1.5 py-0.5 text-[10px] text-neutral-400">
                          {entry.badge === "open"
                            ? t("file_manager.editor.badge_open", "Open")
                            : t("file_manager.editor.badge_recent", "Recent")}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-white/[0.08] bg-black/25 px-3 py-1.5 text-[10px] text-neutral-500">
              <span className="inline-flex items-center gap-1">
                <CornerDownLeft size={10} /> {t("file_manager.open", "Open")}
              </span>
              <span>/ {t("file_manager.path", "Path")}</span>
              <span>: {t("file_manager.editor.line", "Line")}</span>
              <span>@ {t("file_manager.editor.outline", "Outline")}</span>
              <span className="ml-auto">Esc {t("common.close", "Close")}</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

export default WorkbenchQuickOpen;
