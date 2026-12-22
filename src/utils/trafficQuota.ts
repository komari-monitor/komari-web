export type CountingType = "sum" | "max" | "min" | "up" | "down";

export function isTrafficCountingType(value: unknown): value is CountingType {
  return value === "sum" || value === "max" || value === "min" || value === "up" || value === "down";
}

// Billing traffic quotas use binary units (1024-based) for both GB and GiB,
// matching mainstream VPS control panels and Komari's memory/disk/rate units.
export function parseTrafficQuota(input: string): number | null {
  const match = /^([0-9]+(?:\.[0-9]+)?(?:e[+-]?[0-9]+)?(?:\s*\*\s*[0-9]+(?:\.[0-9]+)?(?:e[+-]?[0-9]+)?)*)\s*(B|[KMGTPE]i?B|[KMGTPE])?$/i.exec(input.trim());
  if (!match) return null;
  const unit = (match[2] ?? "B").toUpperCase();
  const power = "BKMGTPE".indexOf(unit[0]);
  const multiplier = 1024 ** power;
  const bytes = Math.round(match[1].split("*").reduce((value, part) => value * Number(part.trim()), 1) * multiplier);
  return Number.isSafeInteger(bytes) && bytes >= 0 ? bytes : null;
}

// Editing and saving an unrelated field must never round an existing quota.
export function trafficQuotaInput(bytes: number): string {
  if (!Number.isSafeInteger(bytes) || bytes <= 0) return "0 GiB";
  const gib = 1_073_741_824;
  if (bytes % gib === 0) return `${bytes / gib} GiB`;
  if ((bytes * 10000) % gib === 0) {
    const candidate = `${bytes / gib} GiB`;
    if (parseTrafficQuota(candidate) === bytes) return candidate;
  }
  if (bytes % 1_048_576 === 0) return `${bytes / 1_048_576} MiB`;
  if (bytes % 1024 === 0) return `${bytes / 1024} KiB`;
  return `${bytes} B`;
}
