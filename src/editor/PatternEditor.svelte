<script lang="ts">
  import { onMount } from 'svelte';
  import { EditorState } from '@codemirror/state';
  import { EditorView, keymap, lineNumbers, highlightActiveLine, drawSelection, placeholder } from '@codemirror/view';
  import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
  import { setDiagnostics, lintGutter, type Diagnostic as CMDiagnostic } from '@codemirror/lint';
  import { crochetHighlight, crochetLanguage } from './language';
  import type { Diagnostic } from '../pattern/types';

  interface Props {
    value: string;
    diagnostics: Diagnostic[];
    /** The text the diagnostics were computed for. */
    diagnosticsFor: string;
    onchange: (text: string) => void;
  }

  let { value, diagnostics, diagnosticsFor, onchange }: Props = $props();

  let host: HTMLDivElement;
  let view: EditorView | undefined;

  onMount(() => {
    view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          history(),
          drawSelection(),
          highlightActiveLine(),
          EditorView.lineWrapping,
          keymap.of([...defaultKeymap, ...historyKeymap]),
          crochetLanguage,
          crochetHighlight,
          lintGutter(),
          placeholder('R1: MR, 6 sc (6)'),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) onchange(u.state.doc.toString());
          }),
          EditorView.contentAttributes.of({ 'aria-label': 'Crochet pattern', spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off' }),
        ],
      }),
    });
    return () => view?.destroy();
  });

  // External changes to the text (e.g. loading a shared link)
  $effect(() => {
    const v = value;
    if (view && view.state.doc.toString() !== v) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: v } });
    }
  });

  $effect(() => {
    const d = diagnostics;
    const forText = diagnosticsFor;
    if (!view) return;
    // Only show diagnostics that belong to the current text; positions would be off otherwise.
    if (view.state.doc.toString() !== forText) return;
    const len = view.state.doc.length;
    const cm: CMDiagnostic[] = d.map((x) => ({
      from: Math.min(x.from, len),
      to: Math.min(Math.max(x.to, x.from), len),
      severity: x.severity,
      message: x.message,
    }));
    view.dispatch(setDiagnostics(view.state, cm));
  });

  export function focusAt(pos: number) {
    if (!view) return;
    const p = Math.min(pos, view.state.doc.length);
    view.dispatch({ selection: { anchor: p }, scrollIntoView: true });
    view.focus();
  }

  export function lineOf(pos: number): number {
    if (!view) return 1;
    return view.state.doc.lineAt(Math.min(pos, view.state.doc.length)).number;
  }
</script>

<div class="editor" bind:this={host}></div>

<style>
  .editor {
    border: 1px solid var(--border);
    border-radius: 8px;
    overflow: hidden;
    background: #fff;
  }
  .editor :global(.cm-editor) {
    max-height: 420px;
    font-size: 14px;
  }
  .editor :global(.cm-editor.cm-focused) {
    outline: 2px solid var(--accent-soft);
  }
  .editor :global(.cm-scroller) {
    font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
    line-height: 1.55;
  }
  .editor :global(.cm-gutters) {
    background: #faf8f5;
    border-right: 1px solid var(--border);
    color: #a89f93;
  }
  /* Translucent, because CodeMirror draws the selection on a layer underneath the lines. */
  .editor :global(.cm-activeLine) {
    background: rgba(214, 190, 150, 0.14);
  }
  .editor :global(.cm-selectionBackground) {
    background: rgba(140, 150, 170, 0.28);
  }
  .editor :global(.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground) {
    background: rgba(181, 82, 122, 0.24);
  }
  .editor :global(.cm-lintRange-warning) {
    background-image: none;
    text-decoration: underline wavy #d9a400;
    text-underline-offset: 3px;
  }
  .editor :global(.cm-lintRange-error) {
    background-image: none;
    text-decoration: underline wavy #d33;
    text-underline-offset: 3px;
  }
  .editor :global(.cm-lintRange-info) {
    background-image: none;
    text-decoration: underline dotted #999;
  }
</style>
