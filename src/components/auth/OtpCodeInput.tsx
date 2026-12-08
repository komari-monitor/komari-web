import React from "react";
import { AnimatePresence, motion, useAnimationControls } from "motion/react";
import { useKmReducedMotion } from "@/components/motion/MotionProvider";
import { MOTION_EASE, MOTION_SPRING } from "@/lib/motion";
import { cn } from "@/lib/utils";

type OtpCodeInputProps = {
  value: string;
  onChange: (value: string) => void;
  onComplete?: (code: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
  invalid?: boolean;
  verified?: boolean;
  errorKey?: number | string;
  id?: string;
  name?: string;
  className?: string;
};

const SLOT_COUNT = 6;

export default function OtpCodeInput({
  value,
  onChange,
  onComplete,
  disabled = false,
  autoFocus = false,
  invalid = false,
  verified = false,
  errorKey,
  id,
  name,
  className,
}: OtpCodeInputProps) {
  const uid = React.useId();
  const reduced = useKmReducedMotion();
  const shakeControls = useAnimationControls();
  const inputRefs = React.useRef<Array<HTMLInputElement | null>>([]);
  const [focusedIndex, setFocusedIndex] = React.useState<number | null>(null);
  const digits = value.replace(/\D/g, "").slice(0, SLOT_COUNT);

  const onCompleteRef = React.useRef(onComplete);
  React.useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  const lastCompletedRef = React.useRef("");
  React.useEffect(() => {
    if (digits.length < SLOT_COUNT) {
      lastCompletedRef.current = "";
    }
  }, [digits]);

  const prevErrorRef = React.useRef<{ invalid: boolean; errorKey: number | string | undefined }>({
    invalid: false,
    errorKey: undefined,
  });

  React.useEffect(() => {
    const prev = prevErrorRef.current;
    const turnedInvalid = invalid && !prev.invalid;
    const keyChanged =
      errorKey !== undefined &&
      errorKey !== prev.errorKey &&
      Boolean(errorKey);

    prevErrorRef.current = { invalid, errorKey };

    if (keyChanged) {
      lastCompletedRef.current = "";
    }

    if ((turnedInvalid || keyChanged) && !reduced) {
      void shakeControls.start({
        x: [0, -7, 6, -4, 2, 0],
        transition: { duration: 0.36, ease: MOTION_EASE.emphasized },
      });
    }
  }, [invalid, errorKey, reduced, shakeControls]);

  React.useEffect(() => {
    if (autoFocus && !disabled) {
      inputRefs.current[0]?.focus();
    }
  }, [autoFocus, disabled]);

  const focusSlot = (index: number) => {
    const clamped = Math.max(0, Math.min(SLOT_COUNT - 1, index));
    inputRefs.current[clamped]?.focus();
    inputRefs.current[clamped]?.select();
  };

  const commitDigits = (next: string) => {
    const clean = next.replace(/\D/g, "").slice(0, SLOT_COUNT);
    onChange(clean);
    if (clean.length === SLOT_COUNT && !disabled) {
      if (lastCompletedRef.current !== clean) {
        lastCompletedRef.current = clean;
        onCompleteRef.current?.(clean);
      }
    } else if (clean.length < SLOT_COUNT) {
      lastCompletedRef.current = "";
    }
  };

  const handleChange = (index: number, raw: string) => {
    const clean = raw.replace(/\D/g, "");
    if (!clean) {
      if (index < digits.length) {
        const next = digits.slice(0, index) + digits.slice(index + 1);
        commitDigits(next);
      }
      return;
    }

    // Handle full autofill / multi-character paste via onChange
    if (clean.length >= SLOT_COUNT) {
      const full = clean.slice(0, SLOT_COUNT);
      commitDigits(full);
      focusSlot(SLOT_COUNT - 1);
      return;
    }

    const chars = digits.split("");
    const insertAt = Math.min(index, chars.length);
    if (clean.length === 1) {
      chars[insertAt] = clean;
      const next = chars.join("").slice(0, SLOT_COUNT);
      commitDigits(next);
      if (insertAt + 1 < SLOT_COUNT) {
        focusSlot(insertAt + 1);
      }
      return;
    }

    for (let offset = 0; offset < clean.length && insertAt + offset < SLOT_COUNT; offset++) {
      chars[insertAt + offset] = clean[offset];
    }
    const next = chars.join("").slice(0, SLOT_COUNT);
    commitDigits(next);
    focusSlot(Math.min(insertAt + clean.length, SLOT_COUNT - 1));
  };

  const handleKeyDown = (index: number, event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Backspace") {
      event.preventDefault();
      if (index < digits.length) {
        const next = digits.slice(0, index) + digits.slice(index + 1);
        commitDigits(next);
        focusSlot(index);
      } else if (digits.length > 0) {
        const target = Math.min(index - 1, digits.length - 1);
        const next = digits.slice(0, target) + digits.slice(target + 1);
        commitDigits(next);
        focusSlot(target);
      }
      return;
    }
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      focusSlot(index - 1);
      return;
    }
    if (event.key === "ArrowRight") {
      event.preventDefault();
      focusSlot(index + 1);
    }
  };

  const handlePaste = (event: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData("text").replace(/\D/g, "").slice(0, SLOT_COUNT);
    if (!pasted) return;
    event.preventDefault();
    commitDigits(pasted);
    focusSlot(Math.min(pasted.length, SLOT_COUNT - 1));
  };

  const renderSlot = (index: number) => {
    const char = digits[index] ?? "";
    const isFocused = focusedIndex === index;
    return (
      <div
        key={index}
        className={cn(
          "relative flex h-11 w-9 sm:w-10 items-center justify-center rounded-[var(--radius-3)] transition-colors",
          "bg-[var(--color-surface)] shadow-[inset_0_0_0_1px_var(--gray-a6)]",
          char && !invalid && !verified && "shadow-[inset_0_0_0_1px_var(--gray-a8)]",
          invalid && "bg-[var(--red-a2)] shadow-[inset_0_0_0_1px_var(--red-a8)]",
          verified && !invalid && "bg-[var(--green-a2)] shadow-[inset_0_0_0_1px_var(--green-a8)]",
          disabled && "opacity-50",
        )}
      >
        {isFocused && !disabled ? (
          <motion.span
            layoutId={`otp-active-${uid}`}
            transition={reduced ? { duration: 0 } : MOTION_SPRING.snappy}
            className={cn(
              "pointer-events-none absolute inset-0 rounded-[var(--radius-3)] ring-2",
              invalid
                ? "ring-[var(--red-8)] bg-[var(--red-a2)]"
                : "ring-[var(--accent-8)] bg-[var(--accent-a2)]",
            )}
          />
        ) : null}
        <input
          ref={(el) => {
            inputRefs.current[index] = el;
          }}
          id={index === 0 ? id : undefined}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete={index === 0 ? "one-time-code" : "off"}
          maxLength={SLOT_COUNT}
          disabled={disabled}
          value={char}
          aria-label={`Digit ${index + 1}`}
          onFocus={(e) => {
            setFocusedIndex(index);
            e.currentTarget.select();
          }}
          onBlur={() => {
            setFocusedIndex((prev) => (prev === index ? null : prev));
          }}
          onChange={(e) => handleChange(index, e.target.value)}
          onKeyDown={(e) => handleKeyDown(index, e)}
          onPaste={handlePaste}
          className="relative z-10 h-full w-full cursor-text bg-transparent text-center font-mono text-base font-semibold text-transparent caret-transparent outline-none selection:bg-[var(--accent-a4)] disabled:cursor-not-allowed"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center font-mono text-base font-semibold text-[var(--gray-12)]"
        >
          <AnimatePresence mode="popLayout" initial={false}>
            {char ? (
              <motion.span
                key={`${index}-${char}`}
                initial={reduced ? { opacity: 0 } : { scale: 0.55, opacity: 0, y: 4 }}
                animate={reduced ? { opacity: 1 } : { scale: 1, opacity: 1, y: 0 }}
                exit={reduced ? { opacity: 0 } : { scale: 0.7, opacity: 0 }}
                transition={reduced ? { duration: 0 } : MOTION_SPRING.pop}
              >
                {char}
              </motion.span>
            ) : isFocused && !disabled ? (
              <motion.span
                key="caret-dot"
                initial={{ opacity: 0, scale: 0.6 }}
                animate={{ opacity: 0.5, scale: 1 }}
                exit={{ opacity: 0, scale: 0.6 }}
                transition={reduced ? { duration: 0 } : MOTION_SPRING.snappy}
                className="h-1.5 w-1.5 rounded-full bg-[var(--accent-9)]"
              />
            ) : null}
          </AnimatePresence>
        </div>
      </div>
    );
  };

  return (
    <motion.div
      animate={shakeControls}
      className={cn("inline-flex items-center gap-1.5", className)}
    >
      {name ? <input type="hidden" name={name} value={digits} /> : null}
      <div className="flex items-center gap-1.5">
        {renderSlot(0)}
        {renderSlot(1)}
        {renderSlot(2)}
      </div>
      <span className="px-0.5 text-sm font-medium text-[var(--gray-8)] select-none" aria-hidden>
        -
      </span>
      <div className="flex items-center gap-1.5">
        {renderSlot(3)}
        {renderSlot(4)}
        {renderSlot(5)}
      </div>
    </motion.div>
  );
}
