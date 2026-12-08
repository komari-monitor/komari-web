/** 将后端返回的 expired_at 格式化为 <input type="date"> 所需的 YYYY-MM-DD（无效值回退 0001-01-01）。 */
export function formatBillingExpiredAtDate(
  expiredAt: string | null | undefined,
): string {
  if (!expiredAt) return "0001-01-01";
  const trimmed = expiredAt.trim();
  if (!trimmed) return "0001-01-01";
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return "0001-01-01";
  return parsed.toISOString().slice(0, 10);
}

/**
 * 根据日期选择器值和原始 expired_at 生成提交给后端的 RFC3339 时间戳：
 * - 日期未变化时保留原有 UTC ISO（避免重编辑丢失已有时分秒）；
 * - 改为其他非零值日期时沿用原有有效时间的时分秒后缀；
 * - 无原始有效时间或设置为 0001-01-01 时使用 00:00:00.000Z。
 */
export function buildBillingExpiredAtPayload(
  dateInputValue: string,
  originalExpiredAt: string | null | undefined,
): string | null {
  const trimmed = dateInputValue.trim();
  if (!trimmed) return null;

  const origTrimmed = originalExpiredAt?.trim() ?? "";
  const origDate = origTrimmed ? new Date(origTrimmed) : null;
  if (origDate && !Number.isNaN(origDate.getTime())) {
    const origIso = origDate.toISOString();
    const origDatePart = origIso.slice(0, 10);
    if (trimmed === origDatePart) {
      return origIso;
    }
    if (trimmed !== "0001-01-01" && origDate.getUTCFullYear() > 1) {
      const combined = new Date(`${trimmed}${origIso.slice(10)}`);
      if (!Number.isNaN(combined.getTime())) {
        return combined.toISOString();
      }
    }
  }

  const fallback = new Date(`${trimmed}T00:00:00.000Z`);
  return Number.isNaN(fallback.getTime()) ? null : fallback.toISOString();
}
