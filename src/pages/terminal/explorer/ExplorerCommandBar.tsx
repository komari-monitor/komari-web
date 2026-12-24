import { DropdownMenu } from "@radix-ui/themes";
import {
  ArrowUpDown,
  Check,
  CheckSquare,
  ChevronDown,
  ClipboardPaste,
  Copy,
  Download,
  Ellipsis,
  Eye,
  FilePlus2,
  FolderPlus,
  FolderUp,
  Info,
  LayoutGrid,
  LayoutList,
  List,
  PanelLeft,
  PanelRight,
  Pencil,
  Plus,
  Scissors,
  SquareTerminal,
  Table2,
  Trash2,
  Upload,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type {
  ExplorerColumnKey,
  ExplorerColumnVisibility,
  ExplorerSortConfig,
  ExplorerSortField,
  ExplorerViewMode,
} from "./explorerTypes";

interface ExplorerCommandBarProps {
  compact: boolean;
  selectionCount: number;
  hasDownloadableSelection: boolean;
  canPaste: boolean;
  showHidden: boolean;
  showCheckboxes: boolean;
  sortConfig: ExplorerSortConfig;
  viewMode: ExplorerViewMode;
  columnVisibility: ExplorerColumnVisibility;
  showNavPane: boolean;
  showDetailsPane: boolean;
  onCreateFile: () => void;
  onCreateFolder: () => void;
  onCut: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onRename: () => void;
  onDownload: () => void;
  onUploadFiles: () => void;
  onUploadFolder: () => void;
  onDelete: () => void;
  onOpenTerminal: () => void;
  onOpenProperties: () => void;
  onSelectAll: () => void;
  onInvertSelection: () => void;
  onSortChange: (field: ExplorerSortField) => void;
  onToggleFoldersFirst: () => void;
  onViewModeChange: (mode: ExplorerViewMode) => void;
  onToggleHidden: () => void;
  onToggleCheckboxes: () => void;
  onToggleColumn: (col: ExplorerColumnKey) => void;
  onToggleNavPane: () => void;
  onToggleDetailsPane: () => void;
}

const cmdBtnClass =
  "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-[5px] border-0 bg-transparent px-2 text-xs text-neutral-200 transition-colors hover:bg-white/[0.10] hover:text-white disabled:cursor-default disabled:opacity-35";

const iconOnlyBtnClass =
  "inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[5px] border-0 bg-transparent text-neutral-200 transition-colors hover:bg-white/[0.10] hover:text-white disabled:cursor-default disabled:opacity-35";

export function ExplorerCommandBar({
  compact,
  selectionCount,
  hasDownloadableSelection,
  canPaste,
  showHidden,
  showCheckboxes,
  sortConfig,
  viewMode,
  columnVisibility,
  showNavPane,
  showDetailsPane,
  onCreateFile,
  onCreateFolder,
  onCut,
  onCopy,
  onPaste,
  onRename,
  onDownload,
  onUploadFiles,
  onUploadFolder,
  onDelete,
  onOpenTerminal,
  onOpenProperties,
  onSelectAll,
  onInvertSelection,
  onSortChange,
  onToggleFoldersFirst,
  onViewModeChange,
  onToggleHidden,
  onToggleCheckboxes,
  onToggleColumn,
  onToggleNavPane,
  onToggleDetailsPane,
}: ExplorerCommandBarProps) {
  const { t } = useTranslation();

  const sortFields: Array<{ key: ExplorerSortField; label: string }> = [
    { key: "name", label: t("file_manager.sort_name", "Name") },
    { key: "modified", label: t("file_manager.sort_modified", "Date modified") },
    { key: "type", label: t("file_manager.explorer.col_type", "Type") },
    { key: "size", label: t("file_manager.sort_size", "Size") },
    { key: "permissions", label: t("file_manager.mode", "Permissions") },
    { key: "owner", label: t("file_manager.owner", "Owner") },
  ];

  const viewOptions: Array<{ mode: ExplorerViewMode; label: string; icon: typeof Table2 }> = [
    { mode: "details", label: t("file_manager.explorer.view_details", "Details"), icon: Table2 },
    { mode: "list", label: t("file_manager.explorer.view_list", "List"), icon: List },
    { mode: "grid-md", label: t("file_manager.explorer.view_grid_md", "Medium icons"), icon: LayoutGrid },
    { mode: "grid-lg", label: t("file_manager.explorer.view_grid_lg", "Large icons"), icon: LayoutList },
  ];

  const columnOptions: Array<{ key: ExplorerColumnKey; label: string }> = [
    { key: "modified", label: t("file_manager.explorer.col_modified", "Date modified") },
    { key: "type", label: t("file_manager.explorer.col_type", "Type") },
    { key: "size", label: t("file_manager.explorer.col_size", "Size") },
    { key: "permissions", label: t("file_manager.mode", "Permissions") },
    { key: "owner", label: t("file_manager.owner", "Owner") },
  ];

  const ActiveViewIcon =
    viewOptions.find((item) => item.mode === viewMode)?.icon ?? Table2;

  return (
    <div
      data-explorer-commandbar="true"
      className="flex h-10 shrink-0 items-center gap-0.5 border-b border-white/[0.08] bg-[#1a1c21]/80 px-2 select-none"
    >
      {/* New Dropdown */}
      <DropdownMenu.Root>
        <DropdownMenu.Trigger>
          <button
            type="button"
            className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-[5px] border border-white/[0.10] bg-white/[0.06] px-2 text-xs font-medium text-neutral-100 transition-colors hover:bg-white/[0.12]"
            title={t("file_manager.explorer.new", "New")}
          >
            <Plus size={13.5} className="text-[#55a7e0]" />
            {!compact && <span>{t("file_manager.explorer.new", "New")}</span>}
            <ChevronDown size={11} className="text-neutral-400" />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Content size="1" color="gray" highContrast>
          <DropdownMenu.Item onSelect={onCreateFolder}>
            <FolderPlus size={14} className="text-[#e5b567]" />
            {t("file_manager.new_folder", "New Folder")}
          </DropdownMenu.Item>
          <DropdownMenu.Item onSelect={onCreateFile}>
            <FilePlus2 size={14} className="text-[#6cb6ff]" />
            {t("file_manager.new_file", "New File")}
          </DropdownMenu.Item>
          <DropdownMenu.Separator />
          <DropdownMenu.Item onSelect={onUploadFiles}>
            <Upload size={14} />
            {t("file_manager.upload", "Upload files")}
          </DropdownMenu.Item>
          <DropdownMenu.Item onSelect={onUploadFolder}>
            <FolderUp size={14} />
            {t("file_manager.explorer.upload_folder", "Upload folder")}
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Root>

      <div className="mx-1 h-4 w-px shrink-0 bg-white/[0.10]" />

      {/* Clipboard + Rename + Download + Delete */}
      <button
        type="button"
        className={iconOnlyBtnClass}
        disabled={selectionCount === 0}
        onClick={onCut}
        title={t("file_manager.cut", "Cut (Ctrl+X)")}
        aria-label={t("file_manager.cut", "Cut")}
      >
        <Scissors size={14} />
      </button>
      <button
        type="button"
        className={iconOnlyBtnClass}
        disabled={selectionCount === 0}
        onClick={onCopy}
        title={t("file_manager.copy", "Copy (Ctrl+C)")}
        aria-label={t("file_manager.copy", "Copy")}
      >
        <Copy size={14} />
      </button>
      <button
        type="button"
        className={iconOnlyBtnClass}
        disabled={!canPaste}
        onClick={onPaste}
        title={t("file_manager.paste", "Paste (Ctrl+V)")}
        aria-label={t("file_manager.paste", "Paste")}
      >
        <ClipboardPaste size={14} />
      </button>
      <button
        type="button"
        className={iconOnlyBtnClass}
        disabled={selectionCount !== 1}
        onClick={onRename}
        title={t("file_manager.rename", "Rename (F2)")}
        aria-label={t("file_manager.rename", "Rename")}
      >
        <Pencil size={13.5} />
      </button>
      <button
        type="button"
        className={iconOnlyBtnClass}
        disabled={!hasDownloadableSelection}
        onClick={onDownload}
        title={t("file_manager.download", "Download")}
        aria-label={t("file_manager.download", "Download")}
      >
        <Download size={14} />
      </button>
      <button
        type="button"
        className={`${iconOnlyBtnClass} hover:!text-[#f48771]`}
        disabled={selectionCount === 0}
        onClick={onDelete}
        title={t("file_manager.delete", "Delete (Del)")}
        aria-label={t("file_manager.delete", "Delete")}
      >
        <Trash2 size={14} />
      </button>

      <div className="mx-1 h-4 w-px shrink-0 bg-white/[0.10]" />

      {/* Upload & Open in Terminal */}
      <button
        type="button"
        className={compact ? iconOnlyBtnClass : cmdBtnClass}
        onClick={onUploadFiles}
        title={t("file_manager.upload", "Upload")}
      >
        <Upload size={13.5} />
        {!compact && <span>{t("file_manager.upload", "Upload")}</span>}
      </button>
      <button
        type="button"
        className={compact ? iconOnlyBtnClass : cmdBtnClass}
        onClick={onOpenTerminal}
        title={t("file_manager.explorer.open_in_terminal", "Open in Terminal")}
      >
        <SquareTerminal size={13.5} className="text-[#55a7e0]" />
        {!compact && <span>{t("file_manager.explorer.terminal", "Terminal")}</span>}
      </button>

      <div className="ml-auto flex items-center gap-0.5">
        {/* Sort Menu */}
        <DropdownMenu.Root>
          <DropdownMenu.Trigger>
            <button
              type="button"
              className={compact ? iconOnlyBtnClass : cmdBtnClass}
              title={t("file_manager.sort", "Sort")}
            >
              <ArrowUpDown size={13.5} />
              {!compact && <span>{t("file_manager.sort", "Sort")}</span>}
              {!compact && <ChevronDown size={11} className="text-neutral-400" />}
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Content size="1" color="gray" highContrast>
            {sortFields.map(({ key, label }) => (
              <DropdownMenu.Item key={key} onSelect={() => onSortChange(key)}>
                <span className="inline-flex w-3.5 items-center justify-center">
                  {sortConfig.field === key ? <Check size={12} /> : null}
                </span>
                <span>{label}</span>
                {sortConfig.field === key && (
                  <span className="ml-auto pl-3 text-[10px] opacity-70">
                    {sortConfig.direction === "asc" ? "↑" : "↓"}
                  </span>
                )}
              </DropdownMenu.Item>
            ))}
            <DropdownMenu.Separator />
            <DropdownMenu.Item onSelect={onToggleFoldersFirst}>
              <span className="inline-flex w-3.5 items-center justify-center">
                {sortConfig.foldersFirst ? <Check size={12} /> : null}
              </span>
              {t("file_manager.explorer.folders_first", "Folders first")}
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Root>

        {/* View Menu */}
        <DropdownMenu.Root>
          <DropdownMenu.Trigger>
            <button
              type="button"
              data-explorer-view-trigger="true"
              className={compact ? iconOnlyBtnClass : cmdBtnClass}
              title={t("file_manager.explorer.view", "View")}
            >
              <ActiveViewIcon size={13.5} />
              {!compact && <span>{t("file_manager.explorer.view", "View")}</span>}
              {!compact && <ChevronDown size={11} className="text-neutral-400" />}
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Content size="1" color="gray" highContrast>
            {viewOptions.map(({ mode, label, icon: Icon }) => (
              <DropdownMenu.Item key={mode} onSelect={() => onViewModeChange(mode)}>
                <span className="inline-flex w-3.5 items-center justify-center">
                  {viewMode === mode ? <Check size={12} /> : null}
                </span>
                <Icon size={13} />
                <span>{label}</span>
              </DropdownMenu.Item>
            ))}
            <DropdownMenu.Separator />
            <DropdownMenu.Item onSelect={onToggleHidden}>
              <span className="inline-flex w-3.5 items-center justify-center">
                {showHidden ? <Check size={12} /> : null}
              </span>
              <Eye size={13} />
              {t("file_manager.show_hidden", "Show hidden items")}
            </DropdownMenu.Item>
            <DropdownMenu.Item onSelect={onToggleCheckboxes}>
              <span className="inline-flex w-3.5 items-center justify-center">
                {showCheckboxes ? <Check size={12} /> : null}
              </span>
              <CheckSquare size={13} />
              {t("file_manager.explorer.item_checkboxes", "Item check boxes")}
            </DropdownMenu.Item>
            {viewMode === "details" && (
              <>
                <DropdownMenu.Separator />
                <DropdownMenu.Label>
                  {t("file_manager.explorer.columns", "Columns")}
                </DropdownMenu.Label>
                {columnOptions.map(({ key, label }) => (
                  <DropdownMenu.Item key={key} onSelect={() => onToggleColumn(key)}>
                    <span className="inline-flex w-3.5 items-center justify-center">
                      {columnVisibility[key] ? <Check size={12} /> : null}
                    </span>
                    {label}
                  </DropdownMenu.Item>
                ))}
              </>
            )}
          </DropdownMenu.Content>
        </DropdownMenu.Root>

        {/* Pane Toggles */}
        <button
          type="button"
          className={`${iconOnlyBtnClass} ${showNavPane ? "!bg-white/[0.10] !text-[#55a7e0]" : ""}`}
          onClick={onToggleNavPane}
          title={t("file_manager.explorer.nav_pane", "Navigation pane")}
          aria-pressed={showNavPane}
        >
          <PanelLeft size={14} />
        </button>
        <button
          type="button"
          className={`${iconOnlyBtnClass} ${showDetailsPane ? "!bg-white/[0.10] !text-[#55a7e0]" : ""}`}
          onClick={onToggleDetailsPane}
          title={t("file_manager.explorer.details_pane", "Details & preview pane")}
          aria-pressed={showDetailsPane}
        >
          <PanelRight size={14} />
        </button>

        {/* More Menu */}
        <DropdownMenu.Root>
          <DropdownMenu.Trigger>
            <button
              type="button"
              className={iconOnlyBtnClass}
              title={t("common.more", "More")}
              aria-label={t("common.more", "More")}
            >
              <Ellipsis size={14} />
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Content size="1" color="gray" highContrast>
            <DropdownMenu.Item onSelect={onUploadFolder}>
              <FolderUp size={13.5} />
              {t("file_manager.explorer.upload_folder", "Upload folder")}
            </DropdownMenu.Item>
            <DropdownMenu.Separator />
            <DropdownMenu.Item onSelect={onSelectAll}>
              {t("file_manager.explorer.select_all", "Select all")}
            </DropdownMenu.Item>
            <DropdownMenu.Item onSelect={onInvertSelection}>
              {t("file_manager.explorer.invert_selection", "Invert selection")}
            </DropdownMenu.Item>
            <DropdownMenu.Separator />
            <DropdownMenu.Item disabled={selectionCount !== 1} onSelect={onOpenProperties}>
              <Info size={13.5} />
              {t("file_manager.explorer.properties", "Properties")}
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Root>
      </div>
    </div>
  );
}

export default ExplorerCommandBar;
