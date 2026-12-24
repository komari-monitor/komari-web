import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  AnimatePresence,
  motion,
} from "motion/react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { Code2, ExternalLink, FileCode2, FolderOpen, History, SquareTerminal, X } from "lucide-react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { useRPC2Call } from "@/contexts/RPC2Context";
import { useKmReducedMotion } from "@/components/motion/MotionProvider";
import TerminalGuide from "@/components/onboarding/TerminalGuide";
import { MOTION_SPRING } from "@/lib/motion";
import { createRandomId } from "@/utils/randomId";
import { getOSImage } from "@/utils/osImageHelper";
import TerminalNotices from "../TerminalNotices";
import TerminalBackgroundMedia from "../TerminalBackgroundMedia";
import TerminalSession, { type TerminalSessionApi } from "../TerminalSession";
import {
  PersistentSessionPortal,
  type DragHoverTarget,
} from "../TerminalPaneTree";
import {
  TerminalPaneStage,
  resolveHoverTargetAtPoint,
} from "../TerminalWorkspace";
import RecoverableSessionsDialog, {
  type RecoverableSessionGroup,
} from "../RecoverableSessionsDialog";
import FileExplorerWindow from "../explorer/FileExplorerWindow";
import WorkbenchLoadingShell from "../WorkbenchLoadingShell";
import { preloadFileEditorDialog } from "../preloadWorkbench";
import type { EditorOpenRequest } from "../FileEditorDialog";
import {
  DEFAULT_TERMINAL_PADDING,
  DEFAULT_TERMINAL_SETTINGS,
  fetchTerminalSettingsFromTheme,
  getCachedTerminalSettings,
  persistTerminalSettingsToTheme,
  setCachedTerminalSettings,
  type TerminalSettings,
} from "../terminalDefaults";
import {
  formatSmartTabTitle,
  type TerminalShellInfo,
} from "../shellIntegration";
import {
  appendTabToLeaf,
  collectLeaves,
  createLeafPane,
  findLeaf,
  findLeafByTabId,
  insertTabAfterInLeaf,
  moveTabAcrossPanes,
  normalizePaneTree,
  removeTabsFromTree,
  reorderTabInLeaf,
  splitLeafWithTab,
  updateLeaf,
  updateSplitRatio,
  type DropZone,
  type SplitZone,
  type TerminalPaneLeaf,
  type TerminalPaneNode,
} from "../splitTree";
import {
  createTab,
  createTabId,
  type CloseMode,
  type TerminalClient,
  type TerminalTab,
} from "../terminalTypes";
import {
  APP_MIN_SIZES,
  bringWindowToFront,
  computeCascadeAllRects,
  computeCascadeRect,
  computeTileRects,
  getSnapRect,
  getTopmostVisibleWindowId,
  isNarrowViewport,
  reorderIds,
  sortWindowsByStack,
  TASKBAR_HEIGHT,
  type DesktopAppId,
  type SnapRegion,
  type WindowRect,
} from "./desktopGeometry";
import {
  clearWindowBounds,
  DEFAULT_DESKTOP_PREFERENCES,
  getFileSortFromPrefs,
  loadDesktopPreferences,
  loadWindowBounds,
  parseDesktopPreferences,
  saveDesktopPreferences,
  saveWindowBounds,
  type DesktopPreferences,
  type DesktopWindow,
  type SavedWindowBoundsMap,
  type SettingsCategoryId,
} from "./desktopTypes";
import {
  emitFileMutation,
  subscribeFileMutations,
  type FileMutationEvent,
} from "./editorBufferStore";
import DesktopIcons, { type DesktopContextMenuState } from "./DesktopIcons";
import DesktopServerPicker from "./DesktopServerPicker";
import type { DesktopIconPositions, DesktopShortcut } from "./desktopIconLayout";
import {
  clearActiveRemoteFileDrag,
  formatCdCommandForTerminal,
  formatShellPathsForTerminal,
  getActiveRemoteFileDrag,
  hasRemoteFileDragData,
  readRemoteFileDragData,
  setRemoteDropIndicator,
  type RemoteFileDragPayload,
} from "./remoteFileDrag";
import "./desktop.css";
import DesktopWindowFrame from "./DesktopWindowFrame";
import DesktopTaskbar from "./DesktopTaskbar";
import DesktopStartMenu from "./DesktopStartMenu";
import ResourceMonitorWindowContent from "./ResourceMonitorWindowContent";
import SettingsWindowContent, {
  type ThemeSaveStatus,
} from "./SettingsWindowContent";

const FileEditorDialog = lazy(preloadFileEditorDialog);

interface RecoverableTerminalSession {
  request_id: string;
  uuid: string;
  agent_connected: boolean;
}

interface TerminalWindowState {
  paneTree: TerminalPaneNode;
  activePaneId: string;
  editingTabId: string | null;
  renameDraft: string;
  serverMenuPaneId: string | null;
  workbenchMenuPaneId: string | null;
  searchOpen: boolean;
  searchTerm: string;
  searchResultIndex: number;
  searchResultCount: number;
  searchCaseSensitive: boolean;
  searchUseRegex: boolean;
}

interface EditorWindowExtra {
  initialFile?: import("../fileManagerApi").RemoteFileInfo | null;
  initialLine?: number;
  openRequest: EditorOpenRequest | null;
}

const createWindowId = (appId: DesktopAppId) => `win-${appId}-${createRandomId()}`;

const getTabShortcutIndex = (event: KeyboardEvent) => {
  const code = event.code;
  const codeDigit =
    code.startsWith("Digit") || code.startsWith("Numpad")
      ? code.slice(-1)
      : null;
  if (codeDigit !== null) {
    return codeDigit === "0" ? 9 : Number(codeDigit) - 1;
  }
  const key = event.key;
  if (key >= "1" && key <= "9") return Number(key) - 1;
  return key === "0" ? 9 : -1;
};

const createInitialTerminalWindowState = (
  initialTabId?: string,
): TerminalWindowState => {
  const leaf = createLeafPane(initialTabId ? [initialTabId] : [], initialTabId ?? null);
  return {
    paneTree: leaf,
    activePaneId: leaf.id,
    editingTabId: null,
    renameDraft: "",
    serverMenuPaneId: null,
    workbenchMenuPaneId: null,
    searchOpen: false,
    searchTerm: "",
    searchResultIndex: 0,
    searchResultCount: 0,
    searchCaseSensitive: false,
    searchUseRegex: false,
  };
};

const TerminalDesktop = () => {
  const { t } = useTranslation();
  const { call } = useRPC2Call();
  const systemReducedMotion = useKmReducedMotion();

  const desktopRef = useRef<HTMLDivElement>(null);
  const initialUuidRef = useRef(
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("uuid")
      : null,
  );
  const autoOpenedInitialUuidRef = useRef(false);

  // Viewport tracking
  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== "undefined" ? window.innerWidth : 1280,
    height: typeof window !== "undefined" ? window.innerHeight : 720,
  }));
  const isNarrow = isNarrowViewport(viewport.width);

  useEffect(() => {
    const onResize = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Global user / server / 2FA / recoverable / theme state (fetched ONCE!)
  const [userScope, setUserScope] = useState("default");
  const [onboardingAuthenticated, setOnboardingAuthenticated] = useState(false);
  const [twoFaEnabled, setTwoFaEnabled] = useState(false);
  const [twoFaResolved, setTwoFaResolved] = useState(false);
  const [clients, setClients] = useState<TerminalClient[]>([]);
  const [clientsLoading, setClientsLoading] = useState(true);
  const [recoverableSessions, setRecoverableSessions] = useState<RecoverableTerminalSession[]>([]);
  const [recoverableDialogOpen, setRecoverableDialogOpen] = useState(false);
  const [recoverableSubmitting, setRecoverableSubmitting] = useState(false);
  const [httpsCalloutOpen, setHttpsCalloutOpen] = useState(
    typeof window !== "undefined" && window.location.protocol !== "https:",
  );

  // Settings & preferences
  const [terminalSettings, setTerminalSettings] = useState<TerminalSettings>(
    () => getCachedTerminalSettings(),
  );
  const [themeSaveStatus, setThemeSaveStatus] = useState<ThemeSaveStatus>("idle");
  const [themeSaveError, setThemeSaveError] = useState<string | null>(null);
  const [desktopPrefs, setDesktopPrefs] = useState<DesktopPreferences>(
    () => loadDesktopPreferences("default"),
  );
  const savedBoundsRef = useRef<SavedWindowBoundsMap>(loadWindowBounds("default"));
  const [settingsCategory, setSettingsCategory] = useState<SettingsCategoryId>("personalization");
  const [desktopContextMenu, setDesktopContextMenu] = useState<DesktopContextMenuState | null>(null);
  const [desktopIconClearSignal, setDesktopIconClearSignal] = useState(0);
  const [fileDropHover, setFileDropHover] = useState<{
    winId: string;
    shiftKey: boolean;
    payload: RemoteFileDragPayload | null;
  } | null>(null);

  useEffect(() => {
    const clearHover = () => {
      setFileDropHover(null);
      clearActiveRemoteFileDrag();
    };
    window.addEventListener("dragend", clearHover);
    return () => window.removeEventListener("dragend", clearHover);
  }, []);

  const hasEditedSettingsRef = useRef(false);
  const pendingSaveSettingsRef = useRef<TerminalSettings | null>(null);
  const lastFailedSettingsRef = useRef<TerminalSettings | null>(null);
  const saveSettingsTimerRef = useRef<number | null>(null);

  const reducedMotion =
    desktopPrefs.reduceMotion === "on"
      ? true
      : desktopPrefs.reduceMotion === "off"
        ? false
        : systemReducedMotion;

  // Desktop windows state (ordered array doubles as taskbar tab order)
  const [windows, setWindows] = useState<DesktopWindow[]>([]);
  // Per-window titlebar host elements used to portal single-pane TerminalTabBar into the WT-style titlebar
  const [titlebarSlotEls, setTitlebarSlotEls] = useState<Record<string, HTMLDivElement | null>>({});
  const titlebarSlotCallbacksRef = useRef<Map<string, (el: HTMLDivElement | null) => void>>(new Map());
  const getTitlebarSlotRef = useCallback((winId: string) => {
    let cb = titlebarSlotCallbacksRef.current.get(winId);
    if (!cb) {
      cb = (el: HTMLDivElement | null) => {
        setTitlebarSlotEls((prev) => (prev[winId] === el ? prev : { ...prev, [winId]: el }));
      };
      titlebarSlotCallbacksRef.current.set(winId, cb);
    }
    return cb;
  }, []);
  const [startMenuOpen, setStartMenuOpen] = useState(false);
  const [snapPreview, setSnapPreview] = useState<SnapRegion>(null);
  const windowsRef = useRef<DesktopWindow[]>([]);
  windowsRef.current = windows;

  // Track minimized windows saved before "Show Desktop" so pressing again restores them
  const showDesktopRestoreIdsRef = useRef<string[]>([]);

  // Per-window taskbar DOM refs for minimize/restore animation target
  const taskbarItemRefs = useRef(new Map<string, HTMLButtonElement>());
  const registerTaskbarItemRef = useCallback(
    (windowId: string, el: HTMLButtonElement | null) => {
      if (el) taskbarItemRefs.current.set(windowId, el);
      else taskbarItemRefs.current.delete(windowId);
    },
    [],
  );
  const getTaskbarItemRect = useCallback((windowId: string): DOMRect | null => {
    const el = taskbarItemRefs.current.get(windowId);
    return el ? el.getBoundingClientRect() : null;
  }, []);

  // Editor dirty-close hooks & LRU per server
  const editorCloseHandlersRef = useRef(new Map<string, () => void>());
  const recentEditorByServerRef = useRef(new Map<string, string>());
  const [editorExtras, setEditorExtras] = useState<Record<string, EditorWindowExtra>>({});
  const [fileRefreshSignals, setFileRefreshSignals] = useState<Record<string, number>>({});

  // Global terminal tabs + persistent session registry
  const [terminalTabs, setTerminalTabs] = useState<TerminalTab[]>([]);
  const [terminalWinStates, setTerminalWinStates] = useState<Record<string, TerminalWindowState>>({});
  const [tabLatencies, setTabLatencies] = useState<Record<string, number>>({});
  const [tabShellInfo, setTabShellInfo] = useState<Record<string, TerminalShellInfo>>({});
  const [paneViewports, setPaneViewports] = useState<Record<string, HTMLDivElement | null>>({});

  const terminalTabsRef = useRef<TerminalTab[]>([]);
  const terminalWinStatesRef = useRef<Record<string, TerminalWindowState>>({});
  const sessionApisRef = useRef(new Map<string, TerminalSessionApi>());
  const tabLatenciesRef = useRef(tabLatencies);
  const tabShellInfoRef = useRef(tabShellInfo);
  const clientsRef = useRef(clients);
  terminalTabsRef.current = terminalTabs;
  terminalWinStatesRef.current = terminalWinStates;
  tabLatenciesRef.current = tabLatencies;
  tabShellInfoRef.current = tabShellInfo;
  clientsRef.current = clients;

  const focusedWindowId = useMemo(
    () => getTopmostVisibleWindowId(windows),
    [windows],
  );
  const focusedWindowIdRef = useRef<string | null>(focusedWindowId);
  focusedWindowIdRef.current = focusedWindowId;

  const stackedWindows = useMemo(() => sortWindowsByStack(windows), [windows]);
  const stackOrderMap = useMemo(() => {
    const map = new Map<string, number>();
    stackedWindows.forEach((w, idx) => map.set(w.id, idx));
    return map;
  }, [stackedWindows]);

  const clientsByUuid = useMemo(
    () => new Map(clients.map((c) => [c.uuid, c])),
    [clients],
  );
  const orderedClients = useMemo(
    () => [...clients].sort((a, b) => (a.weight ?? 0) - (b.weight ?? 0)),
    [clients],
  );

  // Global cross-window terminal tab DnD state
  const [draggingTabId, setDraggingTabId] = useState<string | null>(null);
  const [dragSourceWindowId, setDragSourceWindowId] = useState<string | null>(null);
  const [dragSourcePaneId, setDragSourcePaneId] = useState<string | null>(null);
  const [dragHoverTarget, setDragHoverTarget] = useState<DragHoverTarget | null>(null);
  const [overDetachZone, setOverDetachZone] = useState(false);
  const dragHoverRef = useRef<DragHoverTarget | null>(null);
  const overDetachZoneRef = useRef(false);
  const lastPointerRef = useRef({ x: 0, y: 0 });
  dragHoverRef.current = dragHoverTarget;
  overDetachZoneRef.current = overDetachZone;

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
  );

  // Subscribe to cross-window file mutations to refresh sibling file managers
  useEffect(() => {
    return subscribeFileMutations((event) => {
      setFileRefreshSignals((prev) => ({
        ...prev,
        [event.uuid]: (prev[event.uuid] ?? 0) + 1,
      }));
    });
  }, []);

  // Load /api/me once
  useEffect(() => {
    let mounted = true;
    fetch("/api/me")
      .then((res) => res.json())
      .then((data: { "2fa_enabled"?: boolean; logged_in?: boolean; uuid?: string; username?: string }) => {
        if (!mounted) return;
        setTwoFaEnabled(Boolean(data?.["2fa_enabled"]));
        setTwoFaResolved(true);
        setOnboardingAuthenticated(data?.logged_in === true);
        const scope = String(data?.uuid || data?.username || "default").trim() || "default";
        setUserScope(scope);
        setDesktopPrefs(loadDesktopPreferences(scope));
        savedBoundsRef.current = loadWindowBounds(scope);
      })
      .catch(() => {
        if (mounted) setTwoFaResolved(true);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Load recoverable sessions once
  useEffect(() => {
    let cancelled = false;
    void call<undefined, RecoverableTerminalSession[]>(
      "admin:listRecoverableTerminalSessions",
    )
      .then((data) => {
        if (cancelled || !Array.isArray(data) || data.length === 0) return;
        setRecoverableSessions(data);
        setRecoverableDialogOpen(true);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [call]);

  // Persist theme settings with error feedback + retry
  const runPersistThemeSettings = useCallback(async (toSave: TerminalSettings) => {
    setThemeSaveStatus("saving");
    setThemeSaveError(null);
    try {
      await persistTerminalSettingsToTheme(toSave);
      lastFailedSettingsRef.current = null;
      setThemeSaveStatus("saved");
    } catch (error) {
      lastFailedSettingsRef.current = toSave;
      setThemeSaveStatus("error");
      setThemeSaveError(error instanceof Error ? error.message : String(error));
    }
  }, []);

  const schedulePersistTerminalSettings = useCallback(
    (next: TerminalSettings) => {
      hasEditedSettingsRef.current = true;
      setCachedTerminalSettings(next);
      pendingSaveSettingsRef.current = next;
      setThemeSaveStatus("saving");
      if (saveSettingsTimerRef.current !== null) {
        window.clearTimeout(saveSettingsTimerRef.current);
      }
      saveSettingsTimerRef.current = window.setTimeout(() => {
        saveSettingsTimerRef.current = null;
        const toSave = pendingSaveSettingsRef.current;
        pendingSaveSettingsRef.current = null;
        if (toSave) {
          void runPersistThemeSettings(toSave);
        }
      }, 300);
    },
    [runPersistThemeSettings],
  );

  const retrySaveThemeSettings = useCallback(() => {
    const target = lastFailedSettingsRef.current ?? pendingSaveSettingsRef.current ?? terminalSettings;
    void runPersistThemeSettings(target);
  }, [runPersistThemeSettings, terminalSettings]);

  const terminalSettingsRef = useRef(terminalSettings);
  terminalSettingsRef.current = terminalSettings;
  const desktopPrefsRef = useRef(desktopPrefs);
  desktopPrefsRef.current = desktopPrefs;
  const userScopeRef = useRef(userScope);
  userScopeRef.current = userScope;

  useEffect(() => {
    let cancelled = false;
    void fetchTerminalSettingsFromTheme()
      .then((loaded) => {
        if (cancelled || hasEditedSettingsRef.current) return;
        setTerminalSettings(loaded);
        if (loaded.desktop) {
          const merged = parseDesktopPreferences({
            ...loadDesktopPreferences(userScopeRef.current),
            ...loaded.desktop,
            windowOpacity: loaded.windowOpacity,
          });
          setDesktopPrefs(merged);
          saveDesktopPreferences(userScopeRef.current, merged);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (saveSettingsTimerRef.current !== null) {
        window.clearTimeout(saveSettingsTimerRef.current);
        saveSettingsTimerRef.current = null;
      }
      const pending = pendingSaveSettingsRef.current;
      pendingSaveSettingsRef.current = null;
      if (pending) {
        void persistTerminalSettingsToTheme(pending).catch(() => {});
      }
    };
  }, []);

  const updateTerminalSettings = useCallback(
    (next: TerminalSettings) => {
      const nextDesktop: DesktopPreferences = parseDesktopPreferences({
        ...desktopPrefsRef.current,
        ...(next.desktop ?? {}),
        windowOpacity: next.windowOpacity,
      });
      const merged: TerminalSettings = {
        ...next,
        desktop: { ...nextDesktop },
      };
      setDesktopPrefs(nextDesktop);
      saveDesktopPreferences(userScope, nextDesktop);
      setTerminalSettings(merged);
      schedulePersistTerminalSettings(merged);
    },
    [schedulePersistTerminalSettings, userScope],
  );

  const resetTerminalSettings = useCallback(() => {
    const nextDesktop: DesktopPreferences = {
      ...desktopPrefsRef.current,
      windowOpacity: DEFAULT_TERMINAL_SETTINGS.windowOpacity,
    };
    const next: TerminalSettings = {
      ...DEFAULT_TERMINAL_SETTINGS,
      desktop: { ...nextDesktop },
    };
    setDesktopPrefs(nextDesktop);
    saveDesktopPreferences(userScope, nextDesktop);
    setTerminalSettings(next);
    schedulePersistTerminalSettings(next);
  }, [schedulePersistTerminalSettings, userScope]);

  const updateDesktopPrefs = useCallback(
    (next: DesktopPreferences) => {
      const normalized = parseDesktopPreferences(next);
      setDesktopPrefs(normalized);
      saveDesktopPreferences(userScope, normalized);
      const nextTerm: TerminalSettings = {
        ...terminalSettingsRef.current,
        windowOpacity: normalized.windowOpacity,
        desktop: { ...normalized },
      };
      setTerminalSettings(nextTerm);
      schedulePersistTerminalSettings(nextTerm);
    },
    [schedulePersistTerminalSettings, userScope],
  );

  const resetDesktopPrefs = useCallback(() => {
    const next = { ...DEFAULT_DESKTOP_PREFERENCES };
    setDesktopPrefs(next);
    saveDesktopPreferences(userScope, next);
    const nextTerm: TerminalSettings = {
      ...terminalSettingsRef.current,
      windowOpacity: next.windowOpacity,
      desktop: { ...next },
    };
    setTerminalSettings(nextTerm);
    schedulePersistTerminalSettings(nextTerm);
  }, [schedulePersistTerminalSettings, userScope]);

  const resetWindowBounds = useCallback(() => {
    savedBoundsRef.current = {};
    clearWindowBounds(userScope);
  }, [userScope]);

  const handleDesktopIconPositionsChange = useCallback(
    (nextPositions: DesktopIconPositions) => {
      updateDesktopPrefs({
        ...desktopPrefsRef.current,
        desktopIconPositions: nextPositions,
      });
    },
    [updateDesktopPrefs],
  );

  const handleToggleShowDesktopIcons = useCallback(() => {
    updateDesktopPrefs({
      ...desktopPrefsRef.current,
      showDesktopIcons: !desktopPrefsRef.current.showDesktopIcons,
    });
  }, [updateDesktopPrefs]);

  const handleToggleDesktopIconsSnap = useCallback(() => {
    updateDesktopPrefs({
      ...desktopPrefsRef.current,
      desktopIconsSnapToGrid: !desktopPrefsRef.current.desktopIconsSnapToGrid,
    });
  }, [updateDesktopPrefs]);

  const handleCreateDesktopShortcut = useCallback(
    (input: Omit<DesktopShortcut, "id">) => {
      const existing = desktopPrefsRef.current.desktopShortcuts;
      const dup = existing.find(
        (s) =>
          s.kind === input.kind &&
          s.serverUuid === input.serverUuid &&
          (s.path || "") === (input.path || ""),
      );
      if (dup) {
        toast.info(
          t("terminal.desktop.shortcuts_action.already_exists", "桌面已存在相同快捷方式"),
        );
        return;
      }
      const created: DesktopShortcut = {
        ...input,
        id: `shortcut-${createRandomId()}`,
      };
      updateDesktopPrefs({
        ...desktopPrefsRef.current,
        showDesktopIcons: true,
        desktopShortcuts: [...existing, created],
      });
      toast.success(
        t("terminal.desktop.shortcuts_action.created", "已发送到桌面：{{name}}", {
          name: created.label,
        }),
      );
    },
    [t, updateDesktopPrefs],
  );

  const handleRenameDesktopShortcut = useCallback(
    (shortcutId: string, nextLabel: string) => {
      updateDesktopPrefs({
        ...desktopPrefsRef.current,
        desktopShortcuts: desktopPrefsRef.current.desktopShortcuts.map((s) =>
          s.id === shortcutId ? { ...s, label: nextLabel.trim() || s.label } : s,
        ),
      });
    },
    [updateDesktopPrefs],
  );

  const handleDeleteDesktopShortcuts = useCallback(
    (shortcutIds: string[]) => {
      const removeSet = new Set(shortcutIds);
      const nextPositions = { ...desktopPrefsRef.current.desktopIconPositions };
      for (const id of shortcutIds) {
        delete nextPositions[id];
      }
      updateDesktopPrefs({
        ...desktopPrefsRef.current,
        desktopShortcuts: desktopPrefsRef.current.desktopShortcuts.filter(
          (s) => !removeSet.has(s.id),
        ),
        desktopIconPositions: nextPositions,
      });
    },
    [updateDesktopPrefs],
  );

  // Inject xterm search decoration CSS once
  useEffect(() => {
    if (document.getElementById("terminal-search-decoration-style")) return;
    const style = document.createElement("style");
    style.id = "terminal-search-decoration-style";
    style.textContent = [
      ".xterm-rows span[style*='background-color:#ffff00'],",
      ".xterm-rows span[style*='background-color: rgb(255, 255, 0)'],",
      ".xterm-rows span[style*='background-color:#ff9632'],",
      ".xterm-rows span[style*='background-color: rgb(255, 150, 50)'],",
      ".xterm-rows span[style*='background-color:rgb(255,150,50)'] { color: #000000 !important; }",
    ].join("\n");
    document.head.appendChild(style);
    return () => style.remove();
  }, []);

  const fitSessionsInWindow = useCallback((windowId: string) => {
    const ws = terminalWinStatesRef.current[windowId];
    if (!ws) return;
    requestAnimationFrame(() => {
      const leaves = collectLeaves(ws.paneTree);
      for (const leaf of leaves) {
        if (leaf.activeTabId) {
          const api = sessionApisRef.current.get(leaf.activeTabId);
          api?.fit();
          if (api && api.terminal.rows > 0) {
            api.terminal.refresh(0, api.terminal.rows - 1);
          }
        }
      }
    });
  }, []);

  const fitAllVisibleSessions = useCallback(() => {
    requestAnimationFrame(() => {
      for (const win of windowsRef.current) {
        if (win.appId === "terminal" && !win.minimized) {
          fitSessionsInWindow(win.id);
        }
      }
    });
  }, [fitSessionsInWindow]);

  const registerPaneViewport = useCallback(
    (paneId: string, element: HTMLDivElement | null) => {
      setPaneViewports((current) => {
        if (current[paneId] === element) return current;
        const next = { ...current };
        if (element) next[paneId] = element;
        else delete next[paneId];
        return next;
      });
    },
    [],
  );

  // Window management helpers
  const nextZIndex = (list: DesktopWindow[]) =>
    list.reduce((max, w) => Math.max(max, w.zIndex), 0) + 1;

  const rememberBoundsIfEnabled = useCallback(
    (appId: DesktopAppId, rect: WindowRect) => {
      if (!desktopPrefs.rememberWindowBounds) return;
      savedBoundsRef.current[appId] = rect;
      saveWindowBounds(userScope, appId, rect);
    },
    [desktopPrefs.rememberWindowBounds, userScope],
  );

  const focusWindow = useCallback((id: string) => {
    setWindows((prev) => {
      const target = prev.find((w) => w.id === id);
      if (!target) return prev;
      if (target.appId === "editor" && target.serverUuid) {
        recentEditorByServerRef.current.set(target.serverUuid, target.id);
      }
      const unminimized = target.minimized
        ? prev.map((w) => (w.id === id ? { ...w, minimized: false } : w))
        : prev;
      return bringWindowToFront(unminimized, id);
    });
  }, []);

  const minimizeWindow = useCallback((id: string) => {
    setWindows((prev) =>
      prev.map((w) => (w.id === id ? { ...w, minimized: true } : w)),
    );
  }, []);

  const toggleTaskbarWindow = useCallback((id: string) => {
    const win = windowsRef.current.find((w) => w.id === id);
    if (!win) return;
    if (!win.minimized && focusedWindowIdRef.current === id) {
      minimizeWindow(id);
    } else {
      focusWindow(id);
      if (win.appId === "terminal") {
        window.setTimeout(() => fitSessionsInWindow(id), 180);
      }
    }
  }, [fitSessionsInWindow, focusWindow, minimizeWindow]);

  const toggleMaximizeWindow = useCallback((id: string) => {
    setWindows((prev) =>
      prev.map((w) => {
        if (w.id !== id) return w;
        if (w.maximized) {
          return {
            ...w,
            maximized: false,
            rect: w.restoreRect ?? w.rect,
            restoreRect: null,
          };
        }
        return {
          ...w,
          maximized: true,
          restoreRect: w.rect,
          rect: getSnapRect("maximize", viewport.width, viewport.height, TASKBAR_HEIGHT),
        };
      }),
    );
    window.setTimeout(() => fitSessionsInWindow(id), 120);
  }, [fitSessionsInWindow, viewport.height, viewport.width]);

  const restoreFromDrag = useCallback((id: string, nextRect: WindowRect) => {
    setWindows((prev) =>
      prev.map((w) =>
        w.id === id
          ? { ...w, maximized: false, snapped: false, restoreRect: null, rect: nextRect }
          : w,
      ),
    );
    const target = windowsRef.current.find((w) => w.id === id);
    if (target) rememberBoundsIfEnabled(target.appId, nextRect);
    window.setTimeout(() => fitSessionsInWindow(id), 80);
  }, [fitSessionsInWindow, rememberBoundsIfEnabled]);

  const commitWindowRect = useCallback((id: string, rect: WindowRect, snapped = false) => {
    setWindows((prev) =>
      prev.map((w) => {
        if (w.id !== id) return w;
        if (snapped) {
          return {
            ...w,
            rect,
            maximized: false,
            snapped: true,
            restoreRect: w.snapped && w.restoreRect ? w.restoreRect : w.rect,
          };
        }
        return {
          ...w,
          rect,
          maximized: false,
          snapped: false,
          restoreRect: null,
        };
      }),
    );
    const target = windowsRef.current.find((w) => w.id === id);
    if (target && !snapped) {
      rememberBoundsIfEnabled(target.appId, rect);
    }
    if (target?.appId === "terminal") {
      fitSessionsInWindow(id);
    }
  }, [fitSessionsInWindow, rememberBoundsIfEnabled]);

  const togglePinWindow = useCallback((id: string) => {
    setWindows((prev) => {
      const maxZ = prev.reduce((max, w) => Math.max(max, w.zIndex), 0);
      return prev.map((w) =>
        w.id === id ? { ...w, pinned: !w.pinned, zIndex: maxZ + 1 } : w,
      );
    });
  }, []);

  const showDesktop = useCallback(() => {
    setStartMenuOpen(false);
    const visible = windowsRef.current.filter((w) => !w.minimized);
    if (visible.length > 0) {
      showDesktopRestoreIdsRef.current = visible.map((w) => w.id);
      setWindows((prev) => prev.map((w) => ({ ...w, minimized: true })));
    } else if (showDesktopRestoreIdsRef.current.length > 0) {
      const restoreSet = new Set(showDesktopRestoreIdsRef.current);
      showDesktopRestoreIdsRef.current = [];
      setWindows((prev) =>
        prev.map((w) => (restoreSet.has(w.id) ? { ...w, minimized: false } : w)),
      );
      window.setTimeout(fitAllVisibleSessions, 180);
    }
  }, [fitAllVisibleSessions]);

  const reorderTaskbarWindows = useCallback((sourceId: string, targetId: string) => {
    setWindows((prev) => {
      const nextOrder = reorderIds(
        prev.map((w) => w.id),
        sourceId,
        targetId,
      );
      const map = new Map(prev.map((w) => [w.id, w]));
      return nextOrder.map((id) => map.get(id)!).filter(Boolean);
    });
  }, []);

  // Remove a window & clean up owned terminal sessions (real close -> terminate!)
  const destroyWindowNow = useCallback((id: string) => {
    const win = windowsRef.current.find((w) => w.id === id);
    if (!win) return;

    if (win.appId === "terminal") {
      const state = terminalWinStatesRef.current[id];
      if (state) {
        const ownedTabIds = new Set(
          collectLeaves(state.paneTree).flatMap((l) => l.tabIds),
        );
        if (ownedTabIds.size > 0) {
          setTerminalTabs((prev) => prev.filter((tab) => !ownedTabIds.has(tab.id)));
          setTabLatencies((prev) => {
            const next = { ...prev };
            for (const tid of ownedTabIds) delete next[tid];
            return next;
          });
          setTabShellInfo((prev) => {
            const next = { ...prev };
            for (const tid of ownedTabIds) delete next[tid];
            return next;
          });
        }
      }
      setTerminalWinStates((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }

    if (win.appId === "editor") {
      editorCloseHandlersRef.current.delete(id);
      if (win.serverUuid && recentEditorByServerRef.current.get(win.serverUuid) === id) {
        recentEditorByServerRef.current.delete(win.serverUuid);
      }
      setEditorExtras((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }

    setWindows((prev) => prev.filter((w) => w.id !== id));
  }, []);

  const requestCloseWindow = useCallback((id: string) => {
    const win = windowsRef.current.find((w) => w.id === id);
    if (!win) return;
    if (win.appId === "editor") {
      const handler = editorCloseHandlersRef.current.get(id);
      if (handler) {
        focusWindow(id);
        handler();
        return;
      }
    }
    destroyWindowNow(id);
  }, [destroyWindowNow, focusWindow]);

  const closeWindowsByAppId = useCallback(
    (appId: DesktopAppId) => {
      const targets = windowsRef.current
        .filter((w) => w.appId === appId)
        .map((w) => w.id);
      for (const id of targets) {
        requestCloseWindow(id);
      }
    },
    [requestCloseWindow],
  );

  const tileAllWindows = useCallback(() => {
    setWindows((prev) => {
      if (prev.length === 0) return prev;
      const ordered = sortWindowsByStack(prev);
      const rects = computeTileRects(
        ordered.map((w) => w.id),
        viewport.width,
        viewport.height,
        TASKBAR_HEIGHT,
      );
      return prev.map((w) => {
        const nextRect = rects[w.id];
        if (!nextRect) return w;
        return {
          ...w,
          rect: nextRect,
          restoreRect: null,
          maximized: false,
          minimized: false,
        };
      });
    });
    showDesktopRestoreIdsRef.current = [];
  }, [viewport.height, viewport.width]);

  const cascadeAllWindows = useCallback(() => {
    setWindows((prev) => {
      if (prev.length === 0) return prev;
      const ordered = sortWindowsByStack(prev);
      const rects = computeCascadeAllRects(
        ordered.map((w) => ({ id: w.id, appId: w.appId })),
        viewport.width,
        viewport.height,
        TASKBAR_HEIGHT,
      );
      return prev.map((w) => {
        const nextRect = rects[w.id];
        if (!nextRect) return w;
        return {
          ...w,
          rect: nextRect,
          restoreRect: null,
          maximized: false,
          minimized: false,
        };
      });
    });
    showDesktopRestoreIdsRef.current = [];
  }, [viewport.height, viewport.width]);

  // Spawn window helpers
  const createTerminalWindow = useCallback(
    (
      client?: TerminalClient,
      requestId?: string,
      overrideRect?: WindowRect,
      initialCwd?: string,
    ) => {
      const tab = client
        ? createTab(client, undefined, t("terminal.server", "Server"), requestId, initialCwd)
        : null;
      const winId = createWindowId("terminal");
      const termState = createInitialTerminalWindowState(tab?.id);
      const count = windowsRef.current.filter((w) => w.appId === "terminal").length;
      const rect = overrideRect
        ? overrideRect
        : computeCascadeRect(
            "terminal",
            count,
            viewport.width,
            viewport.height,
            desktopPrefs.rememberWindowBounds ? savedBoundsRef.current.terminal : null,
            TASKBAR_HEIGHT,
          );

      if (tab) {
        setTerminalTabs((prev) => [...prev, tab]);
      }
      setTerminalWinStates((prev) => ({ ...prev, [winId]: termState }));
      const newWin: DesktopWindow = {
        id: winId,
        appId: "terminal",
        title: client?.name || t("terminal.desktop.app_terminal", "终端"),
        subtitle: client?.os || undefined,
        serverUuid: client?.uuid,
        serverName: client?.name,
        serverOs: client?.os,
        rect,
        maximized: isNarrow,
        minimized: false,
        pinned: false,
        zIndex: nextZIndex(windowsRef.current),
        openedAt: Date.now(),
      };
      setWindows((prev) => [...prev, newWin]);
      return winId;
    },
    [desktopPrefs.rememberWindowBounds, isNarrow, t, viewport.height, viewport.width],
  );

  const openFilesWindow = useCallback(
    (client?: TerminalClient, initialCwd?: string) => {
      const targetClient =
        client ?? (orderedClients.length === 1 ? orderedClients[0] : undefined);
      const winId = createWindowId("files");
      const count = windowsRef.current.filter((w) => w.appId === "files").length;
      const rect = computeCascadeRect(
        "files",
        count,
        viewport.width,
        viewport.height,
        desktopPrefs.rememberWindowBounds ? savedBoundsRef.current.files : null,
        TASKBAR_HEIGHT,
      );
      const newWin: DesktopWindow = {
        id: winId,
        appId: "files",
        title: initialCwd || t("terminal.desktop.app_files", "文件管理器"),
        subtitle: targetClient?.name,
        serverUuid: targetClient?.uuid,
        serverName: targetClient?.name,
        serverOs: targetClient?.os,
        rect,
        maximized: isNarrow,
        minimized: false,
        pinned: false,
        zIndex: nextZIndex(windowsRef.current),
        openedAt: Date.now(),
        initialCwd,
      };
      setWindows((prev) => [...prev, newWin]);
      return winId;
    },
    [desktopPrefs.rememberWindowBounds, isNarrow, orderedClients, t, viewport.height, viewport.width],
  );

  const openEditorWindow = useCallback(
    (
      client: TerminalClient | undefined,
      options?: {
        file?: import("../fileManagerApi").RemoteFileInfo | null;
        line?: number;
        currentDir?: string | null;
        newWindow?: boolean;
      },
    ) => {
      void preloadFileEditorDialog();
      const targetClient =
        client ?? (orderedClients.length === 1 ? orderedClients[0] : undefined);
      if (orderedClients.length === 0) {
        toast.info(t("terminal.tabs.no_servers", "暂无可用服务器"));
        return null;
      }

      const wantReuse =
        Boolean(targetClient) &&
        !options?.newWindow &&
        (options?.file
          ? desktopPrefs.filesDoubleClickBehavior === "reuse"
          : desktopPrefs.editorOpenMode === "reuse");

      if (wantReuse && targetClient) {
        const recentId = recentEditorByServerRef.current.get(targetClient.uuid);
        const existingWin =
          (recentId
            ? windowsRef.current.find((w) => w.id === recentId && w.appId === "editor" && w.serverUuid === targetClient.uuid)
            : undefined) ??
          sortWindowsByStack(
            windowsRef.current.filter((w) => w.appId === "editor" && w.serverUuid === targetClient.uuid),
          ).pop();

        if (existingWin) {
          recentEditorByServerRef.current.set(targetClient.uuid, existingWin.id);
          if (options?.file) {
            // Reusing an existing editor window must NOT overwrite its root directory.
            setEditorExtras((prev) => ({
              ...prev,
              [existingWin.id]: {
                ...prev[existingWin.id],
                openRequest: {
                  id: createRandomId(),
                  file: options.file ?? null,
                  line: options.line ?? 1,
                },
              },
            }));
          }
          focusWindow(existingWin.id);
          return existingWin.id;
        }
      }

      const winId = createWindowId("editor");
      const count = windowsRef.current.filter((w) => w.appId === "editor").length;
      const rect = computeCascadeRect(
        "editor",
        count,
        viewport.width,
        viewport.height,
        desktopPrefs.rememberWindowBounds ? savedBoundsRef.current.editor : null,
        TASKBAR_HEIGHT,
      );
      if (targetClient) {
        recentEditorByServerRef.current.set(targetClient.uuid, winId);
      }
      // Fresh open from Explorer sets root dir to Explorer's current directory;
      // independent open uses user's configured default root directory.
      const resolvedRootDir = options?.currentDir || desktopPrefs.editorDefaultRootDir || "/";
      const newWin: DesktopWindow = {
        id: winId,
        appId: "editor",
        title: options?.file?.name || t("terminal.desktop.app_editor", "文件编辑器"),
        subtitle: options?.file?.path || targetClient?.name,
        serverUuid: targetClient?.uuid,
        serverName: targetClient?.name,
        serverOs: targetClient?.os,
        rect,
        maximized: isNarrow,
        minimized: false,
        pinned: false,
        zIndex: nextZIndex(windowsRef.current),
        openedAt: Date.now(),
        initialPath: options?.file?.path ?? null,
        initialLine: options?.line ?? 1,
        initialCwd: resolvedRootDir,
      };
      if (options?.file) {
        setEditorExtras((prev) => ({
          ...prev,
          [winId]: {
            initialFile: options.file ?? null,
            initialLine: options.line ?? 1,
            openRequest: null,
          },
        }));
      }
      setWindows((prev) => [...prev, newWin]);
      return winId;
    },
    [
      desktopPrefs.editorDefaultRootDir,
      desktopPrefs.editorOpenMode,
      desktopPrefs.filesDoubleClickBehavior,
      desktopPrefs.rememberWindowBounds,
      focusWindow,
      isNarrow,
      orderedClients,
      t,
      viewport.height,
      viewport.width,
    ],
  );

  const openMonitorWindow = useCallback(
    (uuid?: string, reuseExisting = false) => {
      if (reuseExisting) {
        const existing = windowsRef.current.find((w) => w.appId === "monitor");
        if (existing) {
          if (uuid) {
            setWindows((prev) =>
              prev.map((w) =>
                w.id === existing.id
                  ? {
                      ...w,
                      monitorServers: w.monitorServers?.includes(uuid)
                        ? w.monitorServers
                        : [...(w.monitorServers ?? []), uuid],
                    }
                  : w,
              ),
            );
          }
          focusWindow(existing.id);
          return existing.id;
        }
      }

      const winId = createWindowId("monitor");
      const count = windowsRef.current.filter((w) => w.appId === "monitor").length;
      const rect = computeCascadeRect(
        "monitor",
        count,
        viewport.width,
        viewport.height,
        desktopPrefs.rememberWindowBounds ? savedBoundsRef.current.monitor : null,
        TASKBAR_HEIGHT,
      );
      const client = uuid ? clientsByUuid.get(uuid) : undefined;
      const newWin: DesktopWindow = {
        id: winId,
        appId: "monitor",
        title: t("terminal.desktop.app_monitor", "资源监控"),
        subtitle: client?.name,
        rect,
        maximized: isNarrow,
        minimized: false,
        pinned: false,
        zIndex: nextZIndex(windowsRef.current),
        openedAt: Date.now(),
        monitorServers: uuid ? [uuid] : [],
      };
      setWindows((prev) => [...prev, newWin]);
      return winId;
    },
    [clientsByUuid, desktopPrefs.rememberWindowBounds, focusWindow, isNarrow, t, viewport.height, viewport.width],
  );

  const openSettingsWindow = useCallback(
    (category?: SettingsCategoryId) => {
      if (category) {
        setSettingsCategory(category);
      }
      const existing = windowsRef.current.find((w) => w.appId === "settings");
      if (existing) {
        focusWindow(existing.id);
        return existing.id;
      }
      const winId = createWindowId("settings");
      const rect = computeCascadeRect(
        "settings",
        0,
        viewport.width,
        viewport.height,
        desktopPrefs.rememberWindowBounds ? savedBoundsRef.current.settings : null,
        TASKBAR_HEIGHT,
      );
      const newWin: DesktopWindow = {
        id: winId,
        appId: "settings",
        title: t("terminal.desktop.app_settings", "设置"),
        rect,
        maximized: isNarrow,
        minimized: false,
        pinned: false,
        zIndex: nextZIndex(windowsRef.current),
        openedAt: Date.now(),
      };
      setWindows((prev) => [...prev, newWin]);
      return winId;
    },
    [desktopPrefs.rememberWindowBounds, focusWindow, isNarrow, t, viewport.height, viewport.width],
  );

  const handleLaunchApp = useCallback(
    (appId: DesktopAppId, client?: TerminalClient) => {
      if (appId === "settings") {
        openSettingsWindow();
        return;
      }
      if (appId === "files") {
        openFilesWindow(client);
        return;
      }
      const target =
        client ?? (orderedClients.length === 1 ? orderedClients[0] : undefined);
      if (appId === "terminal") createTerminalWindow(target);
      else if (appId === "editor") openEditorWindow(target, { newWindow: true });
      else if (appId === "monitor") openMonitorWindow(target?.uuid, false);
    },
    [createTerminalWindow, openEditorWindow, openFilesWindow, openMonitorWindow, openSettingsWindow, orderedClients],
  );

  const handleDuplicateWindow = useCallback(
    (windowId: string) => {
      const win = windowsRef.current.find((w) => w.id === windowId);
      if (!win) return;
      const client = win.serverUuid ? clientsByUuid.get(win.serverUuid) : undefined;
      if (win.appId === "terminal") createTerminalWindow(client);
      else if (win.appId === "files") openFilesWindow(client);
      else if (win.appId === "editor") openEditorWindow(client, { newWindow: true });
      else if (win.appId === "monitor") openMonitorWindow(win.monitorServers?.[0], false);
    },
    [clientsByUuid, createTerminalWindow, openEditorWindow, openFilesWindow, openMonitorWindow],
  );

  const handlePreloadApp = useCallback((appId: DesktopAppId) => {
    if (appId === "editor") void preloadFileEditorDialog();
  }, []);

  const handleLaunchDesktopShortcut = useCallback(
    (shortcut: DesktopShortcut) => {
      const client =
        clientsByUuid.get(shortcut.serverUuid) ??
        ({
          uuid: shortcut.serverUuid,
          name: shortcut.serverName || shortcut.serverUuid,
          os: shortcut.serverOs || "",
        } as TerminalClient);
      if (shortcut.kind === "file" && shortcut.path) {
        const lastSlash = shortcut.path.lastIndexOf("/");
        const dir = lastSlash > 0 ? shortcut.path.slice(0, lastSlash) : "/";
        openEditorWindow(client, {
          file: {
            name: shortcut.label || shortcut.path.split("/").pop() || shortcut.path,
            path: shortcut.path,
            is_dir: false,
            is_symlink: false,
            size: 0,
            mode: "",
            mode_octal: "",
            uid: 0,
            gid: 0,
            owner: "",
            group: "",
            modified_at: "",
          },
          currentDir: dir,
          newWindow: true,
        });
      } else if (shortcut.kind === "folder" || shortcut.kind === "files") {
        openFilesWindow(client, shortcut.path || "/");
      } else if (shortcut.kind === "terminal") {
        createTerminalWindow(client, undefined, undefined, shortcut.path);
      } else if (shortcut.kind === "editor") {
        openEditorWindow(client, {
          currentDir: shortcut.path || desktopPrefs.editorDefaultRootDir || "/",
          newWindow: true,
        });
      } else if (shortcut.kind === "monitor") {
        openMonitorWindow(shortcut.serverUuid, false);
      }
    },
    [
      clientsByUuid,
      createTerminalWindow,
      desktopPrefs.editorDefaultRootDir,
      openEditorWindow,
      openFilesWindow,
      openMonitorWindow,
    ],
  );

  const handleSendWindowToDesktop = useCallback(
    (windowId: string) => {
      const win = windowsRef.current.find((w) => w.id === windowId);
      if (!win || win.appId === "settings") return;
      if (win.appId === "monitor") {
        const uuid = win.monitorServers?.[0];
        if (!uuid) return;
        const client = clientsByUuid.get(uuid);
        handleCreateDesktopShortcut({
          kind: "monitor",
          label: `${client?.name || uuid} (${t("terminal.desktop.app_monitor", "资源监控")})`,
          serverUuid: uuid,
          serverName: client?.name,
          serverOs: client?.os,
        });
        return;
      }
      if (!win.serverUuid) return;
      const client = clientsByUuid.get(win.serverUuid);
      if (win.appId === "terminal") {
        const termState = terminalWinStatesRef.current[win.id];
        const activeTabId = termState
          ? findLeaf(termState.paneTree, termState.activePaneId)?.activeTabId
          : null;
        const cwd = activeTabId ? tabShellInfoRef.current[activeTabId]?.cwd : undefined;
        handleCreateDesktopShortcut({
          kind: "terminal",
          label: cwd && cwd !== "/" ? `${client?.name || win.serverName} (${cwd.split("/").pop()})` : (client?.name || win.serverName || win.title),
          serverUuid: win.serverUuid,
          serverName: client?.name || win.serverName,
          serverOs: client?.os || win.serverOs,
          path: cwd,
        });
      } else if (win.appId === "files") {
        const path = win.title?.startsWith("/") ? win.title : win.initialCwd || "/";
        handleCreateDesktopShortcut({
          kind: "folder",
          label: path === "/" ? `${client?.name || win.serverName} (/)` : (path.split("/").filter(Boolean).pop() || path),
          serverUuid: win.serverUuid,
          serverName: client?.name || win.serverName,
          serverOs: client?.os || win.serverOs,
          path,
        });
      } else if (win.appId === "editor") {
        const activePath = win.subtitle?.startsWith("/") ? win.subtitle : undefined;
        if (activePath) {
          handleCreateDesktopShortcut({
            kind: "file",
            label: activePath.split("/").pop() || win.title,
            serverUuid: win.serverUuid,
            serverName: client?.name || win.serverName,
            serverOs: client?.os || win.serverOs,
            path: activePath,
          });
        } else {
          handleCreateDesktopShortcut({
            kind: "editor",
            label: `${client?.name || win.serverName} (${t("terminal.desktop.app_editor", "文件编辑器")})`,
            serverUuid: win.serverUuid,
            serverName: client?.name || win.serverName,
            serverOs: client?.os || win.serverOs,
            path: win.initialCwd || desktopPrefs.editorDefaultRootDir || "/",
          });
        }
      }
    },
    [clientsByUuid, desktopPrefs.editorDefaultRootDir, handleCreateDesktopShortcut, t],
  );

  // Load client list once & auto-open terminal when /terminal?uuid=...
  useEffect(() => {
    let mounted = true;
    setClientsLoading(true);
    fetch("/api/admin/client/list")
      .then((res) => {
        if (!res.ok) throw new Error(`Failed to load clients (${res.status})`);
        return res.json();
      })
      .then((data: unknown) => {
        if (!mounted) return;
        const list = Array.isArray(data) ? (data as TerminalClient[]) : [];
        setClients(list);
        setClientsLoading(false);

        const initialUuid = initialUuidRef.current;
        if (initialUuid && !autoOpenedInitialUuidRef.current) {
          autoOpenedInitialUuidRef.current = true;
          const client = list.find((c) => c.uuid === initialUuid);
          if (client) {
            createTerminalWindow(client);
          } else if (list.length === 0) {
            toast.error(t("terminal.no_active_connection"));
          }
        }
      })
      .catch((error) => {
        if (mounted) {
          console.error("Failed to load clients:", error);
          toast.error(t("terminal.clients_load_failed", "Failed to load servers"));
        }
      })
      .finally(() => {
        if (mounted) setClientsLoading(false);
      });
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Terminal session callbacks
  const handleApiChange = useCallback((tabId: string, api: TerminalSessionApi | null) => {
    if (api) sessionApisRef.current.set(tabId, api);
    else sessionApisRef.current.delete(tabId);
  }, []);

  const handleLatencyChange = useCallback((tabId: string, latencyMs: number | null) => {
    setTabLatencies((current) => {
      if (latencyMs === null) {
        if (!(tabId in current)) return current;
        const next = { ...current };
        delete next[tabId];
        return next;
      }
      if (current[tabId] === latencyMs) return current;
      return { ...current, [tabId]: latencyMs };
    });
  }, []);

  const handleTitleChange = useCallback((tabId: string, terminalTitle: string) => {
    const normalized = terminalTitle.trim();
    const current = terminalTabsRef.current.find((tab) => tab.id === tabId);
    if (!current || (current.terminalTitle ?? "") === normalized) return;
    setTerminalTabs((prev) =>
      prev.map((tab) => (tab.id === tabId ? { ...tab, terminalTitle: normalized } : tab)),
    );
  }, []);

  const handleShellInfoChange = useCallback((tabId: string, info: TerminalShellInfo) => {
    setTabShellInfo((current) => ({ ...current, [tabId]: info }));
  }, []);

  // Helper to update a single terminal window's local state
  const updateTermWin = useCallback(
    (winId: string, updater: (prev: TerminalWindowState) => TerminalWindowState) => {
      setTerminalWinStates((prev) => {
        const current = prev[winId];
        if (!current) return prev;
        return { ...prev, [winId]: updater(current) };
      });
    },
    [],
  );

  // Keep terminal window frame title synced with active tab
  useEffect(() => {
    setWindows((prev) => {
      let changed = false;
      const next = prev.map((win) => {
        if (win.appId !== "terminal") return win;
        const state = terminalWinStates[win.id];
        if (!state) return win;
        const leaf = findLeaf(state.paneTree, state.activePaneId) ?? collectLeaves(state.paneTree)[0];
        const tab = leaf?.activeTabId
          ? terminalTabs.find((item) => item.id === leaf.activeTabId)
          : undefined;
        if (!tab) {
          const fallbackTitle = t("terminal.desktop.app_terminal", "终端");
          if (win.title === fallbackTitle && !win.serverName) return win;
          changed = true;
          return { ...win, title: fallbackTitle, serverName: undefined, serverOs: undefined, serverUuid: undefined };
        }
        const client = clientsByUuid.get(tab.uuid);
        const smartTitle = formatSmartTabTitle({
          tab,
          serverName: client?.name,
          shellInfo: tabShellInfo[tab.id],
          singleServerMode: true,
        });
        const serverName = client?.name || tab.title;
        const serverOs = client?.os;
        if (
          win.title === smartTitle &&
          win.serverName === serverName &&
          win.serverOs === serverOs &&
          win.serverUuid === tab.uuid
        ) {
          return win;
        }
        changed = true;
        return {
          ...win,
          title: smartTitle,
          subtitle: tabShellInfo[tab.id]?.cwd || serverName,
          serverUuid: tab.uuid,
          serverName,
          serverOs,
        };
      });
      return changed ? next : prev;
    });
  }, [clientsByUuid, t, tabShellInfo, terminalTabs, terminalWinStates]);

  // Terminal pane operations
  const openClientInTerminalWindow = useCallback(
    (winId: string, client: TerminalClient, paneId?: string) => {
      const tab = createTab(client, undefined, t("terminal.server", "Server"));
      setTerminalTabs((prev) => [...prev, tab]);
      updateTermWin(winId, (state) => {
        const targetPane = paneId || state.activePaneId || collectLeaves(state.paneTree)[0]?.id || "";
        const nextTree = appendTabToLeaf(state.paneTree, targetPane, tab.id, true);
        const owner = findLeafByTabId(nextTree, tab.id);
        return {
          ...state,
          paneTree: nextTree,
          activePaneId: owner?.id ?? state.activePaneId,
          serverMenuPaneId: null,
        };
      });
    },
    [t, updateTermWin],
  );

  const duplicateTabInWindow = useCallback(
    (winId: string, tabId: string) => {
      const source = terminalTabsRef.current.find((item) => item.id === tabId);
      if (!source) return;
      const duplicate: TerminalTab = {
        ...source,
        id: createTabId(),
        terminalTitle: undefined,
        color: null,
        requestId: undefined,
      };
      setTerminalTabs((prev) => [...prev, duplicate]);
      updateTermWin(winId, (state) => {
        const nextTree = insertTabAfterInLeaf(state.paneTree, tabId, duplicate.id, true);
        const owner = findLeafByTabId(nextTree, duplicate.id);
        return {
          ...state,
          paneTree: nextTree,
          activePaneId: owner?.id ?? state.activePaneId,
        };
      });
    },
    [updateTermWin],
  );

  const splitPaneInWindow = useCallback(
    (winId: string, paneId: string, zone: SplitZone, sourceTabId?: string) => {
      const state = terminalWinStatesRef.current[winId];
      if (!state) return;
      const leaf = findLeaf(state.paneTree, paneId) ?? findLeaf(state.paneTree, state.activePaneId);
      if (!leaf) return;
      const baseTabId = sourceTabId ?? leaf.activeTabId ?? leaf.tabIds[0];
      const source = baseTabId ? terminalTabsRef.current.find((item) => item.id === baseTabId) : undefined;
      if (!source) {
        updateTermWin(winId, (s) => ({ ...s, serverMenuPaneId: leaf.id }));
        return;
      }
      const newTab: TerminalTab = {
        ...source,
        id: createTabId(),
        terminalTitle: undefined,
        color: null,
        requestId: undefined,
      };
      setTerminalTabs((prev) => [...prev, newTab]);
      updateTermWin(winId, (s) => {
        const { tree: nextTree, newPaneId } = splitLeafWithTab(s.paneTree, leaf.id, zone, newTab.id);
        return { ...s, paneTree: nextTree, activePaneId: newPaneId };
      });
      fitSessionsInWindow(winId);
    },
    [fitSessionsInWindow, updateTermWin],
  );

  const closeTabsInWindow = useCallback(
    (winId: string, ids: string[]) => {
      if (ids.length === 0) return;
      const remove = new Set(ids);
      setTerminalTabs((prev) => prev.filter((tab) => !remove.has(tab.id)));
      setTabLatencies((prev) => {
        const next = { ...prev };
        for (const id of remove) delete next[id];
        return next;
      });
      setTabShellInfo((prev) => {
        const next = { ...prev };
        for (const id of remove) delete next[id];
        return next;
      });
      updateTermWin(winId, (s) => {
        const nextTree = removeTabsFromTree(s.paneTree, remove);
        const leaves = collectLeaves(nextTree);
        const nextActive = leaves.some((l) => l.id === s.activePaneId)
          ? s.activePaneId
          : leaves[0]?.id ?? s.activePaneId;
        return {
          ...s,
          paneTree: nextTree,
          activePaneId: nextActive,
          editingTabId: s.editingTabId && remove.has(s.editingTabId) ? null : s.editingTabId,
        };
      });
      fitSessionsInWindow(winId);
    },
    [fitSessionsInWindow, updateTermWin],
  );

  const closeTabModeInWindow = useCallback(
    (winId: string, tabId: string, mode: CloseMode, paneId?: string) => {
      const state = terminalWinStatesRef.current[winId];
      if (!state) return;
      const leaf = paneId
        ? findLeaf(state.paneTree, paneId)
        : findLeafByTabId(state.paneTree, tabId);
      const scopedIds = leaf ? leaf.tabIds : [];
      const index = scopedIds.indexOf(tabId);
      if (index < 0) return;
      if (mode === "current") closeTabsInWindow(winId, [tabId]);
      else if (mode === "left") closeTabsInWindow(winId, scopedIds.slice(0, index));
      else if (mode === "right") closeTabsInWindow(winId, scopedIds.slice(index + 1));
      else closeTabsInWindow(winId, scopedIds.filter((id) => id !== tabId));
    },
    [closeTabsInWindow],
  );

  const exportTabText = useCallback((tabId: string) => {
    const api = sessionApisRef.current.get(tabId);
    const tab = terminalTabsRef.current.find((item) => item.id === tabId);
    if (!api || !tab) return;
    const text = api.exportText();
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${tab.title || "terminal"}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.txt`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  }, []);

  // Cross-window tab transfer (NEVER unmounts TerminalSession!)
  const moveTabBetweenWindows = useCallback(
    (
      tabId: string,
      sourceWinId: string,
      targetWinId: string,
      targetPaneId: string,
      zone: DropZone,
      insertBeforeTabId?: string | null,
    ) => {
      if (sourceWinId === targetWinId) {
        updateTermWin(sourceWinId, (s) => {
          const { tree: nextTree, activePaneId } = moveTabAcrossPanes(
            s.paneTree,
            tabId,
            targetPaneId,
            zone,
            insertBeforeTabId,
          );
          return { ...s, paneTree: nextTree, activePaneId };
        });
        fitSessionsInWindow(sourceWinId);
        return;
      }

      const sourceState = terminalWinStatesRef.current[sourceWinId];
      const targetState = terminalWinStatesRef.current[targetWinId];
      if (!sourceState || !targetState) return;

      const sourceRemainingLeaves = collectLeaves(
        removeTabsFromTree(sourceState.paneTree, new Set([tabId])),
      );
      const sourceWillBeEmpty = sourceRemainingLeaves.every((l) => l.tabIds.length === 0);

      setTerminalWinStates((prev) => {
        const curSrc = prev[sourceWinId];
        const curDst = prev[targetWinId];
        if (!curSrc || !curDst) return prev;

        let nextDstTree = curDst.paneTree;
        let nextDstActivePane = targetPaneId;
        if (zone === "center" || zone === "tabbar") {
          nextDstTree = updateLeaf(nextDstTree, targetPaneId, (leaf) => {
            const filtered = leaf.tabIds.filter((id) => id !== tabId);
            const nextIds =
              insertBeforeTabId && filtered.includes(insertBeforeTabId)
                ? [
                    ...filtered.slice(0, filtered.indexOf(insertBeforeTabId)),
                    tabId,
                    ...filtered.slice(filtered.indexOf(insertBeforeTabId)),
                  ]
                : [...filtered, tabId];
            return { ...leaf, tabIds: nextIds, activeTabId: tabId };
          });
          nextDstTree = normalizePaneTree(nextDstTree);
        } else {
          const splitRes = splitLeafWithTab(nextDstTree, targetPaneId, zone, tabId);
          nextDstTree = normalizePaneTree(splitRes.tree);
          nextDstActivePane = splitRes.newPaneId;
        }

        const next = {
          ...prev,
          [targetWinId]: {
            ...curDst,
            paneTree: nextDstTree,
            activePaneId: nextDstActivePane,
          },
        };

        if (sourceWillBeEmpty) {
          delete next[sourceWinId];
        } else {
          const nextSrcTree = removeTabsFromTree(curSrc.paneTree, new Set([tabId]));
          const srcLeaves = collectLeaves(nextSrcTree);
          next[sourceWinId] = {
            ...curSrc,
            paneTree: nextSrcTree,
            activePaneId: srcLeaves.some((l) => l.id === curSrc.activePaneId)
              ? curSrc.activePaneId
              : srcLeaves[0]?.id ?? curSrc.activePaneId,
          };
        }
        return next;
      });

      if (sourceWillBeEmpty) {
        setWindows((prev) => bringWindowToFront(prev.filter((w) => w.id !== sourceWinId), targetWinId));
      } else {
        focusWindow(targetWinId);
      }

      window.setTimeout(() => {
        fitSessionsInWindow(targetWinId);
        if (!sourceWillBeEmpty) fitSessionsInWindow(sourceWinId);
        sessionApisRef.current.get(tabId)?.terminal.focus();
      }, 60);
    },
    [fitSessionsInWindow, focusWindow, updateTermWin],
  );

  // Detach a terminal tab into a brand-new standalone window (NEVER unmounts TerminalSession!)
  const detachTabToNewWindow = useCallback(
    (tabId: string, sourceWinId: string, clientX: number, clientY: number) => {
      const sourceState = terminalWinStatesRef.current[sourceWinId];
      if (!sourceState) return;
      const sourceTabCount = collectLeaves(sourceState.paneTree).reduce(
        (sum, leaf) => sum + leaf.tabIds.length,
        0,
      );
      if (sourceTabCount <= 1) return;

      const tab = terminalTabsRef.current.find((item) => item.id === tabId);
      const client = tab ? clientsByUuid.get(tab.uuid) : undefined;
      const newWinId = createWindowId("terminal");
      const newState = createInitialTerminalWindowState(tabId);
      const baseW = Math.min(820, Math.max(APP_MIN_SIZES.terminal.width, viewport.width - 64));
      const baseH = Math.min(520, Math.max(APP_MIN_SIZES.terminal.height, viewport.height - TASKBAR_HEIGHT - 64));
      const rect: WindowRect = {
        x: Math.max(12, Math.min(viewport.width - baseW - 12, Math.round(clientX - baseW * 0.35))),
        y: Math.max(12, Math.min(viewport.height - TASKBAR_HEIGHT - baseH - 12, Math.round(clientY - 24))),
        width: baseW,
        height: baseH,
      };

      setTerminalWinStates((prev) => {
        const curSrc = prev[sourceWinId];
        if (!curSrc) return prev;
        const nextSrcTree = removeTabsFromTree(curSrc.paneTree, new Set([tabId]));
        const srcLeaves = collectLeaves(nextSrcTree);
        return {
          ...prev,
          [sourceWinId]: {
            ...curSrc,
            paneTree: nextSrcTree,
            activePaneId: srcLeaves.some((l) => l.id === curSrc.activePaneId)
              ? curSrc.activePaneId
              : srcLeaves[0]?.id ?? curSrc.activePaneId,
          },
          [newWinId]: newState,
        };
      });

      const newWin: DesktopWindow = {
        id: newWinId,
        appId: "terminal",
        title: client?.name || tab?.title || t("terminal.desktop.app_terminal", "终端"),
        serverUuid: tab?.uuid,
        serverName: client?.name,
        serverOs: client?.os,
        rect,
        maximized: isNarrow,
        minimized: false,
        pinned: false,
        zIndex: nextZIndex(windowsRef.current),
        openedAt: Date.now(),
      };
      setWindows((prev) => [...prev, newWin]);

      window.setTimeout(() => {
        fitSessionsInWindow(newWinId);
        fitSessionsInWindow(sourceWinId);
        sessionApisRef.current.get(tabId)?.terminal.focus();
      }, 80);
    },
    [clientsByUuid, fitSessionsInWindow, isNarrow, t, viewport.height, viewport.width],
  );

  // Global pointer tracking for cross-window terminal tab dragging
  useEffect(() => {
    if (!draggingTabId) {
      setDragHoverTarget(null);
      setOverDetachZone(false);
      return;
    }
    const handlePointerMove = (event: PointerEvent) => {
      lastPointerRef.current = { x: event.clientX, y: event.clientY };
      const elems = document.elementsFromPoint(event.clientX, event.clientY);
      const isDetach = elems.some(
        (el) => el instanceof Element && el.closest("[data-terminal-detach-zone]"),
      );
      setOverDetachZone(isDetach);
      if (isDetach) {
        setDragHoverTarget(null);
        return;
      }
      const srcTabCount = dragSourceWindowId && terminalWinStatesRef.current[dragSourceWindowId]
        ? collectLeaves(terminalWinStatesRef.current[dragSourceWindowId].paneTree).reduce(
            (sum, l) => sum + l.tabIds.length,
            0,
          )
        : 0;
      const nextTarget = resolveHoverTargetAtPoint(
        event.clientX,
        event.clientY,
        dragSourcePaneId,
        draggingTabId,
        desktopRef.current,
        srcTabCount === 1 ? dragSourceWindowId : null,
      );
      setDragHoverTarget((prev) => {
        if (
          prev?.windowId === nextTarget?.windowId &&
          prev?.paneId === nextTarget?.paneId &&
          prev?.zone === nextTarget?.zone &&
          prev?.insertBeforeTabId === nextTarget?.insertBeforeTabId
        ) {
          return prev;
        }
        return nextTarget;
      });
    };
    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    return () => window.removeEventListener("pointermove", handlePointerMove);
  }, [dragSourcePaneId, dragSourceWindowId, draggingTabId]);

  const resetTabDrag = useCallback(() => {
    setDraggingTabId(null);
    setDragSourceWindowId(null);
    setDragSourcePaneId(null);
    setDragHoverTarget(null);
    setOverDetachZone(false);
  }, []);

  const handleGlobalDragStart = useCallback((event: DragStartEvent) => {
    if (event.active.data.current?.type !== "terminal-tab") return;
    setDraggingTabId(String(event.active.id));
    setDragSourceWindowId((event.active.data.current?.windowId as string | undefined) ?? null);
    setDragSourcePaneId((event.active.data.current?.paneId as string | undefined) ?? null);
  }, []);

  const handleGlobalDragEnd = useCallback(
    (event: DragEndEvent) => {
      const tabId = String(event.active.id);
      const srcWinId =
        (event.active.data.current?.windowId as string | undefined) ?? dragSourceWindowId;
      const srcPaneId =
        (event.active.data.current?.paneId as string | undefined) ?? dragSourcePaneId;
      const hover = dragHoverRef.current;
      const wantDetach = overDetachZoneRef.current;
      const { x, y } = lastPointerRef.current;
      resetTabDrag();

      if (!srcWinId || !srcPaneId) return;

      if (wantDetach) {
        detachTabToNewWindow(tabId, srcWinId, x, y);
        return;
      }

      if (hover && hover.windowId) {
        if (hover.windowId === srcWinId && hover.paneId === srcPaneId && hover.zone === "tabbar") {
          const overId = event.over ? String(event.over.id) : null;
          const overPaneId = (event.over?.data.current?.paneId as string | undefined) ?? null;
          if (overId && overId !== tabId && overPaneId === srcPaneId) {
            updateTermWin(srcWinId, (s) => ({
              ...s,
              paneTree: reorderTabInLeaf(s.paneTree, srcPaneId, tabId, overId),
            }));
          } else if (hover.insertBeforeTabId && hover.insertBeforeTabId !== tabId) {
            updateTermWin(srcWinId, (s) => ({
              ...s,
              paneTree: reorderTabInLeaf(s.paneTree, srcPaneId, tabId, hover.insertBeforeTabId!),
            }));
          }
          return;
        }
        moveTabBetweenWindows(
          tabId,
          srcWinId,
          hover.windowId,
          hover.paneId,
          hover.zone,
          hover.zone === "tabbar" ? hover.insertBeforeTabId : null,
        );
        return;
      }

      // Dropped outside any terminal window -> detach to a new standalone terminal window!
      detachTabToNewWindow(tabId, srcWinId, x, y);
    },
    [detachTabToNewWindow, dragSourcePaneId, dragSourceWindowId, moveTabBetweenWindows, resetTabDrag, updateTermWin],
  );

  // Scoped terminal keyboard shortcuts (ONLY active when a terminal window is focused!)
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        startMenuOpen ||
        document.querySelector(
          ".km-guide-content, .km-recoverable-sessions-dialog, [role='alertdialog']",
        )
      ) {
        return;
      }
      const focusedId = focusedWindowIdRef.current;
      if (!focusedId) return;
      const focusedWin = windowsRef.current.find((w) => w.id === focusedId);
      if (!focusedWin || focusedWin.appId !== "terminal" || focusedWin.minimized) return;

      const state = terminalWinStatesRef.current[focusedId];
      if (!state) return;

      const ctrlShift = event.ctrlKey && event.shiftKey && !event.altKey && !event.metaKey;
      const ctrlAlt = event.ctrlKey && event.altKey && !event.shiftKey && !event.metaKey;

      if (ctrlAlt && event.code === "KeyT") {
        event.preventDefault();
        const leaf = findLeaf(state.paneTree, state.activePaneId) ?? collectLeaves(state.paneTree)[0];
        if (leaf?.activeTabId) duplicateTabInWindow(focusedId, leaf.activeTabId);
        else updateTermWin(focusedId, (s) => ({ ...s, serverMenuPaneId: leaf?.id ?? null }));
        return;
      }
      if (ctrlAlt && event.code === "KeyW") {
        event.preventDefault();
        const leaf = findLeaf(state.paneTree, state.activePaneId);
        if (leaf?.activeTabId) closeTabModeInWindow(focusedId, leaf.activeTabId, "current", leaf.id);
        return;
      }
      if (ctrlAlt && (event.code === "ArrowRight" || event.code === "ArrowLeft")) {
        event.preventDefault();
        const leaf = findLeaf(state.paneTree, state.activePaneId);
        if (leaf && leaf.tabIds.length > 1) {
          const curIdx = leaf.activeTabId ? Math.max(0, leaf.tabIds.indexOf(leaf.activeTabId)) : 0;
          const dir = event.code === "ArrowRight" ? 1 : -1;
          const nextTab = leaf.tabIds[(curIdx + dir + leaf.tabIds.length) % leaf.tabIds.length];
          updateTermWin(focusedId, (s) => ({
            ...s,
            paneTree: updateLeaf(s.paneTree, leaf.id, (l) => ({ ...l, activeTabId: nextTab })),
          }));
        }
        return;
      }
      if (ctrlAlt && event.code === "KeyK") {
        event.preventDefault();
        const leaf = findLeaf(state.paneTree, state.activePaneId);
        if (leaf?.activeTabId) {
          const api = sessionApisRef.current.get(leaf.activeTabId);
          api?.terminal.clear();
          api?.terminal.focus();
        }
        return;
      }
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.code === "Enter") {
        event.preventDefault();
        toggleMaximizeWindow(focusedId);
        return;
      }
      if (ctrlShift && (event.code === "KeyF" || event.key.toLowerCase() === "f")) {
        event.preventDefault();
        updateTermWin(focusedId, (s) => ({ ...s, searchOpen: true }));
        return;
      }
      if (ctrlAlt) {
        const index = getTabShortcutIndex(event);
        const leaf = findLeaf(state.paneTree, state.activePaneId);
        if (leaf && index >= 0 && index < leaf.tabIds.length) {
          event.preventDefault();
          const targetTabId = leaf.tabIds[index];
          updateTermWin(focusedId, (s) => ({
            ...s,
            paneTree: updateLeaf(s.paneTree, leaf.id, (l) => ({ ...l, activeTabId: targetTabId })),
          }));
          return;
        }
      }
      if (ctrlShift) {
        const index = getTabShortcutIndex(event);
        if (index >= 0 && index < orderedClients.length) {
          event.preventDefault();
          openClientInTerminalWindow(focusedId, orderedClients[index]);
          return;
        }
      }
      if (
        event.altKey &&
        event.shiftKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"].includes(event.code)
      ) {
        event.preventDefault();
        const zone: SplitZone =
          event.code === "ArrowRight"
            ? "right"
            : event.code === "ArrowLeft"
              ? "left"
              : event.code === "ArrowDown"
                ? "bottom"
                : "top";
        splitPaneInWindow(focusedId, state.activePaneId, zone);
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [
    closeTabModeInWindow,
    duplicateTabInWindow,
    openClientInTerminalWindow,
    orderedClients,
    splitPaneInWindow,
    startMenuOpen,
    toggleMaximizeWindow,
    updateTermWin,
  ]);

  // Recoverable sessions handlers
  const recoverableSessionGroups = useMemo<RecoverableSessionGroup[]>(() => {
    const groups = new Map<string, RecoverableSessionGroup>();
    for (const session of recoverableSessions) {
      const existing = groups.get(session.uuid);
      if (existing) existing.count += 1;
      else {
        const client = clientsByUuid.get(session.uuid);
        groups.set(session.uuid, {
          uuid: session.uuid,
          name: client?.name || session.uuid || t("terminal.server", "Server"),
          count: 1,
        });
      }
    }
    return Array.from(groups.values());
  }, [clientsByUuid, recoverableSessions, t]);

  const showRecoverableDialog =
    recoverableDialogOpen && !clientsLoading && recoverableSessions.length > 0;

  const handleTerminateRecoverableSessions = useCallback(async () => {
    if (recoverableSubmitting) return;
    setRecoverableSubmitting(true);
    try {
      const requestIds = recoverableSessions.map((s) => s.request_id);
      if (requestIds.length > 0) {
        await call("admin:terminateTerminalSessions", { request_ids: requestIds });
      }
      setRecoverableSessions([]);
      setRecoverableDialogOpen(false);
    } catch {
      toast.error(t("terminal.recoverable.terminate_failed", "结束会话失败，请重试"));
    } finally {
      setRecoverableSubmitting(false);
    }
  }, [call, recoverableSessions, recoverableSubmitting, t]);

  const handleTerminateSingleRecoverable = useCallback(
    async (requestId: string) => {
      try {
        await call("admin:terminateTerminalSessions", { request_ids: [requestId] });
        setRecoverableSessions((prev) => prev.filter((s) => s.request_id !== requestId));
      } catch {
        toast.error(t("terminal.recoverable.terminate_failed", "结束会话失败，请重试"));
      }
    },
    [call, t],
  );

  const handleRecoverSingleIntoWindow = useCallback(
    (winId: string, paneId: string, session: RecoverableTerminalSession) => {
      const client: TerminalClient = clientsByUuid.get(session.uuid) ?? {
        uuid: session.uuid,
        name: session.uuid,
        os: "",
      };
      const newTab = createTab(
        client,
        undefined,
        t("terminal.server", "Server"),
        session.request_id,
      );
      setTerminalTabs((prev) => [...prev, newTab]);
      updateTermWin(winId, (s) => ({
        ...s,
        paneTree: appendTabToLeaf(s.paneTree, paneId, newTab.id),
        activePaneId: paneId,
      }));
      setWindows((prev) =>
        prev.map((w) =>
          w.id === winId
            ? {
                ...w,
                title: client.name || client.uuid,
                subtitle: client.os || undefined,
                serverUuid: client.uuid,
                serverName: client.name,
                serverOs: client.os,
              }
            : w,
        ),
      );
      setRecoverableSessions((prev) =>
        prev.filter((s) => s.request_id !== session.request_id),
      );
    },
    [clientsByUuid, t, updateTermWin],
  );

  const handleRecoverSessions = useCallback(async () => {
    if (recoverableSubmitting) return;
    setRecoverableSubmitting(true);
    try {
      let targetSessions = recoverableSessions;
      try {
        const latest = await call<undefined, RecoverableTerminalSession[]>(
          "admin:listRecoverableTerminalSessions",
        );
        if (Array.isArray(latest)) {
          const expectedIds = new Set(recoverableSessions.map((s) => s.request_id));
          targetSessions = latest.filter((s) => expectedIds.has(s.request_id));
        }
      } catch {
        // Fallback to cached list
      }
      if (targetSessions.length === 0) {
        setRecoverableSessions([]);
        setRecoverableDialogOpen(false);
        toast.info(t("terminal.recoverable.none_left", "可恢复的会话已在其他标签页处理或已过期"));
        return;
      }
      const newTabs = targetSessions.map((session) => {
        const client: TerminalClient = clientsByUuid.get(session.uuid) ?? {
          uuid: session.uuid,
          name: session.uuid,
          os: "",
        };
        return createTab(client, undefined, t("terminal.server", "Server"), session.request_id);
      });
      const winId = createWindowId("terminal");
      const firstId = newTabs[0].id;
      const leaf = createLeafPane(newTabs.map((item) => item.id), firstId);
      setTerminalTabs((prev) => [...prev, ...newTabs]);
      setTerminalWinStates((prev) => ({
        ...prev,
        [winId]: {
          ...createInitialTerminalWindowState(),
          paneTree: leaf,
          activePaneId: leaf.id,
        },
      }));
      const rect = computeCascadeRect(
        "terminal",
        windowsRef.current.filter((w) => w.appId === "terminal").length,
        viewport.width,
        viewport.height,
        desktopPrefs.rememberWindowBounds ? savedBoundsRef.current.terminal : null,
        TASKBAR_HEIGHT,
      );
      setWindows((prev) => [
        ...prev,
        {
          id: winId,
          appId: "terminal",
          title: newTabs[0].title,
          serverUuid: newTabs[0].uuid,
          serverName: newTabs[0].title,
          rect,
          maximized: isNarrow,
          minimized: false,
          pinned: false,
          zIndex: nextZIndex(prev),
          openedAt: Date.now(),
        },
      ]);
      setRecoverableSessions([]);
      setRecoverableDialogOpen(false);
    } finally {
      setRecoverableSubmitting(false);
    }
  }, [
    call,
    clientsByUuid,
    desktopPrefs.rememberWindowBounds,
    isNarrow,
    recoverableSessions,
    recoverableSubmitting,
    t,
    viewport.height,
    viewport.width,
  ]);

  // Map every tabId -> owning leaf + window (for top-level PersistentSessionPortal!)
  const tabOwnershipMap = useMemo(() => {
    const map = new Map<string, { win: DesktopWindow; leaf: TerminalPaneLeaf }>();
    for (const win of windows) {
      if (win.appId !== "terminal") continue;
      const state = terminalWinStates[win.id];
      if (!state) continue;
      for (const leaf of collectLeaves(state.paneTree)) {
        for (const tabId of leaf.tabIds) {
          map.set(tabId, { win, leaf });
        }
      }
    }
    return map;
  }, [terminalWinStates, windows]);

  // Compute dragging tab preview + whether to show the "detach to new window" drop bar
  const draggingTab = draggingTabId
    ? terminalTabs.find((tab) => tab.id === draggingTabId)
    : undefined;
  const draggingClient = draggingTab ? clientsByUuid.get(draggingTab.uuid) : undefined;
  const sourceTabCount = dragSourceWindowId && terminalWinStates[dragSourceWindowId]
    ? collectLeaves(terminalWinStates[dragSourceWindowId].paneTree).reduce(
        (sum, l) => sum + l.tabIds.length,
        0,
      )
    : 0;
  const showDetachBar = Boolean(draggingTabId && sourceTabCount > 1);

  const backgroundUrl = terminalSettings.backgroundUrl.trim();
  const hasBackground = Boolean(backgroundUrl);
  const snapRect =
    snapPreview && !isNarrow
      ? getSnapRect(snapPreview, viewport.width, viewport.height, TASKBAR_HEIGHT)
      : null;

  const focusedWinObj = focusedWindowId
    ? windows.find((w) => w.id === focusedWindowId)
    : null;
  const isEditingAnyTab = Object.values(terminalWinStates).some((s) => Boolean(s.editingTabId));
  const anySettingsOpen = windows.some((w) => w.appId === "settings" && !w.minimized);

  return (
    <div
      ref={desktopRef}
      data-komari-desktop="true"
      data-desktop-suspend-blur={desktopPrefs.suspendBlurWhileDragging ? "true" : undefined}
      className="km-terminal-shell fixed inset-0 h-screen w-screen overflow-hidden bg-[#0b0c0f] text-[#cccccc]"
      style={{
        "--xterm-padding": `${DEFAULT_TERMINAL_PADDING}px`,
        "--xterm-font-family": terminalSettings.fontFamily,
      } as React.CSSProperties}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          if (!event.ctrlKey && !event.metaKey && !event.shiftKey) {
            setDesktopIconClearSignal((prev) => prev + 1);
          }
          setDesktopContextMenu(null);
        }
      }}
      onContextMenu={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        setDesktopContextMenu({
          x: event.clientX,
          y: event.clientY,
          itemId: null,
        });
      }}
    >
      {/* Subtle Ambient Base Gradient when no custom wallpaper */}
      {!hasBackground && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 bg-[radial-gradient(ellipse_80%_60%_at_18%_12%,rgba(45,105,158,0.18),transparent_60%),radial-gradient(ellipse_70%_55%_at_85%_88%,rgba(28,64,105,0.22),transparent_65%),linear-gradient(180deg,#0c0e13_0%,#090a0d_100%)]"
        />
      )}

      {/* Single Shared Wallpaper Layer (Image or Video — never duplicated!) */}
      {hasBackground && (
        <TerminalBackgroundMedia
          url={backgroundUrl}
          offsetX={terminalSettings.backgroundOffsetX}
          offsetY={terminalSettings.backgroundOffsetY}
          scale={terminalSettings.backgroundScale}
          opacity={terminalSettings.backgroundOpacity}
          blur={terminalSettings.backgroundBlur}
        />
      )}

      {/* Desktop Draggable App Icons, User Shortcuts & Right-Click Menu */}
      <DesktopIcons
        visible={desktopPrefs.showDesktopIcons}
        showCheckboxes={desktopPrefs.filesShowCheckboxes}
        shortcuts={desktopPrefs.desktopShortcuts}
        positions={desktopPrefs.desktopIconPositions}
        snapToGrid={desktopPrefs.desktopIconsSnapToGrid}
        viewportWidth={viewport.width}
        viewportHeight={viewport.height}
        reducedMotion={reducedMotion}
        contextMenu={desktopContextMenu}
        onContextMenuChange={setDesktopContextMenu}
        onPositionsChange={handleDesktopIconPositionsChange}
        onToggleShowIcons={handleToggleShowDesktopIcons}
        onToggleSnapToGrid={handleToggleDesktopIconsSnap}
        onLaunch={(appId) => handleLaunchApp(appId)}
        onLaunchShortcut={handleLaunchDesktopShortcut}
        onRenameShortcut={handleRenameDesktopShortcut}
        onDeleteShortcuts={handleDeleteDesktopShortcuts}
        onPreloadApp={handlePreloadApp}
        clearSelectionSignal={desktopIconClearSignal}
        desktopSurfaceRef={desktopRef}
      />

      {/* HTTPS Warning Callout */}
      <TerminalNotices
        httpsCalloutOpen={httpsCalloutOpen}
        onDismissHttpsCallout={() => setHttpsCalloutOpen(false)}
      />

      {/* Snap Preview Overlay */}
      <AnimatePresence initial={false}>
        {snapRect && (
          <motion.div
            key="snap-preview"
            data-snap-preview={snapPreview ?? ""}
            initial={{ opacity: 0, scale: 0.985 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.985 }}
            transition={{ duration: reducedMotion ? 0 : 0.14 }}
            style={{
              left: snapRect.x + 6,
              top: snapRect.y + 6,
              width: snapRect.width - 12,
              height: snapRect.height - 12,
            }}
            className="pointer-events-none fixed z-[8000] rounded-[12px] border border-[#55a7e0]/65 bg-[#55a7e0]/16 shadow-[0_0_24px_rgba(85,167,224,0.25)] backdrop-blur-[6px]"
          />
        )}
      </AnimatePresence>

      {/* Detach-to-New-Window Drop Bar (visible while dragging a terminal tab out of a multi-tab / maximized window) */}
      <AnimatePresence initial={false}>
        {showDetachBar && (
          <motion.div
            key="terminal-detach-bar"
            data-terminal-detach-zone="true"
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -16 }}
            transition={MOTION_SPRING.snappy}
            className={`fixed left-1/2 top-3 z-[9200] flex h-10 -translate-x-1/2 items-center gap-2 rounded-full border px-5 text-xs font-medium shadow-2xl backdrop-blur-xl transition-colors ${
              overDetachZone
                ? "border-[#55a7e0] bg-[#007acc]/85 text-white scale-105"
                : "border-white/[0.20] bg-[#16181f]/88 text-neutral-200"
            }`}
          >
            <ExternalLink size={14} />
            <span>{t("terminal.desktop.detach_zone", "拖放到此处独立成新窗口")}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Unified Desktop Window Layer with Shared Cross-Window Terminal Tab DnD */}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={handleGlobalDragStart}
        onDragEnd={handleGlobalDragEnd}
        onDragCancel={resetTabDrag}
      >
        <AnimatePresence initial={false}>
          {windows.map((win) => {
            const stackOrder = stackOrderMap.get(win.id) ?? 0;
            const isFocused = win.id === focusedWindowId;
            const termState = win.appId === "terminal" ? terminalWinStates[win.id] : undefined;
            const activeFileDrop = fileDropHover?.winId === win.id ? fileDropHover : null;

            const isDropEligible = win.appId === "terminal" || win.appId === "editor";
            const handleWinFileDragOver = isDropEligible
              ? (event: DragEvent) => {
                  if (!hasRemoteFileDragData(event.dataTransfer)) return;
                  event.preventDefault();
                  event.stopPropagation();
                  if (event.dataTransfer) {
                    event.dataTransfer.dropEffect = "copy";
                  }
                  setRemoteDropIndicator(null);
                  const payload = getActiveRemoteFileDrag();
                  setFileDropHover((prev) =>
                    prev && prev.winId === win.id && prev.shiftKey === event.shiftKey && prev.payload === payload
                      ? prev
                      : { winId: win.id, shiftKey: event.shiftKey, payload },
                  );
                }
              : undefined;

            const handleWinFileDragLeave = isDropEligible
              ? (event: DragEvent) => {
                  const target = event.currentTarget as HTMLElement | null;
                  if (target && !target.contains(event.relatedTarget as Node | null)) {
                    setFileDropHover((prev) => (prev?.winId === win.id ? null : prev));
                  }
                }
              : undefined;

            const handleWinFileDrop = isDropEligible
              ? (event: DragEvent) => {
                  if (!hasRemoteFileDragData(event.dataTransfer)) return;
                  const payload = readRemoteFileDragData(event.dataTransfer);
                  setFileDropHover(null);
                  clearActiveRemoteFileDrag();
                  if (!payload || payload.files.length === 0) return;
                  event.preventDefault();
                  event.stopPropagation();
                  focusWindow(win.id);

                  if (win.appId === "terminal" && termState) {
                    const leaf = findLeaf(termState.paneTree, termState.activePaneId);
                    const tabId = leaf?.activeTabId;
                    const tab = tabId ? terminalTabsRef.current.find((item) => item.id === tabId) : undefined;
                    const api = tabId ? sessionApisRef.current.get(tabId) : null;
                    if (!api || !tab) return;
                    const client = clientsByUuid.get(tab.uuid);
                    const singleDir = payload.files.length === 1 && payload.files[0].is_dir;
                    if (event.shiftKey && singleDir) {
                      const cdCmd = formatCdCommandForTerminal(
                        payload.files[0].path,
                        client?.os,
                      ).replace(/\r$/, "");
                      api.paste(cdCmd);
                      api.send("\r");
                      toast.success(
                        t("terminal.desktop.drop.cd_done", "已切换目录到 {{path}}", {
                          path: payload.files[0].path,
                        }),
                      );
                    } else {
                      api.paste(`${formatShellPathsForTerminal(payload.files, client?.os)} `);
                      toast.success(
                        t("terminal.desktop.drop.inserted_paths", "已插入 {{count}} 个路径到终端", {
                          count: payload.files.length,
                        }),
                      );
                    }
                    requestAnimationFrame(() => api.terminal.focus());
                    return;
                  }

                  if (win.appId === "editor") {
                    const editableFiles = payload.files.filter((f) => !f.is_dir);
                    if (editableFiles.length === 0) {
                      toast.info(
                        t("terminal.desktop.drop.folder_not_editable", "无法直接在编辑器中打开文件夹"),
                      );
                      return;
                    }
                    if (win.serverUuid && payload.uuid !== win.serverUuid) {
                      const sourceClient = clientsByUuid.get(payload.uuid);
                      if (sourceClient) {
                        const targetWinId = openEditorWindow(sourceClient, {
                          file: editableFiles[0],
                          newWindow: true,
                        });
                        if (targetWinId && editableFiles.length > 1) {
                          setEditorExtras((prev) => ({
                            ...prev,
                            [targetWinId]: {
                              ...prev[targetWinId],
                              openRequest: {
                                id: createRandomId(),
                                file: editableFiles[0],
                                files: editableFiles,
                                line: 1,
                              },
                            },
                          }));
                        }
                      }
                      return;
                    }
                    setEditorExtras((prev) => ({
                      ...prev,
                      [win.id]: {
                        ...prev[win.id],
                        openRequest: {
                          id: createRandomId(),
                          file: editableFiles[0],
                          files: editableFiles,
                          line: 1,
                        },
                      },
                    }));
                  }
                }
              : undefined;

            const dropOverlay = activeFileDrop
              ? (() => {
                  const files = activeFileDrop.payload?.files ?? [];
                  const first = files[0];
                  const count = files.length;
                  const summary = count === 1 && first
                    ? first.name
                    : t("terminal.desktop.drop.item_count", "{{count}} 个项目", { count });
                  const activeTabUuid = win.appId === "terminal" && termState
                    ? terminalTabsRef.current.find(
                        (item) => item.id === findLeaf(termState.paneTree, termState.activePaneId)?.activeTabId,
                      )?.uuid
                    : win.serverUuid;
                  const isCrossServer = Boolean(
                    activeFileDrop.payload?.uuid &&
                      activeTabUuid &&
                      activeFileDrop.payload.uuid !== activeTabUuid,
                  );
                  const singleDir = count === 1 && Boolean(first?.is_dir);
                  const onlyDirs = count > 0 && files.every((f) => f.is_dir);
                  const isWarn = win.appId === "editor" && onlyDirs;
                  return (
                    <div
                      data-drop-overlay={win.appId}
                      className={`pointer-events-none absolute inset-2 z-40 flex flex-col items-center justify-center gap-2 rounded-[10px] border-2 border-dashed backdrop-blur-[3px] transition-opacity ${
                        isWarn
                          ? "border-amber-400/75 bg-amber-950/60 text-amber-100"
                          : "border-[#55a7e0]/80 bg-[#0d1f30]/75 text-sky-50"
                      }`}
                    >
                      <div className="flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-white/10 shadow-lg">
                        {win.appId === "terminal" ? (
                          singleDir && activeFileDrop.shiftKey ? (
                            <FolderOpen size={20} className="text-[#55a7e0]" />
                          ) : (
                            <SquareTerminal size={20} className="text-[#55a7e0]" />
                          )
                        ) : (
                          <FileCode2 size={20} className={isWarn ? "text-amber-300" : "text-[#55a7e0]"} />
                        )}
                      </div>
                      <div className="text-sm font-medium">
                        {win.appId === "terminal"
                          ? singleDir && activeFileDrop.shiftKey
                            ? t("terminal.desktop.drop.terminal_cd", "释放以切换目录 (cd)")
                            : singleDir
                              ? t("terminal.desktop.drop.terminal_insert_dir", "释放以插入路径 · 按住 Shift 执行 cd")
                              : t("terminal.desktop.drop.terminal_insert", "释放以插入路径到终端")
                          : onlyDirs
                            ? t("terminal.desktop.drop.folder_not_editable", "无法直接在编辑器中打开文件夹")
                            : isCrossServer
                              ? t("terminal.desktop.drop.editor_new_window", "将在新编辑器窗口中打开")
                              : t("terminal.desktop.drop.editor_open", "释放以在编辑器中打开")}
                      </div>
                      {count > 0 && (
                        <div className="max-w-[80%] truncate rounded-full border border-white/15 bg-black/35 px-3 py-0.5 font-mono text-xs text-neutral-200">
                          {summary}
                        </div>
                      )}
                      {isCrossServer && activeFileDrop.payload?.serverName && (
                        <div className="rounded border border-amber-400/35 bg-amber-500/20 px-2 py-0.5 text-[11px] text-amber-200">
                          {t("terminal.desktop.drop.from_server", "来自 {{name}}", {
                            name: activeFileDrop.payload.serverName,
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()
              : null;

            const termLeaves =
              win.appId === "terminal" && termState
                ? collectLeaves(termState.paneTree)
                : [];
            const isEmptyTermPicker =
              win.appId === "terminal" &&
              Boolean(termState) &&
              termLeaves.every((l) => l.tabIds.length === 0) &&
              !clientsLoading;
            const useWtTitlebar =
              win.appId === "terminal" &&
              Boolean(termState) &&
              !isEmptyTermPicker &&
              termLeaves.length === 1;

            return (
              <DesktopWindowFrame
                key={win.id}
                win={win}
                stackOrder={stackOrder}
                isFocused={isFocused}
                isNarrow={isNarrow}
                hasBackground={hasBackground}
                windowOpacity={terminalSettings.windowOpacity}
                enableSnap={desktopPrefs.enableSnap}
                reducedMotion={reducedMotion}
                viewportWidth={viewport.width}
                viewportHeight={viewport.height}
                getTaskbarItemRect={getTaskbarItemRect}
                onFocus={focusWindow}
                onRectCommit={commitWindowRect}
                onSnapPreviewChange={setSnapPreview}
                onToggleMaximize={toggleMaximizeWindow}
                onRestoreFromDrag={restoreFromDrag}
                onMinimize={minimizeWindow}
                onTogglePin={togglePinWindow}
                onClose={requestCloseWindow}
                useTitlebarSlot={useWtTitlebar}
                titlebarSlotRef={useWtTitlebar ? getTitlebarSlotRef(win.id) : undefined}
                contentOverlay={dropOverlay}
                onContentDragOverCapture={handleWinFileDragOver}
                onContentDragLeave={handleWinFileDragLeave}
                onContentDropCapture={handleWinFileDrop}
              >
                {win.appId === "terminal" &&
                  termState &&
                  (isEmptyTermPicker ? (
                    <DesktopServerPicker
                      clients={orderedClients}
                      icon={SquareTerminal}
                      accentClass="text-[#55a7e0]"
                      badgeClass="border-[#55a7e0]/35 bg-[#55a7e0]/12"
                      title={t("terminal.desktop.pick_server_terminal", "选择要连接的服务器")}
                      description={t("terminal.desktop.pick_server_terminal_desc", "选择一台主机以打开终端会话")}
                      pickerTestId="terminal"
                      searchTestId="terminal"
                      footer={
                        recoverableSessions.length > 0 ? (
                          <div
                            data-picker-recoverable-sessions="true"
                            className="space-y-2 border-t border-white/[0.08] pt-4"
                          >
                            <div className="flex items-center gap-1.5 text-[11px] font-medium text-amber-300">
                              <History size={13} />
                              <span>
                                {t("terminal.desktop.recoverable_inline_title", "可恢复的会话 ({{count}})", {
                                  count: recoverableSessions.length,
                                })}
                              </span>
                            </div>
                            <div className="max-h-[168px] space-y-1.5 overflow-y-auto pr-1">
                              {recoverableSessions.map((session) => {
                                const client = clientsByUuid.get(session.uuid);
                                return (
                                  <div
                                    key={session.request_id}
                                    data-picker-recoverable-item={session.request_id}
                                    className="flex items-center gap-2.5 rounded-[8px] border border-amber-500/20 bg-amber-500/[0.06] px-3 py-2"
                                  >
                                    <img
                                      src={getOSImage(client?.os || "")}
                                      alt=""
                                      draggable={false}
                                      className="h-4 w-4 shrink-0 object-contain"
                                    />
                                    <div className="min-w-0 flex-1">
                                      <div className="truncate text-xs font-medium text-neutral-100">
                                        {client?.name || session.uuid}
                                      </div>
                                      <div className="truncate font-mono text-[10px] text-neutral-400">
                                        {session.request_id.slice(0, 12)}
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleRecoverSingleIntoWindow(
                                          win.id,
                                          termState.activePaneId,
                                          session,
                                        )
                                      }
                                      className="cursor-pointer rounded-[5px] border border-[#55a7e0]/50 bg-[#55a7e0]/18 px-2.5 py-1 text-[11px] font-medium text-sky-200 transition-colors hover:bg-[#55a7e0]/30"
                                    >
                                      {t("terminal.recoverable.recover", "恢复")}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleTerminateSingleRecoverable(session.request_id)
                                      }
                                      title={t("terminal.recoverable.terminate", "结束会话")}
                                      aria-label={t("terminal.recoverable.terminate", "结束会话")}
                                      className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[5px] border-0 bg-transparent text-neutral-400 hover:bg-red-500/20 hover:text-red-300"
                                    >
                                      <X size={12} />
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ) : null
                      }
                      onSelect={(selectedClient) => {
                        setWindows((prev) =>
                          prev.map((w) =>
                            w.id === win.id
                              ? {
                                  ...w,
                                  title: selectedClient.name || selectedClient.uuid,
                                  subtitle: selectedClient.os || undefined,
                                  serverUuid: selectedClient.uuid,
                                  serverName: selectedClient.name,
                                  serverOs: selectedClient.os,
                                }
                              : w,
                          ),
                        );
                        openClientInTerminalWindow(win.id, selectedClient, termState.activePaneId);
                      }}
                    />
                  ) : (
                    <TerminalPaneStage
                    windowId={win.id}
                    isWindowFocused={isFocused}
                    externalDndContext
                    externalSessionHost
                    externalDraggingTabId={draggingTabId}
                    externalDragSourcePaneId={dragSourcePaneId}
                    externalDragHoverTarget={dragHoverTarget}
                    onExternalViewportMount={registerPaneViewport}
                    titlebarTabBarHost={
                      useWtTitlebar ? titlebarSlotEls[win.id] ?? null : null
                    }
                    tabs={terminalTabs}
                    paneTree={termState.paneTree}
                    leaves={termLeaves}
                    activePaneId={termState.activePaneId}
                    clients={clients}
                    clientsLoading={clientsLoading}
                    editingTabId={termState.editingTabId}
                    renameDraft={termState.renameDraft}
                    serverMenuPaneId={termState.serverMenuPaneId}
                    workbenchMenuPaneId={termState.workbenchMenuPaneId}
                    resourceMonitorServers={
                      windows.find((w) => w.appId === "monitor")?.monitorServers ?? []
                    }
                    tabLatencies={tabLatencies}
                    tabShellInfo={tabShellInfo}
                    sessionsReady={twoFaResolved}
                    twoFaEnabled={twoFaEnabled}
                    disconnectMessage={t("terminal.disconnect")}
                    searchOpen={termState.searchOpen}
                    searchTerm={termState.searchTerm}
                    searchResultIndex={termState.searchResultIndex}
                    searchResultCount={termState.searchResultCount}
                    searchCaseSensitive={termState.searchCaseSensitive}
                    searchUseRegex={termState.searchUseRegex}
                    onSearchTermChange={(term) =>
                      updateTermWin(win.id, (s) => ({ ...s, searchTerm: term }))
                    }
                    onFindNext={() => {
                      const leaf = findLeaf(termState.paneTree, termState.activePaneId);
                      const api = leaf?.activeTabId ? sessionApisRef.current.get(leaf.activeTabId) : null;
                      if (api && termState.searchTerm) {
                        api.searchAddon.findNext(termState.searchTerm, {
                          caseSensitive: termState.searchCaseSensitive,
                          regex: termState.searchUseRegex,
                        });
                      }
                    }}
                    onFindPrevious={() => {
                      const leaf = findLeaf(termState.paneTree, termState.activePaneId);
                      const api = leaf?.activeTabId ? sessionApisRef.current.get(leaf.activeTabId) : null;
                      if (api && termState.searchTerm) {
                        api.searchAddon.findPrevious(termState.searchTerm, {
                          caseSensitive: termState.searchCaseSensitive,
                          regex: termState.searchUseRegex,
                        });
                      }
                    }}
                    onToggleCaseSensitive={() =>
                      updateTermWin(win.id, (s) => ({
                        ...s,
                        searchCaseSensitive: !s.searchCaseSensitive,
                      }))
                    }
                    onToggleUseRegex={() =>
                      updateTermWin(win.id, (s) => ({
                        ...s,
                        searchUseRegex: !s.searchUseRegex,
                      }))
                    }
                    onCloseSearch={() =>
                      updateTermWin(win.id, (s) => ({ ...s, searchOpen: false }))
                    }
                    onApiChange={handleApiChange}
                    onLatencyChange={handleLatencyChange}
                    onTitleChange={handleTitleChange}
                    onShellInfoChange={handleShellInfoChange}
                    onFocusPane={(paneId) => {
                      focusWindow(win.id);
                      updateTermWin(win.id, (s) =>
                        s.activePaneId === paneId ? s : { ...s, activePaneId: paneId },
                      );
                    }}
                    onActivateTab={(paneId, tabId) => {
                      focusWindow(win.id);
                      updateTermWin(win.id, (s) => ({
                        ...s,
                        activePaneId: paneId,
                        paneTree: updateLeaf(s.paneTree, paneId, (l) =>
                          l.tabIds.includes(tabId) ? { ...l, activeTabId: tabId } : l,
                        ),
                      }));
                      requestAnimationFrame(() => {
                        sessionApisRef.current.get(tabId)?.fit();
                        sessionApisRef.current.get(tabId)?.terminal.focus();
                      });
                    }}
                    onServerMenuOpenChange={(paneId, open) =>
                      updateTermWin(win.id, (s) => ({
                        ...s,
                        serverMenuPaneId: open ? paneId : null,
                        workbenchMenuPaneId: open ? null : s.workbenchMenuPaneId,
                      }))
                    }
                    onWorkbenchMenuOpenChange={(paneId, open) => {
                      if (open) void preloadFileEditorDialog();
                      updateTermWin(win.id, (s) => ({
                        ...s,
                        workbenchMenuPaneId: open ? paneId : null,
                        serverMenuPaneId: open ? null : s.serverMenuPaneId,
                      }));
                    }}
                    onQuickNewTab={(paneId) => {
                      const leaf = findLeaf(termState.paneTree, paneId);
                      const activeTab = leaf?.activeTabId
                        ? terminalTabsRef.current.find((item) => item.id === leaf.activeTabId)
                        : null;
                      const client =
                        (activeTab && clientsByUuid.get(activeTab.uuid)) ||
                        (win.serverUuid ? clientsByUuid.get(win.serverUuid) : undefined) ||
                        orderedClients[0];
                      if (client) {
                        openClientInTerminalWindow(win.id, client, paneId);
                      } else {
                        updateTermWin(win.id, (s) => ({
                          ...s,
                          serverMenuPaneId: paneId,
                        }));
                      }
                    }}
                    onOpenTerminalClient={(client, paneId) =>
                      openClientInTerminalWindow(win.id, client, paneId)
                    }
                    onOpenWorkbenchClient={(client) => {
                      openEditorWindow(client, { newWindow: desktopPrefs.editorOpenMode === "new" });
                      updateTermWin(win.id, (s) => ({ ...s, workbenchMenuPaneId: null }));
                    }}
                    onStartRename={(tabId) => {
                      const tab = terminalTabsRef.current.find((item) => item.id === tabId);
                      if (!tab) return;
                      updateTermWin(win.id, (s) => ({
                        ...s,
                        editingTabId: tabId,
                        renameDraft: tab.title,
                      }));
                    }}
                    onDraftChange={(value) =>
                      updateTermWin(win.id, (s) => ({ ...s, renameDraft: value }))
                    }
                    onCommitRename={() =>
                      updateTermWin(win.id, (s) => {
                        const val = s.renameDraft.trim();
                        if (s.editingTabId && val) {
                          const targetId = s.editingTabId;
                          setTerminalTabs((tabs) =>
                            tabs.map((item) =>
                              item.id === targetId
                                ? { ...item, title: val, customTitle: true }
                                : item,
                            ),
                          );
                        }
                        return { ...s, editingTabId: null };
                      })
                    }
                    onCancelRename={() =>
                      updateTermWin(win.id, (s) => ({ ...s, editingTabId: null }))
                    }
                    onDuplicate={(tabId) => duplicateTabInWindow(win.id, tabId)}
                    onExportText={exportTabText}
                    onFind={(tabId) => {
                      const owner = findLeafByTabId(termState.paneTree, tabId);
                      updateTermWin(win.id, (s) => ({
                        ...s,
                        activePaneId: owner?.id ?? s.activePaneId,
                        searchOpen: true,
                      }));
                    }}
                    onOpenFileManager={(tabId) => {
                      const tab = terminalTabsRef.current.find((item) => item.id === tabId);
                      const client = tab ? clientsByUuid.get(tab.uuid) : undefined;
                      const cwd = desktopPrefs.filesFollowTerminalCwd && tab
                        ? tabShellInfoRef.current[tab.id]?.cwd
                        : undefined;
                      openFilesWindow(client, cwd);
                    }}
                    onOpenEditor={(tabId) => {
                      const tab = terminalTabsRef.current.find((item) => item.id === tabId);
                      const client = tab ? clientsByUuid.get(tab.uuid) : undefined;
                      const cwd = desktopPrefs.filesFollowTerminalCwd && tab
                        ? tabShellInfoRef.current[tab.id]?.cwd
                        : undefined;
                      openEditorWindow(client, { currentDir: cwd ?? null });
                    }}
                    onToggleResourceWindow={(uuid) => openMonitorWindow(uuid, true)}
                    onColor={(tabId, color) =>
                      setTerminalTabs((prev) =>
                        prev.map((item) => (item.id === tabId ? { ...item, color } : item)),
                      )
                    }
                    onClose={(tabId, mode, paneId) =>
                      closeTabModeInWindow(win.id, tabId, mode, paneId)
                    }
                    onReorderTab={(paneId, sourceId, targetId) =>
                      updateTermWin(win.id, (s) => ({
                        ...s,
                        paneTree: reorderTabInLeaf(s.paneTree, paneId, sourceId, targetId),
                      }))
                    }
                    onSplitPane={(paneId, zone, tabId) =>
                      splitPaneInWindow(win.id, paneId, zone, tabId)
                    }
                    onMoveTab={(tabId, targetPaneId, zone, insertBeforeTabId) =>
                      moveTabBetweenWindows(tabId, win.id, win.id, targetPaneId, zone, insertBeforeTabId)
                    }
                    onResizeSplit={(splitId, ratio) => {
                      updateTermWin(win.id, (s) => ({
                        ...s,
                        paneTree: updateSplitRatio(s.paneTree, splitId, ratio),
                      }));
                      fitSessionsInWindow(win.id);
                    }}
                    onResizeSplitEnd={() => fitSessionsInWindow(win.id)}
                    terminalSettings={terminalSettings}
                    hasBackground={hasBackground}
                    onOpenSettings={() => openSettingsWindow("terminal")}
                  />
                  ))}

                {win.appId === "files" && (
                  <FileExplorerWindow
                    uuid={win.serverUuid ?? null}
                    open={!win.minimized}
                    initialCwd={win.initialCwd}
                    initialShowHidden={desktopPrefs.filesShowHidden}
                    initialShowCheckboxes={desktopPrefs.filesShowCheckboxes}
                    initialSortConfig={getFileSortFromPrefs(desktopPrefs)}
                    initialViewMode={desktopPrefs.filesViewMode}
                    initialShowNavPane={desktopPrefs.filesShowNavPane}
                    initialShowDetailsPane={desktopPrefs.filesShowDetailsPane}
                    refreshSignal={win.serverUuid ? fileRefreshSignals[win.serverUuid] ?? 0 : 0}
                    isFocusedWindow={isFocused}
                    serverName={win.serverName}
                    serverOs={win.serverOs}
                    clients={orderedClients}
                    onSelectServer={(nextClient) => {
                      setWindows((prev) =>
                        prev.map((w) =>
                          w.id === win.id
                            ? {
                                ...w,
                                serverUuid: nextClient.uuid,
                                serverName: nextClient.name,
                                serverOs: nextClient.os,
                                title: "/",
                                subtitle: nextClient.name,
                                initialCwd: undefined,
                              }
                            : w,
                        ),
                      );
                    }}
                    onPathChange={(path) => {
                      setWindows((prev) => {
                        const target = prev.find((w) => w.id === win.id);
                        if (!target || target.title === path) return prev;
                        return prev.map((w) =>
                          w.id === win.id
                            ? { ...w, title: path, subtitle: win.serverName }
                            : w,
                        );
                      });
                    }}
                    onOpenInEditor={(file, line, opts) => {
                      const client = win.serverUuid ? clientsByUuid.get(win.serverUuid) : undefined;
                      openEditorWindow(client, {
                        file,
                        line,
                        currentDir: opts.currentDir,
                        newWindow: opts.newWindow,
                      });
                    }}
                    onOpenTerminal={(cwd) => {
                      const client = win.serverUuid ? clientsByUuid.get(win.serverUuid) : undefined;
                      createTerminalWindow(client, undefined, undefined, cwd);
                    }}
                    onCreateShortcut={handleCreateDesktopShortcut}
                    onFileMutated={(event: FileMutationEvent) => {
                      emitFileMutation({ ...event, sourceWindowId: win.id });
                    }}
                  />
                )}

                {win.appId === "editor" && !win.serverUuid && (
                  <DesktopServerPicker
                    clients={orderedClients}
                    icon={Code2}
                    accentClass="text-[#6cb6ff]"
                    badgeClass="border-[#6cb6ff]/35 bg-[#6cb6ff]/12"
                    title={t("terminal.desktop.pick_server_editor", "选择要编辑的服务器")}
                    description={t("terminal.desktop.pick_server_editor_desc", "选择一台主机以打开文件编辑器")}
                    pickerTestId="editor"
                    searchTestId="editor"
                    onSelect={(selectedClient) => {
                      recentEditorByServerRef.current.set(selectedClient.uuid, win.id);
                      setWindows((prev) =>
                        prev.map((w) =>
                          w.id === win.id
                            ? {
                                ...w,
                                serverUuid: selectedClient.uuid,
                                serverName: selectedClient.name,
                                serverOs: selectedClient.os,
                                title: t("terminal.desktop.app_editor", "文件编辑器"),
                                subtitle: selectedClient.name,
                                initialCwd: w.initialCwd || desktopPrefs.editorDefaultRootDir || "/",
                              }
                            : w,
                        ),
                      );
                    }}
                  />
                )}

                {win.appId === "editor" && win.serverUuid && (
                  <Suspense
                    fallback={
                      <WorkbenchLoadingShell
                        windowMode
                        title={win.serverName || win.serverUuid}
                      />
                    }
                  >
                    <FileEditorDialog
                      open
                      windowMode
                      windowId={win.id}
                      isFocusedWindow={isFocused}
                      desktopPrefs={desktopPrefs}
                      uuid={win.serverUuid}
                      serverName={win.serverName}
                      serverOs={win.serverOs}
                      initialFile={editorExtras[win.id]?.initialFile ?? null}
                      initialLine={editorExtras[win.id]?.initialLine ?? win.initialLine ?? 1}
                      initialDirectory={win.initialCwd || desktopPrefs.editorDefaultRootDir || "/"}
                      openRequest={editorExtras[win.id]?.openRequest ?? null}
                      refreshToken={fileRefreshSignals[win.serverUuid] ?? 0}
                      terminalSettings={terminalSettings}
                      onOpenChange={(open) => {
                        if (!open) destroyWindowNow(win.id);
                      }}
                      onTitleChange={(info) => {
                        setWindows((prev) =>
                          prev.map((w) =>
                            w.id === win.id &&
                            (w.title !== info.title ||
                              w.subtitle !== info.subtitle ||
                              Boolean(w.dirty) !== info.dirty)
                              ? {
                                  ...w,
                                  title: info.title,
                                  subtitle: info.subtitle,
                                  dirty: info.dirty,
                                }
                              : w,
                          ),
                        );
                      }}
                      onCloseRequestReady={(fn) => {
                        editorCloseHandlersRef.current.set(win.id, fn);
                      }}
                      onCreateShortcut={handleCreateDesktopShortcut}
                      onFileMutated={(event) => {
                        emitFileMutation({ ...event, sourceWindowId: win.id });
                      }}
                    />
                  </Suspense>
                )}

                {win.appId === "monitor" && (
                  <ResourceMonitorWindowContent
                    clients={orderedClients}
                    servers={win.monitorServers ?? []}
                    onAddServer={(uuid) => {
                      setWindows((prev) =>
                        prev.map((w) =>
                          w.id === win.id
                            ? {
                                ...w,
                                monitorServers: w.monitorServers?.includes(uuid)
                                  ? w.monitorServers
                                  : [...(w.monitorServers ?? []), uuid],
                              }
                            : w,
                        ),
                      );
                    }}
                    onRemoveServer={(uuid) => {
                      setWindows((prev) =>
                        prev.map((w) =>
                          w.id === win.id
                            ? {
                                ...w,
                                monitorServers: (w.monitorServers ?? []).filter((id) => id !== uuid),
                              }
                            : w,
                        ),
                      );
                    }}
                    onLaunchApp={(appId, client) => handleLaunchApp(appId, client)}
                  />
                )}

                {win.appId === "settings" && (
                  <SettingsWindowContent
                    activeCategory={settingsCategory}
                    onCategoryChange={setSettingsCategory}
                    terminalSettings={terminalSettings}
                    desktopPrefs={desktopPrefs}
                    themeSaveStatus={themeSaveStatus}
                    themeSaveError={themeSaveError}
                    onUpdateTerminalSettings={updateTerminalSettings}
                    onResetTerminalSettings={resetTerminalSettings}
                    onRetrySaveThemeSettings={retrySaveThemeSettings}
                    onUpdateDesktopPrefs={updateDesktopPrefs}
                    onResetDesktopPrefs={resetDesktopPrefs}
                    onResetWindowBounds={resetWindowBounds}
                  />
                )}
              </DesktopWindowFrame>
            );
          })}
        </AnimatePresence>

        {/* Cross-window Tab Drag Overlay */}
        {typeof document !== "undefined" &&
          createPortal(
            <DragOverlay dropAnimation={null} zIndex={100020}>
              {draggingTab ? (
                <div
                  className="pointer-events-none flex h-8 max-w-[220px] items-center gap-2 rounded-[8px] border border-sky-400/60 bg-[#252526]/95 px-3 text-xs font-medium text-white shadow-2xl backdrop-blur-md"
                  style={draggingTab.color ? { backgroundColor: draggingTab.color } : undefined}
                >
                  <img
                    src={getOSImage(draggingClient?.os || "")}
                    alt=""
                    draggable={false}
                    className="h-3.5 w-3.5 shrink-0 object-contain"
                  />
                  <span className="truncate">
                    {formatSmartTabTitle({
                      tab: draggingTab,
                      serverName: draggingClient?.name,
                      shellInfo: tabShellInfo[draggingTab.id],
                      singleServerMode: false,
                    })}
                  </span>
                </div>
              ) : null}
            </DragOverlay>,
            document.body,
          )}
      </DndContext>

      {/* Top-Level Persistent Terminal Session Registry (NEVER unmounts on minimize/switch/detach/merge!) */}
      {twoFaResolved &&
        terminalTabs.map((tab) => {
          const ownership = tabOwnershipMap.get(tab.id);
          const targetViewport =
            ownership && !ownership.win.minimized
              ? (paneViewports[ownership.leaf.id] ?? null)
              : null;
          const isActive = Boolean(
            ownership &&
              !ownership.win.minimized &&
              ownership.leaf.activeTabId === tab.id,
          );
          return (
            <PersistentSessionPortal
              key={tab.id}
              targetViewport={targetViewport}
              onFocusPane={
                ownership
                  ? () => {
                      focusWindow(ownership.win.id);
                      updateTermWin(ownership.win.id, (s) =>
                        s.activePaneId === ownership.leaf.id
                          ? s
                          : { ...s, activePaneId: ownership.leaf.id },
                      );
                    }
                  : undefined
              }
            >
              <TerminalSession
                uuid={tab.uuid}
                active={isActive}
                initialRequestId={tab.requestId}
                initialCwd={tab.initialCwd}
                fontFamily={terminalSettings.fontFamily}
                fontSize={terminalSettings.fontSize}
                convertEol={terminalSettings.convertEol}
                hasBackground={hasBackground}
                twoFaEnabled={twoFaEnabled}
                shellIntegration={terminalSettings.shellIntegration}
                sessionRetentionMinutes={terminalSettings.sessionRetentionMinutes}
                disconnectMessage={t("terminal.disconnect")}
                onApiChange={(api) => handleApiChange(tab.id, api)}
                onLatencyChange={(latency) => handleLatencyChange(tab.id, latency)}
                onTitleChange={(title) => handleTitleChange(tab.id, title)}
                onShellInfoChange={(info) => handleShellInfoChange(tab.id, info)}
              />
            </PersistentSessionPortal>
          );
        })}

      {/* Start Menu (opens upward from bottom-left Komari button) */}
      <DesktopStartMenu
        open={startMenuOpen}
        clients={orderedClients}
        clientsLoading={clientsLoading}
        defaultApp={desktopPrefs.defaultOpenApp}
        reducedMotion={reducedMotion}
        onClose={() => setStartMenuOpen(false)}
        onLaunchApp={handleLaunchApp}
        onPreloadApp={handlePreloadApp}
      />

      {/* Permanent ~44px Bottom Taskbar */}
      <DesktopTaskbar
        windows={windows}
        focusedWindowId={focusedWindowId}
        startMenuOpen={startMenuOpen}
        prefs={desktopPrefs}
        reducedMotion={reducedMotion}
        onItemRef={registerTaskbarItemRef}
        onToggleWindow={toggleTaskbarWindow}
        onFocusOrRestore={focusWindow}
        onMinimize={minimizeWindow}
        onToggleMaximize={toggleMaximizeWindow}
        onTogglePin={togglePinWindow}
        onDuplicateWindow={handleDuplicateWindow}
        onSendToDesktop={handleSendWindowToDesktop}
        onCloseWindow={requestCloseWindow}
        onCloseSameApp={closeWindowsByAppId}
        onTileWindows={tileAllWindows}
        onCascadeWindows={cascadeAllWindows}
        onReorderWindows={reorderTaskbarWindows}
        onShowDesktop={showDesktop}
        onToggleStartMenu={() => setStartMenuOpen((prev) => !prev)}
      />

      {/* Onboarding Guide */}
      <TerminalGuide
        authenticated={onboardingAuthenticated}
        hasTabs={
          !clientsLoading &&
          terminalTabs.length > 0 &&
          focusedWinObj?.appId === "terminal"
        }
        blocked={
          Boolean(showRecoverableDialog) ||
          Boolean(startMenuOpen) ||
          Boolean(isEditingAnyTab) ||
          Boolean(anySettingsOpen)
        }
      />

      {/* Recoverable Sessions Dialog */}
      <RecoverableSessionsDialog
        open={showRecoverableDialog}
        totalCount={recoverableSessions.length}
        groups={recoverableSessionGroups}
        submitting={recoverableSubmitting}
        onTerminate={() => {
          void handleTerminateRecoverableSessions();
        }}
        onRecover={() => {
          void handleRecoverSessions();
        }}
      />
    </div>
  );
};

export default TerminalDesktop;
