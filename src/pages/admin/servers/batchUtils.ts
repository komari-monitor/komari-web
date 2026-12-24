import type { NodeDetail } from "@/contexts/NodeDetailsContext";

export type TagEditMode = "append" | "replace" | "remove";

export type CopyFieldMode = "ipv4" | "ipv6" | "uuid" | "name_ip";

/** 按 Komari 约定拆分以 ";" 分隔的标签 */
export function parseTagList(raw: string | undefined | null): string[] {
  if (!raw) return [];
  return raw
    .split(";")
    .map((item) => item.trim())
    .filter(Boolean);
}

/** 去掉标签末尾的 <color> 后缀，返回用于匹配的标签主体 */
function tagBaseName(tag: string): string {
  const idx = tag.indexOf("<");
  return (idx >= 0 ? tag.slice(0, idx) : tag).trim().toLowerCase();
}

/** 根据模式计算单个节点的新 tags 字符串 */
export function applyTagEdit(
  existingRaw: string | undefined | null,
  inputRaw: string,
  mode: TagEditMode,
): string {
  const inputTags = parseTagList(inputRaw);
  if (mode === "replace") {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const tag of inputTags) {
      const key = tag.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        result.push(tag);
      }
    }
    return result.join(";");
  }

  const existing = parseTagList(existingRaw);
  if (mode === "append") {
    const seen = new Set(existing.map((tag) => tag.toLowerCase()));
    const result = [...existing];
    for (const tag of inputTags) {
      const key = tag.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        result.push(tag);
      }
    }
    return result.join(";");
  }

  // remove: 若移除项不含 <color>，按标签主体名匹配；否则精确匹配（不区分大小写）
  if (inputTags.length === 0) return existing.join(";");
  const exactRemoves = new Set<string>();
  const baseRemoves = new Set<string>();
  for (const tag of inputTags) {
    if (tag.includes("<")) {
      exactRemoves.add(tag.toLowerCase());
    } else {
      baseRemoves.add(tag.toLowerCase());
    }
  }
  return existing
    .filter(
      (tag) =>
        !exactRemoves.has(tag.toLowerCase()) &&
        !baseRemoves.has(tagBaseName(tag)),
    )
    .join(";");
}

/**
 * 校验 Agent 目标版本字符串，规则与 komari-agent/update/update.go 的 parseUpdateTarget 对齐。
 * 支持：latest、*、snapshot、Snapshot-<10位时间戳>、1.*、1.2.*、1.2、1.2.3、v1.2.3(-prerelease)
 */
export function isValidAgentVersionTarget(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (lower === "latest" || lower === "*" || lower === "snapshot") {
    return true;
  }
  if (trimmed.startsWith("Snapshot-")) {
    return /^Snapshot-\d{10}$/.test(trimmed);
  }
  const normalized = trimmed.replace(/^[vV]/, "");
  if (normalized.endsWith(".*")) {
    const prefix = normalized.slice(0, -2);
    return /^\d+(\.\d+)?$/.test(prefix);
  }
  if (/^\d+\.\d+$/.test(normalized)) {
    return true;
  }
  return /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(normalized);
}

/** 将所选节点格式化为可复制文本 */
export function formatNodesForCopy(nodes: NodeDetail[], mode: CopyFieldMode): string {
  switch (mode) {
    case "ipv4":
      return nodes.map((n) => n.ipv4?.trim()).filter(Boolean).join("\n");
    case "ipv6":
      return nodes.map((n) => n.ipv6?.trim()).filter(Boolean).join("\n");
    case "uuid":
      return nodes.map((n) => n.uuid).filter(Boolean).join("\n");
    case "name_ip":
      return nodes
        .map((n) => {
          const ip = [n.ipv4?.trim(), n.ipv6?.trim()].filter(Boolean).join(" / ") || "-";
          return `${n.name || n.uuid}\t${ip}`;
        })
        .join("\n");
  }
}

/** 分批并发执行，避免一次选中上百节点时把浏览器或服务端打满 */
export async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<Array<{ item: T; ok: true; value: R } | { item: T; ok: false; error: unknown }>> {
  const results: Array<
    { item: T; ok: true; value: R } | { item: T; ok: false; error: unknown }
  > = new Array(items.length);
  let cursor = 0;

  const runner = async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      const item = items[idx];
      try {
        const value = await worker(item);
        results[idx] = { item, ok: true, value };
      } catch (error) {
        results[idx] = { item, ok: false, error };
      }
    }
  };

  const count = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: count }, runner));
  return results;
}
