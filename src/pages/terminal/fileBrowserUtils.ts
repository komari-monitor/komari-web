import { normalizeRemotePath, type RemoteFileInfo } from "./fileManagerApi";

export type FileSortField = "name" | "size" | "modified";
export type FileSortDirection = "asc" | "desc";

export interface FileSortConfig {
  field: FileSortField;
  direction: FileSortDirection;
}

export interface BreadcrumbSegment {
  label: string;
  path: string;
}

/**
 * 按名称 / 大小 / 修改时间排序，始终保持目录在文件之前（与 VS Code 资源管理器一致）。
 */
export const sortRemoteFilesBy = <T extends RemoteFileInfo>(
  files: T[],
  config: FileSortConfig,
): T[] => {
  const factor = config.direction === "asc" ? 1 : -1;
  return [...(Array.isArray(files) ? files : [])].sort((left, right) => {
    if (left.is_dir !== right.is_dir) {
      return left.is_dir ? -1 : 1;
    }
    if (config.field === "size" && !left.is_dir && !right.is_dir) {
      const diff = (left.size || 0) - (right.size || 0);
      if (diff !== 0) return diff * factor;
    } else if (config.field === "modified") {
      const leftTs = left.modified_at ? Date.parse(left.modified_at) : 0;
      const rightTs = right.modified_at ? Date.parse(right.modified_at) : 0;
      const diff = (Number.isFinite(leftTs) ? leftTs : 0) - (Number.isFinite(rightTs) ? rightTs : 0);
      if (diff !== 0) return diff * factor;
    }
    return left.name.localeCompare(right.name, undefined, { sensitivity: "base" }) * factor;
  });
};

export const isHiddenFileName = (name: string) =>
  name.startsWith(".") && name !== "." && name !== "..";

/**
 * 内联重命名时自动选中文件名主体（保留扩展名不被误改），与 VS Code / macOS Finder 一致。
 * 目录或纯点文件（如 .env / .gitignore）选中全部字符。
 */
export const selectFilenameStem = (
  input: HTMLInputElement | null,
  isDir: boolean,
) => {
  if (!input) return;
  const value = input.value;
  if (!value) return;
  if (isDir) {
    input.select();
    return;
  }
  const dotIndex = value.lastIndexOf(".");
  if (dotIndex > 0) {
    input.setSelectionRange(0, dotIndex);
  } else {
    input.select();
  }
};

/**
 * 将远程路径拆分为可点击的面包屑段，兼容 Unix（/etc/nginx）与 Windows（C:/Users/admin）。
 */
export function buildBreadcrumbSegments(rawPath: string): BreadcrumbSegment[] {
  const normalized = normalizeRemotePath(rawPath.trim());
  if (!normalized) return [];
  if (normalized === "/") {
    return [{ label: "/", path: "/" }];
  }

  const driveMatch = normalized.match(/^([A-Za-z]:)(?:\/(.*))?$/);
  if (driveMatch) {
    const driveRoot = `${driveMatch[1]}/`;
    const rest = (driveMatch[2] ?? "").split("/").filter(Boolean);
    const segments: BreadcrumbSegment[] = [{ label: driveRoot, path: driveRoot }];
    let acc = driveRoot;
    for (const part of rest) {
      acc = acc.endsWith("/") ? `${acc}${part}` : `${acc}/${part}`;
      segments.push({ label: part, path: acc });
    }
    return segments;
  }

  const parts = normalized.split("/").filter(Boolean);
  const segments: BreadcrumbSegment[] = [{ label: "/", path: "/" }];
  let acc = "";
  for (const part of parts) {
    acc = `${acc}/${part}`;
    segments.push({ label: part, path: acc });
  }
  return segments;
}
