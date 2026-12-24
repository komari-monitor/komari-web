import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Copy, Link2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
  copyTextToClipboard,
  formatFileSize,
  type RemoteFileInfo,
} from "../fileManagerApi";
import { FileTypeIcon } from "../fileIcons";
import type { ExplorerPermissionBits } from "./explorerTypes";
import {
  formatExactBytes,
  formatExplorerDate,
  formatOctalMode,
  formatRwxString,
  getFileExtension,
  parseOctalMode,
} from "./explorerUtils";

interface ExplorerPropertiesDialogProps {
  file: RemoteFileInfo | null;
  submitting: boolean;
  onClose: () => void;
  onApply: (
    file: RemoteFileInfo,
    changes: { mode?: string; owner?: string; group?: string },
  ) => Promise<void>;
}

const DEFAULT_BITS: ExplorerPermissionBits = {
  special: 0,
  owner: { read: true, write: true, execute: true },
  group: { read: true, write: false, execute: true },
  other: { read: true, write: false, execute: true },
};

export function ExplorerPropertiesDialog({
  file,
  submitting,
  onClose,
  onApply,
}: ExplorerPropertiesDialogProps) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<"general" | "permissions">("general");
  const [bits, setBits] = useState<ExplorerPermissionBits>(DEFAULT_BITS);
  const [modeInput, setModeInput] = useState("0755");
  const [ownerInput, setOwnerInput] = useState("");
  const [groupInput, setGroupInput] = useState("");

  useEffect(() => {
    if (!file) return;
    setTab("general");
    const initialMode = file.mode_octal || (file.is_dir ? "0755" : "0644");
    const parsed = parseOctalMode(initialMode) ?? DEFAULT_BITS;
    setBits(parsed);
    setModeInput(formatOctalMode(parsed));
    setOwnerInput(file.owner || (file.uid >= 0 ? String(file.uid) : ""));
    setGroupInput(file.group || (file.gid >= 0 ? String(file.gid) : ""));
  }, [file]);

  useEffect(() => {
    if (!file) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [file, onClose]);

  if (!file || typeof document === "undefined") return null;

  const updateBits = (next: ExplorerPermissionBits) => {
    setBits(next);
    setModeInput(formatOctalMode(next));
  };

  const handleModeInputChange = (val: string) => {
    setModeInput(val);
    const parsed = parseOctalMode(val);
    if (parsed) setBits(parsed);
  };

  const toggleTriad = (
    who: "owner" | "group" | "other",
    perm: "read" | "write" | "execute",
  ) => {
    updateBits({
      ...bits,
      [who]: { ...bits[who], [perm]: !bits[who][perm] },
    });
  };

  const toggleSpecial = (mask: 4 | 2 | 1) => {
    updateBits({
      ...bits,
      special: bits.special ^ mask,
    });
  };

  const initialMode = file.mode_octal || (file.is_dir ? "0755" : "0644");
  const initialOwner = file.owner || (file.uid >= 0 ? String(file.uid) : "");
  const initialGroup = file.group || (file.gid >= 0 ? String(file.gid) : "");
  const modeValid = parseOctalMode(modeInput) !== null;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!modeValid) return;
    const changes: { mode?: string; owner?: string; group?: string } = {};
    const normalizedMode = modeInput.trim().padStart(4, "0");
    if (normalizedMode !== initialMode.padStart(4, "0")) {
      changes.mode = normalizedMode;
    }
    if (ownerInput.trim() !== initialOwner || groupInput.trim() !== initialGroup) {
      changes.owner = ownerInput.trim();
      changes.group = groupInput.trim();
    }
    if (changes.mode !== undefined || changes.owner !== undefined || changes.group !== undefined) {
      await onApply(file, changes);
    } else {
      onClose();
    }
  };

  const typeLabel = file.is_symlink
    ? t("file_manager.explorer.type_symlink", "Symbolic Link")
    : file.is_dir
      ? t("file_manager.explorer.type_folder", "Folder")
      : getFileExtension(file.name)
        ? `${getFileExtension(file.name).toUpperCase()} ${t("file_manager.explorer.type_file_suffix", "File")}`
        : t("file_manager.explorer.type_file", "File");

  return createPortal(
    <div
      data-explorer-properties-dialog="true"
      className="fixed inset-0 z-[100000] flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={(event) => {
          void handleSubmit(event);
        }}
        className="flex w-full max-w-[440px] flex-col overflow-hidden rounded-[10px] border border-white/[0.14] bg-[#1c1e24] text-xs text-neutral-100 shadow-[0_24px_64px_rgba(0,0,0,0.72)]"
      >
        {/* Header */}
        <div className="flex items-center gap-2 border-b border-white/[0.08] px-4 py-3">
          <FileTypeIcon name={file.name} isDir={file.is_dir} size={18} />
          <div className="min-w-0 flex-1 truncate font-medium text-white">
            {file.name} — {t("file_manager.explorer.properties", "Properties")}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close", "Close")}
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-neutral-400 hover:bg-white/[0.10] hover:text-white"
          >
            <X size={14} />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 border-b border-white/[0.08] bg-black/20 px-4 pt-2">
          {(["general", "permissions"] as const).map((key) => (
            <button
              key={key}
              type="button"
              data-props-tab={key}
              onClick={() => setTab(key)}
              className={`cursor-pointer rounded-t-[6px] border border-b-0 px-3 py-1.5 text-xs transition-colors ${
                tab === key
                  ? "border-white/[0.12] bg-[#1c1e24] font-medium text-white"
                  : "border-transparent bg-transparent text-neutral-400 hover:text-neutral-200"
              }`}
            >
              {key === "general"
                ? t("file_manager.explorer.props_general", "General")
                : t("file_manager.permissions", "Permissions")}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="min-h-[250px] p-4">
          {tab === "general" ? (
            <div className="space-y-3">
              <div className="flex items-center gap-3 rounded-[7px] border border-white/[0.08] bg-white/[0.03] p-3">
                <FileTypeIcon name={file.name} isDir={file.is_dir} size={34} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-white">{file.name}</div>
                  <div className="text-[11px] text-neutral-400">{typeLabel}</div>
                </div>
              </div>

              <div className="space-y-2 text-[11.5px]">
                <div className="flex items-start gap-3">
                  <span className="w-20 shrink-0 text-neutral-400">{t("file_manager.path", "Location")}</span>
                  <div className="flex min-w-0 flex-1 items-start gap-1.5">
                    <span className="min-w-0 flex-1 break-all font-mono text-[11px] text-neutral-200">
                      {file.path}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void copyTextToClipboard(file.path).then((ok) => {
                          if (ok) toast.success(t("file_manager.copy_path_success", "Path copied"));
                        });
                      }}
                      className="inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded border-0 bg-white/[0.06] text-neutral-300 hover:bg-white/[0.12]"
                      title={t("file_manager.copy_path", "Copy path")}
                    >
                      <Copy size={11} />
                    </button>
                  </div>
                </div>
                {file.is_symlink && file.target && (
                  <div className="flex items-start gap-3">
                    <span className="flex w-20 shrink-0 items-center gap-1 text-[#6a9955]">
                      <Link2 size={11} />
                      {t("file_manager.explorer.symlink_target", "Target")}
                    </span>
                    <span className="min-w-0 flex-1 break-all font-mono text-[11px] text-neutral-200">
                      {file.target}
                    </span>
                  </div>
                )}
                {!file.is_dir && (
                  <div className="flex items-center gap-3">
                    <span className="w-20 shrink-0 text-neutral-400">{t("file_manager.explorer.col_size", "Size")}</span>
                    <span className="tabular-nums text-neutral-200">
                      {formatFileSize(file.size)} ({formatExactBytes(file.size)})
                    </span>
                  </div>
                )}
                <div className="flex items-center gap-3">
                  <span className="w-20 shrink-0 text-neutral-400">{t("file_manager.explorer.col_modified", "Date modified")}</span>
                  <span className="tabular-nums text-neutral-200">
                    {formatExplorerDate(file.modified_at)}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="w-20 shrink-0 text-neutral-400">{t("file_manager.mode", "Mode")}</span>
                  <span className="font-mono text-neutral-200">
                    {file.mode_octal || "-"} ({file.mode || formatRwxString(bits)})
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="w-20 shrink-0 text-neutral-400">{t("file_manager.owner", "Owner")}</span>
                  <span className="font-mono text-neutral-200">
                    {file.owner || file.uid}:{file.group || file.gid}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Permission Matrix */}
              <div className="overflow-hidden rounded-[7px] border border-white/[0.10] bg-black/25">
                <div className="grid grid-cols-4 border-b border-white/[0.08] bg-white/[0.04] px-3 py-1.5 text-[10.5px] font-medium text-neutral-400">
                  <span>{t("file_manager.explorer.perm_scope", "Scope")}</span>
                  <span className="text-center">{t("file_manager.explorer.perm_read", "Read (r)")}</span>
                  <span className="text-center">{t("file_manager.explorer.perm_write", "Write (w)")}</span>
                  <span className="text-center">{t("file_manager.explorer.perm_exec", "Exec (x)")}</span>
                </div>
                {(["owner", "group", "other"] as const).map((who) => (
                  <div
                    key={who}
                    className="grid grid-cols-4 items-center border-b border-white/[0.05] px-3 py-2 last:border-b-0"
                  >
                    <span className="text-[11.5px] text-neutral-200">
                      {who === "owner"
                        ? t("file_manager.owner", "Owner")
                        : who === "group"
                          ? t("file_manager.group", "Group")
                          : t("file_manager.explorer.perm_other", "Others")}
                    </span>
                    {(["read", "write", "execute"] as const).map((perm) => (
                      <label key={perm} className="flex cursor-pointer justify-center">
                        <input
                          type="checkbox"
                          data-perm-check={`${who}-${perm}`}
                          checked={bits[who][perm]}
                          onChange={() => toggleTriad(who, perm)}
                          className="h-3.5 w-3.5 cursor-pointer accent-[#55a7e0]"
                        />
                      </label>
                    ))}
                  </div>
                ))}
              </div>

              {/* Special bits */}
              <div className="flex flex-wrap items-center gap-3 px-0.5 text-[11px] text-neutral-300">
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={Boolean(bits.special & 4)}
                    onChange={() => toggleSpecial(4)}
                    className="accent-[#55a7e0]"
                  />
                  SetUID
                </label>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={Boolean(bits.special & 2)}
                    onChange={() => toggleSpecial(2)}
                    className="accent-[#55a7e0]"
                  />
                  SetGID
                </label>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={Boolean(bits.special & 1)}
                    onChange={() => toggleSpecial(1)}
                    className="accent-[#55a7e0]"
                  />
                  Sticky
                </label>
                <span className="ml-auto rounded bg-white/[0.06] px-2 py-0.5 font-mono text-[11px] text-[#6cb6ff]">
                  {formatRwxString(bits)}
                </span>
              </div>

              {/* Octal + Owner/Group inputs */}
              <div className="grid grid-cols-3 gap-2 pt-1">
                <label className="flex flex-col gap-1">
                  <span className="text-[10.5px] text-neutral-400">{t("file_manager.mode", "Octal")}</span>
                  <input
                    data-perm-octal="true"
                    value={modeInput}
                    onChange={(event) => handleModeInputChange(event.target.value)}
                    className={`h-7 rounded-[5px] border bg-black/40 px-2 font-mono text-xs text-white outline-none ${
                      modeValid ? "border-white/[0.14] focus:border-[#55a7e0]" : "border-red-500"
                    }`}
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[10.5px] text-neutral-400">{t("file_manager.owner", "Owner")}</span>
                  <input
                    value={ownerInput}
                    onChange={(event) => setOwnerInput(event.target.value)}
                    className="h-7 rounded-[5px] border border-white/[0.14] bg-black/40 px-2 font-mono text-xs text-white outline-none focus:border-[#55a7e0]"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[10.5px] text-neutral-400">{t("file_manager.group", "Group")}</span>
                  <input
                    value={groupInput}
                    onChange={(event) => setGroupInput(event.target.value)}
                    className="h-7 rounded-[5px] border border-white/[0.14] bg-black/40 px-2 font-mono text-xs text-white outline-none focus:border-[#55a7e0]"
                  />
                </label>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex justify-end gap-2 border-t border-white/[0.08] bg-black/20 px-4 py-2.5">
          <button
            type="button"
            onClick={onClose}
            className="h-7 cursor-pointer rounded-[5px] border border-white/[0.12] bg-white/[0.05] px-3 text-xs text-neutral-200 hover:bg-white/[0.10]"
          >
            {t("common.cancel", "Cancel")}
          </button>
          <button
            type="submit"
            disabled={submitting || !modeValid}
            className="h-7 cursor-pointer rounded-[5px] border border-[#55a7e0]/60 bg-[#55a7e0]/25 px-3 text-xs font-medium text-white hover:bg-[#55a7e0]/35 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {t("common.confirm", "Apply")}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}

export default ExplorerPropertiesDialog;
