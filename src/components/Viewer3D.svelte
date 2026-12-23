<script lang="ts">
  import { onMount } from 'svelte';
  import { Viewer, type PieceInput } from '../render/scene';
  import { app } from '../state/app.svelte';

  interface Props {
    active?: boolean;
  }
  let { active = true }: Props = $props();

  let host: HTMLDivElement;
  let viewer: Viewer | undefined = $state();
  let busy = $state(false);
  let error = $state('');

  onMount(() => {
    try {
      viewer = new Viewer(host);
      viewer.onBusy = (b) => (busy = b);
    } catch (e) {
      error = 'Could not start the 3D view. Your browser may not support WebGL.';
      console.error(e);
    }
    return () => viewer?.dispose();
  });

  $effect(() => {
    if (!viewer) return;
    viewer.setSettings({ animate: app.settings.animate, grid: app.settings.grid });
  });

  $effect(() => {
    if (!viewer) return;
    const pieces: PieceInput[] = app.panels.map((p) => {
      const a = app.analyses[p.id];
      return {
        id: p.id,
        name: p.name,
        color: p.color,
        visible: p.visible,
        stuffed: p.stuffed,
        model: app.lastValid[p.id] ?? null,
        stale: !!a?.hasErrors && !!app.lastValid[p.id],
      };
    });
    viewer.update(pieces);
  });

  // Re-render when the tab becomes visible on phones (the canvas may have been resized while hidden).
  $effect(() => {
    if (active) viewer?.requestRender();
  });

  export function resetView() {
    viewer?.resetView();
  }

  const empty = $derived(app.panels.every((p) => !p.visible || !app.lastValid[p.id]));
</script>

<div class="viewer" bind:this={host}>
  {#if error}
    <p class="message">{error}</p>
  {:else if empty}
    <p class="message">Nothing to show yet. Write a pattern on the left to see it in 3D.</p>
  {/if}
  {#if busy}
    <div class="busy" aria-live="polite">Shaping…</div>
  {/if}
</div>

<style>
  .viewer {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    touch-action: none;
  }
  .viewer :global(canvas) {
    display: block;
  }
  .viewer :global(.label-layer) {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .viewer :global(.piece-label) {
    background: rgba(255, 255, 255, 0.9);
    border: 1px solid rgba(0, 0, 0, 0.08);
    padding: 3px 9px;
    border-radius: 999px;
    font-size: 13px;
    font-weight: 600;
    color: #3b332b;
    white-space: nowrap;
    display: flex;
    gap: 6px;
    align-items: center;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
  }
  .viewer :global(.piece-label .stale) {
    font-size: 11px;
    font-weight: 600;
    color: #fff;
    background: #d33;
    padding: 1px 6px;
    border-radius: 999px;
  }
  .message {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    margin: 0;
    padding: 24px;
    text-align: center;
    color: var(--muted);
    pointer-events: none;
  }
  .busy {
    position: absolute;
    right: 12px;
    bottom: 12px;
    font-size: 12px;
    color: var(--muted);
    background: rgba(255, 255, 255, 0.85);
    padding: 4px 10px;
    border-radius: 999px;
    pointer-events: none;
  }
</style>
