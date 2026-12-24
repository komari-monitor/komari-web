import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Code2, FolderOpen, Gauge, Loader2, Search, Server, SquareTerminal, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { MOTION_DURATION, MOTION_EASE, MOTION_SPRING } from "@/lib/motion";
import { getOSImage } from "@/utils/osImageHelper";
import type { TerminalClient } from "../terminalTypes";
import { TASKBAR_HEIGHT, type DesktopAppId } from "./desktopGeometry";
import { DESKTOP_APPS } from "./DesktopIcons";
import { useSharedResourceStatuses } from "./resourceStatusStore";
import komariBadge from "./komari-badge.png";

interface DesktopStartMenuProps {
  open: boolean;
  clients: TerminalClient[];
  clientsLoading: boolean;
  defaultApp: Exclude<DesktopAppId, "settings">;
  reducedMotion: boolean;
  onClose: () => void;
  onLaunchApp: (appId: DesktopAppId, client?: TerminalClient) => void;
  onPreloadApp?: (appId: DesktopAppId) => void;
}

const DesktopStartMenu = ({
  open,
  clients,
  clientsLoading,
  defaultApp,
  reducedMotion,
  onClose,
  onLaunchApp,
  onPreloadApp,
}: DesktopStartMenuProps) => {
  const { t } = useTranslation();
  const [selectedApp, setSelectedApp] = useState<Exclude<DesktopAppId, "settings">>(defaultApp);
  const [query, setQuery] = useState("");
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const resourceSnapshot = useSharedResourceStatuses(open);

  useEffect(() => {
    setSelectedApp(defaultApp);
  }, [defaultApp]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    const timer = window.setTimeout(() => {
      searchRef.current?.focus();
    }, 60);
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (menuRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest("[data-taskbar-start]")) return;
      onClose();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [onClose, open]);

  const orderedClients = useMemo(
    () =>
      [...clients].sort(
        (left, right) => (left.weight ?? 0) - (right.weight ?? 0),
      ),
    [clients],
  );

  const filteredClients = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return orderedClients;
    return orderedClients.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.uuid.toLowerCase().includes(q) ||
        c.os.toLowerCase().includes(q),
    );
  }, [orderedClients, query]);

  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          ref={menuRef}
          data-start-menu="true"
          role="dialog"
          aria-modal="false"
          aria-label={t("terminal.desktop.start_menu", "Start Menu")}
          initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.97 }}
          transition={
            reducedMotion
              ? { duration: 0.08 }
              : {
                  y: MOTION_SPRING.soft,
                  scale: MOTION_SPRING.soft,
                  opacity: { duration: MOTION_DURATION.fast, ease: MOTION_EASE.standard },
                }
          }
          style={{
            bottom: TASKBAR_HEIGHT + 8,
            transformOrigin: "bottom left",
          }}
          className="fixed left-2.5 z-[9500] flex max-h-[min(520px,calc(100vh-64px))] w-[min(540px,calc(100vw-20px))] flex-col overflow-hidden rounded-[12px] border border-white/[0.12] bg-[#18191e]/94 text-neutral-100 shadow-[0_24px_64px_rgba(0,0,0,0.72)] backdrop-blur-2xl"
        >
          {/* Header */}
          <div className="flex shrink-0 items-center gap-2.5 border-b border-white/[0.08] px-3.5 py-2.5">
            <img
              src={komariBadge}
              alt="Komari"
              draggable={false}
              className="h-5 w-5 rounded-[4px] object-contain"
            />
            <span className="text-xs font-semibold tracking-wide text-white">
              Komari Desktop
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label={t("common.close", "Close")}
              className="ml-auto inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] border-0 bg-transparent text-neutral-400 hover:bg-white/[0.1] hover:text-white"
            >
              <X size={13} />
            </button>
          </div>

          {/* Body: Wide screen = left vertical app list + right search & servers; Narrow = top horizontal strip */}
          <div className="flex min-h-0 flex-1 flex-col min-[520px]:flex-row">
            {/* App List */}
            <aside
              data-start-apps-pane="true"
              className="shrink-0 border-b border-white/[0.08] bg-black/18 p-2 min-[520px]:w-[160px] min-[520px]:border-b-0 min-[520px]:border-r min-[520px]:p-2.5"
            >
              <div className="mb-1.5 hidden px-1.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-400 min-[520px]:block">
                {t("terminal.desktop.apps", "Apps")}
              </div>
              <div className="grid grid-cols-5 gap-1 min-[520px]:flex min-[520px]:flex-col min-[520px]:gap-1">
                {DESKTOP_APPS.map((app) => {
                  const Icon = app.icon;
                  const active = app.id !== "settings" && selectedApp === app.id;
                  const label = t(app.labelKey, app.fallbackLabel);
                  return (
                    <button
                      key={app.id}
                      type="button"
                      data-start-app={app.id}
                      onPointerEnter={() => onPreloadApp?.(app.id)}
                      onClick={() => {
                        if (app.id === "settings") {
                          onLaunchApp("settings");
                          onClose();
                        } else {
                          setSelectedApp(app.id);
                        }
                      }}
                      className={`relative flex cursor-pointer flex-col items-center gap-1 rounded-[8px] border px-1 py-2 text-center transition-colors min-[520px]:h-9 min-[520px]:flex-row min-[520px]:gap-2.5 min-[520px]:px-2.5 min-[520px]:py-0 min-[520px]:text-left ${
                        active
                          ? "border-[#55a7e0]/55 bg-[#55a7e0]/18 text-white"
                          : "border-transparent bg-white/[0.02] text-neutral-300 hover:border-white/[0.10] hover:bg-white/[0.08] hover:text-white min-[520px]:bg-transparent"
                      }`}
                      title={label}
                    >
                      {active && (
                        <span
                          aria-hidden="true"
                          className="hidden min-[520px]:block absolute bottom-2 left-0 top-2 w-[3px] rounded-full bg-[#55a7e0]"
                        />
                      )}
                      <Icon size={16} className={`shrink-0 ${app.accentClass}`} />
                      <span className="max-w-full truncate text-[10px] font-medium min-[520px]:text-xs">
                        {label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </aside>

            {/* Right Pane: Search + Server List */}
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              {/* Server Search */}
              <div className="shrink-0 px-3 pt-2.5 pb-1.5">
                <div className="relative">
                  <Search
                    size={13}
                    className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-400"
                  />
                  <input
                    ref={searchRef}
                    data-start-search="true"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={t("terminal.desktop.search_servers", "Search servers...")}
                    className="h-8 w-full rounded-[7px] border border-white/[0.10] bg-black/35 pl-8 pr-8 text-xs text-neutral-100 placeholder-neutral-500 outline-none transition-colors focus:border-[#55a7e0]"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery("")}
                      aria-label={t("terminal.desktop.clear_search", "Clear search")}
                      className="absolute right-1.5 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-neutral-400 hover:text-white"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>
              </div>

              {/* Server List */}
              <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2.5">
                {clientsLoading ? (
                  <div className="flex h-36 items-center justify-center gap-2 text-xs text-neutral-400">
                    <Loader2 size={14} className="animate-spin text-[#55a7e0]" />
                    <span>{t("loading", "Loading...")}</span>
                  </div>
                ) : filteredClients.length === 0 ? (
                  <div className="flex h-36 flex-col items-center justify-center gap-2 text-xs text-neutral-400">
                    <Server size={24} strokeWidth={1.3} className="text-neutral-500" />
                    <span>
                      {clients.length === 0
                        ? t("terminal.tabs.no_servers", "No servers")
                        : t("file_manager.no_results", "No results")}
                    </span>
                  </div>
                ) : (
                  <div className="space-y-0.5 pt-1">
                    {filteredClients.map((client) => {
                      const status = resourceSnapshot.samples[client.uuid];
                      const isOnline = status ? status.online : undefined;
                      return (
                        <div
                          key={client.uuid}
                          data-start-server={client.uuid}
                          className="group flex items-center gap-2 rounded-[7px] px-2 py-1.5 transition-colors hover:bg-white/[0.08]"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onLaunchApp(selectedApp, client);
                              onClose();
                            }}
                            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 border-0 bg-transparent p-0 text-left"
                          >
                            <div className="relative flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] bg-white/[0.05]">
                              <img
                                src={getOSImage(client.os)}
                                alt=""
                                draggable={false}
                                className="h-4 w-4 object-contain"
                              />
                              {isOnline !== undefined && (
                                <span
                                  className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-2 ring-[#18191e] ${
                                    isOnline ? "bg-emerald-400" : "bg-neutral-500"
                                  }`}
                                  title={isOnline ? t("nodeCard.online", "Online") : t("nodeCard.offline", "Offline")}
                                />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-xs font-medium text-neutral-100">
                                {client.name || client.uuid}
                              </div>
                              <div className="truncate text-[10px] text-neutral-400">
                                {client.os || client.uuid}
                                {isOnline !== undefined && (
                                  <span className={isOnline ? "ml-1.5 text-emerald-400" : "ml-1.5 text-neutral-500"}>
                                    {isOnline ? t("nodeCard.online", "Online") : t("nodeCard.offline", "Offline")}
                                  </span>
                                )}
                              </div>
                            </div>
                          </button>

                          {/* Quick app actions */}
                          <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                            <button
                              type="button"
                              onClick={() => {
                                onLaunchApp("terminal", client);
                                onClose();
                              }}
                              title={t("terminal.desktop.app_terminal", "Terminal")}
                              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] border-0 bg-transparent text-neutral-300 hover:bg-white/[0.14] hover:text-[#55a7e0]"
                            >
                              <SquareTerminal size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onLaunchApp("files", client);
                                onClose();
                              }}
                              title={t("terminal.desktop.app_files", "Files")}
                              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] border-0 bg-transparent text-neutral-300 hover:bg-white/[0.14] hover:text-[#e5b567]"
                            >
                              <FolderOpen size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onLaunchApp("editor", client);
                                onClose();
                              }}
                              title={t("terminal.desktop.app_editor", "Editor")}
                              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] border-0 bg-transparent text-neutral-300 hover:bg-white/[0.14] hover:text-[#6cb6ff]"
                            >
                              <Code2 size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onLaunchApp("monitor", client);
                                onClose();
                              }}
                              title={t("terminal.desktop.app_monitor", "Monitor")}
                              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] border-0 bg-transparent text-neutral-300 hover:bg-white/[0.14] hover:text-[#57c785]"
                            >
                              <Gauge size={13} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default DesktopStartMenu;
