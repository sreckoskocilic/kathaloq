import { writable } from "svelte/store";

const STORAGE_KEY = "kathaloq-layout";

export type Panel = "sidebar" | "preview";

export const PANEL_LIMITS: Record<Panel, { min: number; max: number; default: number }> = {
  sidebar: { min: 180, max: 500, default: 250 },
  preview: { min: 220, max: 600, default: 270 },
};

export type PanelWidths = Record<Panel, number>;

export function clampWidth(panel: Panel, width: number): number {
  const { min, max, default: def } = PANEL_LIMITS[panel];
  if (!Number.isFinite(width)) return def;
  return Math.round(Math.min(max, Math.max(min, width)));
}

export function parseWidths(raw: string | null): PanelWidths {
  let parsed: Record<string, unknown> = {};
  try {
    const value = raw ? JSON.parse(raw) : {};
    if (value && typeof value === "object") parsed = value;
  } catch {
    parsed = {};
  }
  const pick = (panel: Panel) =>
    typeof parsed[panel] === "number"
      ? clampWidth(panel, parsed[panel] as number)
      : PANEL_LIMITS[panel].default;
  return { sidebar: pick("sidebar"), preview: pick("preview") };
}

function load(): PanelWidths {
  if (typeof window === "undefined") return parseWidths(null);
  try {
    return parseWidths(localStorage.getItem(STORAGE_KEY));
  } catch {
    return parseWidths(null);
  }
}

export const panelWidths = writable<PanelWidths>(load());

panelWidths.subscribe((value) => {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch (e) {
    console.error(e);
  }
});

export function setPanelWidth(panel: Panel, width: number) {
  panelWidths.update((w) => ({ ...w, [panel]: clampWidth(panel, width) }));
}
