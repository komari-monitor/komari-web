import { useCallback, useEffect, useRef, useState } from "react";
import { Code, ConnectError } from "@connectrpc/connect";
import {
  Badge,
  Box,
  Button,
  Callout,
  Card,
  Dialog,
  Flex,
  Heading,
  Switch,
  Tabs,
  Text,
  TextField,
  Tooltip,
} from "@radix-ui/themes";
import {
  Blocks,
  FileText,
  Info,
  RefreshCw,
  Settings2,
  Trash2,
  Upload,
  Search,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import Loading from "@/components/loading";
import PluginConfigDialog from "@/components/admin/PluginConfigDialog";
import PluginPackageManager, { PluginPackageApprovalDialog } from "@/components/admin/PluginPackageManager";
import { PluginJobTargets } from "@/components/admin/PluginJobTargets";
import PluginIcon from "@/components/admin/PluginIcon";
import PluginLogsDialog from "@/components/admin/PluginLogsDialog";
import UploadDialog from "@/components/UploadDialog";
import { createChunkUploadTask, type ChunkUploadTask } from "@/lib/chunkUpload";
import { useAdminNavigation } from "@/contexts/AdminNavigationContext";
import { connectClients } from "@/api/connect/client";
import { deleteAdminPlugin, listAdminPlugins, setAdminPluginEnabled } from "@/api/connect/admin";
import { resolveI18nText, type I18nText } from "@/utils/i18nText";
import { needsExecutionTierApproval } from "@/utils/pluginPackagePolicy";
import type { PluginInfo } from "@/types/plugin";
import type { PluginPackage } from "@komari/proto/komari/plugin/v1/plugin_pb";
import SensitiveActionDialog, { type SensitiveAction } from "@/components/SensitiveActionDialog";

// 插件是否声明了可编辑配置项（忽略 title 分组项）。
const hasConfiguration = (plugin: PluginInfo) =>
  Array.isArray(plugin.configuration?.data) &&
  plugin.configuration!.data!.some((item) => item.type !== "title");

const pluginStatus = (plugin: PluginInfo) =>
  plugin.running ? "running" : plugin.last_error ? "failed" : "stopped";

// 插件管理：上传 zip、switch 启停、权限确认弹窗、运行日志、行内错误文本。
export default function PluginsPage() {
  const { refreshNavigation } = useAdminNavigation();
  const { t, i18n } = useTranslation();
  const [configPlugin, setConfigPlugin] = useState<PluginInfo | null>(null);
  const language = i18n.resolvedLanguage || i18n.language || "";
  const displayText = useCallback(
    (value: I18nText | undefined) => resolveI18nText(value, language) || "",
    [language],
  );

  const [plugins, setPlugins] = useState<PluginInfo[]>([]);
  const [packageRevision, setPackageRevision] = useState(0);
  const [installedPackages, setInstalledPackages] = useState<Map<string, PluginPackage>>();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [slideDirection, setSlideDirection] = useState(1);
  const reduceMotion = useReducedMotion();
  const filteredPlugins = plugins.filter((plugin) =>
    (statusFilter === "all" || statusFilter === pluginStatus(plugin)) &&
    [plugin.short, displayText(plugin.name), displayText(plugin.author), displayText(plugin.description)].join(" ").toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  );
  const changeStatusFilter = (value: string) => {
    const order = ["all", "running", "stopped", "failed"];
    setSlideDirection(order.indexOf(value) > order.indexOf(statusFilter) ? 1 : -1);
    setStatusFilter(value);
  };
  const [loading, setLoading] = useState(true);
  const [sandbox, setSandbox] = useState<{ ready: boolean; detail: string; diagnostic?: string; docker?: boolean; checkedAt?: string }>();
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const uploadTaskRef = useRef<ChunkUploadTask | null>(null);
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false);
  const togglingRef = useRef(new Set<string>());
  const [toggling, setToggling] = useState<ReadonlySet<string>>(new Set());
  const [pendingApproval, setPendingApproval] = useState<{ short: string; digest?: string } | null>(
    null,
  );
  const [logPlugin, setLogPlugin] = useState<PluginInfo | null>(null);
  const [pluginToDelete, setPluginToDelete] = useState<PluginInfo | null>(null);
  const [keepPluginData, setKeepPluginData] = useState(true);
  const [deleting, setDeleting] = useState(false);

  const loadList = useCallback(async (signal = AbortSignal.timeout(15_000)) => {
    try {
      setPlugins(await listAdminPlugins(signal));
      setPackageRevision(value => value + 1);
    } catch (error) {
      if (signal.aborted) return;
      toast.error(error instanceof Error ? error.message : String(error));
    }
  }, []);

  const loadSandbox = useCallback(async (signal = AbortSignal.timeout(10_000), refresh = false) => {
    try {
      const result = await fetch(`/api/admin/plugin-sandbox/status${refresh ? "?refresh=1" : ""}`, { signal, cache: "no-store" });
      if (!result.ok) throw new Error(String(result.status));
      const data = await result.json() as { ready?: unknown; detail?: unknown; diagnostic?: unknown; docker?: unknown; checkedAt?: unknown };
      if (typeof data.ready !== "boolean" || typeof data.detail !== "string") throw new Error("Invalid sandbox status");
      if (!signal.aborted) setSandbox({
        ready: data.ready,
        detail: data.detail,
        diagnostic: typeof data.diagnostic === "string" && data.diagnostic ? data.diagnostic : undefined,
        docker: data.docker === true,
        checkedAt: typeof data.checkedAt === "string" ? data.checkedAt : undefined,
      });
    } catch {
      if (!signal.aborted || signal.reason instanceof DOMException && signal.reason.name === "TimeoutError") {
        setSandbox({ ready: false, detail: "" });
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadSandbox(AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]));
    loadList(controller.signal).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort(new DOMException("Page unmounted", "AbortError"));
  }, [loadList, loadSandbox]);

  useEffect(() => {
    if (packageRevision === 0) return;
    const controller = new AbortController();
    void connectClients.plugin.listPluginPackages({}, { signal: controller.signal, timeoutMs: 8000 })
      .then(({ packages }) => {
        if (controller.signal.aborted) return;
        const installed = new Map<string, PluginPackage>();
        for (const review of packages) {
          if (review.plugin && review.digest === review.currentDigest) installed.set(review.plugin.shortName, review);
        }
        setInstalledPackages(installed);
      }).catch(() => {
        if (!controller.signal.aborted) setInstalledPackages(undefined);
      });
    return () => controller.abort();
  }, [packageRevision]);

  const uploadPlugin = async (file: File) => {
    if (!file.name.endsWith(".zip")) {
      toast.error(
        t(
          "plugin.invalid_file_type",
          "Invalid file type, only .zip files are supported",
        ),
      );
      return;
    }
    setUploading(true);
    setUploadProgress(0);
    const task = createChunkUploadTask("/api/admin/upload");
    uploadTaskRef.current = task;
    try {
      const result = await task.upload<{ short: string; digest: string; requires_approval: boolean }>("plugin", file, setUploadProgress);
      const needsApproval = result?.requires_approval !== false;
      if (result && needsApproval) setPendingApproval(result);
      toast.success(t(needsApproval ? "plugin.package_review.staged" : "plugin.package_review.updated"));
      refreshNavigation();
      setUploadDialogOpen(false);
      setUploadProgress(0);
      await loadList();
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        toast.error(
          t("plugin.upload_failed", "Plugin upload failed") +
            ": " +
            (error instanceof Error ? error.message : String(error)),
        );
      }
    } finally {
      setUploading(false);
      uploadTaskRef.current = null;
    }
  };

  useEffect(() => () => uploadTaskRef.current?.cancel(), []);

  const cancelUpload = () => {
    uploadTaskRef.current?.cancel();
    setUploadProgress(0);
  };

  const [toggleAction, setToggleAction] = useState<SensitiveAction | null>(null);
  const toggle = (plugin: PluginInfo, enabled: boolean) => {
    if (!enabled) {
      void applyToggle(plugin, false, AbortSignal.timeout(15_000)).catch((error) => {
        toast.error(error instanceof Error ? error.message : String(error));
      });
      return;
    }
    const review = installedPackages?.get(plugin.short);
    if (review && review.status !== "approved") {
      setPendingApproval({ short: plugin.short, digest: review.digest });
      return;
    }
    void applyToggle(plugin, true, AbortSignal.timeout(15_000)).catch((error: unknown) => {
      if (ConnectError.from(error).code !== Code.PermissionDenied) {
        toast.error(error instanceof Error ? error.message : String(error));
        return;
      }
      setToggleAction({
        action: "plugin:set-enabled",
        targets: [plugin.short, "true"],
        title: resolveI18nText(plugin.name, language) || plugin.short,
        execute: (token, signal) => applyToggle(plugin, true, signal, token),
      });
    });
  };
  const applyToggle = async (plugin: PluginInfo, enabled: boolean, signal: AbortSignal, token?: string) => {
    if (togglingRef.current.has(plugin.short)) return;
    togglingRef.current.add(plugin.short);
    setToggling(new Set(togglingRef.current));
    try {
      const result = await setAdminPluginEnabled({
        short: plugin.short,
        enabled,
        signal,
        token,
      });
      if (enabled && result.requiresPermissionApproval) {
        setPendingApproval(plugin);
        return;
      }
      toast.success(
        enabled
          ? t("plugin.enable_success", "Plugin enabled")
          : t("plugin.disable_success", "Plugin disabled"),
      );
      refreshNavigation();
      await loadList();
    } catch (error) {
      await loadList(); // 启动失败自动禁用，刷新后行内显示 last_error
      throw error;
    } finally {
      togglingRef.current.delete(plugin.short);
      setToggling(new Set(togglingRef.current));
    }
  };

  const deletePlugin = async (plugin: PluginInfo) => {
    setDeleting(true);
    try {
      await deleteAdminPlugin(plugin.short, keepPluginData, AbortSignal.timeout(15_000));
      refreshNavigation();
      toast.success(t("plugin.deleted", "Plugin deleted"));
      setPluginToDelete(null);
      await loadList();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setDeleting(false);
    }
  };

  if (loading) return <Loading />;

  return (
    <Box className="km-page-admin-plugins p-4 space-y-4">
      <Flex align="center" justify="between" className="km-plugins-toolbar">
        <Flex align="center" gap="2">
          <Blocks size={20} />
          <Heading size="4">{t("plugin.title", "Plugins")}</Heading>
        </Flex>
        <Flex gap="2">
          <PluginPackageManager compact refreshKey={packageRevision} onChanged={async () => { refreshNavigation(); await loadList(); }} />
          <Button
            onClick={() => setUploadDialogOpen(true)}
            disabled={uploading}
          >
            <Upload size={14} />
            {t("plugin.upload", "Upload Plugin")}
          </Button>
          <Button variant="soft" onClick={() => { void loadList(); void loadSandbox(undefined, true); }}>
            <RefreshCw size={14} />
            {t("common.refresh", "Refresh")}
          </Button>
        </Flex>
      </Flex>
      {sandbox?.ready === false && <Callout.Root color="orange" role="status">
        <Callout.Text>
          {(() => {
            switch (sandbox.diagnostic) {
              case "USERNS_APPARMOR_RESTRICTED":
                return t("plugin.sandbox_diag_userns_apparmor", "Host AppArmor blocks unprivileged user namespaces for the embedded bwrap binary. Install distribution bubblewrap or configure an AppArmor userns profile.");
              case "USERNS_RESTRICTED":
                return t("plugin.sandbox_diag_userns", "Host kernel or container security policy blocks unprivileged user namespaces required by Bubblewrap.");
              case "BWRAP_MISSING":
                return t("plugin.sandbox_diag_bwrap_missing", "Bubblewrap (bwrap) executable was not found on the Panel host.");
              case "SANDBOX_CHECK_FAILED":
                return t("plugin.sandbox_unavailable", "Server-side plugins cannot start in the current deployment. Check Bubblewrap and the host or container security policy.");
              default:
                return sandbox.detail
                  ? t("plugin.sandbox_unavailable", "Server-side plugins cannot start in the current deployment. Check Bubblewrap and the host or container security policy.")
                  : t("plugin.sandbox_status_unavailable", "Could not retrieve the plugin sandbox status.");
            }
          })()}
        </Callout.Text>
        {sandbox.detail && <Callout.Text style={{ overflowWrap: "anywhere" }}>{sandbox.detail}</Callout.Text>}
        {sandbox.checkedAt && <Callout.Text>{t("plugin.sandbox_checked_at", "Last checked {{time}}", { time: new Date(sandbox.checkedAt).toLocaleTimeString() })}</Callout.Text>}
        {sandbox.docker && <Callout.Text>
          <a className="underline" href="https://github.com/r11234567/komari/tree/main/deploy/plugin-sandbox" target="_blank" rel="noopener noreferrer">
            {t("plugin.sandbox_docker_guide", "Docker Compose and sandbox setup")}
          </a>
        </Callout.Text>}
      </Callout.Root>}
      <TextField.Root value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("plugin.market_search", "Search plugins...")}>
        <TextField.Slot><Search size={14} /></TextField.Slot>
      </TextField.Root>
      <Tabs.Root value={statusFilter} onValueChange={changeStatusFilter}>
        <Tabs.List aria-label={t("common.status", "Status")}>
          <Tabs.Trigger value="all">{t("common.all", "All")}</Tabs.Trigger>
          <Tabs.Trigger value="running">{t("exec.status.running", "Running")}</Tabs.Trigger>
          <Tabs.Trigger value="stopped">{t("plugin.stopped", "Stopped")}</Tabs.Trigger>
          <Tabs.Trigger value="failed">{t("plugin.failed", "Failed")}</Tabs.Trigger>
        </Tabs.List>
      </Tabs.Root>

      <Box className="overflow-hidden">
        <AnimatePresence mode="wait" initial={false} custom={slideDirection}>
          <motion.div
            key={statusFilter}
            custom={slideDirection}
            variants={{
              enter: (direction: number) => ({ opacity: 0, x: reduceMotion ? 0 : direction * 24 }),
              center: { opacity: 1, x: 0 },
              exit: (direction: number) => ({ opacity: 0, x: reduceMotion ? 0 : -direction * 24 }),
            }}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ duration: reduceMotion ? 0 : 0.10, ease: "easeOut" }}
          >
            {filteredPlugins.length === 0 ? (
              <Callout.Root>
                <Callout.Text>
                  {plugins.length === 0
                    ? t("plugin.no_plugins", "No plugins installed yet")
                    : t("common.no_data", "No data")}
                </Callout.Text>
              </Callout.Root>
            ) : (
              <Flex direction="column" gap="3" className="km-plugins-list">
                {filteredPlugins.map((plugin) => {
                  const review = installedPackages?.get(plugin.short);
                  const needsTierConfirm = Boolean(review && needsExecutionTierApproval(review));
                  const reviewRequired = Boolean(review && (review.status !== "approved" || needsTierConfirm));
                  return (
                    <Card key={plugin.short} className="km-plugin-card w-full">
                      <Flex direction="column" gap="2">
                        <Flex align="center" justify="between" gap="4">
                          <Flex align="center" gap="3" className="min-w-0">
                            <PluginIcon plugin={plugin} size={20} className="h-5 w-5 shrink-0" />
                            <Flex direction="column" gap="1" className="min-w-0">
                              <Flex align="center" gap="2" wrap="wrap">
                                <Text weight="bold">
                                  {displayText(plugin.name) || plugin.short}
                                </Text>
                                <Badge color={plugin.running ? "green" : plugin.last_error ? "red" : "gray"}>
                                  {t(`plugin.${pluginStatus(plugin)}`)}
                                </Badge>
                                <Text size="2" color="gray">
                                  v{plugin.version}
                                  {displayText(plugin.author)
                                    ? ` · ${displayText(plugin.author)}`
                                    : ""}
                                </Text>
                                {plugin.requires_split_public_origin && (
                                  <Tooltip
                                    content={t("plugin.split_origin_required", "Some declared features require split public origin mode (KOMARI_PANEL_LISTEN; admin-bridged routes and read-only GET /api/plugin/<short>/* routes remain available on single port): {{caps}}", {
                                      caps: (plugin.split_origin_capabilities ?? []).join(", "),
                                    })}
                                  >
                                    <Badge size="1" variant="soft" color="gray" className="cursor-help inline-flex items-center gap-1">
                                      <Info size={11} />
                                      {t("plugin.split_origin_badge", "Single-port note")}
                                    </Badge>
                                  </Tooltip>
                                )}
                              </Flex>
                              {displayText(plugin.description) && (
                                <Text size="2" color="gray" className="truncate">
                                  {displayText(plugin.description)}
                                </Text>
                              )}
                            </Flex>
                          </Flex>
                          <Flex align="center" gap="3" className="shrink-0">
                            {hasConfiguration(plugin) && (
                              <Button
                                size="1"
                                variant="soft"
                                onClick={() => setConfigPlugin(plugin)}
                              >
                                <Settings2 size={14} />
                                {t("plugin.config", "Configuration")}
                              </Button>
                            )}
                            {plugin.supports_agent_jobs ? (
                              <>
                                {review?.approvedExecutionTier === 1 && (
                                  <Badge color="green" size="1">
                                    {t("plugin.tier_0_auto", "Tier 0 · Auto")}
                                  </Badge>
                                )}
                                <PluginJobTargets short={plugin.short} />
                              </>
                            ) : (
                              needsTierConfirm && review && (
                                <Button
                                  size="1"
                                  color="orange"
                                  variant="soft"
                                  onClick={() => setPendingApproval({ short: plugin.short, digest: review.digest })}
                                >
                                  {t("plugin.confirm_execution_tier", "Confirm execution tier")}
                                </Button>
                              )
                            )}
                            <Button
                              size="1"
                              variant="soft"
                              onClick={() => setLogPlugin(plugin)}
                            >
                              <FileText size={14} />
                              {t("logs.title", "Logs")}
                            </Button>
                            <Button
                              size="1"
                              variant="ghost"
                              color="red"
                              onClick={() => { setKeepPluginData(true); setPluginToDelete(plugin); }}
                              title={t("plugin.delete", "Delete plugin")}
                              aria-label={t("plugin.delete", "Delete plugin")}
                            >
                              <Trash2 size={14} />
                            </Button>
                            <Switch
                              checked={plugin.enabled}
                              disabled={toggling.has(plugin.short)}
                              onCheckedChange={(checked) => toggle(plugin, checked)}
                              aria-label={
                                plugin.enabled
                                  ? t("plugin.disable", "Disable plugin")
                                  : t("plugin.enable", "Enable plugin")
                              }
                              title={
                                plugin.enabled
                                  ? t("plugin.disable", "Disable plugin")
                                  : t("plugin.enable", "Enable plugin")
                              }
                            />
                          </Flex>
                        </Flex>
                        {needsTierConfirm && review && (
                          <Callout.Root color="orange" size="1">
                            <Callout.Text>
                              {t("plugin.confirm_execution_tier_hint", "Confirm an execution tier (e.g. Tier 1 network sandbox) before this plugin can run Agent tasks.")}
                            </Callout.Text>
                          </Callout.Root>
                        )}
                        {reviewRequired && !needsTierConfirm && <Flex><Button size="1" variant="soft" color="orange" onClick={() => setPendingApproval({ short: plugin.short, digest: review!.digest })}>
                          {t("plugin.permission_overview.review_needed", "Package approval required")}
                        </Button></Flex>}
                        {plugin.last_error && (
                          <Callout.Root color="red" size="1">
                            <Callout.Text>
                              {t("plugin.last_error", "Last error")}:{" "}
                              {plugin.last_error}
                            </Callout.Text>
                          </Callout.Root>
                        )}
                      </Flex>
                    </Card>
                  );
                })}
              </Flex>
            )}

          </motion.div>
        </AnimatePresence>
      </Box>

      {configPlugin && (
        <PluginConfigDialog
          key={configPlugin.short}
          plugin={configPlugin}
          onClose={() => setConfigPlugin(null)}
          onSaved={() => {
            refreshNavigation();
            void loadList();
          }}
        />
      )}

      {/* 权限确认弹窗 */}
      <PluginPackageApprovalDialog short={pendingApproval?.short ?? null} digest={pendingApproval?.digest} onClose={() => setPendingApproval(null)} onChanged={async () => { refreshNavigation(); await loadList(); }} />
      <SensitiveActionDialog request={toggleAction} onClose={() => setToggleAction(null)} />

      {logPlugin && <PluginLogsDialog key={logPlugin.short} short={logPlugin.short} onClose={() => setLogPlugin(null)} />}

      {/* 上传对话框 */}
      <UploadDialog
        open={uploadDialogOpen}
        onOpenChange={setUploadDialogOpen}
        title={t("plugin.upload", "Upload Plugin")}
        description={t(
          "plugin.upload_description",
          "Upload a .zip plugin package",
        )}
        accept=".zip"
        dragDropText={t("plugin.drag_drop", "Drag and drop files here")}
        clickToBrowseText={t(
          "plugin.or_click_to_browse",
          "Or click to browse files",
        )}
        hintText={t("plugin.zip_files_only", "Only .zip files are supported")}
        uploading={uploading}
        progress={uploadProgress}
        uploadingText={t("plugin.uploading", "Uploading...")}
        cancelUploadLabel={t("common.cancel", "Cancel")}
        onCancelUpload={cancelUpload}
        onFileSelected={uploadPlugin}
        closeLabel={t("common.cancel", "Cancel")}
      />

      {/* 删除确认 */}
      <Dialog.Root
        open={pluginToDelete !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) setPluginToDelete(null);
        }}
      >
        <Dialog.Content>
          <Dialog.Title>{t("plugin.delete", "Delete plugin")}</Dialog.Title>
          <Dialog.Description size="2" my="3">
            {t("plugin.delete_confirm", "Delete this plugin?")} {pluginToDelete?.short}
          </Dialog.Description>
          <Flex asChild align="center" gap="2" mb="4">
            <label>
              <Switch checked={keepPluginData} disabled={deleting} onCheckedChange={setKeepPluginData} />
              <Text size="2">{t("plugin.keep_data", "Keep configuration and data for reinstalling")}</Text>
            </label>
          </Flex>
          <Flex gap="2" justify="end">
            <Button variant="soft" disabled={deleting} onClick={() => setPluginToDelete(null)}>
              {t("common.cancel", "Cancel")}
            </Button>
            <Button
              color="red"
              disabled={deleting}
              onClick={() => pluginToDelete && deletePlugin(pluginToDelete)}
            >
              {deleting
                ? t("plugin.deleting", "Deleting...")
                : t("plugin.delete", "Delete")}
            </Button>
          </Flex>
        </Dialog.Content>
      </Dialog.Root>
    </Box>
  );
}
