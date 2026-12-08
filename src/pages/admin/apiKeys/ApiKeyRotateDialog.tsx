import React from "react";
import { useTranslation } from "react-i18next";
import { Button, Callout, Dialog, Flex, Text } from "@radix-ui/themes";
import { AlertTriangle } from "lucide-react";
import { AnimatePresence } from "motion/react";
import { InlineTwoFactorField } from "@/components/auth/TwoFactorStepUp";
import {
  activateDefaultStepUpWindow,
  clearStepUpExpiry,
} from "@/components/auth/stepUpStore";
import GapCollapse from "@/components/GapCollapse";
import { AutoHeight } from "@/components/motion";
import { MotionButton } from "@/components/ui/motion-radix";
import { ApiError, api, errorMessage, serverMessage } from "@/lib/http";
import { CONTROL_MOTION } from "@/lib/motion";
import { SPACE } from "@/lib/spacing";
import type { ApiKeyItem } from "./types";

type ApiKeyRotateDialogProps = {
  open: boolean;
  targetKey: ApiKeyItem | null;
  twoFaEnabled: boolean;
  onOpenChange: (open: boolean) => void;
  onRotated: (item: ApiKeyItem, secret: string) => void;
};

export default function ApiKeyRotateDialog({
  open,
  targetKey,
  twoFaEnabled,
  onOpenChange,
  onRotated,
}: ApiKeyRotateDialogProps) {
  const { t } = useTranslation();
  const [twoFaCode, setTwoFaCode] = React.useState("");
  const [needsCodeInput, setNeedsCodeInput] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState("");
  const [errorKey, setErrorKey] = React.useState(0);

  React.useEffect(() => {
    if (open) {
      setTwoFaCode("");
      setError("");
      setErrorKey(0);
    }
  }, [open, targetKey?.id]);

  const submitRotate = React.useCallback(
    async (submittedCode?: string) => {
      if (!targetKey || saving) return;
      const otp = (submittedCode ?? twoFaCode).trim();
      if (twoFaEnabled && needsCodeInput && otp.length !== 6) {
        setError(t("account.otp_empty_error"));
        setErrorKey((k) => k + 1);
        return;
      }
      setSaving(true);
      setError("");
      try {
        const body = twoFaEnabled && otp.length === 6 ? { "2fa_code": otp } : {};
        const data = await api.postData<{ api_key: ApiKeyItem; secret: string }>(
          `/api/admin/api-keys/${encodeURIComponent(targetKey.id)}/rotate`,
          body,
        );
        if (otp.length === 6) {
          activateDefaultStepUpWindow();
        }
        onOpenChange(false);
        onRotated(data.api_key, data.secret);
      } catch (err) {
        if (
          err instanceof ApiError &&
          err.status === 401 &&
          serverMessage(err)?.toLowerCase().includes("required")
        ) {
          clearStepUpExpiry();
        }
        setError(errorMessage(err, t("apiKeys.rotate_failed")));
        setErrorKey((k) => k + 1);
      } finally {
        setSaving(false);
      }
    },
    [needsCodeInput, onOpenChange, onRotated, saving, t, targetKey, twoFaCode, twoFaEnabled],
  );

  const waitingForCode = twoFaEnabled && needsCodeInput && twoFaCode.length !== 6;

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!saving) onOpenChange(nextOpen);
      }}
    >
      <Dialog.Content maxWidth="440px">
        <Dialog.Title>{t("apiKeys.rotate_title")}</Dialog.Title>
        <Dialog.Description size="2" color="gray">
          {t("apiKeys.rotate_confirm", { name: targetKey?.name ?? "" })}
        </Dialog.Description>

        <AutoHeight>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitRotate();
            }}
            className="mt-4 flex flex-col gap-4"
          >
            <Callout.Root color="amber" size="1">
              <Callout.Icon>
                <AlertTriangle size={16} />
              </Callout.Icon>
              <Callout.Text>{t("apiKeys.rotate_warning")}</Callout.Text>
            </Callout.Root>

            <InlineTwoFactorField
              twoFaEnabled={twoFaEnabled}
              allowStepUp
              code={twoFaCode}
              onCodeChange={(v) => {
                setTwoFaCode(v);
                if (error) setError("");
              }}
              onComplete={(completed) => {
                void submitRotate(completed);
              }}
              onRequireCodeChange={setNeedsCodeInput}
              disabled={saving}
              invalid={Boolean(error)}
              errorKey={errorKey}
              autoFocus
            />

            <AnimatePresence initial={false}>
              {error ? (
                <GapCollapse key={error} gap={SPACE.block}>
                  <Text size="2" color="red">
                    {error}
                  </Text>
                </GapCollapse>
              ) : null}
            </AnimatePresence>

            <Flex justify="end" gap="2">
              <Button
                type="button"
                variant="soft"
                onClick={() => onOpenChange(false)}
                disabled={saving}
              >
                {t("common.cancel")}
              </Button>
              <MotionButton
                type="submit"
                color="amber"
                whileTap={saving || waitingForCode ? undefined : CONTROL_MOTION.tap}
                transition={CONTROL_MOTION.transition}
                disabled={saving || waitingForCode}
              >
                {t("apiKeys.actions.rotate")}
              </MotionButton>
            </Flex>
          </form>
        </AutoHeight>
      </Dialog.Content>
    </Dialog.Root>
  );
}
