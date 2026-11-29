// Code editor: CodeMirror 6 with 8086 highlighting, live Arabic diagnostics and the current line.
import { useEffect, useRef } from 'react';
import { EditorState, StateEffect, StateField, RangeSetBuilder } from '@codemirror/state';
import { EditorView, Decoration, keymap, lineNumbers, highlightActiveLineGutter, drawSelection, tooltips, type DecorationSet } from '@codemirror/view';
import { StreamLanguage, HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { linter, lintGutter, type Diagnostic as CMDiag } from '@codemirror/lint';
import { tags as t } from '@lezer/highlight';
import { assemble } from '../core/assembler';
import { SUPPORTED, FUTURE, OUT_OF_SCOPE } from '../core/assembler/encoder';
import { lab, useLab } from './store';

const MNEM = new Set([...SUPPORTED, ...FUTURE, ...OUT_OF_SCOPE]);
const REGS = new Set(['AX', 'BX', 'CX', 'DX', 'AL', 'AH', 'BL', 'BH', 'CL', 'CH', 'DL', 'DH', 'SP', 'BP', 'SI', 'DI']);
const SREGS = new Set(['CS', 'DS', 'SS', 'ES']);

const asm8086 = StreamLanguage.define({
  name: 'asm8086',
  token(stream) {
    if (stream.eatSpace()) return null;
    if (stream.match(/;\s*@setup\b/i)) return 'meta';
    if (stream.peek() === ';') { stream.skipToEnd(); return 'comment'; }
    if (stream.match(/'.'/)) return 'string';
    if (stream.match(/[0-9][0-9A-Fa-f]*[Hh]\b/) || stream.match(/[01]+[Bb]\b/) || stream.match(/[0-9]+\b/)) return 'number';
    if (stream.match(/[\[\]]/)) return 'bracket';
    if (stream.match(/[A-Za-z_.@?$][\w.@?$]*/)) {
      const w = stream.current().toUpperCase();
      if (MNEM.has(w)) return 'keyword';
      if (REGS.has(w)) return 'variableName';
      if (SREGS.has(w)) return 'typeName';
      if (['BYTE', 'WORD', 'DWORD', 'PTR'].includes(w)) return 'modifier';
      if (/^[A-F][0-9A-F]*H$/.test(w)) return 'number';
      if (stream.peek() === ':') return 'labelName';
      return 'name';
    }
    stream.next();
    return 'punctuation';
  },
});

// setup line: highlight the rest of the line differently
const setupHighlight = StateField.define<DecorationSet>({
  create: (s) => setupDecos(s),
  update: (d, tr) => (tr.docChanged ? setupDecos(tr.state) : d),
  provide: (f) => EditorView.decorations.from(f),
});
function setupDecos(state: EditorState): DecorationSet {
  const b = new RangeSetBuilder<Decoration>();
  for (let i = 1; i <= state.doc.lines; i++) {
    const l = state.doc.line(i);
    if (/^\s*;\s*@setup\b/i.test(l.text)) b.add(l.from, l.from, Decoration.line({ class: 'cm-setup-line' }));
  }
  return b.finish();
}

const hl = HighlightStyle.define([
  { tag: t.keyword, color: 'var(--syn-mnem)', fontWeight: '600' },
  { tag: t.variableName, color: 'var(--syn-reg)' },
  { tag: t.typeName, color: 'var(--syn-sreg)' },
  { tag: t.number, color: 'var(--syn-num)' },
  { tag: t.string, color: 'var(--syn-num)' },
  { tag: t.comment, color: 'var(--syn-comment)', fontStyle: 'italic' },
  { tag: t.meta, color: 'var(--syn-meta)', fontWeight: '600' },
  { tag: t.modifier, color: 'var(--syn-ptr)' },
  { tag: t.labelName, color: 'var(--syn-label)' },
  { tag: t.bracket, color: 'var(--syn-bracket)' },
]);

// current / next line decorations
const setLines = StateEffect.define<{ exec: number; next: number }>();
const execLines = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(d, tr) {
    d = d.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(setLines)) {
        const b = new RangeSetBuilder<Decoration>();
        const marks: [number, string][] = [];
        if (e.value.next >= 0) marks.push([e.value.next, 'cm-next-line']);
        if (e.value.exec >= 0) marks.push([e.value.exec, 'cm-exec-line']);
        marks.sort((a, z) => a[0] - z[0]);
        for (const [ln, cls] of marks) {
          if (ln + 1 > tr.state.doc.lines) continue;
          const l = tr.state.doc.line(ln + 1);
          b.add(l.from, l.from, Decoration.line({ class: cls }));
        }
        d = b.finish();
      }
    }
    return d;
  },
  provide: (f) => EditorView.decorations.from(f),
});

const asmLinter = linter((view) => {
  const res = assemble(view.state.doc.toString());
  return res.diagnostics.map((d): CMDiag => {
    const line = view.state.doc.line(Math.min(d.line + 1, view.state.doc.lines));
    const from = Math.min(line.from + d.col, line.to);
    const to = Math.max(from, Math.min(line.from + d.endCol, line.to));
    return {
      from, to: to === from ? Math.min(from + 1, line.to) : to,
      severity: d.severity,
      message: d.hint ? `${d.message}\n💡 ${d.hint}` : d.message,
    };
  });
}, { delay: 250 });

export function Editor() {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const L = useLab();

  useEffect(() => {
    let debounce: ReturnType<typeof setTimeout>;
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: lab.source,
        extensions: [
          lineNumbers(), highlightActiveLineGutter(), history(), drawSelection(),
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          asm8086, syntaxHighlighting(hl), setupHighlight, execLines, asmLinter, lintGutter(),
          EditorView.lineWrapping,
          tooltips({ parent: document.body, position: 'fixed' }),
          EditorView.theme({
            '.cm-tooltip': { background: '#121c33', color: 'var(--text)', border: '1px solid rgba(148,163,184,.2)', borderRadius: '10px', boxShadow: '0 18px 40px -12px rgba(0,0,0,.7)', overflow: 'hidden' },
            '.cm-tooltip-lint': { direction: 'rtl', fontFamily: 'var(--font)' },
            '.cm-diagnostic': { padding: '8px 12px', fontSize: '13px', lineHeight: '1.65', whiteSpace: 'pre-wrap', maxWidth: '360px' },
          }, { dark: true }),
          EditorView.contentAttributes.of({ dir: 'ltr', spellcheck: 'false', 'aria-label': 'محرر الكود' }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) {
              clearTimeout(debounce);
              const text = u.state.doc.toString();
              debounce = setTimeout(() => { if (text !== lab.source) lab.setSource(text); }, 350);
            }
          }),
        ],
      }),
    });
    view.current = v;
    return () => { clearTimeout(debounce); v.destroy(); };
  }, []);

  // external source changes (examples, share links)
  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== L.source) {
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: L.source } });
    }
  }, [L.source]);

  // highlight executing + next line
  const rec = L.record;
  const exec = L.animating && rec ? rec.line : -1;
  const next = L.dirty ? -1 : L.m.atEnd ? -1 : L.m.currentLine();
  useEffect(() => {
    view.current?.dispatch({ effects: setLines.of({ exec, next: L.animating ? -1 : next }) });
  }, [exec, next, L.animating]);

  const errors = L.asm?.diagnostics.filter((d) => d.severity === 'error') ?? [];
  return (
    <div className="editor-wrap">
      <div ref={host} className="editor-host" />
      <div className={`editor-status ${errors.length ? 'bad' : 'good'}`}>
        {errors.length ? (
          <>
            <span className="dot" /> {errors.length === 1 ? 'خطأ واحد' : `${errors.length} أخطاء`}: السطر {errors[0].line + 1}: {errors[0].message}
          </>
        ) : (
          <>
            <span className="dot" /> جاهز · {L.asm?.lines.length ?? 0} تعليمة · {L.asm?.bytes.length ?? 0} بايت عند CS:{(L.asm?.origin ?? 0x100).toString(16).toUpperCase().padStart(4, '0')}H
          </>
        )}
      </div>
    </div>
  );
}
