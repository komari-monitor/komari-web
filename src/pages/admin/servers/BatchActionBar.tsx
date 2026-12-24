import { useState } from "react";
import { useNodeDetails, type NodeDetail } from "@/contexts/NodeDetailsContext";
import { Badge, Button, DropdownMenu, Flex, Text } from "@radix-ui/themes";
import {
  ArrowUpCircle,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  Pencil,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { AnimatedNumber, Collapse } from "@/components/motion";
import { editClient } from "./api";
import {
  formatNodesForCopy,
  runWithConcurrency,
  type CopyFieldMode,
} from "./batchUtils";
import BatchDeleteDialog from "./BatchDeleteDialog";
import BatchEditDialog from "./BatchEditDialog";
import BatchSwitchVersionDialog from "./BatchSwitchVersionDialog";

interface BatchActionBarProps {
  selectedNodes: NodeDetail[];
  allNodes: NodeDetail[];
  onClearSelection: () => void;
  onRemoveFromSelection: (uuids: string[]) => void;
}

export default function BatchActionBar({
  selectedNodes,
  allNodes,
  onClearSelection,
  onRemoveFromSelection,
}: BatchActionBarProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { refresh } = useNodeDetails();
  const [editOpen, setEditOpen] = useState(false);
  const [versionOpen, setVersionOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [updatingHidden, setUpdatingHidden] = useState(false);

  const count = selectedNodes.length;
  const isOpen = count > 0;

  const handleSetHidden = async (hidden: boolean) => {
    if (count === 0 || updatingHidden) return;
    setUpdatingHidden(true);
    try {
      const results = await runWithConcurrency(selectedNodes, 6, (node) =>
        editClient(node.uuid, { hidden }),
      );
      const okCount = results.filter((r) => r.ok).length;
      const failCount = results.length - okCount;
      if (okCount > 0) refresh();
      if (failCount === 0) {
        toast.success(
          hidden
            ? t("admin.nodeBatch.hideSuccess", {
                count: okCount,
                defaultValue: "已隐藏 {{count}} 个节点",
              })
            : t("admin.nodeBatch.showSuccess", {
                count: okCount,
                defaultValue: "已显示 {{count}} 个节点",
              }),
        );
      } else if (okCount > 0) {
        toast.warning(
          t("admin.nodeBatch.editPartial", {
            success: okCount,
            failed: failCount,
            defaultValue: "成功更新 {{success}} 个，失败 {{failed}} 个",
          }),
        );
      } else {
        toast.error(t("admin.nodeBatch.editFailed", "批量修改失败"));
      }
    } finally {
      setUpdatingHidden(false);
    }
  };

  const handleCopy = async (mode: CopyFieldMode) => {
    const text = formatNodesForCopy(selectedNodes, mode);
    if (!text) {
      toast.warning(
        t("admin.nodeBatch.copyEmpty", "所选节点没有可复制的内容"),
      );
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t("copy_success", "已复制"));
    } catch {
      toast.error(t("common.error", "Error"));
    }
  };

  const handleExec = () => {
    const uuids = selectedNodes.map((n) => n.uuid).join(",");
    navigate(`/admin/exec?clients=${encodeURIComponent(uuids)}`);
  };

  return (
    <>
      <Collapse open={isOpen} aria-hidden={!isOpen || undefined}>
        <div className="pb-km-group">
          <Flex
            align="center"
            justify="between"
            wrap="wrap"
            gap="3"
            px="3"
            py="2"
            className="rounded-md"
            style={{
              backgroundColor: "var(--accent-3)",
              border: "1px solid var(--accent-5)",
            }}
          >
            <Flex align="center" gap="3">
              <Flex align="center" gap="2">
                <Badge variant="soft" size="2">
                  <AnimatedNumber value={count} />
                </Badge>
                <Text size="2" weight="medium">
                  {t("admin.nodeBatch.selectedLabel", "个节点已选中")}
                </Text>
              </Flex>
              <span
                className="h-3.5 w-px"
                style={{ backgroundColor: "var(--gray-a5)" }}
                aria-hidden="true"
              />
              <Button
                variant="ghost"
                color="gray"
                size="1"
                onClick={onClearSelection}
              >
                <X size={14} />
                {t("admin.nodeBatch.clearSelection", "取消选择")}
              </Button>
            </Flex>

            <Flex align="center" gap="3" wrap="wrap">
              <Button
                variant="soft"
                size="1"
                onClick={() => setEditOpen(true)}
              >
                <Pencil size={14} />
                {t("admin.nodeBatch.edit", "批量编辑")}
              </Button>

              <Button
                variant="ghost"
                color="gray"
                size="1"
                onClick={() => setVersionOpen(true)}
              >
                <ArrowUpCircle size={14} />
                {t("admin.nodeBatch.switchVersion", "更改 Agent 版本")}
              </Button>

              <Button
                variant="ghost"
                color="gray"
                size="1"
                onClick={handleExec}
              >
                <Terminal size={14} />
                {t("admin.nodeBatch.exec", "批量执行")}
              </Button>

              <DropdownMenu.Root>
                <DropdownMenu.Trigger>
                  <Button
                    variant="ghost"
                    color="gray"
                    size="1"
                    disabled={updatingHidden}
                  >
                    {t("admin.nodeBatch.more", "更多")}
                    <ChevronDown size={14} />
                  </Button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Content align="end">
                  <DropdownMenu.Item onClick={() => void handleSetHidden(false)}>
                    <Eye size={14} />
                    {t("admin.nodeBatch.showNodes", "批量显示")}
                  </DropdownMenu.Item>
                  <DropdownMenu.Item onClick={() => void handleSetHidden(true)}>
                    <EyeOff size={14} />
                    {t("admin.nodeBatch.hideNodes", "批量隐藏")}
                  </DropdownMenu.Item>
                  <DropdownMenu.Separator />
                  <DropdownMenu.Item onClick={() => void handleCopy("ipv4")}>
                    <Copy size={14} />
                    {t("admin.nodeBatch.copyIpv4", "复制 IPv4")}
                  </DropdownMenu.Item>
                  <DropdownMenu.Item onClick={() => void handleCopy("ipv6")}>
                    <Copy size={14} />
                    {t("admin.nodeBatch.copyIpv6", "复制 IPv6")}
                  </DropdownMenu.Item>
                  <DropdownMenu.Item onClick={() => void handleCopy("uuid")}>
                    <Copy size={14} />
                    {t("admin.nodeBatch.copyUuid", "复制 UUID")}
                  </DropdownMenu.Item>
                  <DropdownMenu.Item onClick={() => void handleCopy("name_ip")}>
                    <Copy size={14} />
                    {t("admin.nodeBatch.copyNameIp", "复制名称与 IP")}
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Root>

              <span
                className="h-3.5 w-px"
                style={{ backgroundColor: "var(--gray-a5)" }}
                aria-hidden="true"
              />

              <Button
                variant="ghost"
                color="red"
                size="1"
                onClick={() => setDeleteOpen(true)}
              >
                <Trash2 size={14} />
                {t("admin.nodeBatch.delete", "批量删除")}
              </Button>
            </Flex>
          </Flex>
        </div>
      </Collapse>

      <BatchEditDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        nodes={selectedNodes}
        allNodes={allNodes}
      />
      <BatchSwitchVersionDialog
        open={versionOpen}
        onOpenChange={setVersionOpen}
        nodes={selectedNodes}
      />
      <BatchDeleteDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        nodes={selectedNodes}
        onDeleted={onRemoveFromSelection}
      />
    </>
  );
}
