import React, { useCallback, useMemo, useRef, useState } from "react";
import { useNodeDetails, type NodeDetail } from "@/contexts/NodeDetailsContext";
import { Checkbox } from "@radix-ui/themes";
import { useTranslation } from "react-i18next";
import { DndContext, closestCenter, useSensor, useSensors, TouchSensor, MouseSensor, KeyboardSensor, type DragEndEvent } from "@dnd-kit/core";
import { arrayMove, SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { toast } from "sonner";
import { Table, TableBody, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AnimatePresence } from "motion/react";
import { reorderClients } from "./api";
import useIsSnapshotBackend from "./useIsSnapshotBackend";
import SortableRow from "./SortableRow";

type NodeOrder = Record<string, number>;

function byOrder(order: NodeOrder | null) {
  return (a: NodeDetail, b: NodeDetail) =>
    (order?.[a.uuid] ?? a.weight) - (order?.[b.uuid] ?? b.weight);
}

// 搜索时只交换可见行的权重。可见行与其他行权重相同时，按完整列表的位置重新编号。
function buildOrder(nodes: NodeDetail[], reordered: NodeDetail[], pending: NodeOrder | null) {
  const visible = new Set(reordered.map((node) => node.uuid));
  const all = [...nodes].sort(byOrder(pending));
  const weights = all.map((node) => pending?.[node.uuid] ?? node.weight);
  const renumber = all.some((node, i) =>
    visible.has(node.uuid) && (weights[i] === weights[i - 1] || weights[i] === weights[i + 1]),
  );
  const order: NodeOrder = {};
  let next = 0;
  all.forEach((node, i) => {
    const item = visible.has(node.uuid) ? reordered[next++] : node;
    if (renumber || item.uuid !== node.uuid || pending?.[item.uuid] !== undefined) {
      order[item.uuid] = renumber ? i : weights[i];
    }
  });
  // 拖拽期间节点可能被删除，不能提交不完整的排列。
  return next === reordered.length ? order : null;
}

const NodeTable = ({
  nodes,
  selectedNodes,
  setSelectedNodes,
  settings,
}: {
  nodes: NodeDetail[];
  selectedNodes: string[];
  setSelectedNodes: React.Dispatch<React.SetStateAction<string[]>>;
  settings: any;
}) => {
  const { t } = useTranslation();
  const sensors = useSensors(
    useSensor(MouseSensor, {
      // 需要按住 10px 距离才开始拖拽，避免与点击冲突
      activationConstraint: {
        distance: 10,
      },
    }),
    useSensor(TouchSensor, {
      // 移动端需要按住 5px 距离才开始拖拽，并且延迟 200ms，避免与滚动冲突
      activationConstraint: {
        delay: 200,
        tolerance: 5,
      },
    }),
    useSensor(KeyboardSensor, {})
  );
  const { nodeDetail, refresh, applySavedOrder } = useNodeDetails();
  const [dragNodes, setDragNodes] = useState<NodeDetail[] | null>(null);
  const [pendingOrder, setPendingOrder] = useState<NodeOrder | null>(null);
  const latestOrder = useRef<NodeOrder | null>(null);
  const isSnapshotBackend = useIsSnapshotBackend();
  // 拖拽期间固定行；松手后只覆盖排序，不阻止其他节点信息刷新。
  const localNodes = useMemo(() => {
    if (dragNodes) return dragNodes;
    if (!pendingOrder) return nodes;
    return [...nodes].sort(byOrder(pendingOrder));
  }, [dragNodes, pendingOrder, nodes]);
  const handleDragStart = () => {
    setDragNodes(localNodes);
    if ("vibrate" in navigator) {
      navigator.vibrate(50);
    }
  };

  const handleDragEnd = async ({ active, over }: DragEndEvent) => {
    setDragNodes(null);
    if (!over || active.id === over.id) return;

    const oldIndex = localNodes.findIndex((node) => node.uuid === active.id);
    const newIndex = localNodes.findIndex((node) => node.uuid === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    const order = buildOrder(nodeDetail, arrayMove(localNodes, oldIndex, newIndex), pendingOrder);
    if (!order) return;
    setPendingOrder(order);

    if ("vibrate" in navigator) {
      navigator.vibrate([30, 10, 30]);
    }

    // 串行保存，合并同一请求期间的多次拖拽。
    const saving = latestOrder.current !== null;
    latestOrder.current = order;
    if (saving) return;
    while (latestOrder.current) {
      const current: NodeOrder = latestOrder.current;
      try {
        await reorderClients(current);
        applySavedOrder(current);
      } catch {
        if (latestOrder.current === current) toast.error(t("admin.nodeEdit.saveError"));
      }
      if (latestOrder.current === current) latestOrder.current = null;
    }
    // reload 会替换旧查询，忽略保存前发出、晚于保存返回的轮询。
    refresh();
    setPendingOrder(null);
  };

  const selectedSet = useMemo(() => new Set(selectedNodes), [selectedNodes]);
  const sortableItems = useMemo(
    () => localNodes.map((node) => node.uuid),
    [localNodes],
  );

  const visibleSelectedCount = useMemo(
    () => localNodes.reduce((count, node) => count + (selectedSet.has(node.uuid) ? 1 : 0), 0),
    [localNodes, selectedSet],
  );
  const headerCheckboxState: boolean | "indeterminate" =
    localNodes.length === 0 || visibleSelectedCount === 0
      ? false
      : visibleSelectedCount === localNodes.length
        ? true
        : "indeterminate";

  // 全选/取消全选仅作用于当前可见行（localNodes），避免误清搜索结果外的选中项
  const handleSelectAll = useCallback(
    (checked: boolean | "indeterminate") => {
      const visibleIds = localNodes.map((node) => node.uuid);
      if (checked === true) {
        setSelectedNodes((prev) => {
          const next = new Set(prev);
          for (const id of visibleIds) next.add(id);
          return Array.from(next);
        });
      } else {
        const visibleSet = new Set(visibleIds);
        setSelectedNodes((prev) => prev.filter((id) => !visibleSet.has(id)));
      }
    },
    [localNodes, setSelectedNodes],
  );

  const handleSelectNode = useCallback(
    (uuid: string, checked: boolean) => {
      setSelectedNodes((prev) =>
        checked
          ? prev.includes(uuid)
            ? prev
            : [...prev, uuid]
          : prev.filter((id) => id !== uuid),
      );
    },
    [setSelectedNodes],
  );
  return (
    <div
      className={`rounded-md overflow-hidden ${
        dragNodes ? "select-none" : ""
      }`}
    >
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={handleDragStart}
        onDragCancel={() => setDragNodes(null)}
        onDragEnd={handleDragEnd}
      >
        <Table>
          <TableHeader style={{ backgroundColor: "var(--accent-4)" }}>
            <TableRow>
              <TableHead></TableHead>
              <TableHead>
                <Checkbox
                  checked={headerCheckboxState}
                  onCheckedChange={handleSelectAll}
                />
              </TableHead>
              <TableHead>{t("admin.nodeTable.name")}</TableHead>
              <TableHead>{t("admin.nodeDetail.ipAddress")}</TableHead>
              <TableHead>{t("admin.nodeDetail.clientVersion")}</TableHead>
              <TableHead>{t("common.group")}</TableHead>
              <TableHead>{t("admin.nodeEdit.remark")}</TableHead>
              <TableHead>{t("admin.nodeTable.billing")}</TableHead>
              <TableHead></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <SortableContext
              items={sortableItems}
              strategy={verticalListSortingStrategy}
            >
              {/* content 层：增删行用 AnimatePresence，选中/拖拽重排由 dnd-kit 与 motion 同步 */}
              <AnimatePresence initial={false}>
              {localNodes.map((node) => (
                <SortableRow
                  key={node.uuid}
                  node={node}
                  isSelected={selectedSet.has(node.uuid)}
                  handleSelectNode={handleSelectNode}
                  settings={settings}
                  isSnapshotBackend={isSnapshotBackend}
                />
              ))}
              </AnimatePresence>
            </SortableContext>
          </TableBody>
        </Table>
      </DndContext>
    </div>
  );
};

export default NodeTable;
