// Ref-counted interaction flag scoped strictly to the desktop root element.
// Lets CSS suspend nested backdrop-filter passes during active move/resize
// without triggering React re-renders or per-frame class toggles.
const activeCounts = new WeakMap<HTMLElement, number>();

export function beginDesktopInteraction(desktopEl: HTMLElement | null): boolean {
  if (!desktopEl) return false;
  const next = (activeCounts.get(desktopEl) ?? 0) + 1;
  activeCounts.set(desktopEl, next);
  if (next === 1) {
    desktopEl.setAttribute("data-desktop-interacting", "true");
  }
  return true;
}

export function endDesktopInteraction(desktopEl: HTMLElement | null): void {
  if (!desktopEl) return;
  const prev = activeCounts.get(desktopEl) ?? 0;
  if (prev <= 1) {
    activeCounts.delete(desktopEl);
    desktopEl.removeAttribute("data-desktop-interacting");
  } else {
    activeCounts.set(desktopEl, prev - 1);
  }
}
