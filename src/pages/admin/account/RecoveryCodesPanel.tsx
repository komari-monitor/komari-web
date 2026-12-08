import React from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { Button, Callout, Checkbox, Flex, Text } from "@radix-ui/themes";
import { AlertTriangle, Check, Copy, Download, Printer } from "lucide-react";
import { motion } from "motion/react";
import { StaggeredItem, StaggeredList, TogglePop } from "@/components/motion";
import { MotionButton } from "@/components/ui/motion-radix";
import { CONTROL_MOTION } from "@/lib/motion";

type RecoveryCodesPanelProps = {
  codes: string[];
  issuer?: string;
  accountName?: string;
  onDone: () => void;
  doneLabel?: string;
};

export default function RecoveryCodesPanel({
  codes,
  issuer = "Komari",
  accountName = "",
  onDone,
  doneLabel,
}: RecoveryCodesPanelProps) {
  const { t } = useTranslation();
  const [copied, setCopied] = React.useState(false);
  const [copiedSingle, setCopiedSingle] = React.useState<string | null>(null);
  const [acknowledged, setAcknowledged] = React.useState(false);

  const buildDownloadText = () => {
    const lines = [
      `${issuer} - ${t("account.two_factor.recovery_codes_title")}`,
      accountName ? `${t("login.username")}: ${accountName}` : "",
      `${t("account.two_factor.generated_at")}: ${new Date().toISOString()}`,
      "",
      t("account.two_factor.recovery_codes_once_warning"),
      "",
      ...codes.map((code, idx) => `${String(idx + 1).padStart(2, "0")}. ${code}`),
      "",
    ].filter((line, idx, arr) => !(line === "" && arr[idx - 1] === ""));
    return lines.join("\n");
  };

  const handleCopyAll = async () => {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setCopied(true);
      toast.success(t("common.copied", "Copied"));
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(t("common.copy_failed", "Failed to copy"));
    }
  };

  const handleCopyOne = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedSingle(code);
      toast.success(t("common.copied", "Copied"));
      window.setTimeout(() => {
        setCopiedSingle((prev) => (prev === code ? null : prev));
      }, 1500);
    } catch {
      toast.error(t("common.copy_failed", "Failed to copy"));
    }
  };

  const handleDownload = () => {
    const content = buildDownloadText();
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "komari-recovery-codes.txt";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handlePrint = () => {
    const win = window.open("", "_blank", "width=560,height=680");
    if (!win) {
      window.print();
      return;
    }
    const doc = win.document;
    const style = doc.createElement("style");
    style.textContent =
      "body{font-family:system-ui,-apple-system,sans-serif;padding:32px;color:#111}h1{font-size:18px;margin-bottom:8px}p{font-size:13px;color:#444}ul{list-style:none;padding:0;display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:20px}li{font-family:monospace;font-size:15px;padding:8px 12px;border:1px solid #ddd;border-radius:6px}";
    doc.head.appendChild(style);
    const title = doc.createElement("h1");
    title.textContent = `${issuer} — ${t("account.two_factor.recovery_codes_title")}`;
    const meta = doc.createElement("p");
    meta.textContent = [
      accountName ? `${t("login.username")}: ${accountName}` : "",
      new Date().toLocaleString(),
    ]
      .filter(Boolean)
      .join(" · ");
    const warn = doc.createElement("p");
    warn.textContent = t("account.two_factor.recovery_codes_once_warning");
    const list = doc.createElement("ul");
    codes.forEach((code, idx) => {
      const li = doc.createElement("li");
      li.textContent = `${String(idx + 1).padStart(2, "0")}. ${code}`;
      list.appendChild(li);
    });
    doc.body.append(title, meta, warn, list);
    win.focus();
    win.print();
    win.close();
  };

  return (
    <Flex direction="column" gap="4">
      <Callout.Root color="amber" size="1">
        <Callout.Icon>
          <AlertTriangle size={16} />
        </Callout.Icon>
        <Callout.Text>{t("account.two_factor.recovery_codes_once_warning")}</Callout.Text>
      </Callout.Root>

      <StaggeredList className="grid grid-cols-2 gap-2">
        {codes.map((code, index) => {
          const isCopied = copiedSingle === code;
          return (
            <StaggeredItem key={code}>
              <motion.button
                type="button"
                whileTap={CONTROL_MOTION.tap}
                transition={CONTROL_MOTION.transition}
                onClick={() => void handleCopyOne(code)}
                className="flex w-full items-center justify-between gap-2 rounded-[var(--radius-3)] border border-[var(--gray-a4)] bg-[var(--accent-2)] px-3 py-2 font-mono text-sm text-left transition-colors hover:border-[var(--accent-7)] cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <span className="text-xs text-[var(--gray-9)] select-none">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="font-semibold tracking-wider text-[var(--gray-12)]">
                    {code}
                  </span>
                </span>
                <TogglePop value={isCopied} className="text-[var(--gray-9)]">
                  {isCopied ? (
                    <Check size={13} className="text-[var(--green-10)]" />
                  ) : (
                    <Copy size={12} />
                  )}
                </TogglePop>
              </motion.button>
            </StaggeredItem>
          );
        })}
      </StaggeredList>

      <Flex gap="2" wrap="wrap">
        <MotionButton
          type="button"
          variant="soft"
          whileTap={CONTROL_MOTION.tap}
          transition={CONTROL_MOTION.transition}
          onClick={handleCopyAll}
        >
          <TogglePop value={copied}>
            {copied ? <Check size={14} /> : <Copy size={14} />}
          </TogglePop>
          {copied ? t("common.copied", "Copied") : t("account.two_factor.copy_all")}
        </MotionButton>
        <MotionButton
          type="button"
          variant="soft"
          whileTap={CONTROL_MOTION.tap}
          transition={CONTROL_MOTION.transition}
          onClick={handleDownload}
        >
          <Download size={14} />
          {t("account.two_factor.download_txt")}
        </MotionButton>
        <MotionButton
          type="button"
          variant="soft"
          whileTap={CONTROL_MOTION.tap}
          transition={CONTROL_MOTION.transition}
          onClick={handlePrint}
        >
          <Printer size={14} />
          {t("account.two_factor.print")}
        </MotionButton>
      </Flex>

      <label className="flex items-center gap-2 cursor-pointer select-none">
        <Checkbox
          checked={acknowledged}
          onCheckedChange={(checked) => setAcknowledged(Boolean(checked))}
        />
        <Text size="2">{t("account.two_factor.acknowledge_saved")}</Text>
      </label>

      <Flex justify="end">
        <Button type="button" disabled={!acknowledged} onClick={onDone}>
          {doneLabel ?? t("common.done")}
        </Button>
      </Flex>
    </Flex>
  );
}
