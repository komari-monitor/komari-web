import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Code2, Files, Search, SquareTerminal, X } from "lucide-react";
import { motion } from "motion/react";
import { useTranslation } from "react-i18next";
import Loading from "@/components/loading";
import { MOTION_DURATION, MOTION_EASE, MOTION_SPRING } from "@/lib/motion";

interface WorkbenchLoadingShellProps {
  title?: string;
  onClose?: () => void;
}

/**
 * 工作台懒加载期间的即时外壳（1 帧内可见）：
 * 与 FileEditorDialog 同尺寸同视觉锚点，弱网下点击“打开工作台”或双击文件立刻弹出，
 * 避免 <Suspense fallback={null}> 造成的“点了没反应”假死感，且支持随时关闭或按 Esc 取消。
 */
export function WorkbenchLoadingShell({
  title,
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
        {/* 顶部细进度条，给出清晰的持续加载反馈 */}
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 z-20 h-[2px] origin-left bg-[#55a7e0]"
          initial={{ scaleX: 0.08, opacity: 0.9 }}
          animate={{ scaleX: [0.15, 0.72, 0.92] }}
          transition={{ duration: 2.6, ease: MOTION_EASE.out }}
        />

        {/* 标题栏 */}
        <div className="flex h-9 shrink-0 items-center border-b border-[#2b2b2b] bg-[#202020] pl-3">
          <Code2 size={16} className="mr-2 text-[#55a7e0]" />
          <span className="min-w-0 flex-1 truncate text-xs font-medium text-[#eeeeee]">
            {title || t("file_manager.editor.title", "File editor")}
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

        {/* 菜单栏占位 */}
        <div className="flex h-8 shrink-0 items-center gap-3 border-b border-[#2b2b2b] bg-[#181818] px-3">
          <span className="h-2.5 w-8 rounded bg-white/[0.08]" />
          <span className="h-2.5 w-8 rounded bg-white/[0.08]" />
          <span className="h-2.5 w-8 rounded bg-white/[0.08]" />
        </div>

        {/* 主体骨架：左侧活动栏 + 资源管理器骨架 + 中央加载指示 */}
        <div className="flex min-h-0 flex-1">
          <div className="flex w-10 shrink-0 flex-col items-center gap-3 border-r border-[#2b2b2b] bg-[#161616] py-3 text-neutral-600">
            <Files size={18} strokeWidth={1.6} />
            <Search size={18} strokeWidth={1.6} />
            <div className="mt-auto">
              <SquareTerminal size={17} strokeWidth={1.6} />
            </div>
          </div>
          <div className="hidden w-[250px] shrink-0 flex-col gap-2.5 border-r border-[#2b2b2b] bg-[#181818] p-3 md:flex">
            <span className="h-2.5 w-20 rounded bg-white/[0.09]" />
            {[72, 56, 84, 64, 78, 50, 68].map((w, idx) => (
              <span
                key={idx}
                className="h-3 animate-pulse rounded bg-white/[0.06]"
                style={{ width: `${w}%`, animationDelay: `${idx * 60}ms` }}
              />
            ))}
          </div>
          <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-3 bg-[#1e1e1e] text-neutral-400">
            <Loading compact />
            <span className="text-xs text-neutral-300">
              {t("file_manager.editor.loading_workbench", "Loading workbench...")}
            </span>
          </div>
        </div>

        {/* 状态栏占位 */}
        <div className="h-6 shrink-0 bg-[#007acc]/80" />
      </div>
    </motion.div>,
    document.body,
  );
}

export default WorkbenchLoadingShell;
