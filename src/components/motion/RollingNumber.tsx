import React from "react";
import { AnimatePresence, motion, type Transition, type Variants } from "motion/react";
import {
  BLUR_SWAP_MOTION,
  FEEDBACK_MOTION,
  MOTION_EASE,
  MOTION_TRANSITION,
} from "@/lib/motion";
import { cn } from "@/lib/utils";
import { useKmReducedMotion } from "./MotionProvider";

type NumberToken = {
  key: string;
  char: string;
  isDigit: boolean;
};

type TokenizedNumber = {
  prefix: string;
  core: NumberToken[];
  suffix: string;
};

const DIGIT_RE = /[0-9]/;

/**
 * 将格式化后的数值拆分为前缀、核心数字（整数位从右按位权编号，小数位从左编号）、后缀。
 * 这样「9 -> 10」时个位 9 滚成 0、十位 1 在左侧展开；「16 -> 15」时十位 1 纹丝不动，只有个位滚下去。
 */
function tokenizeFormattedNumber(formatted: string, value: number): TokenizedNumber {
  let firstDigit = -1;
  let lastDigit = -1;
  for (let i = 0; i < formatted.length; i += 1) {
    if (DIGIT_RE.test(formatted[i])) {
      if (firstDigit === -1) firstDigit = i;
      lastDigit = i;
    }
  }

  if (firstDigit === -1) {
    return { prefix: formatted, core: [], suffix: "" };
  }

  const prefix = formatted.slice(0, firstDigit);
  const coreStr = formatted.slice(firstDigit, lastDigit + 1);
  const suffix = formatted.slice(lastDigit + 1);

  const decimalIdx = detectDecimalIndex(coreStr, value);
  const intPart = decimalIdx === -1 ? coreStr : coreStr.slice(0, decimalIdx);
  const decChar = decimalIdx === -1 ? "" : coreStr[decimalIdx];
  const fracPart = decimalIdx === -1 ? "" : coreStr.slice(decimalIdx + 1);

  // 整数部分从右往左分配位权键（int-0 为个位），进位/退位时其余位保持稳定
  const intTokens: NumberToken[] = [];
  let intPlace = 0;
  let grpPlace = 0;
  for (let i = intPart.length - 1; i >= 0; i -= 1) {
    const char = intPart[i];
    if (DIGIT_RE.test(char)) {
      intTokens.push({ key: `int-${intPlace}`, char, isDigit: true });
      intPlace += 1;
    } else {
      intTokens.push({ key: `grp-${grpPlace}`, char, isDigit: false });
      grpPlace += 1;
    }
  }
  intTokens.reverse();

  const core: NumberToken[] = [...intTokens];
  if (decChar) {
    core.push({ key: "dec", char: decChar, isDigit: false });
  }

  let fracPlace = 0;
  let fsepPlace = 0;
  for (let i = 0; i < fracPart.length; i += 1) {
    const char = fracPart[i];
    if (DIGIT_RE.test(char)) {
      core.push({ key: `frac-${fracPlace}`, char, isDigit: true });
      fracPlace += 1;
    } else {
      core.push({ key: `fsep-${fsepPlace}`, char, isDigit: false });
      fsepPlace += 1;
    }
  }

  return { prefix, core, suffix };
}

function detectDecimalIndex(coreStr: string, value: number): number {
  const lastDot = coreStr.lastIndexOf(".");
  const lastComma = coreStr.lastIndexOf(",");
  if (lastDot !== -1 && lastComma !== -1) {
    return Math.max(lastDot, lastComma);
  }
  const sep = lastDot !== -1 ? "." : lastComma !== -1 ? "," : "";
  if (!sep) return -1;

  const firstIdx = coreStr.indexOf(sep);
  const lastIdx = coreStr.lastIndexOf(sep);
  // 同一分隔符出现多次（如 1,234,567 或 1.234.567）必为千分位
  if (firstIdx !== lastIdx) return -1;

  const afterLen = coreStr.length - 1 - lastIdx;
  if (afterLen !== 3) return lastIdx;

  // 恰好 3 位在后：若前面超过 3 位数字（如 1000.000），或原值为小数 / 小于 1000，则视为小数点
  let beforeDigits = 0;
  for (let i = 0; i < lastIdx; i += 1) {
    if (DIGIT_RE.test(coreStr[i])) beforeDigits += 1;
  }
  if (beforeDigits > 3) return lastIdx;
  if (Number.isFinite(value) && (!Number.isInteger(value) || Math.abs(value) < 1000)) {
    return lastIdx;
  }
  return -1;
}

const createDigitVariants = (yTransition: Transition): Variants => ({
  enter: (direction: 1 | -1) => ({
    y: direction > 0 ? "82%" : "-82%",
    opacity: 0,
    filter: "blur(1.5px)",
  }),
  center: {
    y: "0%",
    opacity: 1,
    filter: "blur(0px)",
    transition: {
      y: yTransition,
      opacity: BLUR_SWAP_MOTION.fade,
      filter: BLUR_SWAP_MOTION.fade,
    },
    transitionEnd: { filter: "none" },
  },
  exit: (direction: 1 | -1) => ({
    y: direction > 0 ? "-82%" : "82%",
    opacity: 0,
    filter: "blur(1.5px)",
    transition: {
      y: yTransition,
      opacity: BLUR_SWAP_MOTION.exitFade,
      filter: BLUR_SWAP_MOTION.exitFade,
    },
  }),
});

const SLOT_WIDTH_TRANSITION: Transition = {
  width: FEEDBACK_MOTION.roll,
  opacity: MOTION_TRANSITION.fade,
};

const AFFIX_VARIANTS: Variants = {
  initial: { opacity: 0, filter: `blur(${BLUR_SWAP_MOTION.radius}px)` },
  animate: {
    opacity: 1,
    filter: "blur(0px)",
    transition: {
      opacity: BLUR_SWAP_MOTION.fade,
      filter: BLUR_SWAP_MOTION.fade,
    },
    transitionEnd: { filter: "none" },
  },
  exit: {
    opacity: 0,
    filter: `blur(${BLUR_SWAP_MOTION.radius}px)`,
    transition: {
      opacity: BLUR_SWAP_MOTION.exitFade,
      filter: BLUR_SWAP_MOTION.exitFade,
    },
  },
};

function RollingAffix({ text }: { text: string }) {
  return (
    <span className="relative inline-flex items-baseline">
      <AnimatePresence mode="popLayout" initial={false}>
        {text ? (
          <motion.span
            key={text}
            variants={AFFIX_VARIANTS}
            initial="initial"
            animate="animate"
            exit="exit"
            className="inline-block whitespace-pre"
          >
            {text}
          </motion.span>
        ) : null}
      </AnimatePresence>
    </span>
  );
}

/**
 * 垂直滚轮数字（Odometer）：
 * 仅发生变化的数位按增减方向上下滚动，附带轻微光学柔焦与上下边缘 mask 渐隐；
 * 进位/退位时新旧数位平滑伸缩宽度，前缀/单位切换时柔焦交接。
 */
export const AnimatedNumber = ({
  value,
  format,
  duration,
  decimals,
  className,
}: {
  value: number;
  format?: (value: number) => string;
  /** 可选：自定义数字滚动时长（秒，如 MOTION_DURATION.*）；不传则走默认弹簧 */
  duration?: number;
  /** 需要保留的小数位（百分比等场景）；不传则取整 */
  decimals?: number;
  className?: string;
}) => {
  const reduced = useKmReducedMotion();

  const [trend, setTrend] = React.useState<{ prev: number; direction: 1 | -1 }>({
    prev: value,
    direction: 1,
  });
  if (trend.prev !== value && Number.isFinite(value) && Number.isFinite(trend.prev)) {
    setTrend({
      prev: value,
      direction: value > trend.prev ? 1 : -1,
    });
  }
  const direction = trend.direction;

  const formatted = React.useMemo(() => {
    if (format) return format(value);
    if (!Number.isFinite(value)) return "0";
    return decimals !== undefined
      ? value.toFixed(decimals)
      : Math.round(value).toLocaleString();
  }, [value, format, decimals]);

  const tokens = React.useMemo(
    () => tokenizeFormattedNumber(formatted, value),
    [formatted, value],
  );

  const digitVariants = React.useMemo(
    () =>
      createDigitVariants(
        duration
          ? { duration, ease: MOTION_EASE.emphasized }
          : FEEDBACK_MOTION.roll,
      ),
    [duration],
  );

  if (reduced || tokens.core.length === 0) {
    return (
      <span
        className={className}
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        {formatted}
      </span>
    );
  }

  return (
    <span
      className={cn("km-rolling-number inline-flex items-baseline", className)}
      style={{ fontVariantNumeric: "tabular-nums" }}
    >
      {/* 屏幕阅读器读取完整连续数字，select-none 避免鼠标拖选复制出两份 */}
      <span className="sr-only select-none">{formatted}</span>
      <span aria-hidden="true" className="inline-flex items-baseline">
        <RollingAffix text={tokens.prefix} />
        <AnimatePresence initial={false}>
          {tokens.core.map((token) =>
            token.isDigit ? (
              <motion.span
                key={token.key}
                initial={{ width: 0, opacity: 0 }}
                animate={{ width: "auto", opacity: 1 }}
                exit={{ width: 0, opacity: 0 }}
                transition={SLOT_WIDTH_TRANSITION}
                className="km-rolling-digit-slot relative inline-flex justify-center overflow-hidden"
              >
                {/* 隐形基线撑杆：锁定精确单字符宽度与文字基线 */}
                <span className="invisible select-none" aria-hidden="true">
                  {token.char}
                </span>
                <AnimatePresence initial={false} custom={direction}>
                  <motion.span
                    key={token.char}
                    custom={direction}
                    variants={digitVariants}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    className="absolute inset-0 inline-flex items-center justify-center"
                  >
                    {token.char}
                  </motion.span>
                </AnimatePresence>
              </motion.span>
            ) : (
              <motion.span
                key={token.key}
                initial={{ width: 0, opacity: 0 }}
                animate={{ width: "auto", opacity: 1 }}
                exit={{ width: 0, opacity: 0 }}
                transition={SLOT_WIDTH_TRANSITION}
                className="inline-flex justify-center overflow-hidden whitespace-pre"
              >
                {token.char}
              </motion.span>
            ),
          )}
        </AnimatePresence>
        <RollingAffix text={tokens.suffix} />
      </span>
    </span>
  );
};

export default AnimatedNumber;
