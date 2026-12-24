import type { DesktopAppId } from "./desktopGeometry";
import filesIconUrl from "./icons/files.webp";
import editorIconUrl from "./icons/editor.webp";
import terminalIconUrl from "./icons/terminal.webp";
import monitorIconUrl from "./icons/monitor.webp";
import settingsIconUrl from "./icons/settings.webp";

interface DesktopAppIconProps {
  appId: DesktopAppId;
  size?: number;
  className?: string;
}

const APP_ICON_URLS: Record<DesktopAppId, string> = {
  files: filesIconUrl,
  editor: editorIconUrl,
  terminal: terminalIconUrl,
  monitor: monitorIconUrl,
  settings: settingsIconUrl,
};

/**
 * Minimalist dark-glow squircle app icons (128x128 transparent WebP) shared
 * across the desktop, taskbar, start menu, and window titlebars.
 */
export function DesktopAppIcon({ appId, size = 44, className = "" }: DesktopAppIconProps) {
  return (
    <img
      src={APP_ICON_URLS[appId]}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      draggable={false}
      decoding="async"
      className={`shrink-0 select-none object-contain ${className}`}
      style={{ width: size, height: size }}
    />
  );
}

export default DesktopAppIcon;
