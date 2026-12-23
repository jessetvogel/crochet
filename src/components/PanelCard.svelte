<script lang="ts">
  import PatternEditor from '../editor/PatternEditor.svelte';
  import { app } from '../state/app.svelte';
  import type { PanelData } from '../state/persist';

  interface Props {
    panel: PanelData;
  }
  let { panel }: Props = $props();

  let editor: PatternEditor | undefined = $state();
  let confirmDelete = $state(false);

  const analysis = $derived(app.analyses[panel.id]);
  const diagnostics = $derived(analysis?.diagnostics ?? []);
  const problems = $derived(diagnostics.filter((d) => d.severity !== 'info'));
  const errors = $derived(problems.filter((d) => d.severity === 'error').length);
  const warnings = $derived(problems.length - errors);
  const stitchCount = $derived(analysis?.model ? analysis.model.stitches.filter((s) => s.type !== 'mr').length : 0);
  const roundCount = $derived(analysis?.model ? analysis.model.rounds.filter((r) => r.kind === 'round' || r.kind === 'row').length : 0);

  function remove() {
    if (!confirmDelete) {
      confirmDelete = true;
      setTimeout(() => (confirmDelete = false), 2500);
      return;
    }
    app.removePanel(panel.id);
  }
</script>

<section class={['panel', { hidden: !panel.visible }]} aria-label={panel.name}>
  <header>
    <label class="swatch" style:background={panel.color} title="Colour">
      <input type="color" bind:value={panel.color} aria-label="Colour" />
    </label>
    <input class="name" bind:value={panel.name} aria-label="Name" maxlength="80" />
    <button
      class="icon"
      onclick={() => (panel.visible = !panel.visible)}
      title={panel.visible ? 'Hide in 3D view' : 'Show in 3D view'}
      aria-pressed={panel.visible}
    >
      {#if panel.visible}
        <svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M12 5c-5 0-9 4.5-10 7 1 2.5 5 7 10 7s9-4.5 10-7c-1-2.5-5-7-10-7Zm0 11.5a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9Zm0-2.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z"/></svg>
      {:else}
        <svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M3.3 2.3 2 3.6l3.2 3.2C3.6 8.1 2.5 9.8 2 12c1 2.5 5 7 10 7 1.8 0 3.4-.6 4.8-1.4l3.6 3.6 1.3-1.3L3.3 2.3ZM12 16.5A4.5 4.5 0 0 1 7.5 12c0-.8.2-1.5.6-2.2l1.6 1.6a2.4 2.4 0 0 0 2.9 2.9l1.6 1.6c-.7.4-1.4.6-2.2.6Zm0-11.5c-1.4 0-2.7.3-3.9.9l2 2a4.5 4.5 0 0 1 6 6l3 3c1.6-1.3 2.8-2.9 3.4-4.4-1-2.5-5-7-10-7Z"/></svg>
      {/if}
    </button>
    <button class={['icon danger', { confirm: confirmDelete }]} onclick={remove} title={confirmDelete ? 'Click again to delete' : 'Delete'}>
      {#if confirmDelete}
        <span class="confirm-text">Delete?</span>
      {:else}
        <svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M9 3h6l1 2h4v2H4V5h4l1-2Zm-3 6h12l-1 12H7L6 9Z"/></svg>
      {/if}
    </button>
  </header>

  <div class="options">
    <label>
      <span>Type</span>
      <select value={panel.type} onchange={(e) => app.setType(panel.id, (e.currentTarget as HTMLSelectElement).value as PanelData['type'])}>
        <option value="auto">Auto ({analysis?.detected ?? 'rounds'})</option>
        <option value="rounds">Rounds</option>
        <option value="rows">Rows</option>
      </select>
    </label>
    <label class="check" title={analysis?.type === 'rows' ? 'Flat pieces are never stuffed' : ''}>
      <input type="checkbox" bind:checked={panel.stuffed} disabled={analysis?.type === 'rows'} />
      <span>Stuffed</span>
    </label>
    <span class="stats">
      {#if analysis?.model}
        {roundCount} {analysis.type === 'rows' ? 'rows' : 'rounds'} · {stitchCount} sts
      {/if}
    </span>
  </div>

  <PatternEditor
    bind:this={editor}
    value={panel.text}
    {diagnostics}
    diagnosticsFor={app.analyzedText[panel.id] ?? ''}
    onchange={(t) => app.setText(panel.id, t)}
  />

  {#if problems.length}
    <ul class="problems" aria-label="Problems">
      {#each problems as d, i (i)}
        <li class={d.severity}>
          <button onclick={() => editor?.focusAt(d.from)}>
            <span class="badge">{d.severity === 'error' ? '✕' : '!'}</span>
            <span class="line">Line {editor?.lineOf(d.from) ?? '?'}</span>
            <span class="msg">{d.message}</span>
          </button>
        </li>
      {/each}
    </ul>
    <p class="summary">
      {#if errors}<span class="error">{errors} error{errors === 1 ? '' : 's'}</span> — {app.lastValid[panel.id] ? 'the 3D model shows the last valid version.' : 'fix it to see the 3D model.'}{/if}
      {#if !errors && warnings}<span class="warning">{warnings} warning{warnings === 1 ? '' : 's'}</span>{/if}
    </p>
  {/if}
</section>

<style>
  .panel {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    box-shadow: 0 1px 2px rgba(60, 40, 20, 0.05);
  }
  .panel.hidden {
    opacity: 0.7;
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .swatch {
    width: 26px;
    height: 26px;
    border-radius: 50%;
    border: 2px solid #fff;
    box-shadow: 0 0 0 1px var(--border);
    cursor: pointer;
    flex: none;
    position: relative;
    overflow: hidden;
  }
  .swatch input {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: pointer;
    width: 100%;
    height: 100%;
  }
  .name {
    flex: 1;
    min-width: 0;
    font: inherit;
    font-weight: 600;
    font-size: 15px;
    border: 1px solid transparent;
    background: transparent;
    padding: 4px 6px;
    border-radius: 6px;
  }
  .name:hover,
  .name:focus {
    border-color: var(--border);
    background: #fff;
    outline: none;
  }
  .icon {
    border: none;
    background: transparent;
    color: var(--muted);
    padding: 5px;
    border-radius: 6px;
    cursor: pointer;
    display: grid;
    place-items: center;
    min-width: 30px;
    min-height: 30px;
  }
  .icon:hover {
    background: var(--hover);
    color: var(--text);
  }
  .icon.danger:hover,
  .icon.confirm {
    color: #c62828;
  }
  .confirm-text {
    font-size: 12px;
    font-weight: 600;
  }
  .options {
    display: flex;
    align-items: center;
    gap: 14px;
    flex-wrap: wrap;
    font-size: 13px;
    color: var(--muted);
  }
  .options label {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  select {
    font: inherit;
    padding: 3px 6px;
    border-radius: 6px;
    border: 1px solid var(--border);
    background: #fff;
    color: var(--text);
  }
  .check {
    cursor: pointer;
  }
  .stats {
    margin-left: auto;
    font-variant-numeric: tabular-nums;
  }
  .problems {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-height: 160px;
    overflow: auto;
  }
  .problems button {
    width: 100%;
    display: flex;
    gap: 8px;
    align-items: baseline;
    text-align: left;
    border: none;
    background: transparent;
    font: inherit;
    font-size: 13px;
    padding: 4px 6px;
    border-radius: 6px;
    cursor: pointer;
    color: var(--text);
  }
  .problems button:hover {
    background: var(--hover);
  }
  .badge {
    flex: none;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    display: inline-grid;
    place-items: center;
    font-size: 10px;
    font-weight: 700;
    color: #fff;
    transform: translateY(2px);
  }
  .error .badge {
    background: #d33;
  }
  .warning .badge {
    background: #d9a400;
  }
  .line {
    flex: none;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .summary {
    margin: 0;
    font-size: 12px;
    color: var(--muted);
  }
  .summary .error {
    color: #c62828;
    font-weight: 600;
  }
  .summary .warning {
    color: #a07800;
    font-weight: 600;
  }
</style>
