import React from "react";
import { useAccount } from "./accountData";
import { Flex } from "@radix-ui/themes";
import { useTranslation } from "react-i18next";
import { Swap } from "@/components/motion";
import { StepUpStatusPill } from "@/components/auth/TwoFactorStepUp";
import { syncStepUpExpiry } from "@/components/auth/stepUpStore";
import { api } from "@/lib/http";
import TwoFactorDisabled from "./TwoFactorDisabled";
import TwoFactorEnabled from "./TwoFactorEnabled";
import type { TwoFactorStatusData } from "./twoFactorTypes";

/** 账户页：2FA 开启 / 关闭 */
export default function TwoFactorSection() {
  const { t } = useTranslation();
  const { account, loading, refresh } = useAccount();
  const [status, setStatus] = React.useState<TwoFactorStatusData | null>(null);

  const fetchStatus = React.useCallback(async () => {
    try {
      const data = await api.getData<TwoFactorStatusData>("/api/admin/2fa/status");
      setStatus(data);
      syncStepUpExpiry(data?.step_up_expires_at ?? null);
    } catch {
      // Fall back to /api/me 2fa_enabled flag
    }
  }, []);

  const accountLoggedIn = Boolean(account?.logged_in);
  const accountTwoFaEnabled = Boolean(account?.["2fa_enabled"]);

  React.useEffect(() => {
    if (!loading && accountLoggedIn) {
      void fetchStatus();
    }
  }, [loading, accountLoggedIn, accountTwoFaEnabled, fetchStatus]);

  const handleStatusChanged = React.useCallback(async () => {
    await Promise.all([Promise.resolve(refresh()), fetchStatus()]);
  }, [refresh, fetchStatus]);

  const enabled = !loading && accountTwoFaEnabled;

  return (
    <Flex direction="column" align="start" className="km-account-2fa gap-2 w-full">
      <Flex align="center" justify="between" gap="3" wrap="wrap" className="w-full max-w-2xl">
        <label className="font-bold text-xl">{t("login.two_factor")}</label>
        <StepUpStatusPill twoFaEnabled={enabled} />
      </Flex>
      <Swap swapKey={enabled ? "2fa-on" : "2fa-off"} className="w-full">
        {enabled ? (
          <TwoFactorEnabled
            status={status}
            fallbackEnabledAt={account?.["2fa_enabled_at"]}
            onStatusChanged={handleStatusChanged}
          />
        ) : (
          <TwoFactorDisabled onStatusChanged={handleStatusChanged} />
        )}
      </Swap>
    </Flex>
  );
}
