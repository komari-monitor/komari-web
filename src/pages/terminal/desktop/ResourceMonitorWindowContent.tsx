import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowDown,
  ArrowUp,
  Code2,
  FolderOpen,
  Gauge,
  Plus,
  SquareTerminal,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { DropdownMenu } from "@radix-ui/themes";
import { CONTROL_MOTION, MOTION_SPRING, MOTION_TRANSITION } from "@/lib/motion";
import { useNodeList } from "@/contexts/NodeListContext";
import { getOSImage } from "@/utils/osImageHelper";
import { formatBytes } from "@/utils/unitHelper";
import type { TerminalClient } from "../terminalTypes";
import type { DesktopAppId } from "./desktopGeometry";
import {
  normalizePercent,
  usagePercent,
  useSharedResourceStatuses,
} from "./resourceStatusStore";
import DesktopServerPicker from "./DesktopServerPicker";

interface ResourceMonitorWindowContentProps {
  clients: TerminalClient[];
  servers: string[];
  onAddServer: (uuid: string) => void;
  onRemoveServer: (uuid: string) => void;
  onLaunchApp?: (appId: Exclude<DesktopAppId, "settings" | "monitor">, client: TerminalClient) => void;
}

const usageColor = (percent: number) => {
  if (percent >= 90) return "#f43f5e";
  if (percent >= 70) return "#eab308";
  return "#22c55e";
};

const MiniSparkline = ({
  values,
  max = 100,
  color = "#55a7e0",
}: {
  values: number[];
  max?: number;
  color?: string;
}) => {
  if (values.length < 2) {
    return <div className="h-6 w-full rounded bg-white/[0.03]" />;
  }
  const safeMax = Math.max(1, max);
  const w = 120;
  const h = 24;
  const step = w / (values.length - 1);
  const points = values
    .map((v, i) => `${(i * step).toFixed(1)},${(h - 2 - (Math.min(safeMax, Math.max(0, v)) / safeMax) * (h - 4)).toFixed(1)}`)
    .join(" ");
  const areaPoints = `0,${h} ${points} ${w},${h}`;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-6 w-full overflow-visible">
      <polygon points={areaPoints} fill={color} fillOpacity="0.14" />
      <polyline
        points={points}
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

const UsageBar = ({
  label,
  detail,
  percent,
}: {
  label: string;
  detail: string;
  percent: number;
}) => {
  const clamped = normalizePercent(percent);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-[11px] leading-4">
        <span className="text-neutral-400">{label}</span>
        <span className="font-mono font-medium tabular-nums text-neutral-100">{detail}</span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/[0.08]">
        <motion.div
          className="h-full origin-left rounded-full"
          style={{ backgroundColor: usageColor(clamped), width: "100%" }}
          initial={false}
          animate={{ scaleX: clamped / 100 }}
          transition={{ scaleX: { ...MOTION_SPRING.soft, restDelta: 0.0005 } }}
        />
      </div>
    </div>
  );
};

const ResourceMonitorWindowContent = ({
  clients,
  servers,
  onAddServer,
  onRemoveServer,
  onLaunchApp,
}: ResourceMonitorWindowContentProps) => {
  const { t } = useTranslation();
  const { nodeList } = useNodeList(false) ?? { nodeList: [] };
  const [search, setSearch] = useState("");
  const snapshot = useSharedResourceStatuses(true);

  const clientByUuid = useMemo(
    () => new Map(clients.map((client) => [client.uuid, client])),
    [clients],
  );
  const nodeByUuid = useMemo(
    () => new Map((nodeList ?? []).map((node) => [node.uuid, node])),
    [nodeList],
  );

  const availableClients = useMemo(() => {
    const selected = new Set(servers);
    const q = search.trim().toLowerCase();
    return clients
      .filter((c) => !selected.has(c.uuid))
      .filter((c) => !q || c.name.toLowerCase().includes(q) || c.uuid.toLowerCase().includes(q));
  }, [clients, search, servers]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-transparent text-neutral-200">
      {/* Toolbar */}
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-white/[0.08] bg-white/[0.02] px-3">
        <Gauge size={14} className="shrink-0 text-[#57c785]" />
        <span className="text-xs font-medium text-neutral-200">
          {t("terminal.resource_monitor.title", "资源监控")}
        </span>
        <span className="rounded-full bg-white/[0.08] px-1.5 py-px font-mono text-[10px] tabular-nums text-neutral-300">
          {servers.length}
        </span>

        <div className="ml-auto">
          <DropdownMenu.Root onOpenChange={(open) => { if (!open) setSearch(""); }}>
            <DropdownMenu.Trigger>
              <button
                type="button"
                disabled={availableClients.length === 0 && !search}
                className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-[5px] border border-white/[0.12] bg-white/[0.06] px-2 text-[11px] text-neutral-200 transition-colors hover:bg-white/[0.12] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Plus size={12} />
                <span>{t("terminal.desktop.add_server", "添加服务器")}</span>
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Content size="1" color="gray" highContrast className="min-w-[200px]">
              <div className="px-1.5 pb-1.5 pt-0.5">
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => e.stopPropagation()}
                  placeholder={t("terminal.desktop.search_servers", "搜索服务器...")}
                  className="h-6 w-full rounded border border-white/15 bg-black/40 px-2 text-[11px] text-white outline-none focus:border-[#55a7e0]"
                />
              </div>
              {availableClients.length === 0 ? (
                <DropdownMenu.Item disabled>
                  {t("terminal.desktop.no_more_servers", "没有可添加的服务器")}
                </DropdownMenu.Item>
              ) : (
                availableClients.map((client) => (
                  <DropdownMenu.Item
                    key={client.uuid}
                    onSelect={() => onAddServer(client.uuid)}
                  >
                    <img
                      src={getOSImage(client.os)}
                      alt=""
                      draggable={false}
                      className="h-3.5 w-3.5 shrink-0 object-contain"
                    />
                    <span className="truncate">{client.name || client.uuid}</span>
                  </DropdownMenu.Item>
                ))
              )}
            </DropdownMenu.Content>
          </DropdownMenu.Root>
        </div>
      </div>

      {/* Content */}
      <div className="@container min-h-0 flex-1 overflow-y-auto p-2.5">
        {snapshot.error && (
          <p className="mb-2 rounded-[6px] border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-300">
            {t("terminal.resource_monitor.load_error", "实时数据加载失败")}
          </p>
        )}

        {servers.length === 0 ? (
          <DesktopServerPicker
            clients={clients}
            icon={Gauge}
            accentClass="text-[#57c785]"
            badgeClass="border-[#57c785]/35 bg-[#57c785]/12"
            title={t("terminal.desktop.pick_server_monitor", "选择要监控的服务器")}
            description={t("terminal.desktop.pick_server_monitor_desc", "选择一台或多台主机查看实时资源")}
            pickerTestId="monitor"
            searchTestId="monitor"
            onSelect={(client) => onAddServer(client.uuid)}
          />
        ) : (
          <div className="grid grid-cols-1 gap-2 @[540px]:grid-cols-2">
            <AnimatePresence initial={false}>
              {servers.map((uuid) => {
                const client = clientByUuid.get(uuid);
                const node = nodeByUuid.get(uuid);
                const sample = snapshot.samples[uuid];
                const hist = snapshot.history[uuid] ?? [];
                const cpuHistory = hist.map((p) => p.cpu);
                const ramPercent = usagePercent(sample?.ramUsed ?? 0, node?.mem_total ?? 0);
                const diskPercent = usagePercent(sample?.diskUsed ?? 0, node?.disk_total ?? 0);

                return (
                  <motion.article
                    key={uuid}
                    initial={{ opacity: 0, scale: 0.98 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.96 }}
                    transition={{
                      scale: MOTION_SPRING.snappy,
                      opacity: MOTION_TRANSITION.fade,
                    }}
                    className="rounded-[8px] border border-white/[0.09] bg-black/28 p-2.5 backdrop-blur-sm"
                  >
                    <div className="mb-2 flex items-center gap-2">
                      <div className="relative flex h-5 w-5 shrink-0 items-center justify-center">
                        <img
                          src={getOSImage(client?.os || node?.os || "")}
                          alt=""
                          draggable={false}
                          className="h-4 w-4 object-contain"
                        />
                        {sample && (
                          <span
                            className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-2 ring-[#16171a] ${
                              sample.online ? "bg-emerald-400" : "bg-neutral-500"
                            }`}
                          />
                        )}
                      </div>
                      <h3 className="min-w-0 flex-1 truncate text-xs font-medium text-neutral-100">
                        {client?.name || node?.name || uuid}
                      </h3>
                      {client && onLaunchApp && (
                        <div className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => onLaunchApp("terminal", client)}
                            title={t("terminal.desktop.app_terminal", "终端")}
                            className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-neutral-400 hover:bg-white/[0.1] hover:text-[#55a7e0]"
                          >
                            <SquareTerminal size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => onLaunchApp("files", client)}
                            title={t("terminal.desktop.app_files", "文件管理器")}
                            className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-neutral-400 hover:bg-white/[0.1] hover:text-[#e5b567]"
                          >
                            <FolderOpen size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => onLaunchApp("editor", client)}
                            title={t("terminal.desktop.app_editor", "文件编辑器")}
                            className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-neutral-400 hover:bg-white/[0.1] hover:text-[#6cb6ff]"
                          >
                            <Code2 size={12} />
                          </button>
                        </div>
                      )}
                      <motion.button
                        type="button"
                        whileTap={CONTROL_MOTION.tap}
                        transition={CONTROL_MOTION.transition}
                        onClick={() => onRemoveServer(uuid)}
                        aria-label={t("common.close", "移除")}
                        className="inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-neutral-500 hover:bg-white/[0.12] hover:text-neutral-100"
                      >
                        <X size={12} />
                      </motion.button>
                    </div>

                    {!sample ? (
                      <p className="py-2 text-[11px] text-neutral-500">
                        {t("terminal.resource_monitor.waiting", "等待数据...")}
                      </p>
                    ) : !sample.online ? (
                      <p className="py-2 text-[11px] text-rose-300">
                        {t("nodeCard.offline", "离线")}
                      </p>
                    ) : (
                      <div className="space-y-2">
                        <UsageBar
                          label="CPU"
                          detail={`${sample.cpuUsage.toFixed(1)}%`}
                          percent={sample.cpuUsage}
                        />
                        {cpuHistory.length >= 2 && (
                          <MiniSparkline values={cpuHistory} max={100} color={usageColor(sample.cpuUsage)} />
                        )}
                        <UsageBar
                          label={t("nodeCard.ram", "内存")}
                          detail={`${formatBytes(sample.ramUsed)} / ${formatBytes(node?.mem_total ?? 0)}`}
                          percent={ramPercent}
                        />
                        <UsageBar
                          label={t("nodeCard.disk", "磁盘")}
                          detail={`${formatBytes(sample.diskUsed)} / ${formatBytes(node?.disk_total ?? 0)}`}
                          percent={diskPercent}
                        />
                        <div className="grid grid-cols-2 gap-2 border-t border-white/[0.06] pt-2">
                          <div>
                            <div className="flex items-center gap-1 text-[10px] text-neutral-400">
                              <ArrowUp size={10} className="text-sky-400" />
                              <span>{t("dashboard.uploadRate", "上传速率")}</span>
                            </div>
                            <p className="mt-0.5 font-mono text-[11px] font-medium tabular-nums text-neutral-100">
                              {formatBytes(sample.networkUp)}/s
                            </p>
                          </div>
                          <div>
                            <div className="flex items-center gap-1 text-[10px] text-neutral-400">
                              <ArrowDown size={10} className="text-emerald-400" />
                              <span>{t("dashboard.downloadRate", "下载速率")}</span>
                            </div>
                            <p className="mt-0.5 font-mono text-[11px] font-medium tabular-nums text-neutral-100">
                              {formatBytes(sample.networkDown)}/s
                            </p>
                          </div>
                        </div>
                      </div>
                    )}
                  </motion.article>
                );
              })}
            </AnimatePresence>
          </div>
        )}
      </div>
    </div>
  );
};

export default ResourceMonitorWindowContent;
