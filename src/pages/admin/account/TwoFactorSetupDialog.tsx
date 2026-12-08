import React from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { Badge, Button, Callout, Dialog, Flex, Text } from "@radix-ui/themes";
import { AnimatePresence, motion } from "motion/react";
import { AlertCircle, Check, Copy } from "lucide-react";
import OtpCodeInput from "@/components/auth/OtpCodeInput";
import { activateDefaultStepUpWindow } from "@/components/auth/stepUpStore";
import GapCollapse from "@/components/GapCollapse";
import { Skeleton } from "@/components/ui/skeleton";
import { AutoHeight, SlideSwap, TogglePop } from "@/components/motion";
import { MotionButton, MotionIconButton } from "@/components/ui/motion-radix";
import { CONTROL_MOTION, SKELETON_MOTION } from "@/lib/motion";
import { SPACE } from "@/lib/spacing";
import { api, errorMessage } from "@/lib/http";
import RecoveryCodesPanel from "./RecoveryCodesPanel";
import type { TwoFactorSetupData } from "./twoFactorTypes";

type TwoFactorSetupDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEnabled: () => void;
};

export default function TwoFactorSetupDialog({
  open,
  onOpenChange,
  onEnabled,
}: TwoFactorSetupDialogProps) {
  const { t } = useTranslation();
  const [step, setStep] = React.useState<"verify" | "recovery">("verify");
  const [loadingSetup, setLoadingSetup] = React.useState(false);
  const [setupError, setSetupError] = React.useState("");
  const [setupData, setSetupData] = React.useState<TwoFactorSetupData | null>(null);
  const [code, setCode] = React.useState("");
  const [verifyError, setVerifyError] = React.useState("");
  const [verifyErrorKey, setVerifyErrorKey] = React.useState(0);
  const [submitting, setSubmitting] = React.useState(false);
  const [copiedSecret, setCopiedSecret] = React.useState(false);
  const [recoveryCodes, setRecoveryCodes] = React.useState<string[]>([]);

  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setStep("verify");
    setLoadingSetup(true);
    setSetupError("");
    setSetupData(null);
    setCode("");
    setVerifyError("");
    setVerifyErrorKey(0);
    setCopiedSecret(false);
    setRecoveryCodes([]);

    api
      .postData<TwoFactorSetupData>("/api/admin/2fa/setup")
      .then((data) => {
        if (!cancelled) {
          setSetupData(data);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setSetupError(errorMessage(error, t("account.qr_fetch_error")));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingSetup(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, t]);

  const handleCopySecret = async () => {
    if (!setupData?.secret) return;
    try {
      await navigator.clipboard.writeText(setupData.secret);
      setCopiedSecret(true);
      toast.success(t("common.copied", "Copied"));
      window.setTimeout(() => setCopiedSecret(false), 2000);
    } catch {
      toast.error(t("common.copy_failed", "Failed to copy"));
    }
  };

  const submitEnable = React.useCallback(
    async (submittedCode?: string) => {
      if (!setupData || submitting) return;
      const token = (submittedCode ?? code).trim();
      if (token.length !== 6) {
        setVerifyError(t("account.otp_empty_error"));
        setVerifyErrorKey((k) => k + 1);
        return;
      }
      setSubmitting(true);
      setVerifyError("");
      try {
        const data = await api.postData<{ recovery_codes?: string[] }>("/api/admin/2fa/enable", {
          setup_token: setupData.setup_token,
          code: token,
        });
        activateDefaultStepUpWindow();
        setRecoveryCodes(data?.recovery_codes ?? []);
        setStep("recovery");
        toast.success(t("common.updated_successfully"));
      } catch (error) {
        setVerifyError(errorMessage(error, "Failed to enable 2FA"));
        setVerifyErrorKey((k) => k + 1);
      } finally {
        setSubmitting(false);
      }
    },
    [code, setupData, submitting, t],
  );

  const handleDialogOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && step === "recovery") {
      return;
    }
    if (!nextOpen && submitting) {
      return;
    }
    onOpenChange(nextOpen);
  };

  return (
    <Dialog.Root open={open} onOpenChange={handleDialogOpenChange}>
      <Dialog.Content
        maxWidth="480px"
        onEscapeKeyDown={(event) => {
          if (step === "recovery") event.preventDefault();
        }}
        onPointerDownOutside={(event) => {
          if (step === "recovery") event.preventDefault();
        }}
      >
        <Flex align="center" justify="between" gap="2" mb="1">
          <Dialog.Title mb="0">
            {step === "recovery"
              ? t("account.two_factor.recovery_codes_title")
              : t("account.enable_2fa")}
          </Dialog.Title>
          <TogglePop value={step}>
            <Badge color="gray" variant="soft" size="1">
              {t("account.two_factor.step_badge", {
                current: step === "recovery" ? 2 : 1,
                total: 2,
              })}
            </Badge>
          </TogglePop>
        </Flex>
        <Dialog.Description size="2" color="gray" mb="4">
          {step === "recovery"
            ? t("account.two_factor.recovery_codes_desc")
            : t("account.2fa_qr_code_hint")}
        </Dialog.Description>

        <AutoHeight>
          <div className="overflow-x-hidden px-0.5 -mx-0.5">
            <SlideSwap swapKey={step} direction={step === "recovery" ? 1 : -1}>
              {step === "recovery" ? (
                <RecoveryCodesPanel
                  codes={recoveryCodes}
                  issuer={setupData?.issuer}
                  accountName={setupData?.account_name}
                  onDone={() => {
                    onOpenChange(false);
                    onEnabled();
                  }}
                />
              ) : (
                <Flex direction="column" gap="4">
                  <AnimatePresence initial={false}>
                    {setupError ? (
                      <GapCollapse key={setupError} gap={SPACE.block}>
                        <Callout.Root color="red" size="1">
                          <Callout.Icon>
                            <AlertCircle size={16} />
                          </Callout.Icon>
                          <Callout.Text>{setupError}</Callout.Text>
                        </Callout.Root>
                      </GapCollapse>
                    ) : null}
                  </AnimatePresence>

                  <div className="mx-auto flex h-[220px] w-[220px] items-center justify-center rounded-[var(--radius-4)] border border-[var(--gray-a5)] bg-white p-2.5 shadow-xs">
                    <div className="relative h-[200px] w-[200px]">
                      <AnimatePresence initial={false}>
                        {loadingSetup || !setupData?.qr_code ? (
                          <motion.span
                            key="qr-skeleton"
                            className="absolute inset-0"
                            exit={{ opacity: 0, transition: SKELETON_MOTION.exit }}
                          >
                            <Skeleton width={200} height={200} radius={8} />
                          </motion.span>
                        ) : (
                          <motion.img
                            key="qr"
                            src={setupData.qr_code}
                            alt="2FA QR Code"
                            width={200}
                            height={200}
                            className="absolute inset-0 rounded"
                            initial={{ opacity: 0, scale: 0.96 }}
                            animate={{ opacity: 1, scale: 1 }}
                            transition={SKELETON_MOTION.reveal.transition}
                          />
                        )}
                      </AnimatePresence>
                    </div>
                  </div>

                  {setupData ? (
                    <Flex direction="column" gap="2">
                      <Flex align="center" justify="between" gap="2">
                        <Text size="1" color="gray">
                          {t("account.two_factor.manual_key_label")}
                        </Text>
                        <Badge variant="soft" color="gray" size="1">
                          {setupData.issuer} · {setupData.account_name}
                        </Badge>
                      </Flex>
                      <Flex
                        align="center"
                        justify="between"
                        gap="2"
                        className="rounded-[var(--radius-3)] border border-[var(--gray-a4)] bg-[var(--accent-2)] px-3 py-2"
                      >
                        <code className="font-mono text-xs sm:text-sm font-medium tracking-wider break-all text-[var(--gray-12)] select-all">
                          {setupData.manual_key}
                        </code>
                        <MotionIconButton
                          type="button"
                          size="1"
                          variant="ghost"
                          whileTap={CONTROL_MOTION.tap}
                          transition={CONTROL_MOTION.transition}
                          onClick={handleCopySecret}
                          aria-label={t("account.two_factor.copy_secret")}
                        >
                          <TogglePop value={copiedSecret}>
                            {copiedSecret ? <Check size={14} /> : <Copy size={14} />}
                          </TogglePop>
                        </MotionIconButton>
                      </Flex>
                    </Flex>
                  ) : null}

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void submitEnable();
                    }}
                    className="flex flex-col gap-3"
                  >
                    <Flex direction="column" gap="2">
                      <Text size="2" weight="medium">
                        {t("account.2fa_otp_input_prompt")}
                      </Text>
                      <OtpCodeInput
                        value={code}
                        onChange={(v) => {
                          setCode(v);
                          if (verifyError) setVerifyError("");
                        }}
                        onComplete={(completed) => {
                          void submitEnable(completed);
                        }}
                        disabled={submitting || loadingSetup || Boolean(setupError)}
                        invalid={Boolean(verifyError)}
                        errorKey={verifyErrorKey}
                        autoFocus
                      />
                      <AnimatePresence initial={false}>
                        {verifyError ? (
                          <GapCollapse key={verifyError} gap={SPACE.group}>
                            <Text size="2" color="red">
                              {verifyError}
                            </Text>
                          </GapCollapse>
                        ) : null}
                      </AnimatePresence>
                    </Flex>
                    <Flex justify="end" gap="2" mt="1">
                      <Button
                        type="button"
                        variant="soft"
                        onClick={() => onOpenChange(false)}
                        disabled={submitting}
                      >
                        {t("common.cancel")}
                      </Button>
                      <MotionButton
                        type="submit"
                        whileTap={
                          submitting || loadingSetup || Boolean(setupError) || code.length !== 6
                            ? undefined
                            : CONTROL_MOTION.tap
                        }
                        transition={CONTROL_MOTION.transition}
                        disabled={submitting || loadingSetup || Boolean(setupError) || code.length !== 6}
                      >
                        {t("account.two_factor.verify_and_enable")}
                      </MotionButton>
                    </Flex>
                  </form>
                </Flex>
              )}
            </SlideSwap>
          </div>
        </AutoHeight>
      </Dialog.Content>
    </Dialog.Root>
  );
}
