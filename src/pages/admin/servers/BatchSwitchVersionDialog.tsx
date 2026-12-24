import { useCallback, useEffect, useMemo, useState } from "react";
import type { NodeDetail } from "@/contexts/NodeDetailsContext";
import {
  Badge,
  Button,
  Callout,
  Dialog,
  Flex,
  IconButton,
  SegmentedControl,
  Text,
} from "@radix-ui/themes";
import {
  AlertCircle,
  CheckCircle2,
  Info,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { SelectOrInput, type SelectOption } from "@/components/ui/select-or-input";
import {
  fetchAgentReleases,
  switchAgentVersion,
  type AgentReleaseItem,
} from "./api";
import { isValidAgentVersionTarget, runWithConcurrency } from "./batchUtils";

interface DispatchResult {
  uuid: string;
  name: string;
  currentVersion: string;
  ok: boolean;
  error?: string;
}

type ReleaseFilter = "all" | "stable" | "snapshot";

interface BatchSwitchVersionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  nodes: NodeDetail[];
}

export default function BatchSwitchVersionDialog({
  open,
  onOpenChange,
  nodes,
}: BatchSwitchVersionDialogProps) {
  const { t } = useTranslation();
  const [versionInput, setVersionInput] = useState("latest");
  const [releaseFilter, setReleaseFilter] = useState<ReleaseFilter>("stable");
  const [releases, setReleases] = useState<AgentReleaseItem[]>([]);
  const [loadingReleases, setLoadingReleases] = useState(false);
  const [releaseError, setReleaseError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [results, setResults] = useState<DispatchResult[] | null>(null);

  const loadReleases = useCallback(async (force = false) => {
    setLoadingReleases(true);
    setReleaseError(null);
    try {
      const items = await fetchAgentReleases(force);
      setReleases(items);
    } catch (err) {
      setReleaseError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingReleases(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setResults(null);
    void loadReleases(false);
  }, [open, loadReleases]);

  const versionOptions = useMemo<SelectOption<string>[]>(() => {
    const presets: SelectOption<string>[] = [
      {
        value: "latest",
        label: `latest — ${t("admin.nodeBatch.versionPresetLatest", "最新正式版")}`,
      },
      {
        value: "snapshot",
        label: `snapshot — ${t("admin.nodeBatch.versionPresetSnapshot", "最新快照版")}`,
      },
    ];

    const filtered = releases.filter((item) => {
      if (releaseFilter === "stable") return !item.isSnapshot;
      if (releaseFilter === "snapshot") return item.isSnapshot;
      return true;
    });

    const releaseOpts: SelectOption<string>[] = filtered.slice(0, 60).map((item) => {
      const date = item.published_at ? item.published_at.slice(0, 10) : "";
      const tagType = item.isSnapshot
        ? t("admin.nodeBatch.versionTagSnapshot", "快照")
        : t("admin.nodeBatch.versionTagStable", "正式");
      return {
        value: item.tag_name,
        label: date
          ? `${item.tag_name} (${tagType} · ${date})`
          : `${item.tag_name} (${tagType})`,
      };
    });

    return [...presets, ...releaseOpts];
  }, [releases, releaseFilter, t]);

  const formatDispatchError = useCallback(
    (err: unknown): string => {
      const raw = err instanceof Error ? err.message : String(err);
      const lower = raw.toLowerCase();
      if (lower.includes("agent is offline")) {
        return t("admin.nodeBatch.versionErrorOffline", "节点离线");
      }
      if (lower.includes("does not support v2 version switching")) {
        return t(
          "admin.nodeBatch.versionErrorUnsupported",
          "当前 Agent 版本不支持远程版本切换（需要支持 v2 协议的新版 Agent）",
        );
      }
      if (lower.includes("uuid and version are required")) {
        return t("admin.nodeBatch.versionErrorInvalid", "版本参数无效");
      }
      return raw;
    },
    [t],
  );

  const trimmedVersion = versionInput.trim();
  const isTargetValid = isValidAgentVersionTarget(trimmedVersion);

  const dispatchNodes = async (targets: NodeDetail[]) => {
    if (targets.length === 0 || !isTargetValid) return;
    setSubmitting(true);
    try {
      const settled = await runWithConcurrency(targets, 6, (node) =>
        switchAgentVersion(node.uuid, trimmedVersion),
      );
      const nextResults: DispatchResult[] = settled.map((entry) => ({
        uuid: entry.item.uuid,
        name: entry.item.name || entry.item.uuid,
        currentVersion: entry.item.version || "-",
        ok: entry.ok,
        error: entry.ok ? undefined : formatDispatchError(entry.error),
      }));
      setResults(nextResults);

      const okCount = nextResults.filter((r) => r.ok).length;
      const failCount = nextResults.length - okCount;
      if (failCount === 0) {
        toast.success(
          t("admin.nodeBatch.versionDispatchSuccess", {
            count: okCount,
            version: trimmedVersion,
            defaultValue: "已向 {{count}} 个节点下发版本切换指令（{{version}}）",
          }),
        );
      } else if (okCount > 0) {
        toast.warning(
          t("admin.nodeBatch.versionDispatchPartial", {
            success: okCount,
            failed: failCount,
            defaultValue: "已下发 {{success}} 个，失败 {{failed}} 个",
          }),
        );
      } else {
        toast.error(
          t("admin.nodeBatch.versionDispatchFailed", "版本切换指令下发失败"),
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const failedNodes = useMemo(() => {
    if (!results) return [];
    const failedSet = new Set(results.filter((r) => !r.ok).map((r) => r.uuid));
    return nodes.filter((n) => failedSet.has(n.uuid));
  }, [nodes, results]);

  const handleOpenChange = (next: boolean) => {
    if (submitting) return;
    onOpenChange(next);
  };

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <Dialog.Content maxWidth="540px">
        <Dialog.Title>
          {t("admin.nodeBatch.versionTitle", "更改 Agent 版本")}
        </Dialog.Title>
        <Dialog.Description size="2" color="gray">
          {t("admin.nodeBatch.versionDescription", {
            count: nodes.length,
            defaultValue: "为选中的 {{count}} 个节点下发 Agent 版本切换指令。",
          })}
        </Dialog.Description>

        <Flex direction="column" gap="4" mt="4">
          <Callout.Root color="blue" variant="soft" size="1">
            <Callout.Icon>
              <Info size={14} />
            </Callout.Icon>
            <Callout.Text>
              {t(
                "admin.nodeBatch.versionNotice",
                "仅在线且开启远程控制的 v2 Agent 支持在线切换。指令异步下发，下载校验完成后 Agent 会自动重启。",
              )}
            </Callout.Text>
          </Callout.Root>

          {/* 目标版本选择与手动输入 */}
          <Flex direction="column" gap="2">
            <Flex align="center" justify="between" gap="2" wrap="wrap">
              <label className="text-sm font-medium">
                {t("admin.nodeBatch.versionTargetLabel", "目标版本")}
              </label>
              <Flex align="center" gap="2">
                <SegmentedControl.Root
                  value={releaseFilter}
                  onValueChange={(v) => setReleaseFilter(v as ReleaseFilter)}
                  size="1"
                >
                  <SegmentedControl.Item value="stable">
                    {t("admin.nodeBatch.versionFilterStable", "正式版")}
                  </SegmentedControl.Item>
                  <SegmentedControl.Item value="snapshot">
                    {t("admin.nodeBatch.versionFilterSnapshot", "快照版")}
                  </SegmentedControl.Item>
                  <SegmentedControl.Item value="all">
                    {t("admin.nodeBatch.versionFilterAll", "全部")}
                  </SegmentedControl.Item>
                </SegmentedControl.Root>
                <IconButton
                  variant="soft"
                  color="gray"
                  size="1"
                  title={t("admin.nodeBatch.versionRefreshReleases", "刷新版本列表")}
                  disabled={loadingReleases}
                  onClick={() => void loadReleases(true)}
                >
                  <RefreshCw
                    size={13}
                    className={loadingReleases ? "animate-spin" : ""}
                  />
                </IconButton>
              </Flex>
            </Flex>

            <SelectOrInput
              options={versionOptions}
              value={versionInput}
              onChange={(val) => {
                setVersionInput(val);
                if (results) setResults(null);
              }}
              placeholder={t(
                "admin.nodeBatch.versionPlaceholder",
                "latest / snapshot / 1.2.* / 1.2.3 / Snapshot-...",
              )}
              allowCustomInput
              disabled={submitting}
            />

            <Flex gap="2" wrap="wrap" align="center">
              <Button
                type="button"
                variant={trimmedVersion === "latest" ? "solid" : "soft"}
                size="1"
                color="gray"
                disabled={submitting}
                onClick={() => {
                  setVersionInput("latest");
                  if (results) setResults(null);
                }}
              >
                latest
              </Button>
              <Button
                type="button"
                variant={trimmedVersion === "snapshot" ? "solid" : "soft"}
                size="1"
                color="gray"
                disabled={submitting}
                onClick={() => {
                  setVersionInput("snapshot");
                  if (results) setResults(null);
                }}
              >
                snapshot
              </Button>
              <Text size="1" color="gray">
                {t(
                  "admin.nodeBatch.versionFormatHint",
                  "支持 latest、snapshot、主次版本通配（如 1.2.*）或精确版本",
                )}
              </Text>
            </Flex>

            {trimmedVersion && !isTargetValid && (
              <Text size="1" color="red">
                {t(
                  "admin.nodeBatch.versionInvalidFormat",
                  "版本格式无效，请输入 latest、snapshot、1.2.*、1.2.3 或 Snapshot-10位时间戳",
                )}
              </Text>
            )}

            {releaseError && (
              <Text size="1" color="amber">
                {t("admin.nodeBatch.versionFetchHint", {
                  error: releaseError,
                  defaultValue: "未能获取 GitHub 版本列表（{{error}}），仍可手动输入版本号。",
                })}
              </Text>
            )}
          </Flex>

          {/* 选中节点 / 执行结果列表 */}
          <Flex direction="column" gap="2">
            <Text size="2" weight="medium">
              {results
                ? t("admin.nodeBatch.versionResultsTitle", "下发结果")
                : t("admin.nodeBatch.versionSelectedNodes", {
                    count: nodes.length,
                    defaultValue: "目标节点 ({{count}})",
                  })}
            </Text>
            <div
              className="max-h-56 overflow-y-auto rounded-md border divide-y"
              style={{ borderColor: "var(--gray-a5)" }}
            >
              {results
                ? results.map((res) => (
                    <Flex
                      key={res.uuid}
                      align="center"
                      justify="between"
                      gap="2"
                      px="3"
                      py="2"
                      className="text-sm"
                    >
                      <Flex direction="column" className="min-w-0">
                        <Text size="2" weight="medium" truncate>
                          {res.name}
                        </Text>
                        <Text size="1" color="gray">
                          {res.currentVersion} → {trimmedVersion}
                        </Text>
                        {res.error && (
                          <Text size="1" color="red">
                            {res.error}
                          </Text>
                        )}
                      </Flex>
                      {res.ok ? (
                        <Badge color="green" variant="soft" className="shrink-0">
                          <CheckCircle2 size={12} />
                          {t("admin.nodeBatch.versionQueued", "已下发")}
                        </Badge>
                      ) : (
                        <Badge color="red" variant="soft" className="shrink-0">
                          <AlertCircle size={12} />
                          {t("admin.nodeBatch.versionFailed", "失败")}
                        </Badge>
                      )}
                    </Flex>
                  ))
                : nodes.map((node) => (
                    <Flex
                      key={node.uuid}
                      align="center"
                      justify="between"
                      gap="2"
                      px="3"
                      py="2"
                    >
                      <Text size="2" truncate className="min-w-0">
                        {node.name || node.uuid}
                      </Text>
                      <Badge color="gray" variant="soft" className="shrink-0">
                        {node.version || "-"}
                      </Badge>
                    </Flex>
                  ))}
            </div>
          </Flex>
        </Flex>

        <Flex justify="end" gap="2" mt="5">
          {failedNodes.length > 0 && (
            <Button
              variant="soft"
              color="amber"
              disabled={submitting || !isTargetValid}
              onClick={() => void dispatchNodes(failedNodes)}
            >
              <RotateCcw size={14} />
              {t("admin.nodeBatch.versionRetryFailed", {
                count: failedNodes.length,
                defaultValue: "重试失败 ({{count}})",
              })}
            </Button>
          )}
          <Dialog.Close>
            <Button variant="soft" color="gray" disabled={submitting}>
              {results ? t("common.close", "关闭") : t("common.cancel", "取消")}
            </Button>
          </Dialog.Close>
          <Button
            disabled={submitting || !isTargetValid || nodes.length === 0}
            onClick={() => void dispatchNodes(nodes)}
          >
            {submitting
              ? t("admin.nodeBatch.versionSubmitting", "下发中...")
              : t("admin.nodeBatch.versionConfirm", {
                  count: nodes.length,
                  defaultValue: "下发切换 ({{count}})",
                })}
          </Button>
        </Flex>
      </Dialog.Content>
    </Dialog.Root>
  );
}
