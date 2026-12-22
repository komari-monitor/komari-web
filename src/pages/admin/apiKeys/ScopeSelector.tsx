import React from "react";
import { useTranslation } from "react-i18next";
import { Badge, Callout, Checkbox, Flex, Text } from "@radix-ui/themes";
import { AlertTriangle } from "lucide-react";
import { AnimatePresence } from "motion/react";
import GapCollapse from "@/components/GapCollapse";
import { SPACE } from "@/lib/spacing";
import {
  DANGEROUS_SCOPES,
  scopeI18nKey,
  type ScopeCatalogItem,
} from "./types";

type ScopeSelectorProps = {
  catalog: ScopeCatalogItem[];
  value: string[];
  onChange: (nextScopes: string[]) => void;
  disabled?: boolean;
  dangerColor?: "amber" | "red";
  requestedScopes?: string[];
};

export default function ScopeSelector({
  catalog,
  value,
  onChange,
  disabled = false,
  dangerColor = "amber",
  requestedScopes,
}: ScopeSelectorProps) {
  const { t } = useTranslation();

  const groupedScopes = React.useMemo(() => {
    const groups = new Map<string, ScopeCatalogItem[]>();
    for (const item of catalog) {
      if (item.id === "*") continue;
      const list = groups.get(item.group) ?? [];
      list.push(item);
      groups.set(item.group, list);
    }
    return Array.from(groups.entries());
  }, [catalog]);

  const requestedSet = React.useMemo(
    () => new Set(requestedScopes ?? []),
    [requestedScopes],
  );

  const isFullAdmin = value.includes("*");
  const hasDangerousScope = value.some((s) => DANGEROUS_SCOPES.has(s));

  const toggleFullAdmin = (checked: boolean) => {
    onChange(checked ? ["*"] : ["nodes:read"]);
  };

  const toggleScope = (scopeId: string, checked: boolean) => {
    const base = value.filter((s) => s !== "*");
    if (checked) {
      onChange(base.includes(scopeId) ? base : [...base, scopeId]);
    } else {
      onChange(base.filter((s) => s !== scopeId));
    }
  };

  return (
    <Flex direction="column" gap="2">
      <label
        className={`flex items-start gap-2.5 rounded-[var(--radius-3)] border px-3 py-2 transition-colors select-none ${
          disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"
        } ${
          isFullAdmin
            ? "border-[var(--red-a8)] bg-[var(--red-a2)]"
            : "border-[var(--gray-a5)] bg-[var(--color-surface)] hover:bg-[var(--gray-a2)]"
        }`}
      >
        <Checkbox
          checked={isFullAdmin}
          onCheckedChange={(checked) => toggleFullAdmin(Boolean(checked))}
          disabled={disabled}
          className="mt-0.5"
        />
        <Flex direction="column" gap="0" className="min-w-0">
          <Flex align="center" gap="2" wrap="wrap">
            <Text size="2" weight="bold">
              {t("apiKeys.scopes.full_admin")}
            </Text>
            <Badge color="red" size="1" variant="soft">
              *
            </Badge>
          </Flex>
          <Text size="1" color="gray">
            {t("apiKeys.scopes_desc.full_admin")}
          </Text>
        </Flex>
      </label>

      <AnimatePresence initial={false}>
        {!isFullAdmin && groupedScopes.length > 0 ? (
          <GapCollapse key="scope-selector-groups" gap={SPACE.group}>
            <div className="divide-y divide-[var(--gray-a4)] overflow-hidden rounded-[var(--radius-3)] border border-[var(--gray-a5)] bg-[var(--color-surface)]">
              {groupedScopes.map(([group, items]) => (
                <div
                  key={group}
                  className="flex flex-col gap-1.5 px-3 py-2 sm:flex-row sm:items-center sm:gap-3"
                >
                  <Text
                    size="1"
                    weight="medium"
                    color="gray"
                    className="shrink-0 sm:w-20"
                  >
                    {t(`apiKeys.scope_groups.${group}`)}
                  </Text>
                  <div className="flex flex-wrap gap-1.5">
                    {items.map((item) => {
                      const key = scopeI18nKey(item.id);
                      const checked = value.includes(item.id);
                      const isDangerous =
                        item.dangerous || DANGEROUS_SCOPES.has(item.id);
                      const isRequested = requestedSet.has(item.id);
                      const activeClass = isDangerous
                        ? dangerColor === "red"
                          ? "border-[var(--red-a8)] bg-[var(--red-a3)] text-[var(--red-12)]"
                          : "border-[var(--amber-a8)] bg-[var(--amber-a3)] text-[var(--amber-12)]"
                        : "border-[var(--accent-a8)] bg-[var(--accent-a3)] text-[var(--accent-12)]";
                      const idleClass =
                        "border-[var(--gray-a5)] bg-[var(--gray-a2)]/40 text-[var(--gray-11)] hover:bg-[var(--gray-a3)]";
                      return (
                        <label
                          key={item.id}
                          title={`${item.id} — ${t(`apiKeys.scopes_desc.${key}`)}`}
                          className={`inline-flex items-center gap-1.5 rounded-[var(--radius-2)] border px-2 py-1 text-xs leading-none transition-colors select-none ${
                            disabled
                              ? "cursor-not-allowed opacity-60"
                              : "cursor-pointer"
                          } ${checked ? activeClass : idleClass}`}
                        >
                          <Checkbox
                            size="1"
                            checked={checked}
                            onCheckedChange={(val) =>
                              toggleScope(item.id, Boolean(val))
                            }
                            disabled={disabled}
                          />
                          <span className="font-medium">
                            {t(`apiKeys.scopes.${key}`)}
                          </span>
                          {isDangerous ? (
                            <Badge color={dangerColor} size="1" variant="soft">
                              {t("apiKeys.high_risk")}
                            </Badge>
                          ) : null}
                          {isRequested ? (
                            <Badge color="blue" size="1" variant="outline">
                              {t("apiKeys.oauth.requested_badge")}
                            </Badge>
                          ) : null}
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </GapCollapse>
        ) : null}
      </AnimatePresence>

      <AnimatePresence initial={false}>
        {hasDangerousScope ? (
          <GapCollapse key="dangerous-scope-callout" gap={SPACE.group}>
            <Callout.Root color={dangerColor} size="1">
              <Callout.Icon>
                <AlertTriangle size={16} />
              </Callout.Icon>
              <Callout.Text>
                {t("apiKeys.form.high_privilege_warning")}
              </Callout.Text>
            </Callout.Root>
          </GapCollapse>
        ) : null}
      </AnimatePresence>
    </Flex>
  );
}
