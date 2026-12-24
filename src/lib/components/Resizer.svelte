<script lang="ts">
  import { get } from "svelte/store";
  import { PANEL_LIMITS, panelWidths, setPanelWidth, type Panel } from "../stores/layout";

  interface Props {
    panel: Panel;
  }

  let { panel }: Props = $props();

  let dragging = $state(false);
  let startX = 0;
  let startWidth = 0;

  function onPointerDown(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    dragging = true;
    startX = e.clientX;
    startWidth = get(panelWidths)[panel];
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    document.body.classList.add("resizing");
  }

  function onPointerMove(e: PointerEvent) {
    if (!dragging) return;
    const delta = e.clientX - startX;
    setPanelWidth(panel, panel === "sidebar" ? startWidth + delta : startWidth - delta);
  }

  function onPointerUp() {
    if (!dragging) return;
    dragging = false;
    document.body.classList.remove("resizing");
  }
</script>

<div
  class={["resizer", { dragging }]}
  role="separator"
  aria-orientation="vertical"
  aria-label="Resize panel"
  title="Drag to resize, double-click to reset"
  onpointerdown={onPointerDown}
  onpointermove={onPointerMove}
  onpointerup={onPointerUp}
  onpointercancel={onPointerUp}
  ondblclick={() => setPanelWidth(panel, PANEL_LIMITS[panel].default)}
></div>

<style>
  .resizer {
    flex-shrink: 0;
    width: 7px;
    margin: 0 -3px;
    position: relative;
    z-index: 10;
    cursor: col-resize;
    touch-action: none;
  }

  .resizer::after {
    content: "";
    position: absolute;
    top: 0;
    bottom: 0;
    left: 3px;
    width: 1px;
    background: transparent;
    transition: background 0.12s;
  }

  .resizer:hover::after,
  .resizer.dragging::after {
    background: var(--border-focus);
  }

  :global(body.resizing) {
    cursor: col-resize;
    user-select: none;
  }
</style>
