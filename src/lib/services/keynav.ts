export const SECTIONS = ["sidebar", "files", "search"] as const;
export type Section = (typeof SECTIONS)[number];

function sectionTarget(section: Element): HTMLElement | null {
  return (
    section.querySelector<HTMLElement>("[data-nav-current]") ??
    section.querySelector<HTMLElement>("[data-nav-item]")
  );
}

function sectionEl(root: ParentNode, name: Section): HTMLElement | null {
  return root.querySelector<HTMLElement>(`[data-nav-section="${name}"]`);
}

export function focusSection(name: Section, root: Document = document): boolean {
  const section = sectionEl(root, name);
  const target = section && sectionTarget(section);
  if (!target) return false;
  target.focus();
  return true;
}

export function cycleSection(backward: boolean, root: Document = document): boolean {
  const active = root.activeElement;
  const n = SECTIONS.length;
  let cur = SECTIONS.findIndex((s) => sectionEl(root, s)?.contains(active) ?? false);
  if (cur < 0) cur = backward ? 0 : n - 1;
  for (let step = 1; step <= n; step++) {
    const i = (cur + (backward ? -step : step) + n * 2) % n;
    if (focusSection(SECTIONS[i], root)) return true;
  }
  return false;
}

export const ARROW_DELTA: Record<string, number> = {
  ArrowDown: 1,
  ArrowUp: -1,
  Home: -Infinity,
  End: Infinity,
};

export function moveItem(
  container: ParentNode,
  current: Element,
  delta: number
): HTMLElement | null {
  const items = [...container.querySelectorAll<HTMLElement>("[data-nav-item]")];
  if (items.length === 0) return null;
  const at = items.indexOf(current as HTMLElement);
  const next = Math.max(0, Math.min(items.length - 1, (at < 0 ? 0 : at) + delta));
  return items[next];
}

export function focusItem(el: HTMLElement) {
  el.focus();
  el.scrollIntoView?.({ block: "nearest" });
}
