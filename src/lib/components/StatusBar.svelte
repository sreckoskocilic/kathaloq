<script lang="ts">
  import { untrack } from "svelte";
  import { activeCatalog, currentFiles, catalogVersion, searchTruncated } from "../stores/catalog";
  import { theme } from "../stores/theme";
  import { formatSize } from "../services/format";
  import { notifyError } from "../stores/notify";
  import * as api from "../services/tauri";
  import type { FileEntry } from "../types";

  interface Props {
    selectedEntries?: FileEntry[];
  }

  let { selectedEntries = [] }: Props = $props();

  const fileCount = $derived($currentFiles.filter((f) => !f.is_dir).length);
  const folderCount = $derived($currentFiles.filter((f) => f.is_dir).length);

  // A folder counts its recursive contents, which its own row does not hold.
  let selectionSize: number | null = $state(0);
  let sizeGen = 0;

  const catalogId = $derived($activeCatalog?.id ?? null);
  const loadKey = $derived(
    selectedEntries.length > 1 && catalogId !== null
      ? `${$catalogVersion}:${catalogId}:${selectedEntries.map((e) => e.id).join(",")}`
      : ""
  );

  $effect(() => {
    if (loadKey && catalogId !== null) {
      const id = catalogId;
      untrack(() => loadSelectionSize(id, selectedEntries));
    } else {
      selectionSize = 0;
    }
  });

  async function loadSelectionSize(catalogId: number, entries: FileEntry[]) {
    const gen = ++sizeGen;
    try {
      const stats = await api.getBulkStats(
        catalogId,
        entries.map((e) => e.id)
      );
      if (gen === sizeGen) selectionSize = stats.total_size;
    } catch (e) {
      if (gen === sizeGen) selectionSize = null;
      notifyError("Failed to size selection", e);
    }
  }
</script>

<footer class="status-bar">
  <div class="status-left">
    {#if selectedEntries.length > 1}
      <span class="stat highlight">{selectedEntries.length} selected</span>
      <span class="sep">·</span>
      <span class="stat highlight">{formatSize(selectionSize)}</span>
    {:else if $activeCatalog}
      <span class="stat">{folderCount} folders</span>
      <span class="sep">·</span>
      <span class="stat">{fileCount} files</span>
      {#if $searchTruncated}
        <span class="sep">·</span>
        <span class="stat truncated">first {fileCount + folderCount} matches only</span>
      {/if}
      <span class="sep">·</span>
      <span class="stat">{$activeCatalog.name}: {formatSize($activeCatalog.total_size)}</span>
    {:else}
      <span class="stat muted">Select a catalog</span>
    {/if}
  </div>
  <div class="status-right">
    <span class="theme-badge">{$theme}</span>
  </div>
</footer>

<style>
  .status-bar {
    height: 26px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 16px;
    background: var(--statusbar-bg);
    border-top: 1px solid var(--border-subtle);
    flex-shrink: 0;
  }

  .status-left {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .status-right {
    display: flex;
    align-items: center;
  }

  .stat {
    font-family: var(--font-family-mono);
    font-size: 12px;
    color: var(--statusbar-text);
  }

  .stat.highlight {
    color: var(--accent);
  }

  .stat.truncated {
    color: var(--danger, #d45555);
  }

  .stat.muted {
    font-family: var(--font-family-body);
    opacity: 0.5;
  }

  .sep {
    color: var(--text-muted);
    opacity: 0.3;
    font-size: 11px;
  }

  .theme-badge {
    font-size: 11px;
    font-weight: 500;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-muted);
    opacity: 0.5;
    padding: 2px 8px;
    border-radius: 4px;
    background: var(--bg-hover);
  }
</style>
