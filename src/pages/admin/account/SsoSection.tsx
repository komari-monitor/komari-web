import React from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { Badge, Button, Dialog, Flex } from "@radix-ui/themes";
import { Github, Globe, User } from "lucide-react";
import { useAccount } from "./accountData";
import { StepUpVerifyDialog } from "@/components/auth/TwoFactorStepUp";
import { clearStepUpExpiry, useStepUpState } from "@/components/auth/stepUpStore";
import { TogglePop } from "@/components/motion";
import { ApiError, api, errorMessage, serverMessage } from "@/lib/http";
import { getSSODisplayName, getSSOInfo } from "./sso";

function getSSOIcon(platform: string) {
  switch (platform.toLowerCase()) {
    case 'github':
      return <Github className="size-5" />;
    case 'google':
      return <Globe className="size-5" />;
    default:
      return <User className="size-5" />;
  }
}

/** 账户页：单点登录账户绑定 / 解绑 */
export default function SsoSection() {
  const { t } = useTranslation();
  const { account, refresh } = useAccount();
  const twoFaEnabled = Boolean(account?.["2fa_enabled"]);
  const stepUp = useStepUpState();
  const [unbindDialogOpen, setUnbindDialogOpen] = React.useState(false);
  const [verifyDialogOpen, setVerifyDialogOpen] = React.useState(false);
  const [pendingAction, setPendingAction] = React.useState<"bind" | "unbind" | null>(null);
  const [busy, setBusy] = React.useState(false);

  const executeBind = React.useCallback(async () => {
    setBusy(true);
    try {
      const data = await api.postData<{ auth_url?: string }>("/api/admin/oauth2/bind");
      if (!data?.auth_url) {
        toast.error(t("account_settings.sso_auth_failed"));
        return;
      }
      window.location.href = data.auth_url;
    } catch (error) {
      if (error instanceof ApiError) {
        const msg = serverMessage(error) ?? "";
        if (twoFaEnabled && msg.toLowerCase().includes("2fa code is required")) {
          clearStepUpExpiry();
          setPendingAction("bind");
          setVerifyDialogOpen(true);
          return;
        }
        toast.error(msg || t("account_settings.sso_auth_failed"));
        return;
      }
      console.error("处理SSO绑定失败:", error);
      toast.error(errorMessage(error, t("account_settings.sso_auth_failed")));
    } finally {
      setBusy(false);
    }
  }, [t, twoFaEnabled]);

  const executeUnbind = React.useCallback(async () => {
    const ssoInfo = getSSOInfo(account?.sso_id);
    if (!ssoInfo?.isBound) return;
    setBusy(true);
    try {
      await api.post("/api/admin/oauth2/unbind");
      setUnbindDialogOpen(false);
      toast.success(
        t("account_settings.unbind_sso_success", {
          provider: getSSODisplayName(ssoInfo.platform),
        }),
      );
      refresh();
    } catch (error) {
      if (error instanceof ApiError) {
        const msg = serverMessage(error) ?? "";
        if (twoFaEnabled && msg.toLowerCase().includes("2fa code is required")) {
          clearStepUpExpiry();
          setUnbindDialogOpen(false);
          setPendingAction("unbind");
          setVerifyDialogOpen(true);
          return;
        }
        toast.error(
          t("account_settings.unbind_sso_failed", {
            provider: getSSODisplayName(ssoInfo.platform),
            error: msg || t("common.unknownError"),
          }),
        );
        return;
      }
      console.error("处理SSO解绑失败:", error);
      toast.error(t("account_settings.sso_auth_failed"));
    } finally {
      setBusy(false);
    }
  }, [account?.sso_id, refresh, t, twoFaEnabled]);

  const handleSSOAuth = async () => {
    const ssoInfo = getSSOInfo(account?.sso_id);
    const action: "bind" | "unbind" = ssoInfo?.isBound ? "unbind" : "bind";
    if (twoFaEnabled && !stepUp.isVerified) {
      setUnbindDialogOpen(false);
      setPendingAction(action);
      setVerifyDialogOpen(true);
      return;
    }
    if (action === "unbind") {
      await executeUnbind();
    } else {
      await executeBind();
    }
  };

  const handleStepUpVerified = React.useCallback(async () => {
    const action = pendingAction;
    setPendingAction(null);
    if (action === "unbind") {
      await executeUnbind();
    } else if (action === "bind") {
      await executeBind();
    }
  }, [executeBind, executeUnbind, pendingAction]);

  return (
    <Flex direction="column" className="gap-2">
      <label className="font-bold text-xl">
        {t("settings.sso.title")}
      </label>

      {/* SSO账户绑定/解绑 */}
      <div className="km-account-sso flex flex-col gap-2">
        {(() => {
          const ssoInfo = getSSOInfo(account?.sso_id);
          const platform = ssoInfo?.platform || '';
          const displayName = getSSODisplayName(platform);
          const icon = getSSOIcon(platform);

          return (
            <>
              <label className="text-lg font-semibold flex items-center gap-2">
                {ssoInfo?.isBound ? icon : <User className="size-5" />}
                {ssoInfo?.isBound ? t("account_settings.sso_account_bound", { name: displayName }) : t("account_settings.sso_account")}
              </label>
              <div className="p-4 bg-[var(--accent-2)] rounded-lg">
                {/* 原来是 <p> 包 <div>（非法嵌套，React 报错）；改成 div，样式不变 */}
                <div>
                  {ssoInfo?.isBound ? (
                    <div className="flex items-center gap-2">
                      {/* feedback 性格：绑定状态徽标只在真的绑定/解绑后翻转一次 */}
                      <TogglePop value="bound">
                        <Badge color="green">
                          {t("account_settings.sso_bound")}
                        </Badge>
                      </TogglePop>
                      {displayName} ID: {ssoInfo.uniqueId}
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <TogglePop value="unbound">
                        <Badge color="gray">
                          {t("account_settings.sso_not_bound")}
                        </Badge>
                      </TogglePop>
                      {t("account_settings.sso_not_bound")}
                    </div>
                  )}
                </div>
              </div>
              <div>
                {ssoInfo?.isBound ? (
                  <Dialog.Root open={unbindDialogOpen} onOpenChange={setUnbindDialogOpen}>
                    <Dialog.Trigger>
                      <Button disabled={busy}>{t("account_settings.unbind_sso", { provider: displayName })}</Button>
                    </Dialog.Trigger>
                    <Dialog.Content>
                      <Dialog.Title>
                        {t("account_settings.confirm_unbind")}
                      </Dialog.Title>
                      <Dialog.Description>
                        {t("account_settings.unbind_sso_warning", { provider: displayName })}
                      </Dialog.Description>
                      <Flex gap="2" justify="end" mt="5">
                        <Dialog.Close>
                          <Button variant="soft" disabled={busy}>
                            {t("common.cancel")}
                          </Button>
                        </Dialog.Close>
                        <Button color="red" disabled={busy} onClick={() => void handleSSOAuth()}>
                          {t("account_settings.confirm_unbind")}
                        </Button>
                      </Flex>
                    </Dialog.Content>
                  </Dialog.Root>
                ) : (
                  <Button disabled={busy} onClick={() => void handleSSOAuth()}>
                    <User className="size-4" />
                    {t("account_settings.bind_sso")}
                  </Button>
                )}
              </div>
            </>
          );
        })()}
      </div>

      <StepUpVerifyDialog
        open={verifyDialogOpen}
        onOpenChange={(open) => {
          setVerifyDialogOpen(open);
          if (!open) {
            setPendingAction(null);
          }
        }}
        onVerified={handleStepUpVerified}
      />
    </Flex>
  );
}
