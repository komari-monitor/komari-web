import { useCallback, useEffect, useMemo, useState } from "react";
import { NodeDetailsProvider } from "@/contexts/NodeDetailsContext";
import { Swap } from "@/components/motion";
import { Skeletonize } from "@/components/ui/skeleton";
import { PLACEHOLDER_NODES } from "./servers/placeholderNodes";
import useServerList from "./servers/useServerList";
import EmptyNodesGuide from "./servers/EmptyNodesGuide";
import Header from "./servers/Header";
import BatchActionBar from "./servers/BatchActionBar";
import NodeTable from "./servers/NodeTable";

const NodeDetailsPage = () => {
  return (
    <NodeDetailsProvider>
      <Layout />
    </NodeDetailsProvider>
  );
};

const Layout = () => {
  const { nodeDetail, error, settings, settingsLoading, pending, isEmpty } =
    useServerList();
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedNodes, setSelectedNodes] = useState<string[]>([]);

  // 节点被删除或后台刷新消失后，清理已失效的选中 UUID
  useEffect(() => {
    if (pending || !Array.isArray(nodeDetail)) return;
    const validIds = new Set(nodeDetail.map((node) => node.uuid));
    setSelectedNodes((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [nodeDetail, pending]);

  const filteredNodes = useMemo(() => {
    if (!Array.isArray(nodeDetail)) return [];
    const query = searchTerm.trim().toLowerCase();
    return nodeDetail
      .filter((node) => {
        if (!query) return true;
        return [
          node.name,
          node.ipv4,
          node.ipv6,
          node.group,
          node.remark,
          node.public_remark,
          node.uuid,
        ].some(
          (field) =>
            typeof field === "string" && field.toLowerCase().includes(query),
        );
      })
      .sort((a, b) => a.weight - b.weight);
  }, [nodeDetail, searchTerm]);

  const selectedNodeDetails = useMemo(() => {
    if (selectedNodes.length === 0 || !Array.isArray(nodeDetail)) return [];
    const selectedSet = new Set(selectedNodes);
    return nodeDetail
      .filter((node) => selectedSet.has(node.uuid))
      .sort((a, b) => a.weight - b.weight);
  }, [nodeDetail, selectedNodes]);

  const handleClearSelection = useCallback(() => {
    setSelectedNodes([]);
  }, []);

  const handleRemoveFromSelection = useCallback((uuids: string[]) => {
    const removeSet = new Set(uuids);
    setSelectedNodes((prev) => prev.filter((id) => !removeSet.has(id)));
  }, []);

  // 后台刷新失败时保留已有列表，避免卸载正在保存排序的表格。
  if (error && isEmpty) return <div>{error}</div>;

  return (
    <div className="km-page km-page-admin-index">
      {error && <div role="alert">{error}</div>}
      <Header
        searchTerm={searchTerm}
        setSearchTerm={setSearchTerm}
        settings={settings}
        settingsLoading={settingsLoading}
      />

      {!isEmpty && !pending && (
        <BatchActionBar
          selectedNodes={selectedNodeDetails}
          allNodes={Array.isArray(nodeDetail) ? nodeDetail : []}
          onClearSelection={handleClearSelection}
          onRemoveFromSelection={handleRemoveFromSelection}
        />
      )}

      {/*
        surface 层：空状态 <-> 列表交叉淡化，外层高度弹簧（Swap = AutoHeight + popLayout），
        搜索过滤导致的行增删也由同一个 AutoHeight 跟随，表格下方不会跳。
        加载中：用占位行渲染真实表格并骨架化（形状就是表格本身），到达后同一位置淡成内容。
      */}
      <Swap swapKey={isEmpty ? "empty" : "table"}>
        {isEmpty ? (
          <EmptyNodesGuide />
        ) : (
          <Skeletonize loading={pending} className="km-setting-card-skeleton">
            <NodeTable
              // 占位行与真实行 uuid 不同，避免沿用占位行的拖拽状态。
              key={pending ? "placeholder" : "data"}
              nodes={pending ? PLACEHOLDER_NODES : filteredNodes}
              selectedNodes={pending ? [] : selectedNodes}
              setSelectedNodes={setSelectedNodes}
              settings={settings}
            />
          </Skeletonize>
        )}
      </Swap>
    </div>
  );
};

export default NodeDetailsPage;
