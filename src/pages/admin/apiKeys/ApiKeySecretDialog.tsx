import React from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { Button, Callout, Dialog, Flex, Text } from "@radix-ui/themes";
import { AlertTriangle, Check, Copy, Terminal } from "lucide-react";
import { motion } from "motion/react";
import { TogglePop } from "@/components/motion";
import { MotionButton, MotionIconButton } from "@/components/ui/motion-radix";
import { CONTROL_MOTION, FEEDBACK_MOTION } from "@/lib/motion";

type ApiKeySecretDialogProps = {
  open: boolean;
  title: string;
  keyName: string;
  secret: string;
  onClose: () => void;
};

export default function ApiKeySecretDialog({
  open,
  title,
  keyName,
  secret,
  onClose,
}: ApiKeySecretDialogProps) {
  const { t } = useTranslation();
  const [copiedSecret, setCopiedSecret] = React.useState(false);
  const [copiedCurl, setCopiedCurl] = React.useState(false);

  React.useEffect(() => {
    if (open) {
      setCopiedSecret(false);
      setCopiedCurl(false);
    }
  }, [open, secret]);

  const origin = typeof window !== "undefined" ? window.location.origin : "https://your-komari-host";
  const curlExample = `curl -s -H "Authorization: Bearer ${secret}" "${origin}/api/admin/client/list"`;

  const copyText = async (text: string, which: "secret" | "curl") => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === "secret") {
        setCopiedSecret(true);
        window.setTimeout(() => setCopiedSecret(false), 2000);
      } else {
        setCopiedCurl(true);
        window.setTimeout(() => setCopiedCurl(false), 2000);
      }
      toast.success(t("common.copied", "Copied"));
    } catch {
      toast.error(t("common.copy_failed", "Failed to copy"));
    }
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) return;
      }}
    >
      <Dialog.Content
        maxWidth="540px"
        onEscapeKeyDown={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => event.preventDefault()}
      >
        <Dialog.Title>{title}</Dialog.Title>
        <Dialog.Description size="2" color="gray" mb="4">
          {t("apiKeys.secret_dialog.subtitle", { name: keyName })}
        </Dialog.Description>

        <Flex direction="column" gap="4">
          <Callout.Root color="amber" size="1">
            <Callout.Icon>
              <AlertTriangle size={16} />
            </Callout.Icon>
            <Callout.Text>{t("apiKeys.secret_dialog.once_warning")}</Callout.Text>
          </Callout.Root>

          <Flex direction="column" gap="2">
            <Text size="2" weight="medium">
              {t("apiKeys.secret_dialog.token_label")}
            </Text>
            <motion.div
              key={secret}
              initial={FEEDBACK_MOTION.pop.initial}
              animate={FEEDBACK_MOTION.pop.animate}
              transition={FEEDBACK_MOTION.pop.transition}
              className="flex items-center justify-between gap-2 rounded-[var(--radius-3)] border border-[var(--gray-a5)] bg-[var(--accent-2)] px-3 py-2.5"
            >
              <code className="font-mono text-xs sm:text-sm font-semibold break-all text-[var(--gray-12)] select-all">
                {secret}
              </code>
              <MotionButton
                type="button"
                size="1"
                variant="soft"
                whileTap={CONTROL_MOTION.tap}
                transition={CONTROL_MOTION.transition}
                onClick={() => void copyText(secret, "secret")}
              >
                <TogglePop value={copiedSecret}>
                  {copiedSecret ? <Check size={14} /> : <Copy size={14} />}
                </TogglePop>
                {copiedSecret ? t("common.copied", "Copied") : t("common.copy", "Copy")}
              </MotionButton>
            </motion.div>
          </Flex>

          <Flex direction="column" gap="2">
            <Flex align="center" gap="1">
              <Terminal size={14} className="text-[var(--gray-10)]" />
              <Text size="2" weight="medium">
                {t("apiKeys.secret_dialog.curl_example")}
              </Text>
            </Flex>
            <Flex
              align="start"
              justify="between"
              gap="2"
              className="rounded-[var(--radius-3)] border border-[var(--gray-a4)] bg-[var(--color-surface)] px-3 py-2"
            >
              <code className="font-mono text-xs break-all text-[var(--gray-11)] select-all">
                {curlExample}
              </code>
              <MotionIconButton
                type="button"
                size="1"
                variant="ghost"
                whileTap={CONTROL_MOTION.tap}
                transition={CONTROL_MOTION.transition}
                onClick={() => void copyText(curlExample, "curl")}
                aria-label={t("common.copy", "Copy")}
              >
                <TogglePop value={copiedCurl}>
                  {copiedCurl ? <Check size={14} /> : <Copy size={14} />}
                </TogglePop>
              </MotionIconButton>
            </Flex>
          </Flex>

          <Flex justify="end">
            <Button type="button" onClick={onClose}>
              {t("apiKeys.secret_dialog.saved_close")}
            </Button>
          </Flex>
        </Flex>
      </Dialog.Content>
    </Dialog.Root>
  );
}
