import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Code2, Loader2, X } from "lucide-react";
import { motion } from "motion/react";
import { useTranslation } from "react-i18next";
import { MOTION_DURATION, MOTION_EASE, MOTION_SPRING } from "@/lib/motion";

interface WorkbenchLoadingShellProps {
  title?: string;
  windowMode?: boolean;
  onClose?: () => void;
}

/**
 * 工作台懒加载期间的轻量占位外壳：
 * - windowMode 下直接内联在桌面窗口内渲染，不再全屏 portal 遮挡桌面；
 * - 去掉笨重的居中转圈与文案，改用顶部细进度条 + 轻提示。
 */
export function WorkbenchLoadingShell({
  title,
  windowMode = false,
  onClose,
}: WorkbenchLoadingShellProps) {
  const { t } = useTranslation();

  useEffect(() => {
    if (!onClose) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const progressBar = (
    <motion.div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-0 z-20 h-[2px] origin-left bg-[#55a7e0]"
      initial={{ scaleX: 0.08, opacity: 0.9 }}
      animate={{ scaleX: [0.15, 0.72, 0.92] }}
      transition={{ duration: 2.2, ease: MOTION_EASE.out }}
    />
  );

  if (windowMode) {
    return (
      <div
        data-workbench-loading="true"
        role="status"
        aria-busy="true"
        aria-label={title || t("file_manager.editor.loading_workbench", "Loading workbench...")}
        className="relative flex h-full w-full flex-col bg-[#1e1e1e] text-[#cccccc]"
      >
        {progressBar}
        <div className="flex h-8 shrink-0 items-center justify-between border-b border-[#2b2b2b] bg-[#181818] px-3 text-[11px] text-neutral-400">
          <span className="inline-flex min-w-0 items-center gap-2">
            <Code2 size={14} className="shrink-0 text-[#55a7e0]" />
            <span className="truncate">{title || t("file_manager.editor.title", "File editor")}</span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1.5 text-neutral-300">
            <Loader2 size={12} className="animate-spin text-[#55a7e0]" />
            <span>{t("file_manager.editor.loading_editor", "Loading...")}</span>
          </span>
        </div>
        <div className="min-h-0 flex-1 bg-[#1e1e1e]" />
      </div>
    );
  }

  if (typeof document === "undefined") return null;

  return createPortal(
    <motion.div
      initial={{ opacity: 0, scale: 0.985 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{
        scale: MOTION_SPRING.snappy,
        opacity: { duration: MOTION_DURATION.fast, ease: MOTION_EASE.standard },
      }}
      className="km-file-editor !fixed !m-0 !max-w-none overflow-hidden !rounded-[6px] !border !border-[#555] !bg-[#181818] !p-0 !shadow-2xl"
      style={{
        inset: "3vh 2vw",
        width: "96vw",
        height: "94vh",
        maxWidth: "none",
        maxHeight: "none",
      }}
      role="dialog"
      aria-busy="true"
      aria-label={title || t("file_manager.editor.loading_workbench", "Loading workbench...")}
    >
      <div className="relative flex h-full min-h-0 flex-col text-[#cccccc]">
        {progressBar}

        <div className="flex h-9 shrink-0 items-center border-b border-[#2b2b2b] bg-[#202020] pl-3">
          <Code2 size={16} className="mr-2 text-[#55a7e0]" />
          <span className="min-w-0 flex-1 truncate text-xs font-medium text-[#eeeeee]">
            {title || t("file_manager.editor.title", "File editor")}
          </span>
          <span className="mr-2 inline-flex items-center gap-1.5 text-[11px] text-neutral-400">
            <Loader2 size={12} className="animate-spin text-[#55a7e0]" />
            <span>{t("file_manager.editor.loading_editor", "Loading...")}</span>
          </span>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title={t("common.close", "Close")}
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center border-0 bg-transparent text-[#bdbdbd] transition-colors hover:bg-[#c42b1c] hover:text-white"
            >
              <X size={16} />
            </button>
          )}
        </div>

        <div className="min-h-0 flex-1 bg-[#1e1e1e]" />
        <div className="h-6 shrink-0 bg-[#007acc]/80" />
      </div>
    </motion.div>,
    document.body,
  );
}

export default WorkbenchLoadingShell;
