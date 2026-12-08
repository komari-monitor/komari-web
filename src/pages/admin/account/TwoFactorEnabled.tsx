import React from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import {
  Badge,
  Button,
  Callout,
  Card,
  Dialog,
  Flex,
  SegmentedControl,
  Text,
  TextField,
} from "@radix-ui/themes";
import { AlertTriangle, RefreshCw, ShieldCheck, ShieldOff } from "lucide-react";
import { AnimatePresence } from "motion/react";
import OtpCodeInput from "@/components/auth/OtpCodeInput";
import { InlineTwoFactorField } from "@/components/auth/TwoFactorStepUp";
import {
  activateDefaultStepUpWindow,
  clearStepUpExpiry,
  useStepUpState,
} from "@/components/auth/stepUpStore";
import GapCollapse from "@/components/GapCollapse";
import { AutoHeight, SlideSwap, TogglePop } from "@/components/motion";
import { MotionButton } from "@/components/ui/motion-radix";
import { ApiError, api, errorMessage, serverMessage } from "@/lib/http";
import { CONTROL_MOTION } from "@/lib/motion";
import { SPACE } from "@/lib/spacing";
import RecoveryCodesPanel from "./RecoveryCodesPanel";
import type { TwoFactorStatusData } from "./twoFactorTypes";

type TwoFactorEnabledProps = {
  status: TwoFactorStatusData | null;
  fallbackEnabledAt?: string;
  onStatusChanged: () => Promise<void> | void;
};

function formatDateTime(value?: string) {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleString();
}

/** 2FA 已开启：状态概览、恢复码重生成、禁用 */
const TwoFactorEnabled = ({
  status,
  fallbackEnabledAt,
  onStatusChanged,
}: TwoFactorEnabledProps) => {
  const { t } = useTranslation();
  const stepUp = useStepUpState();

  // Regenerate recovery codes dialog state
  const [regenOpen, setRegenOpen] = React.useState(false);
  const [regenStep, setRegenStep] = React.useState<"verify" | "codes">("verify");
  const [regenOtp, setRegenOtp] = React.useState("");
  const [regenSaving, setRegenSaving] = React.useState(false);
  const [regenError, setRegenError] = React.useState("");
  const [regenErrorKey, setRegenErrorKey] = React.useState(0);
  const [newRecoveryCodes, setNewRecoveryCodes] = React.useState<string[]>([]);

  // Disable 2FA dialog state
  const [disableOpen, setDisableOpen] = React.useState(false);
  const [disableUseRecovery, setDisableUseRecovery] = React.useState(false);
  const [disableCode, setDisableCode] = React.useState("");
  const [disableSaving, setDisableSaving] = React.useState(false);
  const [disableError, setDisableError] = React.useState("");
  const [disableErrorKey, setDisableErrorKey] = React.useState(0);

  const remaining = status?.recovery_codes_remaining ?? 0;
  const total = status?.recovery_codes_total ?? 10;
  const remainingColor: "green" | "amber" | "red" =
    remaining > 2 ? "green" : remaining > 0 ? "amber" : "red";

  const openRegenDialog = () => {
    setRegenStep("verify");
    setRegenOtp("");
    setRegenError("");
    setRegenErrorKey(0);
    setNewRecoveryCodes([]);
    setRegenOpen(true);
  };

  const submitRegenerate = React.useCallback(
    async (submittedCode?: string) => {
      const code = (submittedCode ?? regenOtp).trim();
      if (!code && !stepUp.isVerified) {
        setRegenError(t("account.otp_empty_error"));
        setRegenErrorKey((k) => k + 1);
        return;
      }
      if (code && code.length !== 6) {
        setRegenError(t("account.otp_empty_error"));
        setRegenErrorKey((k) => k + 1);
        return;
      }

      setRegenSaving(true);
      setRegenError("");
      try {
        const data = await api.postData<{ recovery_codes?: string[] }>(
          "/api/admin/2fa/recovery-codes/regenerate",
          code ? { "2fa_code": code } : {},
        );
        if (code) {
          activateDefaultStepUpWindow();
        }
        setNewRecoveryCodes(data?.recovery_codes ?? []);
        setRegenStep("codes");
        toast.success(t("account.two_factor.recovery_codes_regenerated"));
      } catch (error) {
        if (
          error instanceof ApiError &&
          error.status === 401 &&
          serverMessage(error)?.toLowerCase().includes("required")
        ) {
          clearStepUpExpiry();
        }
        setRegenError(errorMessage(error, "Failed to regenerate recovery codes"));
        setRegenErrorKey((k) => k + 1);
      } finally {
        setRegenSaving(false);
      }
    },
    [regenOtp, stepUp.isVerified, t],
  );

  const openDisableDialog = () => {
    setDisableUseRecovery(false);
    setDisableCode("");
    setDisableError("");
    setDisableErrorKey(0);
    setDisableOpen(true);
  };

  const submitDisable = React.useCallback(
    async (submittedCode?: string) => {
      const token = (submittedCode ?? disableCode).trim();
      if (!token || (!disableUseRecovery && token.length !== 6)) {
        setDisableError(t("account.otp_empty_error"));
        setDisableErrorKey((k) => k + 1);
        return;
      }
      setDisableSaving(true);
      setDisableError("");
      try {
        const body = disableUseRecovery
          ? { recovery_code: token }
          : { "2fa_code": token };
        await api.post("/api/admin/2fa/disable", body, { expectSuccess: false });
        clearStepUpExpiry();
        toast.success(t("common.updated_successfully"));
        setDisableOpen(false);
        await onStatusChanged();
      } catch (error) {
        setDisableError(errorMessage(error, "Failed to disable 2FA"));
        setDisableErrorKey((k) => k + 1);
      } finally {
        setDisableSaving(false);
      }
    },
    [disableCode, disableUseRecovery, onStatusChanged, t],
  );

  const regenCanSubmit = stepUp.isVerified ? true : regenOtp.length === 6;

  return (
    <Card size="2" className="km-account-2fa-disable w-full max-w-2xl">
      <Flex direction="column" gap="3">
        <Flex align="center" justify="between" gap="3" wrap="wrap">
          <Flex align="center" gap="2">
            <ShieldCheck className="size-5 text-[var(--green-10)]" />
            <Text size="3" weight="bold">
              {t("account.2fa_enabled")}
            </Text>
          </Flex>
          <Flex align="center" gap="2">
            <TogglePop value="on">
              <Badge color="green" variant="soft">
                {t("account.two_factor.method_totp")}
              </Badge>
            </TogglePop>
            <TogglePop value={remaining}>
              <Badge color={remainingColor} variant="soft">
                {t("account.two_factor.recovery_remaining_badge", {
                  remaining,
                  total,
                })}
              </Badge>
            </TogglePop>
          </Flex>
        </Flex>

        <div className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
          <div className="rounded-[var(--radius-3)] border border-[var(--gray-a4)] bg-[var(--gray-a2)] px-3 py-2">
            <Text as="div" size="1" color="gray">
              {t("account.two_factor.enabled_at")}
            </Text>
            <Text as="div" size="2" weight="medium">
              {formatDateTime(status?.enabled_at ?? fallbackEnabledAt)}
            </Text>
          </div>
          <div className="rounded-[var(--radius-3)] border border-[var(--gray-a4)] bg-[var(--gray-a2)] px-3 py-2">
            <Text as="div" size="1" color="gray">
              {t("account.two_factor.last_used_at")}
            </Text>
            <Text as="div" size="2" weight="medium">
              {formatDateTime(status?.last_used_at)}
            </Text>
          </div>
          <div className="rounded-[var(--radius-3)] border border-[var(--gray-a4)] bg-[var(--gray-a2)] px-3 py-2">
            <Text as="div" size="1" color="gray">
              {t("account.two_factor.recovery_codes_title")}
            </Text>
            <Text as="div" size="2" weight="medium" style={{ fontVariantNumeric: "tabular-nums" }}>
              {remaining} / {total}
            </Text>
          </div>
        </div>

        <AnimatePresence initial={false}>
          {status && status.recovery_codes_remaining <= 2 ? (
            <GapCollapse key="low-recovery" gap={SPACE.compact}>
              <Callout.Root color="amber" size="1">
                <Callout.Icon>
                  <AlertTriangle size={16} />
                </Callout.Icon>
                <Callout.Text>
                  {t("account.two_factor.low_recovery_warning", {
                    remaining: status.recovery_codes_remaining,
                  })}
                </Callout.Text>
              </Callout.Root>
            </GapCollapse>
          ) : null}
        </AnimatePresence>

        <Flex gap="2" wrap="wrap">
          <MotionButton
            type="button"
            variant="soft"
            whileTap={CONTROL_MOTION.tap}
            transition={CONTROL_MOTION.transition}
            onClick={openRegenDialog}
          >
            <RefreshCw size={14} />
            {t("account.two_factor.regenerate_recovery_codes")}
          </MotionButton>
          <MotionButton
            type="button"
            color="red"
            variant="soft"
            whileTap={CONTROL_MOTION.tap}
            transition={CONTROL_MOTION.transition}
            onClick={openDisableDialog}
          >
            <ShieldOff size={14} />
            {t("account.disable_2fa")}
          </MotionButton>
        </Flex>
      </Flex>

      {/* Regenerate Recovery Codes Dialog */}
      <Dialog.Root
        open={regenOpen}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && regenStep === "codes") return;
          if (!nextOpen && regenSaving) return;
          setRegenOpen(nextOpen);
        }}
      >
        <Dialog.Content
          maxWidth="460px"
          onEscapeKeyDown={(e) => {
            if (regenStep === "codes") e.preventDefault();
          }}
          onPointerDownOutside={(e) => {
            if (regenStep === "codes") e.preventDefault();
          }}
        >
          <Dialog.Title>{t("account.two_factor.regenerate_recovery_codes")}</Dialog.Title>
          <Dialog.Description size="2" color="gray" mb="4">
            {regenStep === "codes"
              ? t("account.two_factor.recovery_codes_desc")
              : t("account.two_factor.regenerate_warning")}
          </Dialog.Description>
          <AutoHeight>
            <div className="overflow-x-hidden px-0.5 -mx-0.5">
              <SlideSwap
                swapKey={regenStep}
                direction={regenStep === "codes" ? 1 : -1}
              >
                {regenStep === "codes" ? (
                  <RecoveryCodesPanel
                    codes={newRecoveryCodes}
                    issuer={status?.issuer}
                    accountName={status?.account_name}
                    onDone={() => {
                      setRegenOpen(false);
                      void onStatusChanged();
                    }}
                  />
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void submitRegenerate();
                    }}
                    className="flex flex-col gap-3"
                  >
                    <InlineTwoFactorField
                      twoFaEnabled
                      allowStepUp
                      code={regenOtp}
                      onCodeChange={(v) => {
                        setRegenOtp(v);
                        if (regenError) setRegenError("");
                      }}
                      onComplete={(completed) => {
                        void submitRegenerate(completed);
                      }}
                      disabled={regenSaving}
                      error={regenError}
                      errorKey={regenErrorKey}
                      autoFocus
                    />
                    <Flex justify="end" gap="2" mt="2">
                      <Button
                        type="button"
                        variant="soft"
                        onClick={() => setRegenOpen(false)}
                        disabled={regenSaving}
                      >
                        {t("common.cancel")}
                      </Button>
                      <MotionButton
                        type="submit"
                        whileTap={regenSaving || !regenCanSubmit ? undefined : CONTROL_MOTION.tap}
                        transition={CONTROL_MOTION.transition}
                        disabled={regenSaving || !regenCanSubmit}
                      >
                        {t("common.confirm")}
                      </MotionButton>
                    </Flex>
                  </form>
                )}
              </SlideSwap>
            </div>
          </AutoHeight>
        </Dialog.Content>
      </Dialog.Root>

      {/* Disable 2FA Dialog */}
      <Dialog.Root
        open={disableOpen}
        onOpenChange={(nextOpen) => {
          if (!disableSaving) setDisableOpen(nextOpen);
        }}
      >
        <Dialog.Content maxWidth="440px">
          <Dialog.Title>{t("account.disable_2fa")}</Dialog.Title>
          <Dialog.Description size="2" color="gray">
            {t("account.disable_2fa_confirmation")}
          </Dialog.Description>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitDisable();
            }}
            className="mt-4 flex flex-col gap-3"
          >
            <AutoHeight>
              <Flex direction="column" gap="3">
                <SegmentedControl.Root
                  size="1"
                  value={disableUseRecovery ? "recovery" : "totp"}
                  onValueChange={(val) => {
                    setDisableUseRecovery(val === "recovery");
                    setDisableCode("");
                    setDisableError("");
                  }}
                >
                  <SegmentedControl.Item value="totp">
                    {t("login.authenticator_tab")}
                  </SegmentedControl.Item>
                  <SegmentedControl.Item value="recovery">
                    {t("login.recovery_code")}
                  </SegmentedControl.Item>
                </SegmentedControl.Root>

                <div className="overflow-x-hidden px-0.5 -mx-0.5">
                  <SlideSwap
                    swapKey={disableUseRecovery ? "recovery" : "totp"}
                    direction={disableUseRecovery ? 1 : -1}
                  >
                    {disableUseRecovery ? (
                      <Flex direction="column" gap="2">
                        <Text as="label" size="2" weight="medium">
                          {t("login.recovery_code")}
                        </Text>
                        <TextField.Root
                          className="font-mono tracking-wider"
                          placeholder="XXXX-XXXX"
                          value={disableCode}
                          onChange={(e) => {
                            setDisableCode(e.target.value.toUpperCase());
                            if (disableError) setDisableError("");
                          }}
                          disabled={disableSaving}
                          autoFocus
                        />
                      </Flex>
                    ) : (
                      <Flex direction="column" gap="2">
                        <Text size="2" weight="medium">
                          {t("account.2fa_otp_input_prompt")}
                        </Text>
                        <OtpCodeInput
                          value={disableCode}
                          onChange={(v) => {
                            setDisableCode(v);
                            if (disableError) setDisableError("");
                          }}
                          onComplete={(completed) => {
                            void submitDisable(completed);
                          }}
                          disabled={disableSaving}
                          invalid={Boolean(disableError)}
                          errorKey={disableErrorKey}
                          autoFocus
                        />
                      </Flex>
                    )}
                  </SlideSwap>
                </div>

                <AnimatePresence initial={false}>
                  {disableError ? (
                    <GapCollapse key={disableError} gap={SPACE.compact}>
                      <Text size="2" color="red">
                        {disableError}
                      </Text>
                    </GapCollapse>
                  ) : null}
                </AnimatePresence>
              </Flex>
            </AutoHeight>

            <Flex gap="2" justify="end" mt="2">
              <Button
                type="button"
                variant="soft"
                onClick={() => setDisableOpen(false)}
                disabled={disableSaving}
              >
                {t("common.cancel")}
              </Button>
              <MotionButton
                type="submit"
                color="red"
                whileTap={
                  disableSaving ||
                  (disableUseRecovery ? !disableCode.trim() : disableCode.length !== 6)
                    ? undefined
                    : CONTROL_MOTION.tap
                }
                transition={CONTROL_MOTION.transition}
                disabled={
                  disableSaving ||
                  (disableUseRecovery ? !disableCode.trim() : disableCode.length !== 6)
                }
              >
                {t("common.confirm")}
              </MotionButton>
            </Flex>
          </form>
        </Dialog.Content>
      </Dialog.Root>
    </Card>
  );
};

export default TwoFactorEnabled;
