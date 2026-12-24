import { useRef } from "react";
import { DropdownMenu } from "@radix-ui/themes";
import { Check, ChevronDown, Folder, Plus, Server, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { getOSImage } from "@/utils/osImageHelper";
import type { TerminalClient } from "../terminalTypes";
import type { ExplorerTabState } from "./explorerTypes";
import { getTabDisplayLabel } from "./explorerUtils";

interface ExplorerTabBarProps {
  tabs: ExplorerTabState[];
  activeTabId: string;
  serverUuid?: string | null;
  serverName?: string;
  serverOs?: string;
  clients?: TerminalClient[];
  onSelectServer?: (client: TerminalClient) => void;
  onSelectTab: (tabId: string) => void;
  onNewTab: () => void;
  onCloseTab: (tabId: string) => void;
  onReorderTabs: (sourceId: string, targetId: string) => void;
}

export function ExplorerTabBar({
  tabs,
  activeTabId,
  serverUuid,
  serverName,
  serverOs,
  clients = [],
  onSelectServer,
  onSelectTab,
  onNewTab,
  onCloseTab,
  onReorderTabs,
}: ExplorerTabBarProps) {
  const { t } = useTranslation();
  const dragTabIdRef = useRef<string | null>(null);
  const canSwitchServer = Boolean(onSelectServer && clients.length > 1);

  return (
    <div
      data-explorer-tabbar="true"
      className="flex h-9 shrink-0 items-end gap-1 border-b border-white/[0.08] bg-black/28 px-2 pt-1.5 select-none"
    >
      {/* Server badge / switcher dropdown */}
      {canSwitchServer ? (
        <DropdownMenu.Root>
          <DropdownMenu.Trigger>
            <button
              type="button"
              data-explorer-server-switcher="true"
              className="mb-1 mr-1 flex max-w-[168px] shrink-0 cursor-pointer items-center gap-1.5 rounded-[5px] border border-white/[0.08] bg-white/[0.05] px-2 py-1 text-[11px] text-neutral-200 transition-colors hover:bg-white/[0.11] hover:text-white"
              title={serverName}
            >
              {serverOs ? (
                <img
                  src={getOSImage(serverOs)}
                  alt=""
                  draggable={false}
                  className="h-3.5 w-3.5 shrink-0 object-contain"
                />
              ) : (
                <Server size={12} className="shrink-0 text-neutral-400" />
              )}
              <span className="truncate font-medium">{serverName}</span>
              <ChevronDown size={11} className="shrink-0 text-neutral-400" />
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Content size="1" color="gray" highContrast>
            {clients.map((client) => {
              const active = client.uuid === serverUuid;
              return (
                <DropdownMenu.Item
                  key={client.uuid}
                  data-explorer-switch-to={client.uuid}
                  onSelect={() => onSelectServer?.(client)}
                >
                  <span className="inline-flex w-3.5 items-center justify-center">
                    {active ? <Check size={12} /> : null}
                  </span>
                  <img
                    src={getOSImage(client.os)}
                    alt=""
                    draggable={false}
                    className="h-3.5 w-3.5 shrink-0 object-contain"
                  />
                  <span className="max-w-[180px] truncate">{client.name || client.uuid}</span>
                </DropdownMenu.Item>
              );
            })}
          </DropdownMenu.Content>
        </DropdownMenu.Root>
      ) : (
        <div
          className="mb-1 mr-1 flex max-w-[140px] shrink-0 items-center gap-1.5 rounded-[5px] bg-white/[0.05] px-2 py-1 text-[11px] text-neutral-300"
          title={serverName}
        >
          {serverOs ? (
            <img
              src={getOSImage(serverOs)}
              alt=""
              draggable={false}
              className="h-3.5 w-3.5 shrink-0 object-contain"
            />
          ) : (
            <Server size={12} className="shrink-0 text-neutral-400" />
          )}
          <span className="truncate font-medium">{serverName}</span>
        </div>
      )}

      {/* Tabs */}
      <div className="flex min-w-0 flex-1 items-end gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {tabs.map((tab) => {
          const active = tab.id === activeTabId;
          const label = getTabDisplayLabel(tab.path);
          return (
            <div
              key={tab.id}
              data-explorer-tab={tab.id}
              data-active={active ? "true" : "false"}
              draggable={tabs.length > 1}
              onDragStart={(event) => {
                dragTabIdRef.current = tab.id;
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/x-komari-explorer-tab", tab.id);
              }}
              onDragOver={(event) => {
                if (!dragTabIdRef.current || dragTabIdRef.current === tab.id) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
              }}
              onDrop={(event) => {
                const sourceId =
                  dragTabIdRef.current ||
                  event.dataTransfer.getData("text/x-komari-explorer-tab");
                dragTabIdRef.current = null;
                if (!sourceId || sourceId === tab.id) return;
                event.preventDefault();
                onReorderTabs(sourceId, tab.id);
              }}
              onDragEnd={() => {
                dragTabIdRef.current = null;
              }}
              onMouseDown={(event) => {
                if (event.button === 1 && tabs.length > 1) {
                  event.preventDefault();
                  onCloseTab(tab.id);
                }
              }}
              onClick={() => onSelectTab(tab.id)}
              title={tab.path}
              className={`group relative flex h-[30px] min-w-[96px] max-w-[210px] flex-1 cursor-pointer items-center gap-1.5 rounded-t-[7px] border border-b-0 px-2.5 text-xs transition-colors ${
                active
                  ? "z-10 border-white/[0.12] bg-[#1e2026]/95 text-white"
                  : "border-transparent bg-transparent text-neutral-400 hover:bg-white/[0.06] hover:text-neutral-200"
              }`}
            >
              <Folder
                size={13}
                className={`shrink-0 ${active ? "text-[#e5b567]" : "text-[#c49d5a]/80"}`}
              />
              <span className="min-w-0 flex-1 truncate">{label}</span>
              {tabs.length > 1 && (
                <button
                  type="button"
                  aria-label={t("file_manager.explorer.close_tab", "Close tab")}
                  onClick={(event) => {
                    event.stopPropagation();
                    onCloseTab(tab.id);
                  }}
                  className={`inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-[4px] border-0 bg-transparent text-neutral-400 transition-opacity hover:bg-white/[0.12] hover:text-white ${
                    active ? "opacity-80" : "opacity-0 group-hover:opacity-80"
                  }`}
                >
                  <X size={11} />
                </button>
              )}
            </div>
          );
        })}

        <button
          type="button"
          data-explorer-new-tab="true"
          onClick={onNewTab}
          title={t("file_manager.explorer.new_tab", "New tab (Ctrl+T)")}
          aria-label={t("file_manager.explorer.new_tab", "New tab (Ctrl+T)")}
          className="mb-0.5 ml-0.5 inline-flex h-[26px] w-[26px] shrink-0 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent text-neutral-400 transition-colors hover:bg-white/[0.10] hover:text-white"
        >
          <Plus size={14} />
        </button>
      </div>
    </div>
  );
}

export default ExplorerTabBar;
