import { useMemo, useState, type ReactNode } from "react";
import { Search, Server } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { getOSImage } from "@/utils/osImageHelper";
import type { TerminalClient } from "../terminalTypes";

interface DesktopServerPickerProps {
  clients: TerminalClient[];
  icon: LucideIcon;
  accentClass?: string;
  badgeClass?: string;
  title: string;
  description: string;
  onSelect: (client: TerminalClient) => void;
  pickerTestId?: string;
  searchTestId?: string;
  itemTestIdAttr?: "explorer" | "generic";
  footer?: ReactNode;
}

const DesktopServerPicker = ({
  clients,
  icon: Icon,
  accentClass = "text-[#55a7e0]",
  badgeClass = "border-[#55a7e0]/35 bg-[#55a7e0]/12",
  title,
  description,
  onSelect,
  pickerTestId = "desktop-server-picker",
  searchTestId = "desktop-server-picker-search",
  itemTestIdAttr = "generic",
  footer,
}: DesktopServerPickerProps) => {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter(
      (c) =>
        (c.name || "").toLowerCase().includes(q) ||
        (c.os || "").toLowerCase().includes(q) ||
        c.uuid.toLowerCase().includes(q),
    );
  }, [clients, query]);

  return (
    <div
      data-server-picker={pickerTestId}
      {...(itemTestIdAttr === "explorer" ? { "data-explorer-server-picker": "true" } : {})}
      className="flex h-full w-full flex-col items-center justify-center bg-[#18191e]/95 px-6 py-8 text-neutral-200"
    >
      <div className="w-full max-w-[540px] space-y-5">
        <div className="flex flex-col items-center gap-2 text-center">
          <div
            className={`flex h-12 w-12 items-center justify-center rounded-[12px] border ${badgeClass}`}
          >
            <Icon size={24} className={accentClass} />
          </div>
          <h2 className="text-sm font-semibold text-white">{title}</h2>
          <p className="text-xs text-neutral-400">{description}</p>
        </div>

        {clients.length > 0 ? (
          <>
            <div className="relative">
              <Search
                size={14}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500"
              />
              <input
                autoFocus
                data-server-picker-search={searchTestId}
                {...(itemTestIdAttr === "explorer" ? { "data-explorer-server-search": "true" } : {})}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("terminal.desktop.search_servers", "Search servers...")}
                className="h-9 w-full rounded-[7px] border border-white/[0.12] bg-black/35 pl-9 pr-3 text-xs text-white placeholder-neutral-500 outline-none focus:border-[#55a7e0]"
              />
            </div>

            <div className="grid max-h-[320px] grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
              {filtered.map((client) => (
                <button
                  key={client.uuid}
                  type="button"
                  data-pick-server={client.uuid}
                  {...(itemTestIdAttr === "explorer"
                    ? { "data-explorer-pick-server": client.uuid }
                    : {})}
                  onClick={() => onSelect(client)}
                  className="flex cursor-pointer items-center gap-3 rounded-[8px] border border-white/[0.08] bg-white/[0.04] px-3 py-2.5 text-left transition-colors hover:border-[#55a7e0]/50 hover:bg-[#55a7e0]/12"
                >
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[7px] bg-white/[0.06]">
                    <img
                      src={getOSImage(client.os)}
                      alt=""
                      draggable={false}
                      className="h-5 w-5 object-contain"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium text-white">
                      {client.name || client.uuid}
                    </div>
                    <div className="truncate text-[10.5px] text-neutral-400">
                      {client.os || client.uuid}
                    </div>
                  </div>
                </button>
              ))}
              {filtered.length === 0 && (
                <div className="col-span-full flex items-center justify-center gap-2 py-8 text-xs text-neutral-400">
                  <Server size={16} />
                  <span>{t("file_manager.no_results", "No results")}</span>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="py-4 text-center text-xs text-neutral-400">
            {t("terminal.tabs.no_servers", "No servers available")}
          </div>
        )}

        {footer}
      </div>
    </div>
  );
};

export default DesktopServerPicker;
