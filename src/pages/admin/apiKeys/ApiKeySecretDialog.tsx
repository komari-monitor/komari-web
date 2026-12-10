import React from "react";
import { useTranslation } from "react-i18next";
import { Button, Callout, Dialog, Flex, Text } from "@radix-ui/themes";
import { AlertTriangle, Terminal } from "lucide-react";
import { motion } from "motion/react";
import { CopyButton } from "@/components/motion";
import { FEEDBACK_MOTION } from "@/lib/motion";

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
              data-copied={copiedSecret ? "true" : "false"}
              initial={FEEDBACK_MOTION.pop.initial}
              animate={FEEDBACK_MOTION.pop.animate}
              transition={FEEDBACK_MOTION.pop.transition}
              className="km-copy-flash flex items-center justify-between gap-2 rounded-[var(--radius-3)] border border-[var(--gray-a5)] bg-[var(--accent-2)] px-3 py-2.5"
            >
              <code className="font-mono text-xs sm:text-sm font-semibold break-all text-[var(--gray-12)] select-all">
                {secret}
              </code>
              <CopyButton
                text={secret}
                size="1"
                variant="soft"
                onCopiedChange={setCopiedSecret}
              />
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
              data-copied={copiedCurl ? "true" : "false"}
              className="km-copy-flash rounded-[var(--radius-3)] border border-[var(--gray-a4)] bg-[var(--color-surface)] px-3 py-2"
            >
              <code className="font-mono text-xs break-all text-[var(--gray-11)] select-all">
                {curlExample}
              </code>
              <CopyButton
                iconOnly
                text={curlExample}
                size="1"
                variant="ghost"
                onCopiedChange={setCopiedCurl}
                aria-label={t("common.copy", "Copy")}
              />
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
