import React from "react";
import { useTranslation } from "react-i18next";
import { AlertCircle, Lock, ShieldCheck } from "lucide-react";
import { Button, Callout, Dialog, Flex, Text, Tooltip } from "@radix-ui/themes";
import { AnimatePresence, motion } from "motion/react";
import OtpCodeInput from "@/components/auth/OtpCodeInput";
import {
  activateDefaultStepUpWindow,
  syncStepUpExpiry,
  useStepUpState,
} from "@/components/auth/stepUpStore";
import GapCollapse from "@/components/GapCollapse";
import { AutoHeight, Swap, TogglePop } from "@/components/motion";
import { MotionButton, MotionIconButton } from "@/components/ui/motion-radix";
import { api, errorMessage } from "@/lib/http";
import { CONTROL_MOTION, FEEDBACK_MOTION } from "@/lib/motion";
import { SPACE } from "@/lib/spacing";

export function StepUpStatusPill({ twoFaEnabled }: { twoFaEnabled: boolean }) {
  const { t } = useTranslation();
  const { isVerified, formattedRemaining, locking, lockNow } = useStepUpState();

  return (
    <AnimatePresence initial={false}>
      {twoFaEnabled && isVerified ? (
        <motion.div
          key="step-up-pill"
          initial={FEEDBACK_MOTION.pop.initial}
          animate={FEEDBACK_MOTION.pop.animate}
          exit={FEEDBACK_MOTION.pop.exit}
          transition={FEEDBACK_MOTION.pop.transition}
          className="inline-flex items-center gap-1.5 rounded-[var(--radius-3)] border border-[var(--green-a6)] bg-[var(--green-a2)] px-2.5 py-1 text-xs font-medium text-[var(--green-11)]"
        >
          <TogglePop value={isVerified}>
            <ShieldCheck size={13} />
          </TogglePop>
          <span style={{ fontVariantNumeric: "tabular-nums" }}>
            {t("account.two_factor.step_up_verified", { time: formattedRemaining })}
          </span>
          <Tooltip content={t("account.two_factor.step_up_lock")}>
            <MotionIconButton
              type="button"
              size="1"
              variant="ghost"
              color="green"
              whileTap={CONTROL_MOTION.tap}
              transition={CONTROL_MOTION.transition}
              onClick={() => void lockNow()}
              disabled={locking}
              aria-label={t("account.two_factor.step_up_lock")}
            >
              <Lock size={12} />
            </MotionIconButton>
          </Tooltip>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

type InlineTwoFactorFieldProps = {
  twoFaEnabled: boolean;
  allowStepUp?: boolean;
  code: string;
  onCodeChange: (code: string) => void;
  onComplete?: (code: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  error?: string;
  errorKey?: number | string;
  autoFocus?: boolean;
  onRequireCodeChange?: (requiresInput: boolean) => void;
};

export function InlineTwoFactorField({
  twoFaEnabled,
  allowStepUp = true,
  code,
  onCodeChange,
  onComplete,
  disabled = false,
  invalid = false,
  error,
  errorKey,
  autoFocus = false,
  onRequireCodeChange,
}: InlineTwoFactorFieldProps) {
  const { t } = useTranslation();
  const { isVerified, formattedRemaining } = useStepUpState();
  const [forceCode, setForceCode] = React.useState(false);

  React.useEffect(() => {
    if (!isVerified) {
      setForceCode(false);
    }
  }, [isVerified]);

  const usingStepUp = twoFaEnabled && allowStepUp && isVerified && !forceCode;
  const requiresInput = twoFaEnabled && !usingStepUp;

  React.useEffect(() => {
    onRequireCodeChange?.(requiresInput);
  }, [onRequireCodeChange, requiresInput]);

  if (!twoFaEnabled) {
    return null;
  }

  const hasError = Boolean(error) || invalid;

  return (
    <AutoHeight>
      <Swap swapKey={usingStepUp ? "step-up-ready" : "step-up-input"} className="w-full">
        {usingStepUp ? (
          <Flex
            align="center"
            justify="between"
            gap="2"
            wrap="wrap"
            className="rounded-[var(--radius-3)] border border-[var(--green-a5)] bg-[var(--green-a2)] px-3 py-2.5"
          >
            <Flex align="center" gap="2">
              <TogglePop value={usingStepUp}>
                <ShieldCheck size={16} className="text-[var(--green-10)] shrink-0" />
              </TogglePop>
              <Text size="2" weight="medium" color="green" style={{ fontVariantNumeric: "tabular-nums" }}>
                {t("account.two_factor.step_up_ready_hint", {
                  time: formattedRemaining,
                })}
              </Text>
            </Flex>
            <Button
              type="button"
              size="1"
              variant="ghost"
              disabled={disabled}
              onClick={() => {
                setForceCode(true);
                onCodeChange("");
              }}
            >
              {t("account.two_factor.step_up_reenter")}
            </Button>
          </Flex>
        ) : (
          <Flex
            direction="column"
            gap="2"
            className="rounded-[var(--radius-3)] border border-[var(--gray-a4)] bg-[var(--accent-2)] p-3"
          >
            <Text size="2" weight="medium">
              {t("account.2fa_otp_input_prompt")}
            </Text>
            <OtpCodeInput
              value={code}
              onChange={onCodeChange}
              onComplete={onComplete}
              disabled={disabled}
              invalid={hasError}
              errorKey={errorKey}
              autoFocus={autoFocus || forceCode}
            />
            <AnimatePresence initial={false}>
              {error ? (
                <GapCollapse key={error} gap={SPACE.compact}>
                  <Text size="2" color="red">
                    {error}
                  </Text>
                </GapCollapse>
              ) : null}
            </AnimatePresence>
          </Flex>
        )}
      </Swap>
    </AutoHeight>
  );
}

type StepUpVerifyDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onVerified: () => void | Promise<void>;
};

export function StepUpVerifyDialog({
  open,
  onOpenChange,
  onVerified,
}: StepUpVerifyDialogProps) {
  const { t } = useTranslation();
  const [code, setCode] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState("");
  const [errorKey, setErrorKey] = React.useState(0);

  React.useEffect(() => {
    if (open) {
      setCode("");
      setError("");
      setErrorKey(0);
      setSubmitting(false);
    }
  }, [open]);

  const submitVerification = React.useCallback(
    async (submittedCode?: string) => {
      const token = (submittedCode ?? code).trim();
      if (token.length !== 6) {
        setError(t("account.otp_empty_error"));
        setErrorKey((k) => k + 1);
        return;
      }
      setSubmitting(true);
      setError("");
      try {
        const res = await api.postData<{ verified?: boolean; step_up_expires_at?: string }>(
          "/api/admin/2fa/verify",
          { code: token },
        );
        if (res?.step_up_expires_at) {
          syncStepUpExpiry(res.step_up_expires_at);
        } else {
          activateDefaultStepUpWindow();
        }
        onOpenChange(false);
        await onVerified();
      } catch (err) {
        setError(errorMessage(err, t("login.request_failed")));
        setErrorKey((k) => k + 1);
      } finally {
        setSubmitting(false);
      }
    },
    [code, onOpenChange, onVerified, t],
  );

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!submitting) {
          onOpenChange(nextOpen);
        }
      }}
    >
      <Dialog.Content maxWidth="400px">
        <Dialog.Title>{t("account.two_factor.step_up_dialog_title")}</Dialog.Title>
        <Dialog.Description size="2" color="gray" mb="4">
          {t("account.two_factor.step_up_dialog_desc")}
        </Dialog.Description>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitVerification();
          }}
          className="flex flex-col gap-4"
        >
          <Flex direction="column" align="center" gap="3">
            <OtpCodeInput
              value={code}
              onChange={(v) => {
                setCode(v);
                if (error) setError("");
              }}
              onComplete={(completed) => {
                void submitVerification(completed);
              }}
              disabled={submitting}
              invalid={Boolean(error)}
              errorKey={errorKey}
              autoFocus
            />
            <AnimatePresence initial={false}>
              {error ? (
                <GapCollapse key={error} gap={SPACE.group} className="w-full">
                  <Callout.Root color="red" size="1">
                    <Callout.Icon>
                      <AlertCircle size={15} />
                    </Callout.Icon>
                    <Callout.Text>{error}</Callout.Text>
                  </Callout.Root>
                </GapCollapse>
              ) : null}
            </AnimatePresence>
          </Flex>

          <Flex justify="end" gap="2">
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
              whileTap={CONTROL_MOTION.tap}
              transition={CONTROL_MOTION.transition}
              disabled={submitting || code.length !== 6}
            >
              {t("common.confirm")}
            </MotionButton>
          </Flex>
        </form>
      </Dialog.Content>
    </Dialog.Root>
  );
}
