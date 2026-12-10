import { AnimatedNumber } from "@/components/motion";
import { MOTION_DURATION, MOTION_EASE_CSS } from "@/lib/motion";

/** 在线率圆环 */
export const ProgressRing = ({
  percent,
  color,
  ariaLabel,
}: {
  percent: number;
  color: "green" | "red" | "orange" | "gray";
  ariaLabel?: string;
}) => {
  const radius = 40;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.min(Math.max(percent, 0), 100);
  const rounded = Math.round(clamped);
  return (
    <div
      className="relative inline-flex items-center justify-center"
      style={{ width: 104, height: 104, flex: "none" }}
      role="img"
      aria-label={ariaLabel}
    >
      <svg
        width="104"
        height="104"
        viewBox="0 0 104 104"
        aria-hidden="true"
      >
        <circle
          cx="52"
          cy="52"
          r={radius}
          fill="none"
          stroke="var(--gray-5)"
          strokeWidth="10"
        />
        <circle
          cx="52"
          cy="52"
          r={radius}
          fill="none"
          stroke={`var(--${color}-9)`}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - clamped / 100)}
          transform="rotate(-90 52 52)"
          style={{
            transition: `stroke-dashoffset ${MOTION_DURATION.slow}s ${MOTION_EASE_CSS.out}, stroke ${MOTION_DURATION.base}s ${MOTION_EASE_CSS.standard}`,
          }}
        />
      </svg>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex items-center justify-center text-[20px] font-bold leading-none"
      >
        <AnimatedNumber value={rounded} format={(v) => `${Math.round(v)}%`} />
      </span>
    </div>
  );
};
