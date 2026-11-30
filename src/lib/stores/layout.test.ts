import { describe, it, expect } from "vitest";
import { clampWidth, parseWidths, PANEL_LIMITS } from "./layout";

describe("panel widths", () => {
  it("falls back to defaults for missing or broken storage", () => {
    const defaults = {
      sidebar: PANEL_LIMITS.sidebar.default,
      preview: PANEL_LIMITS.preview.default,
    };
    expect(parseWidths(null)).toEqual(defaults);
    expect(parseWidths("not json")).toEqual(defaults);
    expect(parseWidths('{"sidebar":"wide"}')).toEqual(defaults);
  });

  it("keeps stored widths within limits", () => {
    expect(parseWidths('{"sidebar":320,"preview":9999}')).toEqual({
      sidebar: 320,
      preview: PANEL_LIMITS.preview.max,
    });
    expect(clampWidth("sidebar", 10)).toBe(PANEL_LIMITS.sidebar.min);
    expect(clampWidth("sidebar", NaN)).toBe(PANEL_LIMITS.sidebar.default);
  });
});
