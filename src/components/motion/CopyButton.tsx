import React from "react";
import { Check, Copy } from "lucide-react";
import { AnimatePresence, motion, type Variants } from "motion/react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { MotionButton, MotionIconButton } from "@/components/ui/motion-radix";
import { BLUR_SWAP_MOTION, CONTROL_MOTION } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { MorphText } from "./layout";
import { useKmReducedMotion } from "./MotionProvider";

const COPY_ICON_VARIANTS: Variants = {
  initial: (reduced: boolean) =>
    reduced
      ? { opacity: 0 }
      : {
          opacity: 0,
          scale: 0.65,
          filter: `blur(${BLUR_SWAP_MOTION.radius}px)`,
        },
  animate: (reduced: boolean) =>
    reduced
      ? { opacity: 1, transition: { duration: 0 } }
      : {
          opacity: 1,
          scale: 1,
          filter: "blur(0px)",
          transition: {
            scale: CONTROL_MOTION.transition,
            opacity: BLUR_SWAP_MOTION.fade,
            filter: BLUR_SWAP_MOTION.fade,
          },
          transitionEnd: { filter: "none" },
        },
  exit: (reduced: boolean) =>
    reduced
      ? { opacity: 0, transition: { duration: 0 } }
      : {
          opacity: 0,
          scale: 0.72,
          filter: `blur(${BLUR_SWAP_MOTION.radius}px)`,
          transition: {
            scale: BLUR_SWAP_MOTION.exitFade,
            opacity: BLUR_SWAP_MOTION.exitFade,
            filter: BLUR_SWAP_MOTION.exitFade,
          },
        },
};

type BaseButtonProps = Omit<
  React.ComponentPropsWithoutRef<typeof MotionButton>,
  "children" | "onCopy"
>;

export interface CopyButtonProps extends BaseButtonProps {
  /** 要复制的文本，或惰性求值函数（如动态拼接的命令） */
  text: string | (() => string);
  /** 仅图标模式：渲染为 MotionIconButton */
  iconOnly?: boolean;
  /** 未复制时的文案，默认 common.copy */
  label?: React.ReactNode;
  /** 已复制时的文案，默认 common.copied */
  copiedLabel?: React.ReactNode;
  /** 图标像素尺寸，默认 14 */
  iconSize?: number;
  /** 成功 toast 文案；传 false 禁用 toast */
  toastSuccess?: string | false;
  /** 失败 toast 文案；传 false 禁用 toast */
  toastError?: string | false;
  /** 已复制反馈保持时长（毫秒），默认 2000 */
  resetMs?: number;
  /** 复制状态变化回调，可用于驱动外部代码块的 .km-copy-flash 扫光 */
  onCopiedChange?: (copied: boolean) => void;
}

/**
 * 统一的「复制」按钮原语（control + feedback）：
 * - 图标 Copy <-> Check 带微缩 + 2px 柔焦切换；
 * - 文案通过 MorphText 弹簧伸缩宽度，不跳宽；
 * - 支持 iconOnly / 全宽按钮 / 外部代码块高亮扫光联动。
 */
export const CopyButton = React.forwardRef<HTMLButtonElement, CopyButtonProps>(
  (
    {
      text,
      iconOnly = false,
      label,
      copiedLabel,
      iconSize = 14,
      toastSuccess,
      toastError,
      resetMs = 2000,
      onCopiedChange,
      onClick,
      disabled,
      variant,
      className,
      "aria-label": ariaLabel,
      ...rest
    },
    ref,
  ) => {
    const { t } = useTranslation();
    const reduced = useKmReducedMotion();
    const [copied, setCopied] = React.useState(false);
    const timerRef = React.useRef<number | null>(null);
    const onCopiedChangeRef = React.useRef(onCopiedChange);
    onCopiedChangeRef.current = onCopiedChange;

    const stringText = typeof text === "string" ? text : null;
    React.useEffect(() => {
      if (stringText === null) return;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setCopied(false);
      onCopiedChangeRef.current?.(false);
    }, [stringText]);

    React.useEffect(() => {
      return () => {
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current);
          timerRef.current = null;
        }
      };
    }, []);

    const handleClick = async (event: React.MouseEvent<HTMLButtonElement>) => {
      onClick?.(event);
      if (event.defaultPrevented || disabled) return;

      const value = typeof text === "function" ? text() : text;
      try {
        await navigator.clipboard.writeText(value);
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current);
        }
        setCopied(true);
        onCopiedChangeRef.current?.(true);
        if (toastSuccess !== false) {
          toast.success(toastSuccess ?? t("common.copied", "Copied"));
        }
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          setCopied(false);
          onCopiedChangeRef.current?.(false);
        }, resetMs);
      } catch {
        if (toastError !== false) {
          toast.error(toastError ?? t("common.copy_failed", "Failed to copy"));
        }
      }
    };

    const isSolid = variant === undefined || variant === "solid" || variant === "classic";
    const resolvedLabel = label ?? t("common.copy", "Copy");
    const resolvedCopiedLabel = copiedLabel ?? t("common.copied", "Copied");

    const iconNode = (
      <span
        aria-hidden="true"
        className="relative inline-flex shrink-0 items-center justify-center"
        style={{ width: iconSize, height: iconSize }}
      >
        <AnimatePresence mode="popLayout" initial={false} custom={reduced}>
          {copied ? (
            <motion.span
              key="check"
              custom={reduced}
              variants={COPY_ICON_VARIANTS}
              initial="initial"
              animate="animate"
              exit="exit"
              className={cn(
                "inline-flex items-center justify-center",
                !isSolid && "text-[var(--green-10)]",
              )}
            >
              <Check size={iconSize} strokeWidth={2.25} />
            </motion.span>
          ) : (
            <motion.span
              key="copy"
              custom={reduced}
              variants={COPY_ICON_VARIANTS}
              initial="initial"
              animate="animate"
              exit="exit"
              className="inline-flex items-center justify-center"
            >
              <Copy size={iconSize} />
            </motion.span>
          )}
        </AnimatePresence>
      </span>
    );

    if (iconOnly) {
      const iconProps = rest as Omit<
        React.ComponentPropsWithoutRef<typeof MotionIconButton>,
        "children" | "onCopy"
      >;
      return (
        <MotionIconButton
          ref={ref}
          type="button"
          variant={variant}
          disabled={disabled}
          whileTap={disabled ? undefined : CONTROL_MOTION.tap}
          transition={CONTROL_MOTION.transition}
          className={className}
          aria-label={ariaLabel ?? t("common.copy", "Copy")}
          onClick={(e) => void handleClick(e)}
          {...iconProps}
        >
          {iconNode}
        </MotionIconButton>
      );
    }

    return (
      <MotionButton
        ref={ref}
        type="button"
        variant={variant}
        disabled={disabled}
        whileTap={disabled ? undefined : CONTROL_MOTION.tap}
        transition={CONTROL_MOTION.transition}
        className={className}
        aria-label={ariaLabel}
        onClick={(e) => void handleClick(e)}
        {...rest}
      >
        {iconNode}
        <MorphText
          swapKey={copied ? "copied" : "idle"}
          direction={copied ? 1 : -1}
        >
          {copied ? resolvedCopiedLabel : resolvedLabel}
        </MorphText>
      </MotionButton>
    );
  },
);
CopyButton.displayName = "CopyButton";

export default CopyButton;
