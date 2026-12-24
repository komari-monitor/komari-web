import { useMemo } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowDown, ArrowUp, Gauge } from "lucide-react";
import { useTranslation } from "react-i18next";
import { MOTION_SPRING } from "@/lib/motion";
import { useNodeList } from "@/contexts/NodeListContext";
import { getOSImage } from "@/utils/osImageHelper";
import { formatBytes } from "@/utils/unitHelper";
import {
  normalizePercent,
  usagePercent,
  useSharedResourceStatuses,
} from "./desktop/resourceStatusStore";

const usageColor = (percent: number) => {
  if (percent >= 90) return "#dc143c";
  if (percent >= 70) return "#eab308";
  return "#3cb371";
};

const UsageMetric = ({
  label,
  detail,
  percent,
}: {
  label: string;
  detail: string;
  percent: number;
}) => (
  <div>
    <div className="flex items-baseline justify-between gap-1 text-[10px] leading-4">
      <span className="text-neutral-400">{label}</span>
      <span className="min-w-0 truncate font-medium text-neutral-100">{detail}</span>
    </div>
    <div className="mt-0.5 h-[3px] overflow-hidden rounded-full bg-neutral-800">
      {/* feedback 层：用弹簧缩放追赶数值，2s 轮询不会每帧重放 */}
      <motion.div
        className="h-full origin-left rounded-full"
        style={{
          backgroundColor: usageColor(normalizePercent(percent)),
          width: "100%",
        }}
        initial={false}
        animate={{ scaleX: normalizePercent(percent) / 100 }}
        transition={{ scaleX: { ...MOTION_SPRING.soft, restDelta: 0.0005 } }}
      />
    </div>
  </div>
);

interface EditorResourceMonitorProps {
  uuid: string;
}

const EditorResourceMonitor = ({ uuid }: EditorResourceMonitorProps) => {
  const { t } = useTranslation();
  const { nodeList } = useNodeList(false) ?? { nodeList: [] };
  const resourceSnapshot = useSharedResourceStatuses(Boolean(uuid));
  const sample = uuid ? resourceSnapshot.samples[uuid] ?? null : null;
  const loadError = resourceSnapshot.error;

  const node = useMemo(
    () => (nodeList ?? []).find((item) => item.uuid === uuid),
    [nodeList, uuid],
  );

  return (
    <section className="shrink-0 border-t border-white/[0.08] bg-transparent" aria-label={t("terminal.resource_monitor.title", "资源小窗")}>
      <div className="flex h-7 items-center gap-1.5 px-2 text-[10px] font-semibold uppercase text-neutral-400">
        <Gauge size={12} className="shrink-0" />
        <span>{t("terminal.resource_monitor.title", "资源小窗")}</span>
        <img
          src={getOSImage(node?.os || "")}
          alt=""
          draggable={false}
          className="ml-auto h-3 w-3 shrink-0 object-contain"
        />
        <span className="max-w-[72px] truncate normal-case">{node?.name ?? uuid}</span>
      </div>

      <div className="space-y-1.5 px-2 pb-2">
        <AnimatePresence initial={false}>
        {loadError && (
          <motion.p
            key="load-error"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={MOTION_SPRING.snappy}
            className="text-[10px] text-red-300"
          >
            {t("terminal.resource_monitor.load_error", "实时数据加载失败")}
          </motion.p>
        )}
        </AnimatePresence>
        {!sample ? (
          <p className="pb-0.5 text-[10px] text-neutral-500">
            {t("terminal.resource_monitor.waiting", "等待数据...")}
          </p>
        ) : !sample.online ? (
          <p className="pb-0.5 text-[10px] text-red-300">
            {t("nodeCard.offline", "离线")}
          </p>
        ) : (
          <motion.div
            key="resource-metrics"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={MOTION_SPRING.soft}
          >
            <UsageMetric
              label="CPU"
              detail={`${sample.cpuUsage.toFixed(1)}%`}
              percent={sample.cpuUsage}
            />
            <UsageMetric
              label={t("nodeCard.ram", "内存")}
              detail={`${formatBytes(sample.ramUsed)} / ${formatBytes(node?.mem_total ?? 0)}`}
              percent={usagePercent(sample.ramUsed, node?.mem_total ?? 0)}
            />
            <UsageMetric
              label={t("nodeCard.disk", "磁盘")}
              detail={`${formatBytes(sample.diskUsed)} / ${formatBytes(node?.disk_total ?? 0)}`}
              percent={usagePercent(sample.diskUsed, node?.disk_total ?? 0)}
            />
            <div className="grid grid-cols-2 gap-x-1.5 pt-0.5">
              <div className="min-w-0">
                <div className="flex items-center gap-0.5 text-[10px] text-neutral-400">
                  <ArrowUp size={9} className="shrink-0" />
                  <span>{t("dashboard.uploadRate", "上传速率")}</span>
                </div>
                <p className="truncate text-[10px] font-medium text-neutral-100">
                  {formatBytes(sample.networkUp)}/s
                </p>
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-0.5 text-[10px] text-neutral-400">
                  <ArrowDown size={9} className="shrink-0" />
                  <span>{t("dashboard.downloadRate", "下载速率")}</span>
                </div>
                <p className="truncate text-[10px] font-medium text-neutral-100">
                  {formatBytes(sample.networkDown)}/s
                </p>
              </div>
            </div>
          </motion.div>
        )}
      </div>
    </section>
  );
};

export default EditorResourceMonitor;
