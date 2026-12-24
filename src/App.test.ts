import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushSync, mount, unmount } from "svelte";
import type { FileEntry } from "./lib/types";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "1.2.3" }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: async () => "/Volumes/New" }));

import App from "./App.svelte";
import * as catalogStore from "./lib/stores/catalog";
import { notices } from "./lib/stores/notify";
import { sidebarState } from "./lib/stores/sidebar";

function entry(id: number, parent: number | null, name: string, isDir = false): FileEntry {
  return {
    id,
    catalog_id: 1,
    parent_id: parent,
    name,
    path: name,
    is_dir: isDir,
    size: id * 1000,
    modified: null,
    extension: isDir ? null : "mp3",
  };
}

type Args = Record<string, unknown>;
let entries: FileEntry[];
let catalogs: { id: number; name: string }[];
let handlers: Record<string, (args: Args) => unknown>;
let app: Record<string, unknown>;

const preview = {
  added: 1,
  updated: 0,
  deleted_files: 0,
  deleted_folders: 0,
  unchanged: 4,
  tags_to_backfill: 0,
  media_without_details: 3,
};

function resetBackend() {
  catalogs = [
    { id: 1, name: "Disk" },
    { id: 2, name: "Other" },
  ];
  entries = [
    entry(10, null, "Music", true),
    entry(11, 10, "Live", true),
    entry(12, 10, "song.mp3"),
    entry(20, null, "a.mp3"),
    entry(21, null, "b.mp3"),
    entry(22, null, "c.mp3"),
  ];
  handlers = {
    list_catalogs: () =>
      catalogs.map((c) => ({
        ...c,
        root_path: `/Volumes/${c.name}`,
        scanned_at: 0,
        total_files: 1,
        total_size: 1,
      })),
    get_children: ({ catalogId, parentId }) =>
      entries.filter((e) => e.catalog_id === catalogId && e.parent_id === parentId),
    get_children_filtered: ({ parentId }) =>
      entries.filter((e) => e.parent_id === parentId && !e.is_dir),
    search_files: ({ query }) => ({
      hits: entries.filter((e) => e.name.toLowerCase().includes(String(query).toLowerCase())),
      truncated: false,
    }),
    get_ancestors: ({ entryId }) => {
      const chain: FileEntry[] = [];
      let at = entries.find((e) => e.id === entryId);
      while (at) {
        chain.unshift(at);
        const parent = at.parent_id;
        at = entries.find((e) => e.id === parent);
      }
      return chain;
    },
    get_folder_stats: () => ({ file_count: 7, folder_count: 1, total_size: 5000 }),
    get_bulk_stats: () => ({ file_count: 9, folder_count: 0, total_size: 9000 }),
    get_media_tags: () => ({ id: 1, file_entry_id: 1, title: "Tagged title" }),
    get_media_tags_bulk: () => [],
    remove_file_entries: ({ ids }) => {
      entries = entries.filter((e) => !(ids as number[]).includes(e.id));
    },
    delete_catalog: ({ id }) => {
      catalogs = catalogs.filter((c) => c.id !== id);
    },
    preview_catalog_update: () => preview,
    apply_catalog_update: () => {
      entries = [...entries, entry(30, null, "new.mp3")];
      return preview;
    },
    start_scan: () => {
      catalogs = [...catalogs, { id: 3, name: "New" }];
      return { catalog_id: 3, skipped: [], media_without_details: 2 };
    },
    third_party_licenses: () => "<p>licences</p>",
  };
}

async function settle() {
  for (let i = 0; i < 12; i++) await Promise.resolve();
  await new Promise((r) => setTimeout(r));
  flushSync();
}

const $ = (sel: string) => document.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)];
const calls = (cmd: string) => invoke.mock.calls.filter((c) => c[0] === cmd).map((c) => c[1]);
const rows = () => $$(".row[data-index] .file-name").map((e) => e.textContent);
const selected = () => $$(".row.selected .file-name").map((e) => e.textContent);
const crumbs = () => $$(".address-segments .segment").map((e) => e.textContent?.trim());

function find(sel: string, text: string): HTMLElement {
  const el = $$(sel).find((e) => e.textContent?.trim() === text);
  if (!el) throw new Error(`no ${sel} with text "${text}"`);
  return el;
}

async function fire(el: EventTarget, type: string, init: MouseEventInit & KeyboardEventInit = {}) {
  const Ctor = type.startsWith("key") ? KeyboardEvent : type === "input" ? Event : MouseEvent;
  el.dispatchEvent(new Ctor(type, { bubbles: true, cancelable: true, ...init }));
  await settle();
}

const row = (name: string) => find(".row[data-index] .file-name", name).closest(".row")!;
const press = (el: EventTarget, key: string, init: KeyboardEventInit = {}) =>
  fire(el, "keydown", { key, ...init });

async function start() {
  app = mount(App, { target: document.body });
  await settle();
}

async function openDisk() {
  await start();
  await fire(find(".catalog-name", "Disk"), "click");
}

beforeEach(() => {
  localStorage.clear();
  sidebarState.set({ expandedCatalogIds: [], activeCatalogId: null, selectedFolderPath: [] });
  catalogStore.catalogs.set([]);
  catalogStore.activeCatalogId.set(null);
  catalogStore.currentFiles.set([]);
  catalogStore.breadcrumbs.set([]);
  catalogStore.searchQuery.set("");
  catalogStore.mediaFilter.set(null);
  notices.set([]);
  resetBackend();
  invoke.mockReset();
  invoke.mockImplementation(async (cmd: string, args: Args = {}) => handlers[cmd](args));
});

afterEach(async () => {
  await unmount(app);
  document.body.innerHTML = "";
});

describe("browsing", () => {
  it("opens a folder, shows its path and goes back up with the folder selected", async () => {
    await openDisk();
    expect(rows()).toEqual(["Music", "a.mp3", "b.mp3", "c.mp3"]);

    await press(row("Music"), "Enter");
    expect(rows()).toEqual(["Live", "song.mp3"]);
    expect(crumbs()).toEqual(["Disk", "Music"]);

    await press($(".row-up")!, "Enter");
    expect(rows()).toEqual(["Music", "a.mp3", "b.mp3", "c.mp3"]);
    expect(selected()).toEqual(["Music"]);
  });

  it("restores the last open folder on start", async () => {
    sidebarState.set({
      expandedCatalogIds: [1],
      activeCatalogId: 1,
      selectedFolderPath: [{ id: 10, name: "Music" }],
    });
    await start();
    expect(crumbs()).toEqual(["Disk", "Music"]);
    expect(rows()).toEqual(["Live", "song.mp3"]);
    expect($$(".node-name").map((e) => e.textContent)).toEqual(["Music"]);
  });

  it("expands the folder tree without changing the open folder", async () => {
    await openDisk();
    await fire($('.catalog-item button[aria-label="Expand"]')!, "click");
    await fire($('.node-row button[aria-label="Expand"]')!, "click");
    expect($$(".node-name").map((e) => e.textContent)).toEqual(["Music", "Live"]);
    expect(crumbs()).toEqual(["Disk"]);

    await fire(find(".node-name", "Live"), "click");
    expect(crumbs()).toEqual(["Disk", "Music", "Live"]);
  });

  it("sorts by a column and reverses on the second click", async () => {
    await openDisk();
    await fire(find(".header-label", "Name"), "click");
    expect(rows()).toEqual(["Music", "c.mp3", "b.mp3", "a.mp3"]);
  });

  it("filters by media type and searches, then clears the search on opening a hit", async () => {
    await openDisk();
    await fire(find(".filter-btn", "Audio"), "click");
    expect(rows()).toEqual(["a.mp3", "b.mp3", "c.mp3"]);

    const input = $(".search-box input") as HTMLInputElement;
    input.value = "live";
    await fire(input, "input");
    await vi.waitFor(() => expect(calls("search_files")).toHaveLength(1));
    await settle();
    expect(rows()).toEqual(["Live"]);
    expect($(".filter-btn.active")).toBeNull();

    await fire(row("Live"), "dblclick");
    expect(crumbs()).toEqual(["Disk", "Music", "Live"]);
    expect(input.value).toBe("");
  });
});

describe("selection and removal", () => {
  it("removes exactly the shift-selected range after confirming", async () => {
    await openDisk();
    await fire(row("a.mp3"), "click");
    await fire(row("c.mp3"), "click", { shiftKey: true });
    await fire(row("b.mp3"), "click", { metaKey: true });
    expect(selected()).toEqual(["a.mp3", "c.mp3"]);

    await press(row("c.mp3"), "Backspace");
    expect(calls("remove_file_entries")).toEqual([]);
    await fire(find("button", "Confirm"), "click");

    expect(calls("remove_file_entries")).toEqual([{ catalogId: 1, ids: [20, 22] }]);
    expect(rows()).toEqual(["Music", "b.mp3"]);
    expect(selected()).toEqual([]);
  });

  it("extends the selection with shift and arrows, and selects all", async () => {
    await openDisk();
    await fire(row("a.mp3"), "click");
    await press(row("a.mp3"), "ArrowDown", { shiftKey: true });
    expect(selected()).toEqual(["a.mp3", "b.mp3"]);
    await press(document.body, "a", { metaKey: true });
    expect(selected()).toHaveLength(4);
  });

  it("opens the context menu on the clicked row and closes it on an outside click", async () => {
    await openDisk();
    await fire(row("b.mp3"), "contextmenu");
    expect($(".context-menu")).not.toBeNull();
    expect(selected()).toEqual(["b.mp3"]);
    await fire(document.body, "click");
    expect($(".context-menu")).toBeNull();

    await fire(row("b.mp3"), "contextmenu");
    await fire(find(".menu-item", "Properties"), "click");
    expect($(".info-name")?.textContent).toBe("b.mp3");
    expect($(".modal")?.textContent).toContain("Tagged title");
    await fire($(".modal .info-name")!, "click");
    expect($(".modal")).not.toBeNull();
    await fire($(".overlay")!, "click");
    expect($(".modal")).toBeNull();
  });
});

describe("details panel", () => {
  it("shows details for the selection", async () => {
    await openDisk();
    await fire(row("a.mp3"), "click");
    expect($(".preview-panel")?.textContent).toContain("Tagged title");
    await fire(row("Music"), "click");
    expect($(".preview-panel")?.textContent).toContain("Contents");
    expect($(".preview-panel")?.textContent).not.toContain("Tagged title");
    await fire(row("a.mp3"), "click", { metaKey: true });
    expect($(".preview-panel")?.textContent).toContain("2 items selected");
    expect($(".preview-panel")?.textContent).toContain("Total contents");
  });

  it("reports a failed load once and does not retry it forever", async () => {
    handlers.get_media_tags = () => Promise.reject(new Error("db gone"));
    await openDisk();
    await fire(row("a.mp3"), "click");
    await settle();
    expect(calls("get_media_tags")).toHaveLength(1);
    expect($$(".toast")).toHaveLength(1);
  });
});

describe("catalogs", () => {
  it("syncs after showing the changes and refreshes the open list", async () => {
    await openDisk();
    await fire($('.action-btn[title="Sync"]')!, "click");
    await fire(find("button", "Scan for Changes"), "click");
    expect($(".modal")?.textContent).toContain("3 media files have no details");
    expect(calls("apply_catalog_update")).toEqual([]);

    await fire(find("button", "Update"), "click");
    expect($(".modal")?.textContent).toContain("Catalog updated successfully.");
    await fire(find("button", "Done"), "click");
    expect($(".modal")).toBeNull();
    expect(rows()).toContain("new.mp3");
  });

  it("deletes only the confirmed catalog and clears the open view", async () => {
    await openDisk();
    await fire($('.action-btn[title="Remove"]')!, "click");
    await fire(find("button", "Cancel"), "click");
    expect(calls("delete_catalog")).toEqual([]);

    await fire($('.action-btn[title="Remove"]')!, "click");
    await fire(find("button", "Confirm"), "click");
    expect(calls("delete_catalog")).toEqual([{ id: 1 }]);
    expect($$(".catalog-name").map((e) => e.textContent)).toEqual(["Other"]);
    expect(rows()).toEqual([]);
  });

  it("adds a catalog from the picked folder and says when details are missing", async () => {
    await start();
    await fire($('.header-btn[title="Add catalog"]')!, "click");
    await fire(find("button", "Browse"), "click");
    expect(($("#catalog-name") as HTMLInputElement).value).toBe("New");
    await fire(find("button", "Start Scan"), "click");
    expect(calls("start_scan")).toEqual([{ path: "/Volumes/New", name: "New" }]);
    expect(crumbs()).toEqual(["New"]);
    expect($(".toast")?.textContent).toContain("2 media files have no details");
  });
});

describe("settings", () => {
  it("switches theme and hides a column", async () => {
    await openDisk();
    await fire($('.footer-btn[title="Settings"]')!, "click");
    await fire(find(".theme-label", "Sage"), "click");
    expect(document.documentElement.dataset.theme).toBe("sage");
    expect($(".app-version")?.textContent).toContain("v1.2.3");

    const size = find(".column-toggle", "Size").querySelector("input")!;
    size.click();
    await settle();
    expect($$(".header-label").map((e) => e.textContent)).not.toContain("Size");
    size.click();
    await settle();
  });

  it("closes only the licences on Escape, then the settings", async () => {
    await start();
    await fire($('.footer-btn[title="Settings"]')!, "click");
    await fire(find("button", "Open Source Licenses"), "click");
    expect($(".licenses-modal")).not.toBeNull();
    await press(find("button", "Open Source Licenses"), "Escape");
    expect($(".licenses-modal")).toBeNull();
    expect($(".modal")).not.toBeNull();
    await press(document.body, "Escape");
    expect($(".modal")).toBeNull();
  });
});
