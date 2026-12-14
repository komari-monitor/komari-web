import React from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import {
  Badge,
  Button,
  Callout,
  Card,
  Checkbox,
  Dialog,
  Flex,
  Select,
  Switch,
  Text,
  TextArea,
  TextField,
} from "@radix-ui/themes";
import { AlertTriangle, ShieldAlert } from "lucide-react";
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
import {
  DANGEROUS_SCOPES,
  SCOPE_PRESETS,
  scopeI18nKey,
  type ApiKeyItem,
  type ScopeCatalogItem,
  type ScopePreset,
} from "./types";

type ExpirationPreset = "keep" | "7d" | "30d" | "90d" | "365d" | "custom" | "never";

type ApiKeyFormDialogProps = {
  open: boolean;
  mode: "create" | "edit";
  initialKey?: ApiKeyItem | null;
  scopeCatalog: ScopeCatalogItem[];
  twoFaEnabled: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (item: ApiKeyItem, secret: string) => void;
  onUpdated: (item: ApiKeyItem) => void;
};

const PRESET_DAYS: Record<"7d" | "30d" | "90d" | "365d", number> = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
  "365d": 365,
};

function arraysEqualSorted(a: string[], b: string[]) {
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.length === sb.length && sa.every((val, idx) => val === sb[idx]);
}

function defaultCustomLocalDatetime() {
  const target = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${target.getFullYear()}-${pad(target.getMonth() + 1)}-${pad(target.getDate())}T${pad(target.getHours())}:${pad(target.getMinutes())}`;
}

export default function ApiKeyFormDialog({
  open,
  mode,
  initialKey,
  scopeCatalog,
  twoFaEnabled,
  onOpenChange,
  onCreated,
  onUpdated,
}: ApiKeyFormDialogProps) {
  const { t } = useTranslation();
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [scopes, setScopes] = React.useState<string[]>(["nodes:read"]);
  const [dataMasking, setDataMasking] = React.useState(false);
  const [expirationPreset, setExpirationPreset] = React.useState<ExpirationPreset>("90d");
  const [customExpiry, setCustomExpiry] = React.useState("");
  const [allowedIpsText, setAllowedIpsText] = React.useState("");
  const [twoFaCode, setTwoFaCode] = React.useState("");
  const [needsCodeInput, setNeedsCodeInput] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState("");
  const [errorKey, setErrorKey] = React.useState(0);

  React.useEffect(() => {
    if (!open) return;
    setError("");
    setErrorKey(0);
    setTwoFaCode("");
    if (mode === "edit" && initialKey) {
      setName(initialKey.name);
      setDescription(initialKey.description || "");
      setScopes(initialKey.scopes.length > 0 ? [...initialKey.scopes] : ["nodes:read"]);
      setDataMasking(Boolean(initialKey.data_masking));
      setExpirationPreset(initialKey.expires_at ? "keep" : "never");
      setCustomExpiry(defaultCustomLocalDatetime());
      setAllowedIpsText((initialKey.allowed_ips || []).join("\n"));
    } else {
      setName("");
      setDescription("");
      setScopes(["nodes:read"]);
      setDataMasking(false);
      setExpirationPreset("90d");
      setCustomExpiry(defaultCustomLocalDatetime());
      setAllowedIpsText("");
    }
  }, [open, mode, initialKey]);

  const isFullAdmin = scopes.includes("*");
  const hasDangerousScope = scopes.some((s) => DANGEROUS_SCOPES.has(s));
  const scopesChanged =
    mode === "edit" && initialKey
      ? !arraysEqualSorted(scopes, initialKey.scopes)
      : false;
  const maskingRelaxed =
    mode === "edit" && Boolean(initialKey?.data_masking) && !dataMasking;
  const requires2FA = twoFaEnabled && (mode === "create" || scopesChanged || maskingRelaxed);

  const groupedScopes = React.useMemo(() => {
    const groups = new Map<string, ScopeCatalogItem[]>();
    for (const item of scopeCatalog) {
      if (item.id === "*") continue;
      const list = groups.get(item.group) ?? [];
      list.push(item);
      groups.set(item.group, list);
    }
    return Array.from(groups.entries());
  }, [scopeCatalog]);

  const toggleFullAdmin = (checked: boolean) => {
    if (checked) {
      setScopes(["*"]);
    } else {
      setScopes(["nodes:read"]);
    }
  };

  const toggleScope = (scopeId: string, checked: boolean) => {
    setScopes((prev) => {
      const base = prev.filter((s) => s !== "*");
      if (checked) {
        return base.includes(scopeId) ? base : [...base, scopeId];
      }
      return base.filter((s) => s !== scopeId);
    });
  };

  const applyPreset = (preset: ScopePreset) => {
    setScopes([...preset.scopes]);
    if (preset.dataMasking !== undefined) {
      setDataMasking(preset.dataMasking);
    }
  };

  const submitForm = async (submittedOtp?: string) => {
    const otpToSend = (submittedOtp ?? twoFaCode).trim();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError(t("apiKeys.form.name_required"));
      setErrorKey((k) => k + 1);
      return;
    }
    if (scopes.length === 0) {
      setError(t("apiKeys.form.scope_required"));
      setErrorKey((k) => k + 1);
      return;
    }
    if (requires2FA && needsCodeInput && otpToSend.length !== 6) {
      setError(t("account.otp_empty_error"));
      setErrorKey((k) => k + 1);
      return;
    }

    let expiresInDays: number | undefined;
    let expiresAt: string | undefined;
    let clearExpiration = false;

    if (expirationPreset === "never") {
      if (mode === "edit") {
        clearExpiration = true;
      } else {
        expiresInDays = 0;
      }
    } else if (expirationPreset === "custom") {
      const parsed = new Date(customExpiry);
      if (!customExpiry || Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
        setError(t("apiKeys.form.invalid_custom_expiry"));
        setErrorKey((k) => k + 1);
        return;
      }
      expiresAt = parsed.toISOString();
    } else if (expirationPreset !== "keep") {
      expiresInDays = PRESET_DAYS[expirationPreset];
    }

    const allowedIps = allowedIpsText
      .split(/[\s,]+/)
      .map((item) => item.trim())
      .filter(Boolean);

    setSaving(true);
    setError("");
    try {
      const twoFaField =
        requires2FA && otpToSend.length === 6 ? { "2fa_code": otpToSend } : {};

      if (mode === "create") {
        const res = await api.postData<{ api_key: ApiKeyItem; secret: string }>(
          "/api/admin/api-keys",
          {
            name: trimmedName,
            description: description.trim(),
            scopes,
            data_masking: dataMasking,
            allowed_ips: allowedIps,
            ...(expiresAt ? { expires_at: expiresAt } : {}),
            ...(expiresInDays !== undefined ? { expires_in_days: expiresInDays } : {}),
            ...twoFaField,
          },
        );
        if (otpToSend.length === 6) {
          activateDefaultStepUpWindow();
        }
        onOpenChange(false);
        onCreated(res.api_key, res.secret);
      } else if (initialKey) {
        const payload: Record<string, unknown> = {
          name: trimmedName,
          description: description.trim(),
          scopes,
          data_masking: dataMasking,
          allowed_ips: allowedIps,
          ...(clearExpiration ? { clear_expiration: true } : {}),
          ...(expiresAt ? { expires_at: expiresAt } : {}),
          ...(expiresInDays !== undefined ? { expires_in_days: expiresInDays } : {}),
          ...twoFaField,
        };
        const res = await api.patchData<{ api_key: ApiKeyItem }>(
          `/api/admin/api-keys/${encodeURIComponent(initialKey.id)}`,
          payload,
        );
        if (otpToSend.length === 6) {
          activateDefaultStepUpWindow();
        }
        toast.success(t("common.updated_successfully"));
        onOpenChange(false);
        onUpdated(res.api_key);
      }
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.status === 401 &&
        serverMessage(err)?.toLowerCase().includes("required")
      ) {
        clearStepUpExpiry();
      }
      setError(errorMessage(err, t("apiKeys.form.save_failed")));
      setErrorKey((k) => k + 1);
    } finally {
      setSaving(false);
    }
  };

  const waitingForCode = requires2FA && needsCodeInput && twoFaCode.length !== 6;

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!saving) onOpenChange(nextOpen);
      }}
    >
      <Dialog.Content maxWidth="620px" className="max-h-[90vh] overflow-y-auto">
        <Dialog.Title>
          {mode === "create" ? t("apiKeys.create_title") : t("apiKeys.edit_title")}
        </Dialog.Title>
        <Dialog.Description size="2" color="gray" mb="4">
          {mode === "create" ? t("apiKeys.create_desc") : t("apiKeys.edit_desc")}
        </Dialog.Description>

        <AutoHeight>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitForm();
            }}
            className="flex flex-col gap-4"
          >
            <Flex direction="column" gap="1">
              <Text as="label" size="2" weight="bold">
                {t("apiKeys.form.name")}
              </Text>
              <TextField.Root
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("apiKeys.form.name_placeholder")}
                maxLength={100}
                disabled={saving}
                autoFocus
              />
            </Flex>

            <Flex direction="column" gap="1">
              <Text as="label" size="2" weight="bold">
                {t("apiKeys.form.description")}
              </Text>
              <TextField.Root
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t("apiKeys.form.description_placeholder")}
                maxLength={500}
                disabled={saving}
              />
            </Flex>

            <Flex direction="column" gap="2">
              <Text size="2" weight="bold">
                {t("apiKeys.form.expiration")}
              </Text>
              <Select.Root
                value={expirationPreset}
                onValueChange={(val) => setExpirationPreset(val as ExpirationPreset)}
                disabled={saving}
              >
                <Select.Trigger />
                <Select.Content>
                  {mode === "edit" && initialKey?.expires_at ? (
                    <Select.Item value="keep">
                      {t("apiKeys.form.expiration_keep", {
                        date: new Date(initialKey.expires_at).toLocaleString(),
                      })}
                    </Select.Item>
                  ) : null}
                  <Select.Item value="7d">{t("apiKeys.form.expiration_7d")}</Select.Item>
                  <Select.Item value="30d">{t("apiKeys.form.expiration_30d")}</Select.Item>
                  <Select.Item value="90d">{t("apiKeys.form.expiration_90d")}</Select.Item>
                  <Select.Item value="365d">{t("apiKeys.form.expiration_365d")}</Select.Item>
                  <Select.Item value="custom">{t("apiKeys.form.expiration_custom")}</Select.Item>
                  <Select.Item value="never">{t("apiKeys.form.expiration_never")}</Select.Item>
                </Select.Content>
              </Select.Root>
              <AnimatePresence initial={false}>
                {expirationPreset === "custom" ? (
                  <GapCollapse key="expiry-custom" gap={SPACE.group}>
                    <input
                      type="datetime-local"
                      value={customExpiry}
                      onChange={(e) => setCustomExpiry(e.target.value)}
                      disabled={saving}
                      className="h-9 w-full rounded-[var(--radius-2)] border border-[var(--gray-a6)] bg-[var(--color-surface)] px-3 text-sm text-[var(--gray-12)] outline-none focus:border-[var(--accent-9)]"
                    />
                  </GapCollapse>
                ) : null}
                {expirationPreset === "never" ? (
                  <GapCollapse key="expiry-never" gap={SPACE.group}>
                    <Text size="1" color="amber">
                      {t("apiKeys.form.never_expire_tip")}
                    </Text>
                  </GapCollapse>
                ) : null}
              </AnimatePresence>
            </Flex>

            <Flex direction="column" gap="2">
              <Flex align="center" justify="between" wrap="wrap" gap="2">
                <Text size="2" weight="bold">
                  {t("apiKeys.form.scopes")}
                </Text>
                <Flex gap="1" wrap="wrap">
                  {SCOPE_PRESETS.map((preset) => {
                    const active =
                      arraysEqualSorted(scopes, preset.scopes) &&
                      (preset.dataMasking === undefined || dataMasking === preset.dataMasking);
                    return (
                      <MotionButton
                        key={preset.id}
                        type="button"
                        size="1"
                        variant={active ? "solid" : "soft"}
                        color={preset.id === "full_admin" ? "amber" : undefined}
                        whileTap={CONTROL_MOTION.tap}
                        transition={CONTROL_MOTION.transition}
                        onClick={() => applyPreset(preset)}
                        disabled={saving}
                      >
                        {t(`apiKeys.presets.${preset.id}`)}
                      </MotionButton>
                    );
                  })}
                </Flex>
              </Flex>

              <Card variant="surface" size="1">
                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <Checkbox
                    checked={isFullAdmin}
                    onCheckedChange={(checked) => toggleFullAdmin(Boolean(checked))}
                    disabled={saving}
                  />
                  <Flex direction="column" gap="1">
                    <Flex align="center" gap="2">
                      <Text size="2" weight="bold">
                        {t("apiKeys.scopes.full_admin")}
                      </Text>
                      <Badge color="red" size="1" variant="soft">
                        *
                      </Badge>
                    </Flex>
                    <Text size="1" color="gray">
                      {t("apiKeys.scopes_desc.full_admin")}
                    </Text>
                  </Flex>
                </label>
              </Card>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {groupedScopes.map(([group, items]) => (
                  <Card key={group} variant="surface" size="1">
                    <Text as="div" size="1" weight="bold" color="gray" mb="2">
                      {t(`apiKeys.scope_groups.${group}`)}
                    </Text>
                    <Flex direction="column" gap="2">
                      {items.map((item) => {
                        const key = scopeI18nKey(item.id);
                        const checked = isFullAdmin || scopes.includes(item.id);
                        return (
                          <label
                            key={item.id}
                            className="flex items-start gap-2 cursor-pointer select-none"
                          >
                            <Checkbox
                              checked={checked}
                              onCheckedChange={(val) => toggleScope(item.id, Boolean(val))}
                              disabled={saving || isFullAdmin}
                            />
                            <Flex direction="column">
                              <Flex align="center" gap="1">
                                <Text size="2" weight="medium">
                                  {t(`apiKeys.scopes.${key}`)}
                                </Text>
                                {item.dangerous ? (
                                  <Badge color="amber" size="1" variant="soft">
                                    {t("apiKeys.high_risk")}
                                  </Badge>
                                ) : null}
                              </Flex>
                              <Text size="1" color="gray">
                                {t(`apiKeys.scopes_desc.${key}`)}
                              </Text>
                            </Flex>
                          </label>
                        );
                      })}
                    </Flex>
                  </Card>
                ))}
              </div>

              <AnimatePresence initial={false}>
                {hasDangerousScope ? (
                  <GapCollapse key="dangerous-scope-callout" gap={SPACE.group}>
                    <Callout.Root color="amber" size="1">
                      <Callout.Icon>
                        <AlertTriangle size={16} />
                      </Callout.Icon>
                      <Callout.Text>{t("apiKeys.form.high_privilege_warning")}</Callout.Text>
                    </Callout.Root>
                  </GapCollapse>
                ) : null}
              </AnimatePresence>
            </Flex>

            <Card variant="surface" size="1">
              <Flex align="center" justify="between" gap="3">
                <Flex direction="column" gap="1">
                  <Text size="2" weight="bold">
                    {t("apiKeys.form.data_masking")}
                  </Text>
                  <Text size="1" color="gray">
                    {t("apiKeys.form.data_masking_hint")}
                  </Text>
                </Flex>
                <Switch
                  checked={dataMasking}
                  onCheckedChange={setDataMasking}
                  disabled={saving}
                />
              </Flex>
            </Card>

            <Flex direction="column" gap="1">
              <Text as="label" size="2" weight="bold">
                {t("apiKeys.form.allowed_ips")}
              </Text>
              <Text size="1" color="gray">
                {t("apiKeys.form.allowed_ips_hint")}
              </Text>
              <TextArea
                rows={2}
                value={allowedIpsText}
                onChange={(e) => setAllowedIpsText(e.target.value)}
                placeholder={"192.0.2.10\n10.0.0.0/8"}
                className="font-mono text-xs"
                disabled={saving}
              />
            </Flex>

            <AnimatePresence initial={false}>
              {requires2FA ? (
                <GapCollapse key="apikey-form-2fa" gap={SPACE.block}>
                  <InlineTwoFactorField
                    twoFaEnabled
                    allowStepUp
                    code={twoFaCode}
                    onCodeChange={(v) => {
                      setTwoFaCode(v);
                      if (error) setError("");
                    }}
                    onRequireCodeChange={setNeedsCodeInput}
                    disabled={saving}
                    invalid={Boolean(error)}
                    errorKey={errorKey}
                  />
                </GapCollapse>
              ) : null}
            </AnimatePresence>

            <AnimatePresence initial={false}>
              {error ? (
                <GapCollapse key={error} gap={SPACE.block}>
                  <Callout.Root color="red" size="1">
                    <Callout.Icon>
                      <ShieldAlert size={16} />
                    </Callout.Icon>
                    <Callout.Text>{error}</Callout.Text>
                  </Callout.Root>
                </GapCollapse>
              ) : null}
            </AnimatePresence>

            <Flex justify="end" gap="2" mt="2">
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
                whileTap={saving || waitingForCode ? undefined : CONTROL_MOTION.tap}
                transition={CONTROL_MOTION.transition}
                disabled={saving || waitingForCode}
              >
                {mode === "create" ? t("apiKeys.create_button") : t("common.save")}
              </MotionButton>
            </Flex>
          </form>
        </AutoHeight>
      </Dialog.Content>
    </Dialog.Root>
  );
}
