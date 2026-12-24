import { useState } from "react";
import { useNodeDetails, type NodeDetail } from "@/contexts/NodeDetailsContext";
import { Badge, Button, Dialog, Flex, Text } from "@radix-ui/themes";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { removeClientStrict } from "./api";
import { runWithConcurrency } from "./batchUtils";

interface BatchDeleteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  nodes: NodeDetail[];
  onDeleted: (deletedUuids: string[]) => void;
}

export default function BatchDeleteDialog({
  open,
  onOpenChange,
  nodes,
  onDeleted,
}: BatchDeleteDialogProps) {
  const { t } = useTranslation();
  const { refresh } = useNodeDetails();
  const [deleting, setDeleting] = useState(false);

  const handleDelete = async () => {
    if (nodes.length === 0) return;
    setDeleting(true);
    try {
      const results = await runWithConcurrency(nodes, 6, (node) =>
        removeClientStrict(node.uuid),
      );
      const deletedUuids = results
        .filter((r): r is { item: NodeDetail; ok: true; value: unknown } => r.ok)
        .map((r) => r.item.uuid);
      const failedCount = results.length - deletedUuids.length;

      if (deletedUuids.length > 0) {
        onDeleted(deletedUuids);
        refresh();
      }

      if (failedCount === 0) {
        toast.success(
          t("admin.nodeBatch.deleteSuccess", {
            count: deletedUuids.length,
            defaultValue: "已删除 {{count}} 个节点",
          }),
        );
        onOpenChange(false);
      } else if (deletedUuids.length > 0) {
        toast.warning(
          t("admin.nodeBatch.deletePartial", {
            success: deletedUuids.length,
            failed: failedCount,
            defaultValue: "成功删除 {{success}} 个，失败 {{failed}} 个",
          }),
        );
        onOpenChange(false);
      } else {
        toast.error(
          t("admin.nodeBatch.deleteFailed", {
            defaultValue: "批量删除失败",
          }),
        );
      }
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !deleting && onOpenChange(next)}>
      <Dialog.Content maxWidth="480px">
        <Dialog.Title>
          {t("admin.nodeBatch.deleteTitle", "批量删除节点")}
        </Dialog.Title>
        <Dialog.Description size="2" color="gray">
          {t("admin.nodeBatch.deleteDescription", {
            count: nodes.length,
            defaultValue: "确定要删除选中的 {{count}} 个节点吗？此操作无法恢复。",
          })}
        </Dialog.Description>

        <div
          className="mt-4 max-h-48 overflow-y-auto rounded-md border p-2 flex flex-wrap gap-1.5"
          style={{ borderColor: "var(--gray-a5)" }}
        >
          {nodes.map((node) => (
            <Badge key={node.uuid} color="red" variant="soft">
              {node.name || node.uuid}
            </Badge>
          ))}
        </div>

        <Text as="p" size="2" color="red" mt="3">
          {t("admin.nodeTable.cannotUndo", "这个操作将无法恢复！")}
        </Text>

        <Flex justify="end" gap="2" mt="5">
          <Dialog.Close>
            <Button variant="soft" color="gray" disabled={deleting}>
              {t("common.cancel", "取消")}
            </Button>
          </Dialog.Close>
          <Button
            color="red"
            disabled={deleting || nodes.length === 0}
            onClick={handleDelete}
          >
            {deleting
              ? t("admin.nodeTable.deleting", "删除中...")
              : t("admin.nodeBatch.confirmDelete", {
                  count: nodes.length,
                  defaultValue: "确认删除 ({{count}})",
                })}
          </Button>
        </Flex>
      </Dialog.Content>
    </Dialog.Root>
  );
}
