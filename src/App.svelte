<script lang="ts">
  import PanelCard from './components/PanelCard.svelte';
  import Viewer3D from './components/Viewer3D.svelte';
  import SettingsMenu from './components/SettingsMenu.svelte';
  import { app } from './state/app.svelte';

  let tab = $state<'patterns' | '3d'>('patterns');
  let viewer: Viewer3D | undefined = $state();
  let list: HTMLDivElement;

  // Autosave (debounced)
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    $state.snapshot(app.panels);
    $state.snapshot(app.settings);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => app.save(), 400);
  });

  function add() {
    app.addPanel();
    requestAnimationFrame(() => list?.lastElementChild?.previousElementSibling?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }
</script>

<div class="app" data-tab={tab}>
  <header class="topbar">
    <h1><span aria-hidden="true">🧶</span> Crochet 3D</h1>
    <nav class="tabs" aria-label="View">
      <button class={{ active: tab === 'patterns' }} onclick={() => (tab = 'patterns')}>Patterns</button>
      <button class={{ active: tab === '3d' }} onclick={() => (tab = '3d')}>3D</button>
    </nav>
    <SettingsMenu onresetview={() => viewer?.resetView()} />
  </header>

  <main>
    <div class="patterns" bind:this={list}>
      {#if app.backup}
        <div class="banner" role="status">
          <span>You're looking at a shared link. Your own patterns are kept safe.</span>
          <span class="banner-actions">
            <button onclick={() => app.restoreBackup()}>Restore my patterns</button>
            <button class="plain" onclick={() => (app.backup = null)} aria-label="Dismiss">✕</button>
          </span>
        </div>
      {/if}
      {#each app.panels as panel (panel.id)}
        <PanelCard {panel} />
      {/each}
      <button class="add" onclick={add}>
        <svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6V5Z"/></svg>
        Add piece
      </button>
      <p class="help">
        American notation: <code>R1: MR, 6 sc (6)</code>, <code>(sc, inc) x6 (18)</code>, <code>R4-8: sc around</code>,
        <code>sc2tog</code>, <code>Ch 11.</code>, <code>Row 1: sc in 2nd ch from hook and across</code>, <code>Change to color B</code>.
        Comments start with <code>//</code>. All pieces use the same stitch size, so you can compare them.
      </p>
    </div>
    <div class="view">
      <Viewer3D bind:this={viewer} active={tab === '3d'} />
    </div>
  </main>
</div>

<style>
  .app {
    height: 100%;
    display: grid;
    grid-template-rows: auto 1fr;
  }
  .topbar {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 16px;
    border-bottom: 1px solid var(--border);
    background: var(--card);
    z-index: 10;
  }
  h1 {
    font-size: 18px;
    margin: 0;
    margin-right: auto;
    letter-spacing: -0.01em;
    white-space: nowrap;
  }
  .tabs {
    display: none;
  }
  main {
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(340px, 38%) 1fr;
  }
  .patterns {
    overflow-y: auto;
    padding: 14px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    border-right: 1px solid var(--border);
  }
  .view {
    min-width: 0;
    min-height: 0;
    position: relative;
  }
  .banner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    justify-content: space-between;
    background: #fff6e0;
    border: 1px solid #f0dca8;
    border-radius: 10px;
    padding: 10px 12px;
    font-size: 13px;
  }
  .banner-actions {
    display: flex;
    gap: 6px;
  }
  .banner button {
    font: inherit;
    font-weight: 600;
    border: 1px solid #e2c77f;
    background: #fff;
    border-radius: 6px;
    padding: 4px 10px;
    cursor: pointer;
  }
  .banner button.plain {
    border-color: transparent;
    background: transparent;
    color: var(--muted);
  }
  .add {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    font: inherit;
    font-weight: 600;
    padding: 12px;
    border: 2px dashed var(--border-strong);
    border-radius: 12px;
    background: transparent;
    color: var(--muted);
    cursor: pointer;
  }
  .add:hover {
    border-color: var(--accent);
    color: var(--accent);
    background: var(--card);
  }
  .help {
    font-size: 12.5px;
    color: var(--muted);
    line-height: 1.6;
    margin: 4px 2px 12px;
  }
  .help code {
    background: var(--hover);
    padding: 1px 4px;
    border-radius: 4px;
    font-size: 12px;
  }

  @media (max-width: 760px) {
    .tabs {
      display: flex;
      background: var(--hover);
      border-radius: 8px;
      padding: 3px;
    }
    .tabs button {
      font: inherit;
      font-size: 14px;
      border: none;
      background: transparent;
      padding: 5px 14px;
      border-radius: 6px;
      color: var(--muted);
      cursor: pointer;
    }
    .tabs button.active {
      background: var(--card);
      color: var(--text);
      font-weight: 600;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.1);
    }
    h1 {
      font-size: 16px;
    }
    .topbar {
      padding: 8px 10px;
      gap: 8px;
    }
    main {
      grid-template-columns: 1fr;
    }
    .patterns {
      border-right: none;
      padding: 10px;
    }
    .app[data-tab='patterns'] .view,
    .app[data-tab='3d'] .patterns {
      display: none;
    }
  }
</style>
