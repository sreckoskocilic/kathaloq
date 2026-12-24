<script lang="ts">
  import { currentFiles, isLoading, breadcrumbs } from "../stores/catalog";
  import { columns } from "../stores/settings";
  import { onMount, tick, untrack } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import { ARROW_DELTA, focusItem, moveItem } from "../services/keynav";
  import { formatSize, formatDate, getFileColor } from "../services/format";
  import type { FileEntry, SortField, SortDirection } from "../types";

  interface Props {
    onOpen: (entry: FileEntry) => void;
    onGoUp: () => void;
    onRemoveEntries: (entries: FileEntry[]) => void;
    onGetInfo: (entries: FileEntry[]) => void;
    onSelectionChange?: (entries: FileEntry[]) => void;
  }

  let {
    onOpen,
    onGoUp,
    onRemoveEntries,
    onGetInfo,
    onSelectionChange = () => {},
  }: Props = $props();

  let sortField: SortField = $state("name");
  let sortDir: SortDirection = $state("asc");
  const selectedIds = new SvelteSet<number>();
  let lastClickedIndex: number | null = null;

  let contextMenu = $state<{ x: number; y: number } | null>(null);

  function select(ids: number[]) {
    selectedIds.clear();
    for (const id of ids) selectedIds.add(id);
  }

  function toggleSort(field: SortField) {
    if (sortField === field) {
      sortDir = sortDir === "asc" ? "desc" : "asc";
    } else {
      sortField = field;
      sortDir = "asc";
    }
    // Row order changed; a stale anchor would make the next shift-click select the wrong range.
    lastClickedIndex = null;
  }

  onMount(() => currentFiles.subscribe(() => restoreFocus()));

  let listBody: HTMLElement | undefined = $state();
  let pendingFocus: { id: number | null } | null = null;

  async function restoreFocus() {
    if (!pendingFocus) return;
    const { id } = pendingFocus;
    pendingFocus = null;
    await tick();
    const index = id === null ? -1 : sortedFiles.findIndex((f) => f.id === id);
    const row = listBody?.querySelector<HTMLElement>(
      index >= 0 ? `[data-index="${index}"]` : "[data-nav-item]"
    );
    if (!row) return;
    if (index >= 0) selectOnly(index);
    focusItem(row);
  }

  function selectOnly(index: number) {
    select([sortedFiles[index].id]);
    lastClickedIndex = index;
    notifySelection();
  }

  function goUpWithFocus() {
    if ($breadcrumbs.length === 0) return;
    pendingFocus = { id: $breadcrumbs[$breadcrumbs.length - 1].id };
    onGoUp();
  }

  function openWithFocus(entry: FileEntry) {
    pendingFocus = { id: null };
    onOpen(entry);
  }

  function notifySelection() {
    const selected = sortedFiles.filter((f) => selectedIds.has(f.id));
    onSelectionChange(selected);
  }

  function handleRowClick(e: MouseEvent, entry: FileEntry, index: number) {
    if (e.metaKey || e.ctrlKey) {
      if (selectedIds.has(entry.id)) {
        selectedIds.delete(entry.id);
      } else {
        selectedIds.add(entry.id);
      }
      lastClickedIndex = index;
    } else if (e.shiftKey && lastClickedIndex !== null) {
      const start = Math.min(lastClickedIndex, index);
      const end = Math.max(lastClickedIndex, index);
      for (let i = start; i <= end; i++) {
        selectedIds.add(sortedFiles[i].id);
      }
    } else {
      select([entry.id]);
      lastClickedIndex = index;
    }
    notifySelection();
  }

  function handleDblClick(entry: FileEntry) {
    if (entry.is_dir) onOpen(entry);
  }

  function handleListKeydown(e: KeyboardEvent) {
    if (!listBody) return;
    const row = (e.target as HTMLElement).closest<HTMLElement>("[data-nav-item]");
    if (!row) return;
    const index = row.dataset.index === undefined ? null : Number(row.dataset.index);
    const entry = index === null ? null : sortedFiles[index];

    if (e.metaKey && e.key === "ArrowUp") {
      e.preventDefault();
      goUpWithFocus();
    } else if (e.key === "Enter" || (e.metaKey && e.key === "ArrowDown")) {
      e.preventDefault();
      if (!entry) goUpWithFocus();
      else if (entry.is_dir) openWithFocus(entry);
    } else if (e.key in ARROW_DELTA && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      const firstPick =
        selectedIds.size === 0 && index !== null && Math.abs(ARROW_DELTA[e.key]) === 1;
      const next = firstPick ? row : moveItem(listBody, row, ARROW_DELTA[e.key]);
      if (!next) return;
      focusItem(next);
      const j = next.dataset.index === undefined ? null : Number(next.dataset.index);
      if (j === null) {
        if (!e.shiftKey) {
          select([]);
          lastClickedIndex = null;
          notifySelection();
        }
      } else if (e.shiftKey && lastClickedIndex !== null) {
        const start = Math.min(lastClickedIndex, j);
        const end = Math.max(lastClickedIndex, j);
        select(sortedFiles.slice(start, end + 1).map((f) => f.id));
        notifySelection();
      } else {
        selectOnly(j);
      }
    } else if ((e.key === "Delete" || e.key === "Backspace") && selectedIds.size > 0) {
      handleRemoveSelected();
    }
  }

  function handleContextMenu(e: MouseEvent, entry: FileEntry, index: number) {
    e.preventDefault();
    e.stopPropagation();
    if (!selectedIds.has(entry.id)) {
      select([entry.id]);
      lastClickedIndex = index;
      notifySelection();
    }
    contextMenu = { x: e.clientX, y: e.clientY };
  }

  function handleRemoveSelected() {
    const selected = sortedFiles.filter((f) => selectedIds.has(f.id));
    if (selected.length > 0) {
      onRemoveEntries(selected);
    }
    contextMenu = null;
  }

  function handleGetInfo() {
    const selected = sortedFiles.filter((f) => selectedIds.has(f.id));
    if (selected.length > 0) {
      onGetInfo(selected);
    }
    contextMenu = null;
  }

  function closeContextMenu() {
    contextMenu = null;
  }

  function handleWindowKeydown(e: KeyboardEvent) {
    if ((e.metaKey || e.ctrlKey) && (e.key === "a" || e.key === "A")) {
      // Don't hijack select-all while typing in the search box or any input.
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (sortedFiles.length === 0) return;
      e.preventDefault();
      select(sortedFiles.map((f) => f.id));
      lastClickedIndex = sortedFiles.length - 1;
      notifySelection();
    }
  }

  function handleListClick(e: MouseEvent) {
    const target = e.target as HTMLElement;
    if (target.closest(".row")) return;
    select([]);
    lastClickedIndex = null;
    notifySelection();
  }

  function getCellValue(entry: FileEntry, colId: string): string {
    switch (colId) {
      case "extension":
        return entry.is_dir ? "Folder" : (entry.extension?.toUpperCase() ?? "File");
      case "size":
        return formatSize(entry.size);
      case "modified":
        return formatDate(entry.modified);
      default:
        return "";
    }
  }
  let visibleCols = $derived($columns.filter((c) => c.visible));
  let sortedFiles = $derived(
    [...$currentFiles].sort((a, b) => {
      if (a.is_dir !== b.is_dir) return a.is_dir ? -1 : 1;

      let cmp = 0;
      switch (sortField) {
        case "name":
          cmp = a.name.localeCompare(b.name, undefined, { numeric: true });
          break;
        case "size":
          cmp = a.size - b.size;
          break;
        case "modified":
          cmp = (a.modified ?? 0) - (b.modified ?? 0);
          break;
        case "extension":
          cmp = (a.extension ?? "").localeCompare(b.extension ?? "");
          break;
      }
      return sortDir === "asc" ? cmp : -cmp;
    })
  );
  $effect.pre(() => {
    void $currentFiles;
    untrack(() => {
      select([]);
      lastClickedIndex = null;
      contextMenu = null;
      notifySelection();
    });
  });
</script>

<div class="file-list-container" data-nav-section="files">
  {#if $isLoading}
    <div class="loading-state">
      <div class="spinner"></div>
      <span>Scanning...</span>
    </div>
  {:else if sortedFiles.length === 0}
    <div class="empty-state">
      <svg width="48" height="48" viewBox="0 0 48 48" fill="none" opacity="0.3">
        <path
          d="M8 12C8 10.9 8.9 10 10 10H20l3 3H38c1.1 0 2 .9 2 2v20c0 1.1-.9 2-2 2H10c-1.1 0-2-.9-2-2V12z"
          stroke="currentColor"
          stroke-width="1.5"
        />
        <path
          d="M20 25h8M24 21v8"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
        />
      </svg>
      <span>This folder is empty</span>
    </div>
  {:else}
    <div class="file-list">
      <div class="list-header">
        {#each visibleCols as col (col.id)}
          <button
            class="header-col col-{col.id}"
            style:width={col.width !== "flex" ? col.width : undefined}
            style:flex={col.width === "flex" ? "1" : undefined}
            onclick={() => toggleSort(col.id as SortField)}
          >
            <span class="header-label">{col.label}</span>
            {#if sortField === col.id}
              <span class="sort-indicator">{sortDir === "asc" ? "▲" : "▼"}</span>
            {/if}
          </button>
        {/each}
      </div>

      <div class="list-body" bind:this={listBody} onclick={handleListClick} role="presentation">
        {#if $breadcrumbs.length > 0}
          <div
            class="row row-up"
            ondblclick={goUpWithFocus}
            onkeydown={handleListKeydown}
            role="row"
            tabindex="0"
            data-nav-item
          >
            <div class="cell col-name" style:flex="1">
              <span class="file-icon">
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="var(--text-muted)"
                  stroke-width="1.4"
                >
                  <path d="M8 12V4M4 7l4-4 4 4" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
              </span>
              <span class="file-name">..</span>
            </div>
            {#each visibleCols.filter((c) => c.id !== "name") as col (col.id)}
              <div class="cell col-{col.id}" style:width={col.width}></div>
            {/each}
          </div>
        {/if}

        {#each sortedFiles as entry, i (entry.id)}
          <div
            class={["row", { alt: i % 2 === 1, selected: selectedIds.has(entry.id) }]}
            onclick={(e) => handleRowClick(e, entry, i)}
            ondblclick={() => handleDblClick(entry)}
            oncontextmenu={(e) => handleContextMenu(e, entry, i)}
            onkeydown={handleListKeydown}
            role="row"
            tabindex="0"
            data-nav-item
            data-index={i}
            data-nav-current={selectedIds.has(entry.id) ? "" : undefined}
          >
            {#each visibleCols as col (col.id)}
              {#if col.id === "name"}
                <div class="cell col-name" style:flex="1">
                  <span class="file-icon" style:color={getFileColor(entry.extension, entry.is_dir)}>
                    {#if entry.is_dir}
                      <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                        <path
                          d="M1.5 3.5C1.5 2.67 2.17 2 3 2H6.17L7.67 3.5H13C13.83 3.5 14.5 4.17 14.5 5V12C14.5 12.83 13.83 13.5 13 13.5H3C2.17 13.5 1.5 12.83 1.5 12V3.5Z"
                        />
                      </svg>
                    {:else}
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 16 16"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.1"
                      >
                        <path
                          d="M4.5 1.5h4.5l4 4V14a.5.5 0 01-.5.5H4.5A.5.5 0 014 14V2a.5.5 0 01.5-.5z"
                        />
                        <path d="M9 1.5V5.5h4" />
                      </svg>
                    {/if}
                  </span>
                  <span class={["file-name", { "is-dir": entry.is_dir }]}>{entry.name}</span>
                </div>
              {:else}
                <div class="cell col-{col.id}" style:width={col.width}>
                  {getCellValue(entry, col.id)}
                </div>
              {/if}
            {/each}
          </div>
        {/each}
      </div>
    </div>
  {/if}
</div>

<svelte:window
  onclick={() => {
    if (contextMenu) closeContextMenu();
  }}
  oncontextmenu={() => {
    if (contextMenu) closeContextMenu();
  }}
  onkeydown={handleWindowKeydown}
/>

{#if contextMenu}
  <div
    class="context-menu"
    style:left="{contextMenu.x}px"
    style:top="{contextMenu.y}px"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
    role="menu"
    tabindex="-1"
  >
    <button class="menu-item" onclick={handleGetInfo} role="menuitem">
      <svg
        width="14"
        height="14"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        stroke-width="1.3"
      >
        <circle cx="8" cy="8" r="6" />
        <path d="M8 7v4" />
        <circle cx="8" cy="5" r="0.5" fill="currentColor" />
      </svg>
      Properties
    </button>
    <div class="menu-sep"></div>
    <button class="menu-item danger" onclick={handleRemoveSelected} role="menuitem">
      <svg
        width="14"
        height="14"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        stroke-width="1.3"
      >
        <path d="M3 4h10M5.5 4V3h5v1M4.5 4v9.5h7V4" />
      </svg>
      Remove
    </button>
  </div>
{/if}

<style>
  .file-list-container {
    flex: 1;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    background: var(--bg-base);
  }

  .loading-state,
  .empty-state {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    color: var(--text-muted);
    font-size: 13.5px;
  }

  .spinner {
    width: 20px;
    height: 20px;
    border: 2px solid var(--border);
    border-top-color: var(--accent);
    border-radius: 50%;
    animation: spin 0.6s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .file-list {
    flex: 1;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .list-header {
    display: flex;
    height: 28px;
    align-items: center;
    padding: 0 8px;
    background: var(--list-header-bg);
    border-bottom: 1px solid var(--list-header-border);
    flex-shrink: 0;
  }

  .header-col {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 0 8px;
    height: 100%;
    font-size: 12.5px;
    font-weight: 500;
    color: var(--text-secondary);
    text-align: left;
    transition: color 0.1s;
    border-right: 1px solid var(--border-subtle);
  }

  .header-col:last-child {
    border-right: none;
  }

  .header-col:hover {
    color: var(--text-primary);
  }

  .header-label {
    white-space: nowrap;
  }

  .sort-indicator {
    font-size: 8px;
    opacity: 0.7;
  }

  .list-body {
    flex: 1;
    overflow-y: auto;
  }

  .row {
    display: flex;
    align-items: center;
    padding: 0 8px;
    height: 28px;
    outline: none;
    transition: background 0.06s;
  }

  .row:hover {
    background: var(--list-row-hover);
  }

  .row.alt {
    background: var(--list-row-alt);
  }

  .row.alt:hover {
    background: var(--list-row-hover);
  }

  .row.selected {
    background: var(--list-row-selected);
  }

  .row.selected:hover {
    background: var(--list-row-selected);
  }

  .row.selected .file-name {
    color: var(--text-bright);
  }

  .row:focus-visible {
    outline: 1px solid var(--border-focus);
    outline-offset: -1px;
  }

  .row-up {
    opacity: 0.7;
  }

  .row-up:hover {
    opacity: 1;
  }

  .cell {
    display: flex;
    align-items: center;
    font-size: 13.5px;
    color: var(--text-secondary);
    flex-shrink: 0;
    padding: 0 8px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .col-name {
    gap: 6px;
    color: var(--text-primary);
    min-width: 0;
  }

  .col-size {
    font-family: var(--font-family-mono);
    font-size: 12.5px;
    justify-content: flex-end;
  }

  .col-modified {
    font-family: var(--font-family-mono);
    font-size: 12.5px;
  }

  .col-extension {
    font-size: 12.5px;
  }

  .file-icon {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    width: 16px;
    justify-content: center;
  }

  .file-name {
    font-size: 13.5px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .file-name.is-dir {
    font-weight: 500;
  }

  .context-menu {
    position: fixed;
    z-index: 300;
    background: var(--bg-elevated);
    border: 1px solid var(--border);
    border-radius: 7px;
    padding: 4px;
    min-width: 180px;
    box-shadow: var(--shadow-lg);
  }

  .menu-item {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 6px 10px;
    font-size: 13.5px;
    color: var(--text-primary);
    text-align: left;
    border-radius: 4px;
    transition: background 0.06s;
  }

  .menu-item:hover {
    background: var(--bg-active);
  }

  .menu-sep {
    height: 1px;
    background: var(--border-subtle);
    margin: 4px 6px;
  }

  .menu-item.danger {
    color: var(--danger, #d45555);
  }

  .menu-item.danger:hover {
    background: var(--danger-bg, rgba(212, 85, 85, 0.1));
  }
</style>
