/// <reference types="node" />
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// A null dereference here froze the webview but not jsdom, so the source itself is checked.
const RAW_DEREF = /\b(?:mediaTags|folderStats|bulkStats)\.[a-z]/g;

describe("preview/info null-safety", () => {
  for (const rel of ["./PreviewPanel.svelte", "./InfoModal.svelte"]) {
    it(`${rel} only dereferences media tags and stats via optional chaining`, () => {
      const src = readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
      expect(src).toMatch(/\bmediaTags\?\./);
      expect(src.match(RAW_DEREF) ?? []).toEqual([]);
    });
  }
});
