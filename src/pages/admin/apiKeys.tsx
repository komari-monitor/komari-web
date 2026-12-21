import React from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import {
  Badge,
  Button,
  Card,
  Dialog,
  DropdownMenu,
  Flex,
  IconButton,
  SegmentedControl,
  Switch,
  Text,
  TextField,
} from "@radix-ui/themes";
import {
  Bot,
  Check,
  Copy,
  KeyRound,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Trash2,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import PageHeader from "@/components/PageHeader";
import { StepUpStatusPill } from "@/components/auth/TwoFactorStepUp";
import { syncStepUpExpiry } from "@/components/auth/stepUpStore";
import { Skeletonize, skeletonText } from "@/components/ui/skeleton";
import { AnimatedNumber, AutoHeight, Swap, TogglePop } from "@/components/motion";
import { MotionButton } from "@/components/ui/motion-radix";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAccount } from "@/contexts/AccountContext";
import { api, errorMessage } from "@/lib/http";
import { CONTENT_MOTION, CONTROL_MOTION, MOTION_DURATION, MOTION_EASE } from "@/lib/motion";
import { useRouteQuery } from "@/lib/routeData";
import { apiKeysQuery } from "@/routeQueries/admin";
import { settingsQuery } from "@/routeQueries/settings";
import { saveSettings } from "@/pages/admin/settings/shared/request";
import ApiKeyFormDialog from "./apiKeys/ApiKeyFormDialog";
import ApiKeyRotateDialog from "./apiKeys/ApiKeyRotateDialog";
import ApiKeySecretDialog from "./apiKeys/ApiKeySecretDialog";
import {
  isExpiringSoon,
  scopeI18nKey,
  type ApiKeyItem,
  type ScopeCatalogItem,
} from "./apiKeys/types";

type StatusFilter = "all" | "active" | "disabled" | "expired";

const MotionTableRow = motion.create(TableRow);

function formatDateTime(value?: string) {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleString();
}

export default function ApiKeysPage() {
  const { t } = useTranslation();
  const { account } = useAccount();
  const twoFaEnabled = Boolean(account?.["2fa_enabled"]);
  const query = useRouteQuery(apiKeysQuery);
  const keys = React.useMemo(() => query.data?.keys ?? [], [query.data?.keys]);
  const scopeCatalog: ScopeCatalogItem[] = query.data?.scopes ?? [];

  React.useEffect(() => {
    if (account?.step_up_expires_at) {
      syncStepUpExpiry(account.step_up_expires_at);
    }
  }, [account?.step_up_expires_at]);

  const [filter, setFilter] = React.useState<StatusFilter>("all");
  const [search, setSearch] = React.useState("");
  const [togglingId, setTogglingId] = React.useState<string | null>(null);
  const [highlightId, setHighlightId] = React.useState<string | null>(null);
  const settingsQ = useRouteQuery(settingsQuery);
  const mcpEnabled = Boolean(settingsQ.data?.mcp_enabled);
  const [savingMcp, setSavingMcp] = React.useState(false);
  const [mcpGuideTab, setMcpGuideTab] = React.useState<"oauth" | "claude" | "json">("oauth");
  const [copiedField, setCopiedField] = React.useState<string | null>(null);

  const mcpEndpointUrl =
    typeof window !== "undefined" ? `${window.location.origin}/api/mcp` : "/api/mcp";
  const mcpOAuthCmd = `claude mcp add --transport http komari ${mcpEndpointUrl}`;
  const mcpClaudeCmd = `claude mcp add --transport http komari ${mcpEndpointUrl} --header "Authorization: Bearer <YOUR_API_KEY>"`;
  const mcpJsonConfig = JSON.stringify(
    {
      mcpServers: {
        komari: {
          type: "http",
          url: mcpEndpointUrl,
          headers: {
            Authorization: "Bearer <YOUR_API_KEY>",
          },
        },
      },
    },
    null,
    2,
  );
  const mcpSnippet =
    mcpGuideTab === "oauth"
      ? mcpOAuthCmd
      : mcpGuideTab === "claude"
        ? mcpClaudeCmd
        : mcpJsonConfig;

  const copyMcpText = async (field: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      toast.success(t("common.copied", "Copied"));
      window.setTimeout(() => {
        setCopiedField((cur) => (cur === field ? null : cur));
      }, 1800);
    } catch {
      toast.error(t("common.copy_failed", "Copy failed"));
    }
  };

  const handleToggleMcp = async (next: boolean) => {
    setSavingMcp(true);
    try {
      await saveSettings({ mcp_enabled: next }, t);
      if (settingsQ.data) {
        settingsQ.setData({ ...settingsQ.data, mcp_enabled: next });
      }
      await settingsQ.reload();
    } catch {
      // saveSettings handles error toast
    } finally {
      setSavingMcp(false);
    }
  };

  const [formOpen, setFormOpen] = React.useState(false);
  const [formMode, setFormMode] = React.useState<"create" | "edit">("create");
  const [editingKey, setEditingKey] = React.useState<ApiKeyItem | null>(null);

  const [rotateTarget, setRotateTarget] = React.useState<ApiKeyItem | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<ApiKeyItem | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  const [secretModal, setSecretModal] = React.useState<{
    open: boolean;
    title: string;
    keyName: string;
    secret: string;
  }>({ open: false, title: "", keyName: "", secret: "" });

  React.useEffect(() => {
    if (query.error) {
      toast.error(errorMessage(query.error, t("apiKeys.load_failed")));
    }
  }, [query.error, t]);

  const markHighlighted = React.useCallback((id: string) => {
    setHighlightId(id);
    window.setTimeout(() => {
      setHighlightId((cur) => (cur === id ? null : cur));
    }, 1000);
  }, []);

  const counts = React.useMemo(() => {
    const map = { all: keys.length, active: 0, disabled: 0, expired: 0 };
    for (const key of keys) {
      map[key.status] += 1;
    }
    return map;
  }, [keys]);

  const filteredKeys = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return keys.filter((item) => {
      if (filter !== "all" && item.status !== filter) {
        return false;
      }
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.key_prefix.toLowerCase().includes(q) ||
        item.key_last4.toLowerCase().includes(q) ||
        (item.oauth_client_id ?? "").toLowerCase().includes(q)
      );
    });
  }, [keys, filter, search]);

  const upsertKey = (item: ApiKeyItem) => {
    query.setData((prev) => {
      const currentKeys = prev?.keys ?? [];
      const exists = currentKeys.some((k) => k.id === item.id);
      const nextKeys = exists
        ? currentKeys.map((k) => (k.id === item.id ? item : k))
        : [item, ...currentKeys];
      return {
        keys: nextKeys,
        scopes: prev?.scopes ?? scopeCatalog,
      };
    });
  };

  const handleToggleEnabled = async (item: ApiKeyItem, nextEnabled: boolean) => {
    setTogglingId(item.id);
    try {
      const res = await api.patchData<{ api_key: ApiKeyItem }>(
        `/api/admin/api-keys/${encodeURIComponent(item.id)}`,
        { enabled: nextEnabled },
      );
      upsertKey(res.api_key);
      markHighlighted(res.api_key.id);
      toast.success(
        nextEnabled ? t("apiKeys.enabled_toast") : t("apiKeys.disabled_toast"),
      );
    } catch (err) {
      toast.error(errorMessage(err, t("apiKeys.form.save_failed")));
    } finally {
      setTogglingId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/api/admin/api-keys/${encodeURIComponent(deleteTarget.id)}`);
      const removedId = deleteTarget.id;
      const isOAuth = deleteTarget.source === "mcp_oauth";
      query.setData((prev) => ({
        keys: (prev?.keys ?? []).filter((k) => k.id !== removedId),
        scopes: prev?.scopes ?? scopeCatalog,
      }));
      toast.success(isOAuth ? t("apiKeys.revoked_toast") : t("apiKeys.deleted_toast"));
      setDeleteTarget(null);
    } catch (err) {
      toast.error(errorMessage(err, t("apiKeys.delete_failed")));
    } finally {
      setDeleting(false);
    }
  };

  const openCreate = () => {
    setFormMode("create");
    setEditingKey(null);
    setFormOpen(true);
  };

  const openEdit = (item: ApiKeyItem) => {
    setFormMode("edit");
    setEditingKey(item);
    setFormOpen(true);
  };

  const renderStatusBadge = (item: ApiKeyItem) => {
    if (item.status === "disabled") {
      return (
        <Badge color="gray" variant="soft">
          {t("apiKeys.status.disabled")}
        </Badge>
      );
    }
    if (item.status === "expired") {
      return (
        <Badge color="red" variant="soft">
          {t("apiKeys.status.expired")}
        </Badge>
      );
    }
    if (isExpiringSoon(item)) {
      return (
        <Badge color="amber" variant="soft">
          {t("apiKeys.status.expiring_soon")}
        </Badge>
      );
    }
    return (
      <Badge color="green" variant="soft">
        {t("apiKeys.status.active")}
      </Badge>
    );
  };

  const loading = query.loading && !query.data;
  const showEmpty = !loading && keys.length === 0;

  return (
    <div className="km-page km-page-admin-api-keys">
      <PageHeader
        icon={<KeyRound size={22} />}
        title={t("apiKeys.title")}
        description={t("apiKeys.description")}
        actions={
          <Flex align="center" gap="3" wrap="wrap">
            <StepUpStatusPill twoFaEnabled={twoFaEnabled} />
            <MotionButton
              type="button"
              whileTap={CONTROL_MOTION.tap}
              transition={CONTROL_MOTION.transition}
              onClick={openCreate}
            >
              <Plus size={16} />
              {t("apiKeys.create_button")}
            </MotionButton>
          </Flex>
        }
      />

      <Card size="2">
        <Flex direction="column" gap="3">
          <Flex align="center" justify="between" wrap="wrap" gap="3">
            <Flex align="center" gap="3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-2)] bg-[var(--accent-3)] text-[var(--accent-11)]">
                <Bot size={16} />
              </div>
              <Flex direction="column" gap="1">
                <Flex align="center" gap="2">
                  <Text size="3" weight="bold">
                    {t("apiKeys.mcp.title")}
                  </Text>
                  <Badge color={mcpEnabled ? "green" : "gray"} variant="soft" size="1">
                    {mcpEnabled ? t("apiKeys.mcp.status_on") : t("apiKeys.mcp.status_off")}
                  </Badge>
                </Flex>
                <Text size="1" color="gray">
                  {t("apiKeys.mcp.description")}
                </Text>
              </Flex>
            </Flex>
            <Switch
              checked={mcpEnabled}
              disabled={savingMcp || (settingsQ.loading && !settingsQ.data)}
              onCheckedChange={handleToggleMcp}
            />
          </Flex>

          {mcpEnabled ? (
            <Flex direction="column" gap="2" className="border-t border-[var(--gray-a4)] pt-3">
              <Flex align="center" justify="between" wrap="wrap" gap="2">
                <Flex align="center" gap="2" wrap="wrap">
                  <Text size="1" weight="bold" color="gray">
                    {t("apiKeys.mcp.endpoint_label")}:
                  </Text>
                  <code className="rounded bg-[var(--gray-a3)] px-2 py-0.5 font-mono text-xs">
                    {mcpEndpointUrl}
                  </code>
                  <IconButton
                    type="button"
                    size="1"
                    variant="ghost"
                    onClick={() => copyMcpText("url", mcpEndpointUrl)}
                    aria-label={t("apiKeys.mcp.copy_url")}
                  >
                    {copiedField === "url" ? <Check size={13} /> : <Copy size={13} />}
                  </IconButton>
                </Flex>
                <SegmentedControl.Root
                  size="1"
                  value={mcpGuideTab}
                  onValueChange={(v) => setMcpGuideTab(v as "oauth" | "claude" | "json")}
                >
                  <SegmentedControl.Item value="oauth">
                    {t("apiKeys.mcp.tab_oauth")}
                  </SegmentedControl.Item>
                  <SegmentedControl.Item value="claude">Claude Code</SegmentedControl.Item>
                  <SegmentedControl.Item value="json">MCP JSON</SegmentedControl.Item>
                </SegmentedControl.Root>
              </Flex>
              <div className="relative rounded-[var(--radius-2)] bg-[var(--gray-a2)] p-2.5 pr-9">
                <pre className="overflow-x-auto font-mono text-xs leading-5 text-[var(--gray-12)]">
                  {mcpSnippet}
                </pre>
                <IconButton
                  type="button"
                  size="1"
                  variant="ghost"
                  className="absolute top-2 right-2"
                  onClick={() => copyMcpText("snippet", mcpSnippet)}
                  aria-label={t("apiKeys.mcp.copy_config")}
                >
                  {copiedField === "snippet" ? <Check size={13} /> : <Copy size={13} />}
                </IconButton>
              </div>
              <Text size="1" color="gray">
                {mcpGuideTab === "oauth" ? t("apiKeys.mcp.oauth_hint") : t("apiKeys.mcp.hint")}
              </Text>
            </Flex>
          ) : null}
        </Flex>
      </Card>

      <Flex justify="between" align="center" wrap="wrap" gap="3">
        <div className="max-w-full overflow-x-auto pb-0.5">
          <SegmentedControl.Root
            size="2"
            value={filter}
            onValueChange={(val) => setFilter(val as StatusFilter)}
          >
            {(["all", "active", "disabled", "expired"] as const).map((statusKey) => (
              <SegmentedControl.Item key={statusKey} value={statusKey}>
                <span className="inline-flex items-center gap-1.5">
                  <span>{t(`apiKeys.filter.${statusKey}`)}</span>
                  <span
                    className="text-xs opacity-70"
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    <AnimatedNumber value={counts[statusKey]} />
                  </span>
                </span>
              </SegmentedControl.Item>
            ))}
          </SegmentedControl.Root>
        </div>
        <div className="w-full sm:w-72">
          <TextField.Root
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("apiKeys.search_placeholder")}
          >
            <TextField.Slot>
              <Search size={14} />
            </TextField.Slot>
          </TextField.Root>
        </div>
      </Flex>

      <AutoHeight className="overflow-hidden rounded-[var(--radius-3)]">
        <Skeletonize loading={loading} className="km-setting-card-skeleton">
          <Swap swapKey={showEmpty ? "empty" : "table"} className="w-full">
            {showEmpty ? (
              <Card size="3">
                <Flex direction="column" align="center" gap="3" py="6">
                  <KeyRound size={32} className="text-[var(--gray-9)]" />
                  <Text size="4" weight="bold">
                    {t("apiKeys.empty.title")}
                  </Text>
                  <Text size="2" color="gray" align="center" className="max-w-md">
                    {t("apiKeys.empty.description")}
                  </Text>
                  <MotionButton
                    type="button"
                    whileTap={CONTROL_MOTION.tap}
                    transition={CONTROL_MOTION.transition}
                    onClick={openCreate}
                  >
                    <Plus size={16} />
                    {t("apiKeys.create_button")}
                  </MotionButton>
                </Flex>
              </Card>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("apiKeys.table.name")}</TableHead>
                    <TableHead>{t("apiKeys.table.status")}</TableHead>
                    <TableHead>{t("apiKeys.table.scopes")}</TableHead>
                    <TableHead>{t("apiKeys.table.usage")}</TableHead>
                    <TableHead>{t("apiKeys.table.expires")}</TableHead>
                    <TableHead>{t("apiKeys.table.enabled")}</TableHead>
                    <TableHead>{t("apiKeys.table.actions")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    Array.from({ length: 4 }, (_, row) => (
                      <TableRow key={row}>
                        <TableCell>{skeletonText(20)}</TableCell>
                        <TableCell>{skeletonText(8)}</TableCell>
                        <TableCell>{skeletonText(18)}</TableCell>
                        <TableCell>{skeletonText(16)}</TableCell>
                        <TableCell>{skeletonText(14)}</TableCell>
                        <TableCell>{skeletonText(6)}</TableCell>
                        <TableCell>{skeletonText(6)}</TableCell>
                      </TableRow>
                    ))
                  ) : filteredKeys.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7}>
                        <Flex justify="center" py="5">
                          <Text size="2" color="gray">
                            {t("apiKeys.no_matches")}
                          </Text>
                        </Flex>
                      </TableCell>
                    </TableRow>
                  ) : (
                    <AnimatePresence initial={false}>
                      {filteredKeys.map((item) => {
                        const isOAuth = item.source === "mcp_oauth";
                        const identifierText = isOAuth
                          ? item.oauth_client_id || t("apiKeys.mcp_oauth_client_fallback")
                          : item.masked_key;
                        const visibleScopes = item.scopes.slice(0, 3);
                        const extraScopes = item.scopes.length - visibleScopes.length;
                        const isHighlighted = highlightId === item.id;
                        return (
                          <MotionTableRow
                            key={item.id}
                            initial={CONTENT_MOTION.item.initial}
                            animate={{
                              ...CONTENT_MOTION.item.animate,
                              backgroundColor: isHighlighted
                                ? ["transparent", "var(--accent-a3)", "transparent"]
                                : "transparent",
                            }}
                            exit={{
                              opacity: 0,
                              transition: CONTENT_MOTION.exitTransition,
                            }}
                            transition={{
                              ...CONTENT_MOTION.transition,
                              backgroundColor: {
                                duration: MOTION_DURATION.slower * 1.8,
                                ease: MOTION_EASE.standard,
                              },
                            }}
                          >
                            <TableCell>
                              <Flex direction="column" gap="1" className="min-w-44">
                                <Flex align="center" gap="2" wrap="wrap">
                                  <Text weight="bold" size="2">
                                    {item.name}
                                  </Text>
                                  {isOAuth ? (
                                    <Badge color="violet" variant="soft" size="1">
                                      {t("apiKeys.mcp_oauth_badge")}
                                    </Badge>
                                  ) : null}
                                  {item.is_legacy ? (
                                    <Badge color="amber" variant="soft" size="1">
                                      {t("apiKeys.legacy_badge")}
                                    </Badge>
                                  ) : null}
                                  {item.data_masking ? (
                                    <Badge color="teal" variant="soft" size="1">
                                      {t("apiKeys.data_masking_badge")}
                                    </Badge>
                                  ) : null}
                                </Flex>
                                {item.description ? (
                                  <Text size="1" color="gray" className="max-w-64 truncate">
                                    {item.description}
                                  </Text>
                                ) : null}
                                {identifierText ? (
                                  <code className="w-fit rounded bg-[var(--accent-3)] px-1.5 py-0.5 font-mono text-xs text-[var(--gray-11)]">
                                    {identifierText}
                                  </code>
                                ) : null}
                              </Flex>
                            </TableCell>
                            <TableCell>
                              <TogglePop value={item.status}>{renderStatusBadge(item)}</TogglePop>
                            </TableCell>
                            <TableCell>
                              <Flex direction="column" gap="1">
                                <Flex gap="1" wrap="wrap" className="max-w-64">
                                  {visibleScopes.map((scope) => (
                                    <Badge
                                      key={scope}
                                      size="1"
                                      variant="soft"
                                      color={scope === "*" ? "red" : "blue"}
                                    >
                                      {t(`apiKeys.scopes.${scopeI18nKey(scope)}`)}
                                    </Badge>
                                  ))}
                                  {extraScopes > 0 ? (
                                    <Badge size="1" variant="soft" color="gray">
                                      +{extraScopes}
                                    </Badge>
                                  ) : null}
                                </Flex>
                                {item.allowed_ips.length > 0 ? (
                                  <Flex align="center" gap="1">
                                    <Shield size={12} className="text-[var(--gray-9)]" />
                                    <Text size="1" color="gray">
                                      {t("apiKeys.ip_restricted_count", {
                                        count: item.allowed_ips.length,
                                      })}
                                    </Text>
                                  </Flex>
                                ) : null}
                              </Flex>
                            </TableCell>
                            <TableCell>
                              <Flex direction="column" gap="1">
                                <Text size="2">
                                  {t("apiKeys.usage_count", { count: item.usage_count })}
                                </Text>
                                <Text size="1" color="gray">
                                  {item.last_used_at
                                    ? `${formatDateTime(item.last_used_at)}${item.last_used_ip ? ` · ${item.last_used_ip}` : ""}`
                                    : t("apiKeys.never_used")}
                                </Text>
                              </Flex>
                            </TableCell>
                            <TableCell>
                              <Text size="2" color={item.status === "expired" ? "red" : undefined}>
                                {item.expires_at
                                  ? formatDateTime(item.expires_at)
                                  : t("apiKeys.never_expires")}
                              </Text>
                            </TableCell>
                            <TableCell>
                              <Switch
                                checked={item.enabled}
                                disabled={togglingId === item.id}
                                onCheckedChange={(checked) =>
                                  void handleToggleEnabled(item, checked)
                                }
                              />
                            </TableCell>
                            <TableCell>
                              <DropdownMenu.Root>
                                <DropdownMenu.Trigger>
                                  <IconButton variant="ghost" size="2">
                                    <MoreHorizontal size={16} />
                                  </IconButton>
                                </DropdownMenu.Trigger>
                                <DropdownMenu.Content align="end">
                                  <DropdownMenu.Item onClick={() => openEdit(item)}>
                                    <Pencil size={14} />
                                    {t("apiKeys.actions.edit")}
                                  </DropdownMenu.Item>
                                  {!isOAuth ? (
                                    <DropdownMenu.Item onClick={() => setRotateTarget(item)}>
                                      <RefreshCw size={14} />
                                      {t("apiKeys.actions.rotate")}
                                    </DropdownMenu.Item>
                                  ) : null}
                                  <DropdownMenu.Separator />
                                  <DropdownMenu.Item
                                    color="red"
                                    onClick={() => setDeleteTarget(item)}
                                  >
                                    <Trash2 size={14} />
                                    {isOAuth
                                      ? t("apiKeys.actions.revoke")
                                      : t("apiKeys.actions.delete")}
                                  </DropdownMenu.Item>
                                </DropdownMenu.Content>
                              </DropdownMenu.Root>
                            </TableCell>
                          </MotionTableRow>
                        );
                      })}
                    </AnimatePresence>
                  )}
                </TableBody>
              </Table>
            )}
          </Swap>
        </Skeletonize>
      </AutoHeight>

      <ApiKeyFormDialog
        open={formOpen}
        mode={formMode}
        initialKey={editingKey}
        scopeCatalog={scopeCatalog}
        twoFaEnabled={twoFaEnabled}
        onOpenChange={setFormOpen}
        onCreated={(item, secret) => {
          upsertKey(item);
          markHighlighted(item.id);
          setSecretModal({
            open: true,
            title: t("apiKeys.secret_dialog.created_title"),
            keyName: item.name,
            secret,
          });
        }}
        onUpdated={(item) => {
          upsertKey(item);
          markHighlighted(item.id);
        }}
      />

      <ApiKeyRotateDialog
        open={Boolean(rotateTarget)}
        targetKey={rotateTarget}
        twoFaEnabled={twoFaEnabled}
        onOpenChange={(open) => {
          if (!open) setRotateTarget(null);
        }}
        onRotated={(item, secret) => {
          upsertKey(item);
          markHighlighted(item.id);
          setSecretModal({
            open: true,
            title: t("apiKeys.secret_dialog.rotated_title"),
            keyName: item.name,
            secret,
          });
        }}
      />

      <ApiKeySecretDialog
        open={secretModal.open}
        title={secretModal.title}
        keyName={secretModal.keyName}
        secret={secretModal.secret}
        onClose={() => setSecretModal((prev) => ({ ...prev, open: false, secret: "" }))}
      />

      <Dialog.Root
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
      >
        <Dialog.Content maxWidth="420px">
          <Dialog.Title>
            {deleteTarget?.source === "mcp_oauth"
              ? t("apiKeys.revoke_title")
              : t("apiKeys.delete_title")}
          </Dialog.Title>
          <Dialog.Description size="2" color="gray">
            {deleteTarget?.source === "mcp_oauth"
              ? t("apiKeys.revoke_confirm", { name: deleteTarget?.name ?? "" })
              : t("apiKeys.delete_confirm", { name: deleteTarget?.name ?? "" })}
          </Dialog.Description>
          <Flex justify="end" gap="2" mt="5">
            <Button
              type="button"
              variant="soft"
              onClick={() => setDeleteTarget(null)}
              disabled={deleting}
            >
              {t("common.cancel")}
            </Button>
            <MotionButton
              type="button"
              color="red"
              whileTap={deleting ? undefined : CONTROL_MOTION.tap}
              transition={CONTROL_MOTION.transition}
              disabled={deleting}
              onClick={() => void handleDelete()}
            >
              {deleteTarget?.source === "mcp_oauth"
                ? t("apiKeys.actions.revoke")
                : t("apiKeys.actions.delete")}
            </MotionButton>
          </Flex>
        </Dialog.Content>
      </Dialog.Root>
    </div>
  );
}
