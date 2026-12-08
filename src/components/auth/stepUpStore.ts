import React from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/http";

const DEFAULT_STEP_UP_MS = 5 * 60 * 1000;

let stepUpExpiresAtMs = 0;
const stepUpListeners = new Set<() => void>();

function emitStepUpChange() {
  stepUpListeners.forEach((listener) => listener());
}

const subscribeStepUp = (listener: () => void) => {
  stepUpListeners.add(listener);
  return () => {
    stepUpListeners.delete(listener);
  };
};

const getStepUpSnapshot = () => stepUpExpiresAtMs;

export function syncStepUpExpiry(iso?: string | null) {
  const parsed = iso ? Date.parse(iso) : 0;
  const nextMs = Number.isFinite(parsed) && parsed > Date.now() ? parsed : 0;
  if (stepUpExpiresAtMs !== nextMs) {
    stepUpExpiresAtMs = nextMs;
    emitStepUpChange();
  }
}

export function clearStepUpExpiry() {
  syncStepUpExpiry(null);
}

export function activateDefaultStepUpWindow() {
  syncStepUpExpiry(new Date(Date.now() + DEFAULT_STEP_UP_MS).toISOString());
}

export function useStepUpState() {
  const { t } = useTranslation();
  const expiresAtMs = React.useSyncExternalStore(
    subscribeStepUp,
    getStepUpSnapshot,
    () => 0,
  );
  const [now, setNow] = React.useState(() => Date.now());
  const [locking, setLocking] = React.useState(false);

  const remainingMs = Math.max(0, expiresAtMs - now);
  const isVerified = expiresAtMs > 0 && remainingMs > 0;

  React.useEffect(() => {
    setNow(Date.now());
    if (expiresAtMs <= Date.now()) return;
    const id = window.setInterval(() => {
      const ts = Date.now();
      setNow(ts);
      if (ts >= expiresAtMs) {
        syncStepUpExpiry(null);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [expiresAtMs]);

  const formattedRemaining = React.useMemo(() => {
    const totalSec = Math.max(0, Math.ceil(remainingMs / 1000));
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${mins}:${String(secs).padStart(2, "0")}`;
  }, [remainingMs]);

  const lockNow = React.useCallback(async () => {
    setLocking(true);
    try {
      await api.delete("/api/admin/2fa/verify");
      clearStepUpExpiry();
      toast.success(t("account.two_factor.step_up_locked_toast"));
    } catch {
      clearStepUpExpiry();
    } finally {
      setLocking(false);
    }
  }, [t]);

  return {
    isVerified,
    expiresAtMs,
    remainingMs,
    formattedRemaining,
    locking,
    lockNow,
  };
}
