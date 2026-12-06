const DAY_MS = 24 * 3600 * 1000;
export const DEFAULT_EXPIRING_SOON_DAYS = 7;

/**
 * 解析节点到期时间戳（毫秒）。排除空值与 Go 零值时间（0001-01-01），
 * 避免未设置到期时间的节点被误判为“已过期”。
 */
export function parseExpiryTimestamp(value: unknown): number | null {
  if (typeof value !== "string" || !value.trim()) return null;
  if (value.startsWith("0001-")) return null;
  const ts = Date.parse(value);
  return Number.isFinite(ts) && ts > 0 ? ts : null;
}

/**
 * 计算到期时间与当前时间之间的本地自然日差值，与后端
 * `timeutil.SystemDateDistance` 口径保持一致：
 * - > 0：还有 N 天到期
 * - = 0：今天到期（即使已过当天 00:00 UTC / 08:00 CST）
 * - < 0：已过期 |N| 天
 */
export function calendarDaysUntil(
  expiredAt: string | undefined,
  nowTs: number,
): number | null {
  const ts = parseExpiryTimestamp(expiredAt);
  if (ts === null) return null;
  const nowDate = new Date(nowTs);
  const expDate = new Date(ts);
  const fromUtc = Date.UTC(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
  );
  const toUtc = Date.UTC(
    expDate.getFullYear(),
    expDate.getMonth(),
    expDate.getDate(),
  );
  return Math.round((toUtc - fromUtc) / DAY_MS);
}

/**
 * 将后端设置 `expire_notification_lead_days` 规范为有效提前天数，
 * 未配置或非法时回退默认值（7 天）。
 */
export function resolveExpiryLeadDays(
  value: unknown,
  fallback = DEFAULT_EXPIRING_SOON_DAYS,
): number {
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : NaN;
  if (Number.isFinite(parsed) && parsed > 0) {
    return Math.floor(parsed);
  }
  return fallback;
}

/**
 * 筛选即将到期（含今天到期及已过期尚未续费）的节点，按到期时间升序排列。
 */
export function selectExpiringNodes<
  T extends { uuid: string; expired_at?: string },
>(
  nodes: readonly T[],
  renewedUuids: ReadonlySet<string>,
  nowTs: number,
  leadDays: number,
): T[] {
  const effectiveLead = resolveExpiryLeadDays(leadDays);
  return nodes
    .filter((node) => {
      if (renewedUuids.has(node.uuid)) return false;
      const daysLeft = calendarDaysUntil(node.expired_at, nowTs);
      return daysLeft !== null && daysLeft <= effectiveLead;
    })
    .sort((a, b) => {
      const ta = parseExpiryTimestamp(a.expired_at) ?? Infinity;
      const tb = parseExpiryTimestamp(b.expired_at) ?? Infinity;
      return ta - tb;
    });
}
