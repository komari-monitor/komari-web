import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { motion } from "motion/react";
import {
  AlertTriangle,
  AppWindow,
  Check,
  Code2,
  FolderOpen,
  Keyboard,
  LayoutGrid,
  Minus,
  Monitor,
  Palette,
  Plus,
  RotateCcw,
  Search,
  SquareTerminal,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { MOTION_SPRING } from "@/lib/motion";
import TerminalBackgroundMedia from "../TerminalBackgroundMedia";
import {
  clampTerminalBackgroundBlur,
  clampTerminalBackgroundOffset,
  clampTerminalBackgroundOpacity,
  clampTerminalBackgroundScale,
  clampTerminalFontSize,
  clampTerminalSessionRetentionMinutes,
  clampWindowOpacity,
  DEFAULT_TERMINAL_FONT_FAMILY,
  DEFAULT_TERMINAL_SETTINGS,
  MAX_TERMINAL_BACKGROUND_BLUR,
  MAX_TERMINAL_BACKGROUND_OFFSET,
  MAX_TERMINAL_BACKGROUND_OPACITY,
  MAX_TERMINAL_BACKGROUND_SCALE,
  MAX_TERMINAL_FONT_SIZE,
  MAX_TERMINAL_SESSION_RETENTION_MINUTES,
  MAX_WINDOW_OPACITY,
  MIN_TERMINAL_BACKGROUND_BLUR,
  MIN_TERMINAL_BACKGROUND_OFFSET,
  MIN_TERMINAL_BACKGROUND_OPACITY,
  MIN_TERMINAL_BACKGROUND_SCALE,
  MIN_TERMINAL_FONT_SIZE,
  MIN_TERMINAL_SESSION_RETENTION_MINUTES,
  MIN_WINDOW_OPACITY,
  TERMINAL_FONT_PRESETS,
  type TerminalSettings,
} from "../terminalDefaults";
import {
  DEFAULT_DESKTOP_PREFERENCES,
  type DesktopPreferences,
  type OpenMode,
  type ReduceMotionMode,
  type SettingsCategoryId,
} from "./desktopTypes";
import type { DesktopAppId } from "./desktopGeometry";

export type ThemeSaveStatus = "idle" | "saving" | "saved" | "error";

interface SettingsWindowContentProps {
  activeCategory: SettingsCategoryId;
  onCategoryChange: (cat: SettingsCategoryId) => void;
  terminalSettings: TerminalSettings;
  desktopPrefs: DesktopPreferences;
  themeSaveStatus: ThemeSaveStatus;
  themeSaveError?: string | null;
  onUpdateTerminalSettings: (next: TerminalSettings) => void;
  onResetTerminalSettings: () => void;
  onRetrySaveThemeSettings: () => void;
  onUpdateDesktopPrefs: (next: DesktopPreferences) => void;
  onResetDesktopPrefs: () => void;
  onResetWindowBounds: () => void;
}

const CATEGORIES: Array<{
  id: SettingsCategoryId;
  labelKey: string;
  fallback: string;
  icon: typeof Palette;
}> = [
  { id: "personalization", labelKey: "terminal.desktop.categories.personalization", fallback: "Personalization", icon: Palette },
  { id: "desktop", labelKey: "terminal.desktop.categories.desktop", fallback: "Desktop & Windows", icon: AppWindow },
  { id: "taskbar", labelKey: "terminal.desktop.categories.taskbar", fallback: "Taskbar", icon: LayoutGrid },
  { id: "terminal", labelKey: "terminal.desktop.categories.terminal", fallback: "Terminal", icon: SquareTerminal },
  { id: "files", labelKey: "terminal.desktop.categories.files", fallback: "File Manager", icon: FolderOpen },
  { id: "editor", labelKey: "terminal.desktop.categories.editor", fallback: "File Editor", icon: Code2 },
  { id: "shortcuts", labelKey: "terminal.desktop.categories.shortcuts", fallback: "Shortcuts", icon: Keyboard },
];

const ToggleSwitch = ({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-transparent transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-sky-500/60 focus-visible:outline-none ${
      checked ? "bg-[#007acc]" : "bg-[#3c3c3c]"
    }`}
  >
    <span
      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform duration-150 ${
        checked ? "translate-x-4" : "translate-x-0.5"
      }`}
    />
  </button>
);

const SliderRow = ({
  id,
  label,
  description,
  badge,
  unit = "",
  value,
  min,
  max,
  step = 1,
  decreaseLabel,
  increaseLabel,
  onChange,
}: {
  id: string;
  label: string;
  description?: string;
  badge?: string;
  unit?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  decreaseLabel: string;
  increaseLabel: string;
  onChange: (val: number) => void;
}) => {
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v)));
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  return (
    <div className="space-y-1.5 rounded-[8px] border border-white/[0.07] bg-white/[0.03] px-3.5 py-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <label htmlFor={id} className="text-xs font-medium text-neutral-100">
              {label}
            </label>
            {badge && (
              <span className="rounded border border-amber-500/35 bg-amber-500/12 px-1.5 py-px text-[10px] text-amber-300">
                {badge}
              </span>
            )}
          </div>
          {description && (
            <p className="mt-0.5 text-[11px] leading-4 text-neutral-400">{description}</p>
          )}
        </div>
        <span className="shrink-0 font-mono text-[10px] tabular-nums text-neutral-500">
          {min}{unit} – {max}{unit}
        </span>
      </div>
      <div className="flex items-center gap-2.5">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(clamp(Number(e.target.value)))}
          className="h-1.5 min-w-0 flex-1 cursor-pointer accent-[#007acc]"
          aria-label={label}
        />
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={value <= min}
            onClick={() => onChange(clamp(value - step))}
            aria-label={decreaseLabel}
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] border border-white/[0.10] bg-black/30 text-neutral-200 hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Minus size={11} />
          </button>
          <div className="relative flex items-center">
            <input
              id={id}
              type="text"
              inputMode="numeric"
              value={draft}
              onChange={(e) => {
                const raw = e.target.value;
                setDraft(raw);
                const parsed = Number(raw.trim());
                if (raw.trim() !== "" && raw.trim() !== "-" && Number.isFinite(parsed) && parsed >= min && parsed <= max) {
                  onChange(clamp(parsed));
                }
              }}
              onBlur={() => {
                const parsed = Number(draft.trim());
                const next = Number.isFinite(parsed) && draft.trim() !== "" && draft.trim() !== "-"
                  ? clamp(parsed)
                  : value;
                setDraft(String(next));
                if (next !== value) onChange(next);
              }}
              className={`h-6 rounded-[4px] border border-white/[0.10] bg-black/35 text-center font-mono text-[11px] tabular-nums text-neutral-100 outline-none focus:border-[#007acc] ${
                unit ? "w-14 pr-3.5 pl-1" : "w-12 px-1"
              }`}
            />
            {unit && (
              <span className="pointer-events-none absolute right-1.5 text-[10px] text-neutral-400">
                {unit}
              </span>
            )}
          </div>
          <button
            type="button"
            disabled={value >= max}
            onClick={() => onChange(clamp(value + step))}
            aria-label={increaseLabel}
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] border border-white/[0.10] bg-black/30 text-neutral-200 hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Plus size={11} />
          </button>
        </div>
      </div>
    </div>
  );
};

const SettingCard = ({
  title,
  description,
  badge,
  right,
}: {
  title: string;
  description?: string;
  badge?: string;
  right: ReactNode;
}) => (
  <div className="flex items-center justify-between gap-3 rounded-[8px] border border-white/[0.07] bg-white/[0.03] px-3.5 py-2.5">
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs font-medium text-neutral-100">{title}</span>
        {badge && (
          <span className="rounded border border-amber-500/35 bg-amber-500/12 px-1.5 py-px text-[10px] text-amber-300">
            {badge}
          </span>
        )}
      </div>
      {description && (
        <p className="mt-0.5 text-[11px] leading-4 text-neutral-400">{description}</p>
      )}
    </div>
    <div className="shrink-0">{right}</div>
  </div>
);

const SegmentedOption = <T extends string | number>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (next: T) => void;
}) => (
  <div className="inline-flex rounded-[6px] border border-white/[0.10] bg-black/35 p-0.5">
    {options.map((opt) => {
      const active = opt.value === value;
      return (
        <button
          key={String(opt.value)}
          type="button"
          onClick={() => onChange(opt.value)}
          className={`cursor-pointer rounded-[4px] border-0 px-2.5 py-1 text-[11px] transition-colors ${
            active
              ? "bg-[#007acc] font-medium text-white"
              : "bg-transparent text-neutral-300 hover:bg-white/[0.08] hover:text-white"
          }`}
        >
          {opt.label}
        </button>
      );
    })}
  </div>
);

const SettingsWindowContent = ({
  activeCategory,
  onCategoryChange,
  terminalSettings,
  desktopPrefs,
  themeSaveStatus,
  themeSaveError,
  onUpdateTerminalSettings,
  onResetTerminalSettings,
  onRetrySaveThemeSettings,
  onUpdateDesktopPrefs,
  onResetDesktopPrefs,
  onResetWindowBounds,
}: SettingsWindowContentProps) => {
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = useState("");
  const [fontDraft, setFontDraft] = useState(terminalSettings.fontFamily);
  const [editorFontDraft, setEditorFontDraft] = useState(desktopPrefs.editorFontFamily);
  const [editorRootDraft, setEditorRootDraft] = useState(desktopPrefs.editorDefaultRootDir);
  const [bgUrlDraft, setBgUrlDraft] = useState(terminalSettings.backgroundUrl);
  const [layoutResetDone, setLayoutResetDone] = useState(false);
  const [iconsResetDone, setIconsResetDone] = useState(false);

  useEffect(() => {
    setFontDraft(terminalSettings.fontFamily);
  }, [terminalSettings.fontFamily]);

  useEffect(() => {
    setBgUrlDraft(terminalSettings.backgroundUrl);
  }, [terminalSettings.backgroundUrl]);

  useEffect(() => {
    setEditorFontDraft(desktopPrefs.editorFontFamily);
  }, [desktopPrefs.editorFontFamily]);

  useEffect(() => {
    setEditorRootDraft(desktopPrefs.editorDefaultRootDir);
  }, [desktopPrefs.editorDefaultRootDir]);

  const query = searchQuery.trim().toLowerCase();

  const matchesSearch = (...terms: string[]) => {
    if (!query) return true;
    return terms.some((term) => term.toLowerCase().includes(query));
  };

  const shortcuts = useMemo(
    () => [
      { category: t("terminal.desktop.shortcuts.cat_terminal", "Terminal"), keys: "Ctrl + Alt + T", action: t("terminal.desktop.shortcuts.term_new_tab", "New terminal tab") },
      { category: t("terminal.desktop.shortcuts.cat_terminal", "Terminal"), keys: "Ctrl + Alt + W", action: t("terminal.desktop.shortcuts.term_close_tab", "Close current terminal tab") },
      { category: t("terminal.desktop.shortcuts.cat_terminal", "Terminal"), keys: "Ctrl + Alt + ← / →", action: t("terminal.desktop.shortcuts.term_switch_tab", "Previous / next tab") },
      { category: t("terminal.desktop.shortcuts.cat_terminal", "Terminal"), keys: "Ctrl + Alt + 1..0", action: t("terminal.desktop.shortcuts.term_jump_tab", "Jump to tab by index") },
      { category: t("terminal.desktop.shortcuts.cat_terminal", "Terminal"), keys: "Ctrl + Shift + 1..0", action: t("terminal.desktop.shortcuts.term_open_server", "Open tab for server by index") },
      { category: t("terminal.desktop.shortcuts.cat_terminal", "Terminal"), keys: "Ctrl + Shift + F", action: t("terminal.desktop.shortcuts.term_find", "Find in terminal") },
      { category: t("terminal.desktop.shortcuts.cat_terminal", "Terminal"), keys: "Ctrl + Alt + K", action: t("terminal.desktop.shortcuts.term_clear", "Clear active terminal") },
      { category: t("terminal.desktop.shortcuts.cat_terminal", "Terminal"), keys: "Alt + Shift + Arrow", action: t("terminal.desktop.shortcuts.term_split", "Split active terminal pane") },
      { category: t("terminal.desktop.shortcuts.cat_terminal", "Terminal"), keys: "Ctrl + Shift + C / V", action: t("terminal.desktop.shortcuts.term_copy_paste", "Copy selection / paste clipboard") },
      { category: t("terminal.desktop.shortcuts.cat_terminal", "Terminal"), keys: "Alt + Enter", action: t("terminal.desktop.shortcuts.term_fullscreen", "Toggle maximized window") },
      { category: t("terminal.desktop.shortcuts.cat_files", "Files"), keys: "Alt + ← / →", action: t("terminal.desktop.shortcuts.files_history", "Back / forward history") },
      { category: t("terminal.desktop.shortcuts.cat_files", "Files"), keys: "Ctrl + L", action: t("terminal.desktop.shortcuts.files_edit_path", "Edit current path") },
      { category: t("terminal.desktop.shortcuts.cat_files", "Files"), keys: "Enter", action: t("terminal.desktop.shortcuts.files_open", "Open folder or file") },
      { category: t("terminal.desktop.shortcuts.cat_files", "Files"), keys: "Backspace", action: t("terminal.desktop.shortcuts.files_parent", "Go to parent directory") },
      { category: t("terminal.desktop.shortcuts.cat_files", "Files"), keys: "F2", action: t("terminal.desktop.shortcuts.files_rename", "Rename selected item") },
      { category: t("terminal.desktop.shortcuts.cat_files", "Files"), keys: "Delete", action: t("terminal.desktop.shortcuts.files_delete", "Delete selected items") },
      { category: t("terminal.desktop.shortcuts.cat_files", "Files"), keys: "Ctrl + A / C / X / V", action: t("terminal.desktop.shortcuts.files_clipboard", "Select all / copy / cut / paste or upload") },
      { category: t("terminal.desktop.shortcuts.cat_editor", "Editor"), keys: "Ctrl + S", action: t("terminal.desktop.shortcuts.editor_save", "Save active file") },
      { category: t("terminal.desktop.shortcuts.cat_editor", "Editor"), keys: "Ctrl + Shift + S", action: t("terminal.desktop.shortcuts.editor_save_all", "Save all unsaved files") },
      { category: t("terminal.desktop.shortcuts.cat_editor", "Editor"), keys: "Ctrl + P", action: t("terminal.desktop.shortcuts.editor_quick_open", "Quick open file") },
      { category: t("terminal.desktop.shortcuts.cat_editor", "Editor"), keys: "Ctrl + G", action: t("terminal.desktop.shortcuts.editor_goto", "Go to line / column") },
      { category: t("terminal.desktop.shortcuts.cat_editor", "Editor"), keys: "Ctrl + Shift + F", action: t("terminal.desktop.shortcuts.editor_search", "Search in files") },
      { category: t("terminal.desktop.shortcuts.cat_editor", "Editor"), keys: "Ctrl + Shift + E", action: t("terminal.desktop.shortcuts.editor_explorer", "Focus explorer") },
      { category: t("terminal.desktop.shortcuts.cat_editor", "Editor"), keys: "Ctrl + B", action: t("terminal.desktop.shortcuts.editor_sidebar", "Toggle sidebar") },
      { category: t("terminal.desktop.shortcuts.cat_editor", "Editor"), keys: "Ctrl + `", action: t("terminal.desktop.shortcuts.editor_terminal", "Toggle embedded terminal") },
      { category: t("terminal.desktop.shortcuts.cat_editor", "Editor"), keys: "Alt + W", action: t("terminal.desktop.shortcuts.editor_close_tab", "Close active file tab") },
      { category: t("terminal.desktop.shortcuts.cat_desktop", "Desktop"), keys: t("terminal.desktop.shortcuts.desktop_dblclick_key", "Double-click titlebar"), action: t("terminal.desktop.shortcuts.desktop_dblclick", "Maximize / restore window") },
      { category: t("terminal.desktop.shortcuts.cat_desktop", "Desktop"), keys: t("terminal.desktop.shortcuts.desktop_snap_key", "Drag to left / right / top edge"), action: t("terminal.desktop.shortcuts.desktop_snap", "Half-screen / maximize snap") },
      { category: t("terminal.desktop.shortcuts.cat_desktop", "Desktop"), keys: t("terminal.desktop.shortcuts.desktop_detach_key", "Drag terminal tab to desktop"), action: t("terminal.desktop.shortcuts.desktop_detach", "Detach tab to new window") },
      { category: t("terminal.desktop.shortcuts.cat_desktop", "Desktop"), keys: "Esc", action: t("terminal.desktop.shortcuts.desktop_esc", "Close Start Menu or dialog") },
    ],
    [t],
  );

  const filteredShortcuts = useMemo(
    () =>
      shortcuts.filter(
        (item) =>
          !query ||
          item.action.toLowerCase().includes(query) ||
          item.keys.toLowerCase().includes(query) ||
          item.category.toLowerCase().includes(query),
      ),
    [query, shortcuts],
  );

  const hasTerminalChanges =
    JSON.stringify(terminalSettings) !== JSON.stringify(DEFAULT_TERMINAL_SETTINGS);
  const hasDesktopChanges =
    JSON.stringify(desktopPrefs) !== JSON.stringify(DEFAULT_DESKTOP_PREFERENCES);

  const setPref = <K extends keyof DesktopPreferences>(key: K, value: DesktopPreferences[K]) => {
    onUpdateDesktopPrefs({ ...desktopPrefs, [key]: value });
  };

  const setTerm = <K extends keyof TerminalSettings>(key: K, value: TerminalSettings[K]) => {
    onUpdateTerminalSettings({ ...terminalSettings, [key]: value });
  };

  const showCategory = (cat: SettingsCategoryId) =>
    query ? true : activeCategory === cat;

  const activeCatMeta = CATEGORIES.find((c) => c.id === activeCategory);
  const categoryTitle = activeCatMeta
    ? t(activeCatMeta.labelKey, activeCatMeta.fallback)
    : t("terminal.desktop.app_settings", "Settings");
  const newSessionBadge = t("terminal.desktop.new_session_only", "New sessions only");

  const decLabel = (label: string) => `- ${label}`;
  const incLabel = (label: string) => `+ ${label}`;

  return (
    <div
      data-settings-app="true"
      className="flex h-full min-h-0 flex-col bg-[#16171b]/94 text-neutral-200"
    >
      {/* Top Search & Status Header */}
      <div className="flex h-12 shrink-0 items-center gap-3 border-b border-white/[0.08] bg-[#1a1b20]/90 px-4">
        <div className="flex items-center gap-2 text-xs font-semibold text-white">
          <Monitor size={15} className="text-[#55a7e0]" />
          <span className="hidden sm:inline">{t("terminal.desktop.system_settings", "System Settings")}</span>
        </div>

        <div className="relative mx-auto w-full max-w-[360px]">
          <Search
            size={13}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-400"
          />
          <input
            data-settings-search="true"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t("terminal.desktop.search_settings", "Search settings or shortcuts...")}
            className="h-7 w-full rounded-[6px] border border-white/[0.10] bg-black/35 pl-8 pr-7 text-xs text-neutral-100 placeholder-neutral-500 outline-none transition-colors focus:border-[#55a7e0]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label={t("terminal.desktop.clear_search", "Clear search")}
              className="absolute right-1.5 top-1/2 inline-flex h-4 w-4 -translate-y-1/2 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-neutral-400 hover:text-white"
            >
              <X size={11} />
            </button>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2 text-[11px]">
          {themeSaveStatus === "saving" && (
            <span className="text-neutral-400">{t("terminal.desktop.saving", "Saving...")}</span>
          )}
          {themeSaveStatus === "saved" && (
            <span className="inline-flex items-center gap-1 text-emerald-400">
              <Check size={12} /> {t("terminal.desktop.saved", "Saved")}
            </span>
          )}
          {themeSaveStatus === "error" && (
            <button
              type="button"
              onClick={onRetrySaveThemeSettings}
              className="inline-flex cursor-pointer items-center gap-1 rounded-[5px] border border-red-500/40 bg-red-500/15 px-2 py-0.5 text-[11px] text-red-300 hover:bg-red-500/25"
            >
              <AlertTriangle size={11} /> {t("terminal.desktop.retry_save", "Retry save")}
            </button>
          )}
        </div>
      </div>

      {/* Save Error Banner */}
      {themeSaveStatus === "error" && (
        <div
          data-settings-save-error="true"
          className="flex shrink-0 items-center justify-between gap-3 border-b border-red-500/30 bg-red-950/60 px-4 py-2 text-xs text-red-200"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle size={14} className="shrink-0 text-red-400" />
            <span>
              {t("terminal.desktop.save_error_prefix", "Failed to save theme settings")}
              {themeSaveError ? `: ${themeSaveError}` : ""}. {t("terminal.desktop.save_error_hint", "Local desktop preferences are still active. Retry to sync wallpaper and terminal settings.")}
            </span>
          </span>
          <button
            type="button"
            onClick={onRetrySaveThemeSettings}
            className="shrink-0 cursor-pointer rounded-[5px] border border-red-400/50 bg-red-500/20 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-red-500/35"
          >
            {t("terminal.desktop.retry", "Retry")}
          </button>
        </div>
      )}

      {/* Main Split: Left Categories + Right Content */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Navigation */}
        <nav
          aria-label={t("terminal.desktop.categories_aria", "Settings categories")}
          className="flex w-[168px] shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-white/[0.08] bg-[#141519]/90 p-2 sm:w-[188px]"
        >
          {CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            const active = !query && activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                data-settings-nav={cat.id}
                onClick={() => {
                  setSearchQuery("");
                  onCategoryChange(cat.id);
                }}
                className={`relative flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-[6px] border-0 px-2.5 text-left text-xs transition-colors ${
                  active
                    ? "bg-white/[0.09] font-medium text-white"
                    : "bg-transparent text-neutral-400 hover:bg-white/[0.05] hover:text-neutral-200"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="settings-nav-indicator"
                    transition={MOTION_SPRING.snappy}
                    className="absolute bottom-1.5 left-0 top-1.5 w-[3px] rounded-full bg-[#55a7e0]"
                    aria-hidden="true"
                  />
                )}
                <Icon size={15} className={active ? "text-[#55a7e0]" : "text-neutral-400"} />
                <span className="truncate">{t(cat.labelKey, cat.fallback)}</span>
              </button>
            );
          })}

          <div className="mt-auto space-y-1.5 border-t border-white/[0.07] pt-2.5">
            <button
              type="button"
              disabled={!hasTerminalChanges && !hasDesktopChanges}
              onClick={() => {
                onResetTerminalSettings();
                onResetDesktopPrefs();
              }}
              className="flex h-7 w-full cursor-pointer items-center justify-center gap-1.5 rounded-[6px] border border-white/[0.10] bg-white/[0.03] text-[11px] text-neutral-300 hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
            >
              <RotateCcw size={11} />
              {t("terminal.desktop.reset_all", "Reset all defaults")}
            </button>
          </div>
        </nav>

        {/* Right Scrollable Panel */}
        <div className="min-w-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="mx-auto max-w-[680px] space-y-3">
            {!query && (
              <div className="mb-3 flex items-center justify-between border-b border-white/[0.07] pb-2.5">
                <h2 className="text-base font-semibold text-white">{categoryTitle}</h2>
                {activeCategory === "terminal" && (
                  <button
                    type="button"
                    disabled={!hasTerminalChanges}
                    onClick={onResetTerminalSettings}
                    className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-[5px] border border-white/[0.10] bg-transparent px-2 text-[11px] text-neutral-300 hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <RotateCcw size={11} />
                    {t("terminal.desktop.reset_terminal", "Reset terminal")}
                  </button>
                )}
              </div>
            )}

            {/* Personalization */}
            {showCategory("personalization") && (
              <>
                {matchesSearch(t("terminal.desktop.prefs.wallpaper_preview", "Wallpaper Preview"), "wallpaper", "background", "video", "image") && (
                  <div className="space-y-3 rounded-[10px] border border-white/[0.08] bg-white/[0.025] p-3.5">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-xs font-medium text-neutral-100">
                          {t("terminal.desktop.prefs.wallpaper_preview", "Wallpaper Preview")}
                        </div>
                        <div className="text-[11px] text-neutral-400">
                          {t("terminal.desktop.prefs.wallpaper_preview_desc", "Supports image or video URL, rendered once as a shared desktop layer")}
                        </div>
                      </div>
                      {bgUrlDraft.trim() && (
                        <button
                          type="button"
                          onClick={() => {
                            setBgUrlDraft("");
                            setTerm("backgroundUrl", "");
                          }}
                          className="cursor-pointer rounded border-0 bg-transparent text-[11px] text-[#55a7e0] hover:text-sky-300"
                        >
                          {t("terminal.desktop.clear_wallpaper", "Clear wallpaper")}
                        </button>
                      )}
                    </div>

                    {/* Live Mini Desktop Preview */}
                    <div className="relative h-36 w-full overflow-hidden rounded-[8px] border border-white/[0.12] bg-[#0b0c0f]">
                      {terminalSettings.backgroundUrl.trim() && (
                        <TerminalBackgroundMedia
                          url={terminalSettings.backgroundUrl.trim()}
                          offsetX={terminalSettings.backgroundOffsetX}
                          offsetY={terminalSettings.backgroundOffsetY}
                          scale={terminalSettings.backgroundScale}
                          opacity={terminalSettings.backgroundOpacity}
                          blur={terminalSettings.backgroundBlur}
                        />
                      )}
                      {desktopPrefs.showDesktopIcons && (
                        <div className="pointer-events-none absolute left-2.5 top-2.5 flex flex-col gap-1.5">
                          {[0, 1, 2].map((i) => (
                            <span key={i} className="h-4 w-4 rounded-[4px] border border-white/20 bg-white/10 backdrop-blur-sm" />
                          ))}
                        </div>
                      )}
                      <div
                        style={{ backgroundColor: `rgba(22,23,28,${(terminalSettings.windowOpacity / 100).toFixed(2)})` }}
                        className="pointer-events-none absolute left-14 right-8 top-4 bottom-8 rounded-[6px] border border-white/15 shadow-lg backdrop-blur-md"
                      >
                        <div className="h-4 border-b border-white/10 px-2 pt-1">
                          <div className="h-1.5 w-12 rounded bg-white/20" />
                        </div>
                      </div>
                      <div
                        style={{
                          backgroundColor: `rgba(18,19,23,${(desktopPrefs.taskbarOpacity / 100).toFixed(2)})`,
                          backdropFilter: desktopPrefs.taskbarBlur > 0 ? `blur(${desktopPrefs.taskbarBlur}px)` : undefined,
                        }}
                        className="pointer-events-none absolute inset-x-0 bottom-0 flex h-5 items-center justify-between border-t border-white/10 px-2"
                      >
                        <div className="flex gap-1">
                          <span className="h-2.5 w-8 rounded-sm bg-white/20 ring-1 ring-[#55a7e0]/70" />
                          <span className="h-2.5 w-8 rounded-sm bg-white/10" />
                        </div>
                        <span className="h-2.5 w-2.5 rounded-sm bg-[#55a7e0]/80" />
                      </div>
                    </div>

                    <input
                      id="km-settings-bg-url"
                      type="text"
                      value={bgUrlDraft}
                      placeholder={t("terminal.settings.background_url_placeholder", "https://example.com/bg.webp / .mp4 / .webm")}
                      onChange={(e) => {
                        setBgUrlDraft(e.target.value);
                        setTerm("backgroundUrl", e.target.value.trim());
                      }}
                      onBlur={() => setBgUrlDraft(terminalSettings.backgroundUrl)}
                      className="h-8 w-full rounded-[6px] border border-white/[0.12] bg-black/35 px-2.5 text-xs text-neutral-100 placeholder-neutral-500 outline-none focus:border-[#007acc]"
                    />

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <SliderRow
                        id="km-settings-bg-x"
                        label={t("terminal.desktop.prefs.bg_offset_x", "Horizontal offset (X)")}
                        unit="%"
                        value={terminalSettings.backgroundOffsetX}
                        min={MIN_TERMINAL_BACKGROUND_OFFSET}
                        max={MAX_TERMINAL_BACKGROUND_OFFSET}
                        decreaseLabel={decLabel("X")}
                        increaseLabel={incLabel("X")}
                        onChange={(v) => setTerm("backgroundOffsetX", clampTerminalBackgroundOffset(v))}
                      />
                      <SliderRow
                        id="km-settings-bg-y"
                        label={t("terminal.desktop.prefs.bg_offset_y", "Vertical offset (Y)")}
                        unit="%"
                        value={terminalSettings.backgroundOffsetY}
                        min={MIN_TERMINAL_BACKGROUND_OFFSET}
                        max={MAX_TERMINAL_BACKGROUND_OFFSET}
                        decreaseLabel={decLabel("Y")}
                        increaseLabel={incLabel("Y")}
                        onChange={(v) => setTerm("backgroundOffsetY", clampTerminalBackgroundOffset(v))}
                      />
                      <SliderRow
                        id="km-settings-bg-scale"
                        label={t("terminal.desktop.prefs.bg_scale", "Wallpaper scale")}
                        unit="%"
                        value={terminalSettings.backgroundScale}
                        min={MIN_TERMINAL_BACKGROUND_SCALE}
                        max={MAX_TERMINAL_BACKGROUND_SCALE}
                        decreaseLabel={decLabel("scale")}
                        increaseLabel={incLabel("scale")}
                        onChange={(v) => setTerm("backgroundScale", clampTerminalBackgroundScale(v))}
                      />
                      <SliderRow
                        id="km-settings-bg-opacity"
                        label={t("terminal.desktop.prefs.bg_opacity", "Wallpaper opacity")}
                        unit="%"
                        value={terminalSettings.backgroundOpacity}
                        min={MIN_TERMINAL_BACKGROUND_OPACITY}
                        max={MAX_TERMINAL_BACKGROUND_OPACITY}
                        decreaseLabel={decLabel("opacity")}
                        increaseLabel={incLabel("opacity")}
                        onChange={(v) => setTerm("backgroundOpacity", clampTerminalBackgroundOpacity(v))}
                      />
                    </div>
                    <SliderRow
                      id="km-settings-bg-blur"
                      label={t("terminal.desktop.prefs.bg_blur", "Wallpaper blur")}
                      unit="px"
                      value={terminalSettings.backgroundBlur}
                      min={MIN_TERMINAL_BACKGROUND_BLUR}
                      max={MAX_TERMINAL_BACKGROUND_BLUR}
                      decreaseLabel={decLabel("blur")}
                      increaseLabel={incLabel("blur")}
                      onChange={(v) => setTerm("backgroundBlur", clampTerminalBackgroundBlur(v))}
                    />
                  </div>
                )}

                {matchesSearch(t("terminal.desktop.prefs.show_icons", "Show desktop icons"), "icons") && (
                  <SettingCard
                    title={t("terminal.desktop.prefs.show_icons", "Show desktop icons")}
                    description={t("terminal.desktop.prefs.show_icons_desc", "Show draggable app shortcuts on the desktop")}
                    right={
                      <ToggleSwitch
                        checked={desktopPrefs.showDesktopIcons}
                        onChange={(v) => setPref("showDesktopIcons", v)}
                        label={t("terminal.desktop.prefs.show_icons", "Show desktop icons")}
                      />
                    }
                  />
                )}
                {matchesSearch(t("terminal.desktop.icons.align_grid", "Align icons to grid"), "icons", "grid", "snap", "drag") && (
                  <SettingCard
                    title={t("terminal.desktop.icons.align_grid", "Align icons to grid")}
                    description={t("terminal.desktop.icons.align_grid_desc", "Snap icons neatly to grid cells and swap positions when dropped on another icon; turn off to place icons freely anywhere")}
                    right={
                      <ToggleSwitch
                        checked={desktopPrefs.desktopIconsSnapToGrid}
                        onChange={(v) => setPref("desktopIconsSnapToGrid", v)}
                        label={t("terminal.desktop.icons.align_grid", "Align icons to grid")}
                      />
                    }
                  />
                )}
                {matchesSearch(t("terminal.desktop.icons.reset_positions", "Reset icon layout"), "icons", "reset") && (
                  <SettingCard
                    title={t("terminal.desktop.icons.reset_positions", "Reset icon layout")}
                    description={t("terminal.desktop.icons.reset_positions_desc", "Restore all desktop icons to their default column order")}
                    right={
                      <button
                        type="button"
                        onClick={() => {
                          setPref("desktopIconPositions", {});
                          setIconsResetDone(true);
                          window.setTimeout(() => setIconsResetDone(false), 1800);
                        }}
                        className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-[5px] border border-white/[0.12] bg-white/[0.06] px-2.5 text-xs text-neutral-200 hover:bg-white/[0.12]"
                      >
                        {iconsResetDone ? <Check size={12} className="text-emerald-400" /> : <RotateCcw size={12} />}
                        {iconsResetDone
                          ? t("terminal.desktop.reset_layout_done", "Reset")
                          : t("terminal.desktop.icons.reset_positions", "Reset icon layout")}
                      </button>
                    }
                  />
                )}
                {matchesSearch(t("terminal.desktop.prefs.window_opacity", "Window opacity"), "opacity", "window") && (
                  <SliderRow
                    id="km-settings-window-opacity"
                    label={t("terminal.desktop.prefs.window_opacity", "Window opacity")}
                    description={t("terminal.desktop.prefs.window_opacity_desc", "Adjust translucency of desktop window surfaces")}
                    unit="%"
                    value={terminalSettings.windowOpacity}
                    min={MIN_WINDOW_OPACITY}
                    max={MAX_WINDOW_OPACITY}
                    decreaseLabel={decLabel("window opacity")}
                    increaseLabel={incLabel("window opacity")}
                    onChange={(v) => setTerm("windowOpacity", clampWindowOpacity(v))}
                  />
                )}
                {matchesSearch(t("terminal.desktop.prefs.taskbar_opacity", "Taskbar opacity"), t("terminal.desktop.prefs.taskbar_blur", "Taskbar blur radius"), "taskbar", "blur", "opacity") && (
                  <>
                    <SliderRow
                      id="km-settings-tb-opacity"
                      label={t("terminal.desktop.prefs.taskbar_opacity", "Taskbar opacity")}
                      unit="%"
                      value={desktopPrefs.taskbarOpacity}
                      min={0}
                      max={100}
                      decreaseLabel={decLabel("taskbar opacity")}
                      increaseLabel={incLabel("taskbar opacity")}
                      onChange={(v) => setPref("taskbarOpacity", v)}
                    />
                    <SliderRow
                      id="km-settings-tb-blur"
                      label={t("terminal.desktop.prefs.taskbar_blur", "Taskbar blur radius")}
                      unit="px"
                      value={desktopPrefs.taskbarBlur}
                      min={0}
                      max={60}
                      decreaseLabel={decLabel("taskbar blur")}
                      increaseLabel={incLabel("taskbar blur")}
                      onChange={(v) => setPref("taskbarBlur", v)}
                    />
                  </>
                )}
              </>
            )}

            {/* Desktop & Windows */}
            {showCategory("desktop") && (
              <>
                {matchesSearch(t("terminal.desktop.prefs.enable_snap", "Edge snap preview"), "snap", "edge") && (
                  <SettingCard
                    title={t("terminal.desktop.prefs.enable_snap", "Edge snap preview")}
                    description={t("terminal.desktop.prefs.enable_snap_desc", "Drag windows to left/right edge for half-screen snap or top edge to maximize")}
                    right={
                      <ToggleSwitch
                        checked={desktopPrefs.enableSnap}
                        onChange={(v) => setPref("enableSnap", v)}
                        label={t("terminal.desktop.prefs.enable_snap", "Edge snap preview")}
                      />
                    }
                  />
                )}
                {matchesSearch(t("terminal.desktop.prefs.suspend_blur_drag", "Suspend blur while dragging"), "blur", "drag", "performance") && (
                  <SettingCard
                    title={t("terminal.desktop.prefs.suspend_blur_drag", "Suspend blur while dragging")}
                    description={t("terminal.desktop.prefs.suspend_blur_drag_desc", "Temporarily disable frosted glass during window drag/resize to improve performance on low-end GPUs")}
                    right={
                      <ToggleSwitch
                        checked={desktopPrefs.suspendBlurWhileDragging}
                        onChange={(v) => setPref("suspendBlurWhileDragging", v)}
                        label={t("terminal.desktop.prefs.suspend_blur_drag", "Suspend blur while dragging")}
                      />
                    }
                  />
                )}
                {matchesSearch(t("terminal.desktop.prefs.remember_bounds", "Remember window bounds"), "bounds", "remember") && (
                  <SettingCard
                    title={t("terminal.desktop.prefs.remember_bounds", "Remember window bounds")}
                    description={t("terminal.desktop.prefs.remember_bounds_desc", "Remember normal size and position per user and app (open windows are not restored on refresh)")}
                    right={
                      <ToggleSwitch
                        checked={desktopPrefs.rememberWindowBounds}
                        onChange={(v) => setPref("rememberWindowBounds", v)}
                        label={t("terminal.desktop.prefs.remember_bounds", "Remember window bounds")}
                      />
                    }
                  />
                )}
                {matchesSearch(t("terminal.desktop.prefs.default_app", "Default start menu app"), "default app") && (
                  <SettingCard
                    title={t("terminal.desktop.prefs.default_app", "Default start menu app")}
                    description={t("terminal.desktop.prefs.default_app_desc", "App selected by default when opening the Start Menu")}
                    right={
                      <SegmentedOption<Exclude<DesktopAppId, "settings">>
                        value={desktopPrefs.defaultOpenApp}
                        options={[
                          { value: "terminal", label: t("terminal.desktop.prefs.app_short_terminal", "Term") },
                          { value: "files", label: t("terminal.desktop.prefs.app_short_files", "Files") },
                          { value: "editor", label: t("terminal.desktop.prefs.app_short_editor", "Edit") },
                          { value: "monitor", label: t("terminal.desktop.prefs.app_short_monitor", "Mon") },
                        ]}
                        onChange={(v) => setPref("defaultOpenApp", v)}
                      />
                    }
                  />
                )}
                {matchesSearch(t("terminal.desktop.prefs.motion", "Motion effects"), "animation", "motion", "reduced") && (
                  <SettingCard
                    title={t("terminal.desktop.prefs.motion", "Motion effects")}
                    description={t("terminal.desktop.prefs.motion_desc", "Control animations for opening, minimizing, restoring, and snapping windows")}
                    right={
                      <SegmentedOption<ReduceMotionMode>
                        value={desktopPrefs.reduceMotion}
                        options={[
                          { value: "system", label: t("terminal.desktop.prefs.motion_system", "Follow system") },
                          { value: "off", label: t("terminal.desktop.prefs.motion_off", "Full motion") },
                          { value: "on", label: t("terminal.desktop.prefs.motion_on", "Reduce motion") },
                        ]}
                        onChange={(v) => setPref("reduceMotion", v)}
                      />
                    }
                  />
                )}
                {matchesSearch(t("terminal.desktop.prefs.reset_bounds_title", "Reset saved window layout"), "reset layout") && (
                  <SettingCard
                    title={t("terminal.desktop.prefs.reset_bounds_title", "Reset saved window layout")}
                    description={t("terminal.desktop.prefs.reset_bounds_desc", "Clear locally saved default bounds for all apps")}
                    right={
                      <button
                        type="button"
                        onClick={() => {
                          onResetWindowBounds();
                          setLayoutResetDone(true);
                          window.setTimeout(() => setLayoutResetDone(false), 1800);
                        }}
                        className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-[5px] border border-white/[0.12] bg-white/[0.06] px-2.5 text-xs text-neutral-200 hover:bg-white/[0.12]"
                      >
                        {layoutResetDone ? <Check size={12} className="text-emerald-400" /> : <RotateCcw size={12} />}
                        {layoutResetDone
                          ? t("terminal.desktop.reset_layout_done", "Reset")
                          : t("terminal.desktop.reset_layout", "Reset layout")}
                      </button>
                    }
                  />
                )}
              </>
            )}

            {/* Taskbar */}
            {showCategory("taskbar") && (
              <>
                {matchesSearch(t("terminal.desktop.prefs.tb_adaptive", "Adaptive taskbar item width"), "adaptive", "width") && (
                  <SettingCard
                    title={t("terminal.desktop.prefs.tb_adaptive", "Adaptive taskbar item width")}
                    description={t("terminal.desktop.prefs.tb_adaptive_desc", "Expand items up to max width when few, compress down to min width before scrolling")}
                    right={
                      <ToggleSwitch
                        checked={desktopPrefs.taskbarAdaptiveWidth}
                        onChange={(v) => setPref("taskbarAdaptiveWidth", v)}
                        label={t("terminal.desktop.prefs.tb_adaptive", "Adaptive taskbar item width")}
                      />
                    }
                  />
                )}
                {matchesSearch(t("terminal.desktop.prefs.tb_show_title", "Show taskbar item titles"), "title", "label") && (
                  <SettingCard
                    title={t("terminal.desktop.prefs.tb_show_title", "Show taskbar item titles")}
                    description={t("terminal.desktop.prefs.tb_show_title_desc", "Turn off to show compact icons and server badges only")}
                    right={
                      <ToggleSwitch
                        checked={desktopPrefs.taskbarShowTitle}
                        onChange={(v) => setPref("taskbarShowTitle", v)}
                        label={t("terminal.desktop.prefs.tb_show_title", "Show taskbar item titles")}
                      />
                    }
                  />
                )}
                {matchesSearch(t("terminal.desktop.prefs.tb_min_w", "Min item width"), t("terminal.desktop.prefs.tb_max_w", "Max item width"), "width") && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <SliderRow
                      id="km-settings-tb-min-w"
                      label={t("terminal.desktop.prefs.tb_min_w", "Min item width")}
                      unit="px"
                      value={desktopPrefs.taskbarMinWidth}
                      min={48}
                      max={260}
                      decreaseLabel={decLabel("min width")}
                      increaseLabel={incLabel("min width")}
                      onChange={(v) =>
                        onUpdateDesktopPrefs({
                          ...desktopPrefs,
                          taskbarMinWidth: v,
                          taskbarMaxWidth: Math.max(v, desktopPrefs.taskbarMaxWidth),
                        })
                      }
                    />
                    <SliderRow
                      id="km-settings-tb-max-w"
                      label={t("terminal.desktop.prefs.tb_max_w", "Max item width")}
                      unit="px"
                      value={desktopPrefs.taskbarMaxWidth}
                      min={120}
                      max={520}
                      decreaseLabel={decLabel("max width")}
                      increaseLabel={incLabel("max width")}
                      onChange={(v) =>
                        onUpdateDesktopPrefs({
                          ...desktopPrefs,
                          taskbarMaxWidth: Math.max(desktopPrefs.taskbarMinWidth, v),
                        })
                      }
                    />
                  </div>
                )}
                {matchesSearch(t("terminal.desktop.prefs.tb_show_clock", "Show clock"), "clock") && (
                  <SettingCard
                    title={t("terminal.desktop.prefs.tb_show_clock", "Show clock")}
                    description={t("terminal.desktop.prefs.tb_show_clock_desc", "Show current time and date on the right side of the taskbar")}
                    right={
                      <ToggleSwitch
                        checked={desktopPrefs.taskbarShowClock}
                        onChange={(v) => setPref("taskbarShowClock", v)}
                        label={t("terminal.desktop.prefs.tb_show_clock", "Show clock")}
                      />
                    }
                  />
                )}
                {matchesSearch(t("terminal.desktop.prefs.tb_show_desktop", "Show desktop button"), "show desktop") && (
                  <SettingCard
                    title={t("terminal.desktop.prefs.tb_show_desktop", "Show desktop button")}
                    description={t("terminal.desktop.prefs.tb_show_desktop_desc", "Minimize or restore all windows with one click")}
                    right={
                      <ToggleSwitch
                        checked={desktopPrefs.taskbarShowDesktopButton}
                        onChange={(v) => setPref("taskbarShowDesktopButton", v)}
                        label={t("terminal.desktop.prefs.tb_show_desktop", "Show desktop button")}
                      />
                    }
                  />
                )}
              </>
            )}

            {/* Terminal */}
            {showCategory("terminal") && (
              <>
                {matchesSearch(t("terminal.desktop.prefs.term_font", "Terminal font family"), "font") && (
                  <div className="space-y-2 rounded-[8px] border border-white/[0.07] bg-white/[0.03] px-3.5 py-3">
                    <label htmlFor="km-settings-term-font" className="block text-xs font-medium text-neutral-100">
                      {t("terminal.desktop.prefs.term_font", "Terminal font family")}
                    </label>
                    <input
                      id="km-settings-term-font"
                      type="text"
                      value={fontDraft}
                      placeholder={DEFAULT_TERMINAL_FONT_FAMILY}
                      onChange={(e) => {
                        setFontDraft(e.target.value);
                        if (e.target.value.trim()) setTerm("fontFamily", e.target.value.trim());
                      }}
                      onBlur={() => {
                        const trimmed = fontDraft.trim();
                        if (!trimmed) {
                          setFontDraft(DEFAULT_TERMINAL_FONT_FAMILY);
                          setTerm("fontFamily", DEFAULT_TERMINAL_FONT_FAMILY);
                        }
                      }}
                      className="h-8 w-full rounded-[6px] border border-white/[0.12] bg-black/35 px-2.5 text-xs text-neutral-100 outline-none focus:border-[#007acc]"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {TERMINAL_FONT_PRESETS.map((preset) => {
                        const active = terminalSettings.fontFamily === preset.value;
                        return (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => {
                              setFontDraft(preset.value);
                              setTerm("fontFamily", preset.value);
                            }}
                            className={`cursor-pointer rounded-[5px] border px-2 py-1 text-[11px] transition-colors ${
                              active
                                ? "border-[#55a7e0]/80 bg-[#55a7e0]/20 text-sky-300"
                                : "border-white/[0.10] bg-black/25 text-neutral-300 hover:bg-white/[0.08] hover:text-white"
                            }`}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {matchesSearch(t("terminal.desktop.prefs.term_size", "Terminal font size"), "font size") && (
                  <SliderRow
                    id="km-settings-term-size"
                    label={t("terminal.desktop.prefs.term_size", "Terminal font size")}
                    unit="px"
                    value={terminalSettings.fontSize}
                    min={MIN_TERMINAL_FONT_SIZE}
                    max={MAX_TERMINAL_FONT_SIZE}
                    decreaseLabel={t("terminal.settings.decrease_font_size", "Decrease font size")}
                    increaseLabel={t("terminal.settings.increase_font_size", "Increase font size")}
                    onChange={(v) => setTerm("fontSize", clampTerminalFontSize(v))}
                  />
                )}

                {matchesSearch(t("terminal.desktop.prefs.term_shell_int", "Shell integration"), "shell", "cwd") && (
                  <SettingCard
                    title={t("terminal.desktop.prefs.term_shell_int", "Shell integration")}
                    badge={newSessionBadge}
                    description={t("terminal.desktop.prefs.term_shell_int_desc", "Inject lightweight script to track CWD, command status, and exit code")}
                    right={
                      <ToggleSwitch
                        checked={terminalSettings.shellIntegration}
                        onChange={(v) => setTerm("shellIntegration", v)}
                        label={t("terminal.desktop.prefs.term_shell_int", "Shell integration")}
                      />
                    }
                  />
                )}

                {matchesSearch(t("terminal.desktop.prefs.term_eol", "Convert EOL"), "eol") && (
                  <SettingCard
                    title={t("terminal.desktop.prefs.term_eol", "Convert EOL")}
                    description={t("terminal.desktop.prefs.term_eol_desc", "Treat every newline (\\n) as carriage return + newline (\\r\\n)")}
                    right={
                      <ToggleSwitch
                        checked={terminalSettings.convertEol}
                        onChange={(v) => setTerm("convertEol", v)}
                        label={t("terminal.desktop.prefs.term_eol", "Convert EOL")}
                      />
                    }
                  />
                )}

                {matchesSearch(t("terminal.desktop.prefs.term_retention", "Session retention after disconnect"), "retention", "keepalive") && (
                  <SliderRow
                    id="km-settings-term-retention"
                    label={t("terminal.desktop.prefs.term_retention", "Session retention after disconnect")}
                    badge={newSessionBadge}
                    description={t("terminal.desktop.prefs.term_retention_desc", "Keep background terminal running for auto-reconnect or recovery after unexpected disconnects")}
                    unit="m"
                    value={terminalSettings.sessionRetentionMinutes}
                    min={MIN_TERMINAL_SESSION_RETENTION_MINUTES}
                    max={MAX_TERMINAL_SESSION_RETENTION_MINUTES}
                    decreaseLabel={t("terminal.settings.decrease_session_retention", "Decrease retention")}
                    increaseLabel={t("terminal.settings.increase_session_retention", "Increase retention")}
                    onChange={(v) =>
                      setTerm("sessionRetentionMinutes", clampTerminalSessionRetentionMinutes(v))
                    }
                  />
                )}
              </>
            )}

            {/* Files */}
            {showCategory("files") && (
              <>
                {matchesSearch(t("terminal.desktop.prefs.files_hidden", "Show hidden files by default"), "hidden") && (
                  <SettingCard
                    title={t("terminal.desktop.prefs.files_hidden", "Show hidden files by default")}
                    description={t("terminal.desktop.prefs.files_hidden_desc", "Display dotfiles (starting with .) in newly opened file managers")}
                    right={
                      <ToggleSwitch
                        checked={desktopPrefs.filesShowHidden}
                        onChange={(v) => setPref("filesShowHidden", v)}
                        label={t("terminal.desktop.prefs.files_hidden", "Show hidden files by default")}
                      />
                    }
                  />
                )}
                {matchesSearch(t("file_manager.explorer.item_checkboxes", "Item check boxes"), "checkbox", "select") && (
                  <SettingCard
                    title={t("file_manager.explorer.item_checkboxes", "Item check boxes")}
                    description={t("terminal.desktop.prefs.files_checkboxes_desc", "Show selection check boxes next to files and folders in newly opened Explorer windows")}
                    right={
                      <ToggleSwitch
                        checked={desktopPrefs.filesShowCheckboxes}
                        onChange={(v) => setPref("filesShowCheckboxes", v)}
                        label={t("file_manager.explorer.item_checkboxes", "Item check boxes")}
                      />
                    }
                  />
                )}
                {matchesSearch(t("terminal.desktop.prefs.files_sort_field", "Default sort field"), "sort") && (
                  <SettingCard
                    title={t("terminal.desktop.prefs.files_sort_field", "Default sort field")}
                    right={
                      <SegmentedOption
                        value={desktopPrefs.filesSortField}
                        options={[
                          { value: "name", label: t("terminal.desktop.prefs.files_sort_name", "Name") },
                          { value: "modified", label: t("terminal.desktop.prefs.files_sort_modified", "Modified") },
                          { value: "size", label: t("terminal.desktop.prefs.files_sort_size", "Size") },
                        ]}
                        onChange={(v) => setPref("filesSortField", v)}
                      />
                    }
                  />
                )}
                {matchesSearch(t("terminal.desktop.prefs.files_sort_dir", "Default sort order"), "asc", "desc") && (
                  <SettingCard
                    title={t("terminal.desktop.prefs.files_sort_dir", "Default sort order")}
                    right={
                      <SegmentedOption
                        value={desktopPrefs.filesSortDirection}
                        options={[
                          { value: "asc", label: t("terminal.desktop.prefs.files_sort_asc", "Ascending") },
                          { value: "desc", label: t("terminal.desktop.prefs.files_sort_desc", "Descending") },
                        ]}
                        onChange={(v) => setPref("filesSortDirection", v)}
                      />
                    }
                  />
                )}
                {matchesSearch(t("terminal.desktop.prefs.files_follow_cwd", "Follow terminal CWD on launch"), "cwd", "follow") && (
                  <SettingCard
                    title={t("terminal.desktop.prefs.files_follow_cwd", "Follow terminal CWD on launch")}
                    description={t("terminal.desktop.prefs.files_follow_cwd_desc", "Inherit the shell working directory when opened from a terminal; paths diverge afterward")}
                    right={
                      <ToggleSwitch
                        checked={desktopPrefs.filesFollowTerminalCwd}
                        onChange={(v) => setPref("filesFollowTerminalCwd", v)}
                        label={t("terminal.desktop.prefs.files_follow_cwd", "Follow terminal CWD on launch")}
                      />
                    }
                  />
                )}
                {matchesSearch(t("terminal.desktop.prefs.files_dblclick", "Double-click open behavior"), "reuse", "new window") && (
                  <SettingCard
                    title={t("terminal.desktop.prefs.files_dblclick", "Double-click open behavior")}
                    description={t("terminal.desktop.prefs.files_dblclick_desc", "Open as a tab in the most recently used editor for that server or always open a new window")}
                    right={
                      <SegmentedOption<OpenMode>
                        value={desktopPrefs.filesDoubleClickBehavior}
                        options={[
                          { value: "reuse", label: t("terminal.desktop.prefs.mode_reuse", "Reuse recent") },
                          { value: "new", label: t("terminal.desktop.prefs.mode_new", "New window") },
                        ]}
                        onChange={(v) => setPref("filesDoubleClickBehavior", v)}
                      />
                    }
                  />
                )}
                {matchesSearch(t("terminal.desktop.prefs.files_view_mode", "Default view mode"), "details", "grid", "list", "view") && (
                  <SettingCard
                    title={t("terminal.desktop.prefs.files_view_mode", "Default view mode")}
                    right={
                      <SegmentedOption
                        value={desktopPrefs.filesViewMode}
                        options={[
                          { value: "details", label: t("file_manager.explorer.view_details", "Details") },
                          { value: "list", label: t("file_manager.explorer.view_list", "List") },
                          { value: "grid-md", label: t("file_manager.explorer.view_grid_md", "Grid") },
                          { value: "grid-lg", label: t("file_manager.explorer.view_grid_lg", "Large") },
                        ]}
                        onChange={(v) => setPref("filesViewMode", v)}
                      />
                    }
                  />
                )}
                {matchesSearch(t("terminal.desktop.prefs.files_nav_pane", "Show navigation pane"), "nav", "tree", "sidebar") && (
                  <SettingCard
                    title={t("terminal.desktop.prefs.files_nav_pane", "Show navigation pane")}
                    description={t("terminal.desktop.prefs.files_nav_pane_desc", "Display Quick access, roots and folder tree on the left in new Explorer windows")}
                    right={
                      <ToggleSwitch
                        checked={desktopPrefs.filesShowNavPane}
                        onChange={(v) => setPref("filesShowNavPane", v)}
                        label={t("terminal.desktop.prefs.files_nav_pane", "Show navigation pane")}
                      />
                    }
                  />
                )}
                {matchesSearch(t("terminal.desktop.prefs.files_details_pane", "Show details & preview pane"), "details", "preview", "pane") && (
                  <SettingCard
                    title={t("terminal.desktop.prefs.files_details_pane", "Show details & preview pane")}
                    description={t("terminal.desktop.prefs.files_details_pane_desc", "Display metadata and quick file preview on the right in new Explorer windows")}
                    right={
                      <ToggleSwitch
                        checked={desktopPrefs.filesShowDetailsPane}
                        onChange={(v) => setPref("filesShowDetailsPane", v)}
                        label={t("terminal.desktop.prefs.files_details_pane", "Show details & preview pane")}
                      />
                    }
                  />
                )}
              </>
            )}

            {/* Editor */}
            {showCategory("editor") && (
              <>
                {matchesSearch(t("terminal.desktop.prefs.editor_default_root", "Default root directory"), "root", "directory", "folder", "path") && (
                  <div className="space-y-2 rounded-[8px] border border-white/[0.07] bg-white/[0.03] px-3.5 py-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <label htmlFor="km-settings-editor-root" className="block text-xs font-medium text-neutral-100">
                          {t("terminal.desktop.prefs.editor_default_root", "Default root directory")}
                        </label>
                        <p className="mt-0.5 text-[11px] leading-4 text-neutral-400">
                          {t("terminal.desktop.prefs.editor_default_root_desc", "Initial root path for the editor file tree when opened directly (fresh opens from Explorer use the file's directory)")}
                        </p>
                      </div>
                      {desktopPrefs.editorDefaultRootDir !== "/" && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditorRootDraft("/");
                            setPref("editorDefaultRootDir", "/");
                          }}
                          className="shrink-0 cursor-pointer rounded border border-white/[0.12] bg-white/[0.06] px-2 py-0.5 text-[10.5px] text-neutral-300 hover:bg-white/[0.12] hover:text-white"
                        >
                          /
                        </button>
                      )}
                    </div>
                    <input
                      id="km-settings-editor-root"
                      type="text"
                      value={editorRootDraft}
                      placeholder="/"
                      onChange={(e) => setEditorRootDraft(e.target.value)}
                      onBlur={() => {
                        const normalized = editorRootDraft.trim().replace(/\\/g, "/").replace(/\/+$/, "") || "/";
                        setEditorRootDraft(normalized);
                        if (normalized !== desktopPrefs.editorDefaultRootDir) {
                          setPref("editorDefaultRootDir", normalized);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          const normalized = editorRootDraft.trim().replace(/\\/g, "/").replace(/\/+$/, "") || "/";
                          setEditorRootDraft(normalized);
                          setPref("editorDefaultRootDir", normalized);
                        }
                      }}
                      className="h-8 w-full rounded-[6px] border border-white/[0.12] bg-black/35 px-2.5 font-mono text-xs text-neutral-100 placeholder-neutral-500 outline-none focus:border-[#007acc]"
                    />
                  </div>
                )}
                {matchesSearch(t("terminal.desktop.prefs.editor_font", "Editor font family"), "font") && (
                  <div className="space-y-2 rounded-[8px] border border-white/[0.07] bg-white/[0.03] px-3.5 py-3">
                    <label htmlFor="km-settings-editor-font" className="block text-xs font-medium text-neutral-100">
                      {t("terminal.desktop.prefs.editor_font", "Editor font family (blank follows terminal)")}
                    </label>
                    <input
                      id="km-settings-editor-font"
                      type="text"
                      value={editorFontDraft}
                      placeholder={terminalSettings.fontFamily}
                      onChange={(e) => {
                        setEditorFontDraft(e.target.value);
                        setPref("editorFontFamily", e.target.value.trim());
                      }}
                      className="h-8 w-full rounded-[6px] border border-white/[0.12] bg-black/35 px-2.5 text-xs text-neutral-100 placeholder-neutral-500 outline-none focus:border-[#007acc]"
                    />
                  </div>
                )}
                {matchesSearch(t("terminal.desktop.prefs.editor_size", "Editor font size"), "font size") && (
                  <SliderRow
                    id="km-settings-editor-size"
                    label={t("terminal.desktop.prefs.editor_size", "Editor font size")}
                    unit="px"
                    value={desktopPrefs.editorFontSize}
                    min={8}
                    max={48}
                    decreaseLabel={decLabel("editor font size")}
                    increaseLabel={incLabel("editor font size")}
                    onChange={(v) => setPref("editorFontSize", v)}
                  />
                )}
                {matchesSearch(t("terminal.desktop.prefs.editor_tab_size", "Default indent size"), "tab size", "spaces") && (
                  <SettingCard
                    title={t("terminal.desktop.prefs.editor_tab_size", "Default indent size")}
                    right={
                      <SegmentedOption<2 | 4 | 8>
                        value={desktopPrefs.editorTabSize}
                        options={[
                          { value: 2, label: t("terminal.desktop.prefs.editor_spaces", { count: 2, defaultValue: "2 spaces" }) },
                          { value: 4, label: t("terminal.desktop.prefs.editor_spaces", { count: 4, defaultValue: "4 spaces" }) },
                          { value: 8, label: t("terminal.desktop.prefs.editor_spaces", { count: 8, defaultValue: "8 spaces" }) },
                        ]}
                        onChange={(v) => setPref("editorTabSize", v)}
                      />
                    }
                  />
                )}
                {matchesSearch(t("terminal.desktop.prefs.editor_wrap", "Word wrap"), "word wrap") && (
                  <SettingCard
                    title={t("terminal.desktop.prefs.editor_wrap", "Word wrap")}
                    right={
                      <ToggleSwitch
                        checked={desktopPrefs.editorWordWrap}
                        onChange={(v) => setPref("editorWordWrap", v)}
                        label={t("terminal.desktop.prefs.editor_wrap", "Word wrap")}
                      />
                    }
                  />
                )}
                {matchesSearch(t("terminal.desktop.prefs.editor_explorer", "Show explorer by default"), "explorer") && (
                  <SettingCard
                    title={t("terminal.desktop.prefs.editor_explorer", "Show explorer by default")}
                    right={
                      <ToggleSwitch
                        checked={desktopPrefs.editorShowExplorer}
                        onChange={(v) => setPref("editorShowExplorer", v)}
                        label={t("terminal.desktop.prefs.editor_explorer", "Show explorer by default")}
                      />
                    }
                  />
                )}
                {matchesSearch(t("terminal.desktop.prefs.editor_outline", "Show outline by default"), "outline") && (
                  <SettingCard
                    title={t("terminal.desktop.prefs.editor_outline", "Show outline by default")}
                    right={
                      <ToggleSwitch
                        checked={desktopPrefs.editorShowOutline}
                        onChange={(v) => setPref("editorShowOutline", v)}
                        label={t("terminal.desktop.prefs.editor_outline", "Show outline by default")}
                      />
                    }
                  />
                )}
                {matchesSearch(t("terminal.desktop.prefs.editor_minimap", "Show minimap"), "minimap") && (
                  <SettingCard
                    title={t("terminal.desktop.prefs.editor_minimap", "Show minimap")}
                    right={
                      <ToggleSwitch
                        checked={desktopPrefs.editorShowMinimap}
                        onChange={(v) => setPref("editorShowMinimap", v)}
                        label={t("terminal.desktop.prefs.editor_minimap", "Show minimap")}
                      />
                    }
                  />
                )}
                {matchesSearch(t("terminal.desktop.prefs.editor_open_mode", "Default open mode"), "reuse", "new") && (
                  <SettingCard
                    title={t("terminal.desktop.prefs.editor_open_mode", "Default open mode")}
                    description={t("terminal.desktop.prefs.editor_open_mode_desc", "Reuse existing window or create a new one when launched from other entry points")}
                    right={
                      <SegmentedOption<OpenMode>
                        value={desktopPrefs.editorOpenMode}
                        options={[
                          { value: "reuse", label: t("terminal.desktop.prefs.mode_reuse", "Reuse recent") },
                          { value: "new", label: t("terminal.desktop.prefs.mode_new", "New window") },
                        ]}
                        onChange={(v) => setPref("editorOpenMode", v)}
                      />
                    }
                  />
                )}
              </>
            )}

            {/* Shortcuts */}
            {showCategory("shortcuts") && (
              <div className="space-y-1.5">
                {filteredShortcuts.length === 0 ? (
                  <div className="py-10 text-center text-xs text-neutral-500">
                    {t("terminal.desktop.no_shortcuts", "No matching shortcuts")}
                  </div>
                ) : (
                  filteredShortcuts.map((item) => (
                    <div
                      key={`${item.category}-${item.keys}`}
                      className="flex items-center justify-between gap-3 rounded-[7px] border border-white/[0.06] bg-white/[0.025] px-3 py-2 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="shrink-0 rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-neutral-400">
                          {item.category}
                        </span>
                        <span className="truncate text-neutral-200">{item.action}</span>
                      </div>
                      <kbd className="shrink-0 rounded border border-white/[0.12] bg-black/40 px-2 py-0.5 font-mono text-[11px] text-sky-300">
                        {item.keys}
                      </kbd>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default SettingsWindowContent;
