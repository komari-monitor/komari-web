import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { HoverCard } from "@radix-ui/themes";
import { Check, ChevronDown, ChevronUp, Copy } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { getOSImage } from "@/utils/osImageHelper";
import type { TerminalShellInfo } from "./shellIntegration";

const DETAILS_STORAGE_KEY = "komari_terminal_tab_tooltip_details";

const readSavedShowDetails = (): boolean => {
  try {
    return localStorage.getItem(DETAILS_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
};

interface TerminalTabTooltipProps {
  children: ReactNode;
  disabled?: boolean;
  side?: "top" | "bottom" | "left" | "right";
  displayTitle: string;
  serverName?: string;
  serverOs?: string;
  shortcutNum: number | null;
  latencyMs?: number;
  shellInfo?: TerminalShellInfo;
}

const TerminalTabTooltip = ({
  children,
  disabled = false,
  side = "bottom",
  displayTitle,
  serverName,
  serverOs,
  shortcutNum,
  latencyMs,
  shellInfo,
}: TerminalTabTooltipProps) => {
  const { t } = useTranslation();
  const [showDetails, setShowDetails] = useState<boolean>(readSavedShowDetails);
  const [copiedCwd, setCopiedCwd] = useState(false);

  useEffect(() => {
    if (!copiedCwd) return;
    const timer = window.setTimeout(() => setCopiedCwd(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copiedCwd]);

  const toggleDetails = () => {
    setShowDetails((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(DETAILS_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // 忽略隐私模式下 localStorage 写入失败
      }
      return next;
    });
  };

  const handleCopyCwd = async () => {
    const cwd = shellInfo?.cwd;
    if (!cwd) return;
    try {
      await navigator.clipboard.writeText(cwd);
      setCopiedCwd(true);
    } catch {
      toast.error(
        t("terminal.copy_failed", "复制失败，请尝试浏览器的复制快捷键。"),
      );
    }
  };

  const quality = shellInfo?.quality ?? "none";
  const qualityLabel =
    quality === "rich"
      ? t("terminal.hover.quality_rich", "丰富")
      : quality === "basic"
        ? t("terminal.hover.quality_basic", "基础")
        : t("terminal.hover.quality_none", "未启用");
  const qualityClassName =
    quality === "rich"
      ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-300"
      : quality === "basic"
        ? "border-sky-500/35 bg-sky-500/15 text-sky-300"
        : "border-neutral-600/60 bg-neutral-700/40 text-neutral-300";

  const latencyClassName =
    latencyMs === undefined
      ? ""
      : latencyMs < 100
        ? "text-emerald-400"
        : latencyMs < 250
          ? "text-amber-400"
          : "text-rose-400";

  const meta = shellInfo?.meta;
  const seen = shellInfo?.seenSequences ?? [];
  const hasAnyDetails = Boolean(
    meta?.pid || meta?.cmdline || meta?.fgProcess || seen.length > 0,
  );
  const shellBasename = meta?.shell
    ? meta.shell.replace(/\\/g, "/").split("/").pop()
    : undefined;

  return (
    <HoverCard.Root
      open={disabled ? false : undefined}
      openDelay={260}
      closeDelay={120}
    >
      <HoverCard.Trigger>{children}</HoverCard.Trigger>
      <HoverCard.Content
        side={side}
        align="start"
        sideOffset={6}
        collisionPadding={10}
        maxWidth="360px"
        className="!rounded-[8px] !border !border-[#3a3a3c] !bg-[#202022] !p-3 !text-xs !text-[#d4d4d4] !shadow-[0_12px_32px_rgba(0,0,0,0.65)]"
        onClick={(event) => event.stopPropagation()}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className="flex min-w-[240px] max-w-[336px] flex-col gap-2">
          {/* 标题栏 */}
          <div className="flex items-start justify-between gap-2 border-b border-white/10 pb-2">
            <div className="flex min-w-0 items-center gap-2">
              {serverOs !== undefined && (
                <img
                  src={getOSImage(serverOs)}
                  alt=""
                  draggable={false}
                  className="h-4 w-4 shrink-0 object-contain"
                />
              )}
              <div className="min-w-0">
                <div className="truncate text-[12px] font-semibold text-white">
                  {displayTitle}
                </div>
                {serverName && serverName !== displayTitle && (
                  <div className="truncate text-[11px] text-neutral-400">
                    {serverName}
                  </div>
                )}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {latencyMs !== undefined && (
                <span
                  className={`rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${latencyClassName}`}
                >
                  {latencyMs}ms
                </span>
              )}
              {shortcutNum !== null && (
                <kbd className="rounded border border-white/15 bg-black/30 px-1.5 py-0.5 font-mono text-[10px] text-neutral-300">
                  Ctrl+Alt+{shortcutNum}
                </kbd>
              )}
            </div>
          </div>

          {/* 核心状态摘要 */}
          <div className="flex flex-col gap-1.5 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-neutral-400">
                {t("terminal.hover.shell_integration", "Shell 集成")}
              </span>
              <div className="flex items-center gap-1.5">
                {shellBasename && (
                  <span className="font-mono text-[11px] text-neutral-300">
                    {shellBasename}
                  </span>
                )}
                <span
                  className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium leading-none ${qualityClassName}`}
                >
                  {qualityLabel}
                </span>
              </div>
            </div>

            {shellInfo?.cwd && (
              <div className="flex items-center justify-between gap-2">
                <span className="shrink-0 text-neutral-400">
                  {t("terminal.hover.cwd", "当前工作目录")}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void handleCopyCwd();
                  }}
                  title={t("terminal.hover.copy_cwd", "点击复制当前工作目录")}
                  className="group/copy inline-flex min-w-0 max-w-[215px] cursor-pointer items-center gap-1 rounded border border-white/10 bg-black/30 px-1.5 py-0.5 font-mono text-[11px] text-[#e5e5e5] transition-colors hover:border-sky-500/50 hover:text-white"
                >
                  <span className="truncate">{shellInfo.cwd}</span>
                  {copiedCwd ? (
                    <Check
                      size={11}
                      className="shrink-0 text-emerald-400"
                      aria-hidden="true"
                    />
                  ) : (
                    <Copy
                      size={11}
                      className="shrink-0 text-neutral-400 transition-colors group-hover/copy:text-sky-300"
                      aria-hidden="true"
                    />
                  )}
                </button>
              </div>
            )}

            {shellInfo?.promptInput && (
              <div className="flex items-center justify-between gap-2">
                <span className="shrink-0 text-neutral-400">
                  {t("terminal.hover.prompt_input", "Prompt input")}
                </span>
                <code className="max-w-[215px] truncate rounded border border-white/10 bg-black/30 px-1.5 py-0.5 font-mono text-[11px] text-[#e5e5e5]">
                  {shellInfo.promptInput}
                </code>
              </div>
            )}

            {(shellInfo?.lastExitCode !== undefined ||
              shellInfo?.isCommandRunning) && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-400">
                  {t("terminal.hover.command_status", "命令状态")}
                </span>
                {shellInfo.isCommandRunning ? (
                  <span className="inline-flex items-center gap-1.5 text-sky-300">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-400" />
                    {t("terminal.hover.running", "运行中")}
                    {meta?.fgProcess ? ` (${meta.fgProcess})` : ""}
                  </span>
                ) : (
                  <span
                    className={`rounded border px-1.5 py-0.5 font-mono text-[10px] leading-none ${
                      shellInfo.lastExitCode === 0
                        ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-300"
                        : "border-rose-500/35 bg-rose-500/15 text-rose-300"
                    }`}
                  >
                    {t("terminal.hover.exit_code", "退出码 {{code}}", {
                      code: shellInfo.lastExitCode,
                    })}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* 展开后的详细信息（PID、命令行、Seen sequences） */}
          {showDetails && hasAnyDetails && (
            <div className="flex flex-col gap-1.5 border-t border-white/10 pt-2 text-[11px]">
              {meta?.pid !== undefined && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-neutral-400">
                    {t("terminal.hover.pid", "进程 ID (PID)")}
                  </span>
                  <span className="font-mono text-[#e5e5e5]">
                    {meta.pid}
                    {meta.fgProcess && (
                      <span className="text-neutral-400">
                        {" "}
                        · {meta.fgProcess}
                        {meta.fgPid && meta.fgPid !== meta.pid
                          ? ` (${meta.fgPid})`
                          : ""}
                      </span>
                    )}
                  </span>
                </div>
              )}

              {meta?.cmdline && (
                <div className="flex flex-col gap-1">
                  <span className="text-neutral-400">
                    {t("terminal.hover.cmdline", "命令行")}
                  </span>
                  <code className="break-all rounded border border-white/10 bg-black/35 px-2 py-1 font-mono text-[10px] leading-4 text-neutral-200">
                    {meta.cmdline}
                  </code>
                </div>
              )}

              {seen.length > 0 && (
                <div className="flex items-center justify-between gap-2">
                  <span className="shrink-0 text-neutral-400">
                    {t("terminal.hover.seen_sequences", "Seen sequences")}
                  </span>
                  <div className="flex flex-wrap justify-end gap-1">
                    {seen.map((seq) => (
                      <kbd
                        key={seq}
                        className="rounded border border-white/15 bg-black/35 px-1.5 py-0.5 font-mono text-[10px] text-neutral-200"
                      >
                        {seq}
                      </kbd>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 底部折叠开关 */}
          {hasAnyDetails && (
            <div className="border-t border-white/10 pt-1.5">
              <button
                type="button"
                onClick={toggleDetails}
                className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[11px] text-sky-400 transition-colors hover:text-sky-300"
              >
                {showDetails ? (
                  <>
                    <ChevronUp size={12} aria-hidden="true" />
                    {t("terminal.hover.hide_details", "隐藏详细信息")}
                  </>
                ) : (
                  <>
                    <ChevronDown size={12} aria-hidden="true" />
                    {t("terminal.hover.show_details", "显示详细信息")}
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </HoverCard.Content>
    </HoverCard.Root>
  );
};

export default TerminalTabTooltip;
