import React, { useMemo, useRef, useState } from "react";
import { useNodeDetails, type NodeDetail } from "@/contexts/NodeDetailsContext";
import {
  Button,
  Checkbox,
  Dialog,
  Flex,
  SegmentedControl,
  Select,
  Switch,
  Text,
  TextArea,
  TextField,
} from "@radix-ui/themes";
import { ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Collapse } from "@/components/motion";
import Tips from "@/components/ui/tips";
import { editClient } from "./api";
import { buildBillingExpiredAtPayload } from "./billingExpiry";
import {
  applyTagEdit,
  runWithConcurrency,
  type TagEditMode,
} from "./batchUtils";

interface BatchEditDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  nodes: NodeDetail[];
  allNodes: NodeDetail[];
}

export default function BatchEditDialog({
  open,
  onOpenChange,
  nodes,
  allNodes,
}: BatchEditDialogProps) {
  const { t } = useTranslation();
  const { refresh } = useNodeDetails();
  const [saving, setSaving] = useState(false);

  // 基础字段启用状态
  const [enableGroup, setEnableGroup] = useState(false);
  const [group, setGroup] = useState("");

  const [enableTags, setEnableTags] = useState(false);
  const [tagMode, setTagMode] = useState<TagEditMode>("append");
  const [tags, setTags] = useState("");

  const [enableRemark, setEnableRemark] = useState(false);
  const [remark, setRemark] = useState("");

  const [enablePublicRemark, setEnablePublicRemark] = useState(false);
  const [publicRemark, setPublicRemark] = useState("");

  const [enableHidden, setEnableHidden] = useState(false);
  const [hidden, setHidden] = useState(false);

  // 账单字段启用状态
  const [enablePrice, setEnablePrice] = useState(false);
  const [price, setPrice] = useState("");

  const [enableCurrency, setEnableCurrency] = useState(false);
  const [currency, setCurrency] = useState("$");

  const [enableBillingCycle, setEnableBillingCycle] = useState(false);
  const [billingCycle, setBillingCycle] = useState("30");

  const [enableExpiredAt, setEnableExpiredAt] = useState(false);
  const [expiredAt, setExpiredAt] = useState("");
  const expiredAtInputRef = useRef<HTMLInputElement>(null);

  const [enableAutoRenewal, setEnableAutoRenewal] = useState(false);
  const [autoRenewal, setAutoRenewal] = useState(false);
  const [billingOpen, setBillingOpen] = useState(false);

  const existingGroups = useMemo(() => {
    const set = new Set<string>();
    for (const node of allNodes) {
      const value = node.group?.trim();
      if (value) set.add(value);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allNodes]);

  const billingCycleOptions = useMemo(
    () => [
      { label: t("common.monthly"), value: "30" },
      { label: t("common.quarterly"), value: "92" },
      { label: t("common.semi_annual"), value: "184" },
      { label: t("common.annual"), value: "365" },
      { label: t("common.biennial"), value: "730" },
      { label: t("common.triennial"), value: "1095" },
      { label: t("common.quinquennial"), value: "1825" },
      { label: t("common.once"), value: "-1" },
    ],
    [t],
  );

  const hasAnyEnabled =
    enableGroup ||
    enableTags ||
    enableRemark ||
    enablePublicRemark ||
    enableHidden ||
    enablePrice ||
    enableCurrency ||
    enableBillingCycle ||
    enableExpiredAt ||
    enableAutoRenewal;

  const resetForm = () => {
    setEnableGroup(false);
    setGroup("");
    setEnableTags(false);
    setTagMode("append");
    setTags("");
    setEnableRemark(false);
    setRemark("");
    setEnablePublicRemark(false);
    setPublicRemark("");
    setEnableHidden(false);
    setHidden(false);
    setEnablePrice(false);
    setPrice("");
    setEnableCurrency(false);
    setCurrency("$");
    setEnableBillingCycle(false);
    setBillingCycle("30");
    setEnableExpiredAt(false);
    setExpiredAt("");
    setEnableAutoRenewal(false);
    setAutoRenewal(false);
    setBillingOpen(false);
  };

  const handleOpenChange = (next: boolean) => {
    if (saving) return;
    if (next) resetForm();
    onOpenChange(next);
  };

  const handleSave = async () => {
    if (!hasAnyEnabled || nodes.length === 0) return;

    // 校验数字字段
    let parsedPrice: number | undefined;
    if (enablePrice) {
      const value = price.trim() === "" ? 0 : parseFloat(price);
      if (Number.isNaN(value) || (value < 0 && value !== -1)) {
        toast.error(t("admin.nodeTable.invalidPrice", "价格无效"));
        return;
      }
      parsedPrice = value;
    }

    let parsedBillingCycle: number | undefined;
    if (enableBillingCycle) {
      const value = parseInt(billingCycle.trim() || "30", 10);
      if (Number.isNaN(value)) {
        toast.error(
          t("admin.nodeBatch.invalidBillingCycle", "计费周期无效"),
        );
        return;
      }
      parsedBillingCycle = value;
    }

    setSaving(true);
    try {
      const results = await runWithConcurrency(nodes, 6, (node) => {
        const payload: Record<string, unknown> = {};
        if (enableGroup) payload.group = group.trim();
        if (enableTags) payload.tags = applyTagEdit(node.tags, tags, tagMode);
        if (enableRemark) payload.remark = remark;
        if (enablePublicRemark) payload.public_remark = publicRemark;
        if (enableHidden) payload.hidden = hidden;
        if (enablePrice) payload.price = parsedPrice;
        if (enableCurrency) payload.currency = currency.trim() || "$";
        if (enableBillingCycle) payload.billing_cycle = parsedBillingCycle;
        if (enableExpiredAt) {
          payload.expired_at = buildBillingExpiredAtPayload(
            expiredAt,
            node.expired_at,
          );
        }
        if (enableAutoRenewal) payload.auto_renewal = autoRenewal;
        return editClient(node.uuid, payload);
      });

      const successCount = results.filter((r) => r.ok).length;
      const failedCount = results.length - successCount;

      if (successCount > 0) refresh();

      if (failedCount === 0) {
        toast.success(
          t("admin.nodeBatch.editSuccess", {
            count: successCount,
            defaultValue: "已更新 {{count}} 个节点",
          }),
        );
        onOpenChange(false);
      } else if (successCount > 0) {
        toast.warning(
          t("admin.nodeBatch.editPartial", {
            success: successCount,
            failed: failedCount,
            defaultValue: "成功更新 {{success}} 个，失败 {{failed}} 个",
          }),
        );
        onOpenChange(false);
      } else {
        toast.error(
          t("admin.nodeBatch.editFailed", "批量修改失败"),
        );
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <Dialog.Content maxWidth="540px">
        <Dialog.Title>
          {t("admin.nodeBatch.editTitle", "批量编辑节点")}
        </Dialog.Title>
        <Dialog.Description size="2" color="gray">
          {t("admin.nodeBatch.editDescription", {
            count: nodes.length,
            defaultValue: "仅更新已勾选的字段，将应用到选中的 {{count}} 个节点。",
          })}
        </Dialog.Description>

        <div className="mt-4 max-h-[65vh] overflow-y-auto overflow-x-hidden pr-1 space-y-4">
          {/* 分组 */}
          <FieldRow
            checked={enableGroup}
            onCheckedChange={setEnableGroup}
            label={t("common.group", "分组")}
          >
            <Flex direction="column" gap="2">
              {existingGroups.length > 0 && (
                <Select.Root
                  value={existingGroups.includes(group) ? group : undefined}
                  onValueChange={(val) => {
                    setGroup(val);
                    if (!enableGroup) setEnableGroup(true);
                  }}
                  disabled={!enableGroup}
                >
                  <Select.Trigger
                    className="w-full"
                    placeholder={t("common.group", "分组")}
                  />
                  <Select.Content position="popper">
                    {existingGroups.map((item) => (
                      <Select.Item key={item} value={item}>
                        {item}
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select.Root>
              )}
              <TextField.Root
                value={group}
                onChange={(e) => {
                  setGroup(e.target.value);
                  if (!enableGroup) setEnableGroup(true);
                }}
                placeholder={t(
                  "admin.nodeBatch.groupPlaceholder",
                  "输入分组名，留空可清空分组",
                )}
                disabled={!enableGroup}
              />
            </Flex>
          </FieldRow>

          {/* 标签 */}
          <FieldRow
            checked={enableTags}
            onCheckedChange={setEnableTags}
            label={
              <span className="inline-flex items-center gap-1">
                {t("common.tags", "标签")}
                <Text size="1" color="gray">
                  {t("common.tagsDescription")}
                </Text>
                <Tips>
                  <span
                    dangerouslySetInnerHTML={{ __html: t("common.tagsTips") }}
                  />
                </Tips>
              </span>
            }
          >
            <Flex direction="column" gap="2">
              <SegmentedControl.Root
                value={tagMode}
                onValueChange={(value) => {
                  if (!enableTags) return;
                  setTagMode(value as TagEditMode);
                }}
                size="1"
                className={!enableTags ? "pointer-events-none" : undefined}
                aria-disabled={!enableTags || undefined}
              >
                <SegmentedControl.Item value="append">
                  {t("admin.nodeBatch.tagModeAppend", "追加")}
                </SegmentedControl.Item>
                <SegmentedControl.Item value="replace">
                  {t("admin.nodeBatch.tagModeReplace", "替换")}
                </SegmentedControl.Item>
                <SegmentedControl.Item value="remove">
                  {t("admin.nodeBatch.tagModeRemove", "移除")}
                </SegmentedControl.Item>
              </SegmentedControl.Root>
              <TextField.Root
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                disabled={!enableTags}
                placeholder={
                  tagMode === "replace"
                    ? t(
                        "admin.nodeBatch.tagsReplacePlaceholder",
                        "例如：1Gbps<green>;CN2（留空清空标签）",
                      )
                    : tagMode === "remove"
                      ? t(
                          "admin.nodeBatch.tagsRemovePlaceholder",
                          "输入要移除的标签，多个用 ';' 分隔",
                        )
                      : t(
                          "admin.nodeBatch.tagsAppendPlaceholder",
                          "输入要追加的标签，多个用 ';' 分隔",
                        )
                }
              />
            </Flex>
          </FieldRow>

          {/* 私有备注 */}
          <FieldRow
            checked={enableRemark}
            onCheckedChange={setEnableRemark}
            label={t("admin.nodeEdit.remark", "私有备注")}
          >
            <TextArea
              value={remark}
              onChange={(e) => setRemark(e.target.value)}
              disabled={!enableRemark}
              resize="vertical"
              placeholder={t(
                "admin.nodeBatch.remarkPlaceholder",
                "留空可清空所有选中节点的私有备注",
              )}
            />
          </FieldRow>

          {/* 公开备注 */}
          <FieldRow
            checked={enablePublicRemark}
            onCheckedChange={setEnablePublicRemark}
            label={t("admin.nodeEdit.publicRemark", "公开备注")}
          >
            <TextArea
              value={publicRemark}
              onChange={(e) => setPublicRemark(e.target.value)}
              disabled={!enablePublicRemark}
              resize="vertical"
              placeholder={t(
                "admin.nodeBatch.publicRemarkPlaceholder",
                "留空可清空所有选中节点的公开备注",
              )}
            />
          </FieldRow>

          {/* 隐藏节点 */}
          <Flex
            align="center"
            justify="between"
            className="w-full rounded-md border px-3 py-2.5"
            style={{ borderColor: "var(--gray-a5)" }}
          >
            <Flex align="center" gap="2">
              <Checkbox
                checked={enableHidden}
                onCheckedChange={(checked) => setEnableHidden(Boolean(checked))}
              />
              <Flex direction="column">
                <label
                  className="text-sm font-medium cursor-pointer"
                  onClick={() => setEnableHidden((prev) => !prev)}
                >
                  {t("admin.nodeEdit.hidden", "隐藏节点")}
                </label>
                <Text size="1" color="gray">
                  {t("admin.nodeEdit.hidden_description")}
                </Text>
              </Flex>
            </Flex>
            <Switch
              checked={hidden}
              disabled={!enableHidden}
              onCheckedChange={setHidden}
            />
          </Flex>

          {/* 账单信息（可选展开，垂直布局避免 SettingCard 的 column+wrap 横向折列） */}
          <div
            className="w-full rounded-md border overflow-hidden"
            style={{ borderColor: "var(--gray-a5)" }}
          >
            <button
              type="button"
              aria-expanded={billingOpen}
              onClick={() => setBillingOpen((prev) => !prev)}
              className="flex w-full cursor-pointer items-center justify-between gap-2 border-0 bg-transparent px-3 py-2.5 text-left text-sm font-medium transition-colors hover:bg-[var(--gray-a2)]"
            >
              <span>{t("admin.nodeBatch.billingSection", "账单信息（可选）")}</span>
              <ChevronDown
                size={16}
                className={`shrink-0 text-muted-foreground transition-transform duration-150 ${
                  billingOpen ? "rotate-180" : ""
                }`}
              />
            </button>
            <Collapse open={billingOpen} aria-hidden={!billingOpen || undefined}>
              <div
                className="w-full border-t px-3 py-3 space-y-4"
                style={{ borderColor: "var(--gray-a4)" }}
              >
                <FieldRow
                  checked={enablePrice}
                  onCheckedChange={setEnablePrice}
                  label={
                    <span className="inline-flex items-center gap-1 flex-wrap">
                      {t("admin.nodeTable.price", "价格")}
                      <Text size="1" color="gray">
                        {t("admin.nodeTable.priceTips")}
                      </Text>
                    </span>
                  }
                >
                  <TextField.Root
                    type="number"
                    step="any"
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    disabled={!enablePrice}
                    placeholder="0"
                  />
                </FieldRow>

                <FieldRow
                  checked={enableCurrency}
                  onCheckedChange={setEnableCurrency}
                  label={
                    <span className="inline-flex items-center gap-1 flex-wrap">
                      {t("admin.nodeTable.currency", "货币")}
                      <Text size="1" color="gray">
                        {t("admin.nodeTable.currencyTips")}
                      </Text>
                    </span>
                  }
                >
                  <TextField.Root
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    disabled={!enableCurrency}
                  />
                </FieldRow>

                <FieldRow
                  checked={enableBillingCycle}
                  onCheckedChange={setEnableBillingCycle}
                  label={t("admin.nodeTable.billingCycle", "计费周期")}
                >
                  <Flex direction="column" gap="2">
                    <Select.Root
                      value={
                        billingCycleOptions.some((opt) => opt.value === billingCycle)
                          ? billingCycle
                          : undefined
                      }
                      onValueChange={setBillingCycle}
                      disabled={!enableBillingCycle}
                    >
                      <Select.Trigger
                        className="w-full"
                        placeholder={t("admin.nodeTable.billingCycle", "计费周期")}
                      />
                      <Select.Content position="popper">
                        {billingCycleOptions.map((opt) => (
                          <Select.Item key={opt.value} value={opt.value}>
                            {opt.label}
                          </Select.Item>
                        ))}
                      </Select.Content>
                    </Select.Root>
                    <TextField.Root
                      type="number"
                      value={billingCycle}
                      onChange={(e) => setBillingCycle(e.target.value)}
                      disabled={!enableBillingCycle}
                      placeholder="30"
                    />
                  </Flex>
                </FieldRow>

                <FieldRow
                  checked={enableExpiredAt}
                  onCheckedChange={setEnableExpiredAt}
                  label={t("admin.nodeTable.expiredAt", "到期时间")}
                >
                  <TextField.Root
                    ref={expiredAtInputRef}
                    type="date"
                    value={expiredAt}
                    onChange={(e) => setExpiredAt(e.target.value)}
                    disabled={!enableExpiredAt}
                  >
                    <TextField.Slot side="right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="1"
                        disabled={!enableExpiredAt}
                        onClick={() => {
                          const futureDate = new Date();
                          futureDate.setFullYear(futureDate.getFullYear() + 200);
                          setExpiredAt(futureDate.toISOString().slice(0, 10));
                        }}
                      >
                        {t("admin.nodeTable.setToLongTerm", "设置为长期")}
                      </Button>
                    </TextField.Slot>
                  </TextField.Root>
                </FieldRow>

                <Flex
                  align="center"
                  justify="between"
                  className="w-full rounded-md border px-3 py-2.5"
                  style={{ borderColor: "var(--gray-a5)" }}
                >
                  <Flex align="center" gap="2">
                    <Checkbox
                      checked={enableAutoRenewal}
                      onCheckedChange={(checked) =>
                        setEnableAutoRenewal(Boolean(checked))
                      }
                    />
                    <label
                      className="text-sm font-medium cursor-pointer"
                      onClick={() => setEnableAutoRenewal((prev) => !prev)}
                    >
                      {t("admin.nodeTable.autoRenewal", "自动续费")}
                    </label>
                  </Flex>
                  <Switch
                    checked={autoRenewal}
                    disabled={!enableAutoRenewal}
                    onCheckedChange={setAutoRenewal}
                  />
                </Flex>
              </div>
            </Collapse>
          </div>
        </div>

        <Flex justify="end" gap="2" mt="5">
          <Dialog.Close>
            <Button variant="soft" color="gray" disabled={saving}>
              {t("common.cancel", "取消")}
            </Button>
          </Dialog.Close>
          <Button
            disabled={saving || !hasAnyEnabled || nodes.length === 0}
            onClick={handleSave}
          >
            {saving
              ? t("admin.nodeEdit.waiting", "等待...")
              : t("admin.nodeBatch.applyChanges", {
                  count: nodes.length,
                  defaultValue: "应用更改 ({{count}})",
                })}
          </Button>
        </Flex>
      </Dialog.Content>
    </Dialog.Root>
  );
}

function FieldRow({
  checked,
  onCheckedChange,
  label,
  children,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-km-group">
      <Flex align="center" gap="2">
        <Checkbox
          checked={checked}
          onCheckedChange={(next) => onCheckedChange(Boolean(next))}
        />
        <label
          className="text-sm font-medium cursor-pointer select-none"
          onClick={() => onCheckedChange(!checked)}
        >
          {label}
        </label>
      </Flex>
      <div className={checked ? "" : "opacity-60"}>{children}</div>
    </div>
  );
}
