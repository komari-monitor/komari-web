import { ApiError, api } from "@/lib/http";
import { getRPC2Client } from "@/contexts/RPC2Context";

/**
 * 服务器列表页用到的 /api/admin/client/* 接口。
 *
 * 仅保留旧接口忽略 HTTP 错误的行为。排序需要感知失败以回滚界面。
 */
async function ignoreHttpError(request: Promise<unknown>): Promise<void> {
  try {
    await request;
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
  }
}

const post = (url: string, json?: unknown) =>
  ignoreHttpError(api.post(url, json, { expectSuccess: false }));

export const addClient = (name: string) => post("/api/admin/client/add", { name });

/** 拖拽排序：{ uuid: 序号 } */
export async function reorderClients(order: Record<string, number>) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  try {
    const result = await api.post<{ status: string }>("/api/admin/client/order", order, {
      signal: controller.signal,
    });
    if (result?.status !== "success") throw new Error("Invalid reorder response");
  } finally {
    clearTimeout(timeout);
  }
}

export const removeClient = (uuid: string) => post(`/api/admin/client/${uuid}/remove`);

/** 编辑信息：HTTP 非 2xx 时抛错（原实现检查 res.ok，不检查响应体 status） */
export const editClient = (uuid: string, data: Record<string, unknown>) =>
  api.post(`/api/admin/client/${uuid}/edit`, data, { expectSuccess: false });

/** 账单：同一个 edit 接口，但原实现不检查 HTTP 状态 */
export const saveClientBilling = (uuid: string, data: Record<string, unknown>) =>
  post(`/api/admin/client/${uuid}/edit`, data);

export type TrafficCycleMode = "agent" | "monthly" | "fixed_days" | "manual";

export interface ClientTrafficLedger {
  uuid: string;
  mode: TrafficCycleMode;
  reset_day: number;
  reset_time?: string;
  interval_days: number;
  anchor_at?: string | null;
  anchor_date?: string;
  timezone: string;
  cycle_start_at?: string | null;
  cycle_end_at?: string | null;
  accumulated_up: number;
  accumulated_down: number;
  offset_up: number;
  offset_down: number;
  effective_up: number;
  effective_down: number;
  raw_last_up: number;
  raw_last_down: number;
  has_baseline: boolean;
  calibrated_at?: string | null;
  traffic_limit: number;
  traffic_limit_type: string;
  agent_month_rotate?: boolean;
  agent_month_rotate_day?: number;
}

export interface ClientTrafficConfig {
  mode: TrafficCycleMode;
  reset_day: number;
  reset_time?: string;
  interval_days: number;
  anchor_date?: string;
  timezone: string;
  traffic_limit: number;
  traffic_limit_type: string;
  preserve_current_usage?: boolean;
}

export interface ClientTrafficCalibration {
  target_up?: number;
  target_down?: number;
  target_total?: number;
  delta_up?: number;
  delta_down?: number;
  suppress_alert: boolean;
  note?: string;
}

export const getClientTrafficLedger = (uuid: string, checkAgentConfig = false) =>
  api.getData<ClientTrafficLedger>(
    `/api/admin/client/${encodeURIComponent(uuid)}/traffic${checkAgentConfig ? "?check_agent_config=true" : ""}`,
  );

export const configureClientTrafficLedger = (uuid: string, data: ClientTrafficConfig) =>
  api.postData<unknown>(`/api/admin/client/${encodeURIComponent(uuid)}/traffic/config`, data);

export const calibrateClientTrafficLedger = (uuid: string, data: ClientTrafficCalibration) =>
  api.postData<unknown>(`/api/admin/client/${encodeURIComponent(uuid)}/traffic/calibrate`, data);

export const resetClientTrafficLedger = (uuid: string) =>
  api.postData<unknown>(`/api/admin/client/${encodeURIComponent(uuid)}/traffic/reset`, {});

/** 严格删除节点：HTTP 非 2xx 时抛出错误，供批量删除逐台统计结果 */
export const removeClientStrict = (uuid: string) =>
  api.post(`/api/admin/client/${encodeURIComponent(uuid)}/remove`, undefined, { expectSuccess: false });

/** 通过 JSON-RPC 2.0 请求单个在线 v2 Agent 切换版本 */
export const switchAgentVersion = (uuid: string, version: string) =>
  getRPC2Client().call<{ uuid: string; version: string }, { queued: boolean }>(
    "admin:switchAgentVersion",
    { uuid, version },
  );

export interface AgentReleaseItem {
  tag_name: string;
  name: string;
  prerelease: boolean;
  published_at: string;
  isSnapshot: boolean;
}

const AGENT_RELEASES_URL =
  "https://api.github.com/repos/komari-monitor/komari-agent/releases?per_page=100";
const AGENT_RELEASES_CACHE_TTL = 5 * 60 * 1000;

let agentReleasesCache: { data: AgentReleaseItem[]; fetchedAt: number } | null = null;

export async function fetchAgentReleases(forceRefresh = false): Promise<AgentReleaseItem[]> {
  if (
    !forceRefresh &&
    agentReleasesCache &&
    Date.now() - agentReleasesCache.fetchedAt < AGENT_RELEASES_CACHE_TTL
  ) {
    return agentReleasesCache.data;
  }

  const resp = await fetch(AGENT_RELEASES_URL, {
    headers: { Accept: "application/vnd.github+json" },
    cache: "no-cache",
  });
  if (!resp.ok) {
    throw new Error(`GitHub HTTP ${resp.status}`);
  }
  const raw: Array<{
    tag_name?: string;
    name?: string;
    draft?: boolean;
    prerelease?: boolean;
    published_at?: string;
  }> = await resp.json();

  const items: AgentReleaseItem[] = (Array.isArray(raw) ? raw : [])
    .filter((r) => !r.draft && typeof r.tag_name === "string" && r.tag_name.trim() !== "")
    .map((r) => {
      const tag = r.tag_name!.trim();
      return {
        tag_name: tag,
        name: (r.name || tag).trim(),
        prerelease: Boolean(r.prerelease),
        published_at: r.published_at || "",
        isSnapshot: tag.startsWith("Snapshot-") || Boolean(r.prerelease),
      };
    });

  agentReleasesCache = { data: items, fetchedAt: Date.now() };
  return items;
}
