import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, FileText, FolderSearch, Loader2, Search, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { AnimatedNumber } from "@/components/motion";
import { FileTypeIcon } from "./fileIcons";
import {
  normalizeRemotePath,
  remoteBasename,
  remoteDirname,
  type RemoteSearchMatch,
  type RemoteSearchResult,
} from "./fileManagerApi";
import type { RemoteFileService } from "./useRemoteFileService";

interface WorkbenchSearchPanelProps {
  uuid: string;
  fileService: RemoteFileService;
  defaultScopePath: string;
  focusTrigger?: number;
  onOpenMatch: (path: string, line: number) => void;
}

interface SearchFileGroup {
  path: string;
  name: string;
  dir: string;
  isDir: boolean;
  matches: RemoteSearchMatch[];
}

function HighlightSnippet({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  if (!q) return <>{text}</>;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, idx)}
      <span className="rounded-[2px] bg-[#55a7e0]/30 px-0.5 text-white">
        {text.slice(idx, idx + q.length)}
      </span>
      {text.slice(idx + q.length)}
    </>
  );
}

/**
 * VS Code 风格的远程全局搜索面板（Ctrl+Shift+F）：
 * 支持按目录范围搜文件名或文件内容，结果按文件折叠分组，点击结果直接跳转对应行。
 */
export function WorkbenchSearchPanel({
  uuid,
  fileService,
  defaultScopePath,
  focusTrigger = 0,
  onOpenMatch,
}: WorkbenchSearchPanelProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [scopePath, setScopePath] = useState(defaultScopePath || "/");
  const [searchContent, setSearchContent] = useState(true);
  const [searching, setSearching] = useState(false);
  const [result, setResult] = useState<RemoteSearchResult | null>(null);
  const [collapsedFiles, setCollapsedFiles] = useState<Set<string>>(new Set());
  const inputRef = useRef<HTMLInputElement | null>(null);
  const searchTokenRef = useRef(0);

  useEffect(() => {
    setScopePath(defaultScopePath || "/");
    setResult(null);
    setSubmittedQuery("");
  }, [uuid]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (focusTrigger > 0) {
      window.requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
  }, [focusTrigger]);

  const runSearch = useCallback(async () => {
    const q = query.trim();
    if (!q) {
      setResult(null);
      setSubmittedQuery("");
      return;
    }
    const scope = normalizeRemotePath(scopePath.trim() || "/");
    const token = ++searchTokenRef.current;
    setSearching(true);
    setSubmittedQuery(q);
    try {
      const res = await fileService.search(scope, q, searchContent);
      if (searchTokenRef.current !== token) return;
      setResult(res);
      setCollapsedFiles(new Set());
    } catch (error) {
      if (searchTokenRef.current === token) {
        toast.error(
          error instanceof Error
            ? error.message
            : t("file_manager.search_failed", "Search failed"),
        );
      }
    } finally {
      if (searchTokenRef.current === token) setSearching(false);
    }
  }, [fileService, query, scopePath, searchContent, t]);

  const groups = useMemo<SearchFileGroup[]>(() => {
    if (!result?.matches.length) return [];
    const map = new Map<string, SearchFileGroup>();
    for (const match of result.matches) {
      const normalized = normalizeRemotePath(match.path);
      let group = map.get(normalized);
      if (!group) {
        group = {
          path: normalized,
          name: remoteBasename(normalized),
          dir: remoteDirname(normalized),
          isDir: match.is_dir,
          matches: [],
        };
        map.set(normalized, group);
      }
      group.matches.push(match);
    }
    return Array.from(map.values());
  }, [result]);

  const toggleGroup = (path: string) => {
    setCollapsedFiles((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-col gap-1.5 border-b border-white/[0.08] p-2">
        <div className="relative flex items-center">
          <Search
            size={13}
            className="pointer-events-none absolute left-2 text-neutral-400"
          />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void runSearch();
              } else if (event.key === "Escape") {
                setQuery("");
                setResult(null);
              }
            }}
            placeholder={
              searchContent
                ? t("file_manager.editor.search_content_placeholder", "Search in files...")
                : t("file_manager.search_placeholder", "Search files")
            }
            className="h-7 w-full rounded-[4px] border border-white/15 bg-black/40 pl-7 pr-6 text-xs text-neutral-100 placeholder-neutral-500 outline-none focus:border-[#007acc]"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setResult(null);
                inputRef.current?.focus();
              }}
              className="absolute right-1 inline-flex h-5 w-5 items-center justify-center rounded border-0 bg-transparent text-neutral-400 hover:text-white"
              title={t("common.clear_search", "Clear search")}
            >
              <X size={12} />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1">
          <div className="relative flex min-w-0 flex-1 items-center">
            <FolderSearch
              size={12}
              className="pointer-events-none absolute left-2 text-neutral-500"
            />
            <input
              value={scopePath}
              onChange={(event) => setScopePath(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void runSearch();
                }
              }}
              placeholder="/"
              title={t("file_manager.editor.search_scope", "Search directory")}
              className="h-6 w-full rounded-[4px] border border-white/10 bg-black/30 pl-6 pr-2 font-mono text-[11px] text-neutral-300 placeholder-neutral-500 outline-none focus:border-[#007acc]"
            />
          </div>
          {defaultScopePath && defaultScopePath !== scopePath && (
            <button
              type="button"
              onClick={() => setScopePath(defaultScopePath)}
              title={defaultScopePath}
              className="h-6 shrink-0 rounded-[4px] border border-white/10 bg-white/[0.04] px-1.5 text-[10px] text-neutral-300 hover:bg-white/[0.1] hover:text-white"
            >
              {t("file_manager.editor.scope_current", "Current")}
            </button>
          )}
        </div>

        <div className="flex items-center justify-between gap-1">
          <div className="inline-flex rounded-[4px] border border-white/10 bg-black/25 p-0.5 text-[10px]">
            <button
              type="button"
              onClick={() => setSearchContent(true)}
              className={`rounded-[3px] border-0 px-2 py-0.5 transition-colors ${
                searchContent
                  ? "bg-[#007acc] text-white"
                  : "bg-transparent text-neutral-400 hover:text-white"
              }`}
            >
              {t("file_manager.content", "Content")}
            </button>
            <button
              type="button"
              onClick={() => setSearchContent(false)}
              className={`rounded-[3px] border-0 px-2 py-0.5 transition-colors ${
                !searchContent
                  ? "bg-[#007acc] text-white"
                  : "bg-transparent text-neutral-400 hover:text-white"
              }`}
            >
              {t("file_manager.editor.search_filename", "Filename")}
            </button>
          </div>
          <button
            type="button"
            disabled={searching || !query.trim()}
            onClick={() => void runSearch()}
            className="inline-flex h-6 items-center gap-1 rounded-[4px] border-0 bg-[#007acc] px-2.5 text-[11px] font-medium text-white transition-colors hover:bg-[#168ad8] disabled:opacity-40"
          >
            {searching ? <Loader2 size={11} className="animate-spin" /> : <Search size={11} />}
            {t("file_manager.search", "Search")}
          </button>
        </div>
      </div>

      {result && (
        <div className="flex items-center justify-between border-b border-white/[0.06] px-2.5 py-1 text-[10px] text-neutral-400">
          <span>
            <AnimatedNumber value={result.matches.length} />
            {result.limited ? "+" : ""} · <AnimatedNumber value={groups.length} />{" "}
            {t("file_manager.editor.files_count", "files")}
          </span>
          {groups.length > 0 && (
            <button
              type="button"
              onClick={() =>
                setCollapsedFiles((prev) =>
                  prev.size === groups.length
                    ? new Set()
                    : new Set(groups.map((g) => g.path)),
                )
              }
              className="border-0 bg-transparent p-0 text-[10px] text-neutral-400 hover:text-white"
            >
              {collapsedFiles.size === groups.length
                ? t("file_manager.editor.expand_all", "Expand")
                : t("file_manager.editor.collapse_all", "Collapse")}
            </button>
          )}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-auto p-1">
        {searching && !result ? (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-neutral-400">
            <Loader2 size={14} className="animate-spin text-[#55a7e0]" />
            <span>{t("loading", "Loading...")}</span>
          </div>
        ) : !result ? (
          <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center text-xs text-neutral-500">
            <FileText size={24} strokeWidth={1.25} className="opacity-60" />
            <span>
              {t(
                "file_manager.editor.search_hint",
                "Press Enter to search across remote files",
              )}
            </span>
          </div>
        ) : groups.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-neutral-500">
            {t("file_manager.no_results", "No results")}
          </div>
        ) : (
          groups.map((group) => {
            const isCollapsed = collapsedFiles.has(group.path);
            const hasLineMatches = group.matches.some((m) => m.line > 0 || Boolean(m.text));
            return (
              <div key={group.path} className="mb-0.5">
                <button
                  type="button"
                  onClick={() => {
                    if (hasLineMatches) {
                      toggleGroup(group.path);
                    } else if (!group.isDir) {
                      onOpenMatch(group.path, 1);
                    }
                  }}
                  title={group.path}
                  className="flex w-full items-center gap-1 rounded-[4px] border-0 bg-transparent px-1.5 py-1 text-left text-xs text-[#e0e0e0] transition-colors hover:bg-white/[0.08]"
                >
                  {hasLineMatches ? (
                    isCollapsed ? (
                      <ChevronRight size={12} className="shrink-0 text-neutral-400" />
                    ) : (
                      <ChevronDown size={12} className="shrink-0 text-neutral-400" />
                    )
                  ) : (
                    <span className="w-3 shrink-0" />
                  )}
                  <FileTypeIcon name={group.name} isDir={group.isDir} size={14} />
                  <span className="truncate font-medium">{group.name}</span>
                  <span className="min-w-0 flex-1 truncate text-[10px] text-neutral-500">
                    {group.dir}
                  </span>
                  <span className="shrink-0 rounded-full bg-white/[0.08] px-1.5 text-[10px] tabular-nums text-neutral-400">
                    {group.matches.length}
                  </span>
                </button>
                {hasLineMatches && !isCollapsed && (
                  <div className="ml-3 border-l border-white/[0.08] pl-1.5">
                    {group.matches.map((match, idx) => (
                      <button
                        key={`${match.path}:${match.line}:${idx}`}
                        type="button"
                        onClick={() => onOpenMatch(group.path, Math.max(match.line, 1))}
                        className="flex w-full items-baseline gap-1.5 rounded-[4px] border-0 bg-transparent px-1.5 py-0.5 text-left text-[11px] text-neutral-300 transition-colors hover:bg-white/[0.08] hover:text-white"
                      >
                        {match.line > 0 && (
                          <span className="w-8 shrink-0 text-right font-mono text-[10px] tabular-nums text-neutral-500">
                            {match.line}
                          </span>
                        )}
                        <span className="min-w-0 flex-1 truncate font-mono">
                          <HighlightSnippet
                            text={match.text?.trim() || group.name}
                            query={submittedQuery}
                          />
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

export default WorkbenchSearchPanel;
