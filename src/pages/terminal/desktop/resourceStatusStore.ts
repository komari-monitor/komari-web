import { useEffect, useState } from "react";
import { getRPC2Client } from "@/contexts/RPC2Context";

export interface RawLatestStatus {
  online?: boolean;
  cpu?: number;
  ram?: number;
  disk?: number;
  net_in?: number;
  net_out?: number;
  uptime?: number;
  load?: number;
  process?: number;
  connections?: number;
  connections_udp?: number;
  gpu?: number;
}

export interface SharedResourceSample {
  online: boolean;
  cpuUsage: number;
  ramUsed: number;
  diskUsed: number;
  networkDown: number;
  networkUp: number;
  uptime?: number;
  load?: number;
  process?: number;
}

export interface ResourceHistoryPoint {
  ts: number;
  cpu: number;
  netDown: number;
  netUp: number;
}

export interface SharedResourceSnapshot {
  samples: Record<string, SharedResourceSample>;
  history: Record<string, ResourceHistoryPoint[]>;
  error: boolean;
  updatedAt: number;
}

const POLL_INTERVAL_MS = 2000;
const MAX_HISTORY_POINTS = 24;

export const normalizePercent = (value: number) =>
  Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0));

export const usagePercent = (used: number, total: number) =>
  total > 0 ? normalizePercent((used / total) * 100) : 0;

const sameSample = (left: SharedResourceSample | undefined, right: SharedResourceSample) =>
  Boolean(
    left &&
      left.online === right.online &&
      left.cpuUsage === right.cpuUsage &&
      left.ramUsed === right.ramUsed &&
      left.diskUsed === right.diskUsed &&
      left.networkDown === right.networkDown &&
      left.networkUp === right.networkUp &&
      left.uptime === right.uptime &&
      left.load === right.load &&
      left.process === right.process,
  );

let snapshot: SharedResourceSnapshot = {
  samples: {},
  history: {},
  error: false,
  updatedAt: 0,
};

const listeners = new Set<() => void>();
let timer: number | null = null;
let inFlight = false;
let visibilityBound = false;

const emit = () => {
  for (const listener of listeners) {
    listener();
  }
};

const pollNow = async () => {
  if (inFlight || listeners.size === 0) return;
  if (typeof document !== "undefined" && document.hidden) return;
  inFlight = true;
  try {
    const result = await getRPC2Client().call<
      Record<string, never>,
      Record<string, RawLatestStatus>
    >("common:getNodesLatestStatus");

    const now = Date.now();
    const nextSamples: Record<string, SharedResourceSample> = {};
    const nextHistory: Record<string, ResourceHistoryPoint[]> = { ...snapshot.history };
    let changed = false;

    const resultEntries = result && typeof result === "object" ? Object.entries(result) : [];
    for (const [uuid, record] of resultEntries) {
      const sample: SharedResourceSample = {
        online: record?.online === true,
        cpuUsage: normalizePercent(record?.cpu ?? 0),
        ramUsed: Number.isFinite(record?.ram) ? (record.ram as number) : 0,
        diskUsed: Number.isFinite(record?.disk) ? (record.disk as number) : 0,
        networkDown: Number.isFinite(record?.net_in) ? (record.net_in as number) : 0,
        networkUp: Number.isFinite(record?.net_out) ? (record.net_out as number) : 0,
        uptime: typeof record?.uptime === "number" ? record.uptime : undefined,
        load: typeof record?.load === "number" ? record.load : undefined,
        process: typeof record?.process === "number" ? record.process : undefined,
      };
      nextSamples[uuid] = sample;
      if (!sameSample(snapshot.samples[uuid], sample)) {
        changed = true;
      }
      const prevHist = nextHistory[uuid] ?? [];
      nextHistory[uuid] = [
        ...prevHist.slice(-(MAX_HISTORY_POINTS - 1)),
        {
          ts: now,
          cpu: sample.online ? sample.cpuUsage : 0,
          netDown: sample.online ? sample.networkDown : 0,
          netUp: sample.online ? sample.networkUp : 0,
        },
      ];
    }

    if (
      Object.keys(snapshot.samples).length !== Object.keys(nextSamples).length ||
      snapshot.error
    ) {
      changed = true;
    }

    snapshot = {
      samples: changed ? nextSamples : snapshot.samples,
      history: nextHistory,
      error: false,
      updatedAt: now,
    };
    emit();
  } catch {
    if (!snapshot.error) {
      snapshot = { ...snapshot, error: true };
      emit();
    }
  } finally {
    inFlight = false;
  }
};

const handleVisibilityChange = () => {
  if (typeof document !== "undefined" && !document.hidden && listeners.size > 0) {
    void pollNow();
  }
};

const ensurePolling = () => {
  if (typeof window === "undefined") return;
  if (timer === null) {
    void pollNow();
    timer = window.setInterval(() => {
      void pollNow();
    }, POLL_INTERVAL_MS);
  }
  if (!visibilityBound && typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleVisibilityChange);
    visibilityBound = true;
  }
};

const stopPollingIfIdle = () => {
  if (listeners.size > 0) return;
  if (timer !== null && typeof window !== "undefined") {
    window.clearInterval(timer);
    timer = null;
  }
  if (visibilityBound && typeof document !== "undefined") {
    document.removeEventListener("visibilitychange", handleVisibilityChange);
    visibilityBound = false;
  }
};

export const subscribeResourceStatuses = (listener: () => void): (() => void) => {
  listeners.add(listener);
  ensurePolling();
  return () => {
    listeners.delete(listener);
    stopPollingIfIdle();
  };
};

export const getResourceStatusSnapshot = (): SharedResourceSnapshot => snapshot;

export const refreshResourceStatuses = (): Promise<void> => pollNow();

export const useSharedResourceStatuses = (enabled = true): SharedResourceSnapshot => {
  const [state, setState] = useState<SharedResourceSnapshot>(() => snapshot);

  useEffect(() => {
    if (!enabled) return;
    setState(snapshot);
    return subscribeResourceStatuses(() => {
      setState(snapshot);
    });
  }, [enabled]);

  return state;
};
