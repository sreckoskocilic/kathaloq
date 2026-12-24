<script lang="ts">
  import { onMount } from "svelte";
  import Sidebar from "./lib/components/Sidebar.svelte";
  import Toolbar from "./lib/components/Toolbar.svelte";
  import FileList from "./lib/components/FileList.svelte";
  import StatusBar from "./lib/components/StatusBar.svelte";
  import PreviewPanel from "./lib/components/PreviewPanel.svelte";
  import AddCatalogModal from "./lib/components/AddCatalogModal.svelte";
  import ConfirmModal from "./lib/components/ConfirmModal.svelte";
  import SettingsModal from "./lib/components/SettingsModal.svelte";
  import UpdateCatalogModal from "./lib/components/UpdateCatalogModal.svelte";
  import InfoModal from "./lib/components/InfoModal.svelte";
  import Resizer from "./lib/components/Resizer.svelte";
  import {
    catalogs,
    activeCatalogId,
    currentFiles,
    breadcrumbs,
    isLoading,
    searchQuery,
    searchTruncated,
    mediaFilter,
    bumpCatalogVersion,
  } from "./lib/stores/catalog";
  import { theme } from "./lib/stores/theme";
  import { notify, notifyError, skippedMessage, withoutDetailsMessage } from "./lib/stores/notify";
  import Toasts from "./lib/components/Toasts.svelte";
  import * as api from "./lib/services/tauri";
  import { cycleSection, focusSection } from "./lib/services/keynav";
  import type { FileEntry, BreadcrumbItem, Catalog } from "./lib/types";

  let showAddModal = $state(false);
  let showSettings = $state(false);
  let deleteTarget = $state.raw<Catalog | null>(null);
  let updateTarget = $state.raw<Catalog | null>(null);

  onMount(async () => {
    document.documentElement.setAttribute("data-theme", $theme);
    await loadCatalogs();
  });

  async function loadCatalogs() {
    try {
      $catalogs = await api.listCatalogs();
    } catch (e) {
      notifyError("Failed to load catalogs", e);
    }
  }

  async function handleAddCatalog(path: string, name: string) {
    showAddModal = false;
    $isLoading = true;
    try {
      const {
        catalog_id: id,
        skipped,
        media_without_details: withoutDetails,
      } = await api.startScan(path, name);
      if (skipped.length > 0) notify(skippedMessage(skipped));
      if (withoutDetails > 0) notify(withoutDetailsMessage(withoutDetails));
      await loadCatalogs();
      bumpCatalogVersion();
      navigateToFolder(id);
    } catch (e) {
      notifyError("Scan failed", e);
    } finally {
      $isLoading = false;
    }
  }

  function handleSelectFolder(
    catalogId: number,
    folder: { id: number; name: string } | null,
    path?: BreadcrumbItem[]
  ) {
    $activeCatalogId = catalogId;
    $searchQuery = "";
    $breadcrumbs = path ?? (folder ? [{ id: folder.id, name: folder.name }] : []);
  }

  function handleRequestDelete(catalog: Catalog) {
    deleteTarget = catalog;
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    deleteTarget = null;
    try {
      await api.deleteCatalog(id);
      await loadCatalogs();
      bumpCatalogVersion();
      if ($activeCatalogId === id) {
        $activeCatalogId = null;
        $currentFiles = [];
        $breadcrumbs = [];
      }
    } catch (e) {
      notifyError("Failed to delete catalog", e);
    }
  }

  function navigateToFolder(catalogId: number) {
    $activeCatalogId = catalogId;
    $breadcrumbs = [];
    $searchQuery = "";
  }

  let requestId = 0;

  async function loadChildren(catalogId: number, parentId: number | null, filter?: string | null) {
    const thisRequest = ++requestId;
    try {
      const files = filter
        ? await api.getChildrenFiltered(catalogId, parentId, filter)
        : await api.getChildren(catalogId, parentId);
      if (thisRequest === requestId) {
        $currentFiles = files;
        $searchTruncated = false;
      }
    } catch (e) {
      if (thisRequest !== requestId) return;
      $currentFiles = [];
      notifyError("Failed to load files", e);
    }
  }

  async function performSearch(catalogId: number, query: string) {
    const thisRequest = ++requestId;
    try {
      const result = await api.searchFiles(catalogId, query);
      if (thisRequest === requestId) {
        $currentFiles = result.hits;
        $searchTruncated = result.truncated;
      }
    } catch (e) {
      if (thisRequest !== requestId) return;
      $currentFiles = [];
      $searchTruncated = false;
      notifyError("Search failed", e);
    }
  }

  async function refreshCurrentView(catalogId: number) {
    if ($searchQuery) {
      await performSearch(catalogId, $searchQuery);
    } else {
      const lastCrumb = $breadcrumbs[$breadcrumbs.length - 1];
      await loadChildren(catalogId, lastCrumb?.id ?? null, $mediaFilter);
    }
  }

  async function handleOpenEntry(entry: FileEntry) {
    if (!entry.is_dir || $activeCatalogId === null) return;
    const catalogId = $activeCatalogId;

    if ($searchQuery) {
      try {
        const chain = await api.getAncestors(catalogId, entry.id);
        $breadcrumbs = chain.map((e) => ({ id: e.id, name: e.name }));
      } catch (e) {
        $breadcrumbs = [{ id: entry.id, name: entry.name }];
        notifyError("Failed to resolve folder path", e);
      }
      $searchQuery = "";
      return;
    }

    $breadcrumbs = [...$breadcrumbs, { id: entry.id, name: entry.name }];
  }

  function handleGoUp() {
    if ($activeCatalogId === null || $breadcrumbs.length === 0) return;
    $breadcrumbs = $breadcrumbs.slice(0, -1);
  }

  let removeTargets = $state.raw<FileEntry[]>([]);
  let infoTargets = $state.raw<FileEntry[]>([]);
  let selectedEntries = $state.raw<FileEntry[]>([]);

  function handleRemoveEntries(entries: FileEntry[]) {
    removeTargets = entries;
  }

  async function confirmRemoveEntries() {
    if (removeTargets.length === 0 || $activeCatalogId === null) return;
    const ids = removeTargets.map((e) => e.id);
    const catalogId = $activeCatalogId;
    removeTargets = [];
    try {
      await api.removeFileEntries(catalogId, ids);
      const removed = new Set(ids);
      const cut = $breadcrumbs.findIndex((b) => b.id !== null && removed.has(b.id));
      if (cut >= 0) $breadcrumbs = $breadcrumbs.slice(0, cut);
      await loadCatalogs();
      bumpCatalogVersion();
      await refreshCurrentView(catalogId);
    } catch (e) {
      notifyError("Failed to remove entries", e);
    }
  }

  function handleGlobalKeydown(e: KeyboardEvent) {
    if (document.querySelector(".overlay")) return;
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "f") {
      if (focusSection("search")) {
        e.preventDefault();
        (document.activeElement as HTMLInputElement).select();
      }
      return;
    }
    if (e.key !== "Tab" || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    cycleSection(e.shiftKey);
  }

  function handleNavigate(item: BreadcrumbItem) {
    if ($activeCatalogId === null) return;
    if (item.id === null) {
      navigateToFolder($activeCatalogId);
    } else {
      const idx = $breadcrumbs.findIndex((b) => b.id === item.id);
      if (idx >= 0) {
        $breadcrumbs = $breadcrumbs.slice(0, idx + 1);
      }
    }
  }
  $effect.pre(() => {
    const filter = $mediaFilter;
    const query = $searchQuery;
    const catalogId = $activeCatalogId;
    const crumbs = $breadcrumbs;

    if (query && catalogId !== null) {
      performSearch(catalogId, query);
    } else if (catalogId !== null) {
      const parentId = crumbs[crumbs.length - 1]?.id ?? null;
      loadChildren(catalogId, parentId, filter);
    }
  });
</script>

<svelte:window onkeydown={handleGlobalKeydown} />

<div class="app-layout">
  <Sidebar
    onAddCatalog={() => (showAddModal = true)}
    onSelectFolder={handleSelectFolder}
    onRequestDelete={handleRequestDelete}
    onRequestUpdate={(catalog) => (updateTarget = catalog)}
    onOpenSettings={() => (showSettings = true)}
  />
  <Resizer panel="sidebar" />
  <div class="main-area">
    <Toolbar onNavigate={handleNavigate} onGoUp={handleGoUp} />
    <div class="content-area">
      <FileList
        onOpen={handleOpenEntry}
        onGoUp={handleGoUp}
        onRemoveEntries={handleRemoveEntries}
        onGetInfo={(entries) => (infoTargets = entries)}
        onSelectionChange={(entries) => (selectedEntries = entries)}
      />
      {#if $activeCatalogId !== null}
        <Resizer panel="preview" />
        <PreviewPanel entries={selectedEntries} catalogId={$activeCatalogId} />
      {/if}
    </div>
    <StatusBar {selectedEntries} />
  </div>
</div>

{#if showAddModal}
  <AddCatalogModal onSubmit={handleAddCatalog} onClose={() => (showAddModal = false)} />
{/if}

{#if deleteTarget}
  <ConfirmModal
    message={`Delete catalog "${deleteTarget.name}" and all its indexed files?`}
    onConfirm={confirmDelete}
    onCancel={() => (deleteTarget = null)}
  />
{/if}

{#if removeTargets.length > 0}
  <ConfirmModal
    message={removeTargets.length === 1
      ? `Remove "${removeTargets[0].name}" from the catalog?`
      : `Remove ${removeTargets.length} items from the catalog?`}
    onConfirm={confirmRemoveEntries}
    onCancel={() => (removeTargets = [])}
  />
{/if}

{#if updateTarget}
  <UpdateCatalogModal
    catalog={updateTarget}
    onComplete={async () => {
      const updatedId = updateTarget?.id;
      updateTarget = null;
      await loadCatalogs();
      bumpCatalogVersion();
      if (updatedId !== undefined && updatedId === $activeCatalogId) {
        $breadcrumbs = [];
        await refreshCurrentView(updatedId);
      }
    }}
    onClose={() => (updateTarget = null)}
  />
{/if}

{#if infoTargets.length > 0 && $activeCatalogId !== null}
  <InfoModal
    entries={infoTargets}
    catalogId={$activeCatalogId}
    onClose={() => (infoTargets = [])}
  />
{/if}

{#if showSettings}
  <SettingsModal onClose={() => (showSettings = false)} />
{/if}

<Toasts />

<style>
  .app-layout {
    display: flex;
    height: 100%;
    overflow: hidden;
  }

  .main-area {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
    background: var(--bg-base);
  }

  .content-area {
    flex: 1;
    display: flex;
    min-height: 0;
    overflow: hidden;
  }
</style>
