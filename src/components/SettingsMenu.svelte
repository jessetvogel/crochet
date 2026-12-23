<script lang="ts">
  import { app } from '../state/app.svelte';

  interface Props {
    onresetview: () => void;
  }
  let { onresetview }: Props = $props();

  let open = $state(false);
  let toast = $state('');
  let menu: HTMLDivElement;

  async function copyLink() {
    const url = app.shareUrl();
    try {
      await navigator.clipboard.writeText(url);
      show('Link copied');
    } catch {
      // Clipboard not available (e.g. insecure context): fall back to the address bar.
      history.replaceState(null, '', url);
      show('Link is in the address bar');
    }
    open = false;
  }

  function show(msg: string) {
    toast = msg;
    setTimeout(() => (toast = ''), 2200);
  }

  function onWindowClick(e: MouseEvent) {
    if (open && menu && !menu.contains(e.target as Node)) open = false;
  }
</script>

<svelte:window onclick={onWindowClick} onkeydown={(e) => e.key === 'Escape' && (open = false)} />

<div class="menu" bind:this={menu}>
  <button class="trigger" onclick={() => (open = !open)} aria-expanded={open} aria-haspopup="true">
    <svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M3 6h18v2H3V6Zm0 5h18v2H3v-2Zm0 5h18v2H3v-2Z"/></svg>
    <span>Menu</span>
  </button>
  {#if open}
    <div class="dropdown" role="menu">
      <div class="group-label">Live updates</div>
      <label class="radio">
        <input type="radio" name="anim" checked={!app.settings.animate} onchange={() => (app.settings.animate = false)} />
        <span>Instant final result</span>
      </label>
      <label class="radio">
        <input type="radio" name="anim" checked={app.settings.animate} onchange={() => (app.settings.animate = true)} />
        <span>Animated relaxing</span>
      </label>
      <hr />
      <label class="radio">
        <input type="checkbox" bind:checked={app.settings.grid} />
        <span>Show stitch grid</span>
      </label>
      <hr />
      <button role="menuitem" onclick={copyLink}>Copy share link</button>
      <button role="menuitem" onclick={() => { onresetview(); open = false; }}>Reset view</button>
    </div>
  {/if}
  {#if toast}
    <div class="toast" role="status">{toast}</div>
  {/if}
</div>

<style>
  .menu {
    position: relative;
  }
  .trigger {
    display: flex;
    align-items: center;
    gap: 6px;
    font: inherit;
    font-size: 14px;
    border: 1px solid var(--border);
    background: var(--card);
    color: var(--text);
    padding: 6px 12px;
    border-radius: 8px;
    cursor: pointer;
  }
  .trigger:hover {
    background: var(--hover);
  }
  .dropdown {
    position: absolute;
    right: 0;
    top: calc(100% + 6px);
    background: #fff;
    border: 1px solid var(--border);
    border-radius: 10px;
    box-shadow: 0 8px 28px rgba(50, 30, 10, 0.16);
    padding: 8px;
    min-width: 230px;
    z-index: 20;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .group-label {
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--muted);
    padding: 4px 8px;
  }
  .radio,
  .dropdown button {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 7px 8px;
    border-radius: 6px;
    font: inherit;
    font-size: 14px;
    cursor: pointer;
    border: none;
    background: transparent;
    color: var(--text);
    text-align: left;
  }
  .radio:hover,
  .dropdown button:hover {
    background: var(--hover);
  }
  hr {
    border: none;
    border-top: 1px solid var(--border);
    margin: 4px 0;
  }
  .toast {
    position: absolute;
    right: 0;
    top: calc(100% + 6px);
    background: #3b332b;
    color: #fff;
    padding: 6px 12px;
    border-radius: 8px;
    font-size: 13px;
    white-space: nowrap;
    z-index: 30;
  }
</style>
