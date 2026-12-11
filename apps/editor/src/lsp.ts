/**
 * The source pane as an LSP client: the yuhwa language server runs in a
 * worker; this file turns its answers into a completion popup, a hover card,
 * F2 rename, F12 go-to-definition and quick fixes on the textarea.
 */
import {
  LspClient,
  type CodeAction,
  type CompletionItem,
  type Diagnostic,
  type Hover,
  type Location,
  type Position,
  type Range,
  type TextEdit,
} from 'yuhwa/lsp/client';
import WebviewWorker from './lsp.worker.ts?worker&inline';

export interface LspHost {
  ta: HTMLTextAreaElement;
  /** every file by name, the open one with the textarea's current text */
  files(): Record<string, string>;
  current(): string;
  /** replace the open file's text as one undo step */
  commit(next: string): void;
  /** switch to another file */
  open(name: string): void | false;
  status(msg: string): void;
  /** diagnostics for `file` changed */
  onDiagnostics(file: string): void;
}

export interface Lsp {
  /** send changed files to the server */
  sync(): void;
  diagnostics(file: string): Diagnostic[];
  /** apply the first quick fix for a diagnostic of the open file; false when there is none */
  fix(d: Diagnostic): Promise<boolean>;
  /** select a range of the open file and scroll it into view */
  reveal(r: Range): void;
  /** shade 0-based lines `[from, to]` (null clears); `scroll` brings them into view */
  mark(lines: [number, number] | null, scroll?: boolean): void;
}

const toUri = (name: string) => 'file:///' + name.split('/').map(encodeURIComponent).join('/');
const toName = (uri: string) => decodeURIComponent(new URL(uri).pathname).slice(1);

function offsetAt(text: string, p: Position): number {
  let off = 0;
  for (let l = 0; l < p.line; l++) {
    const nl = text.indexOf('\n', off);
    if (nl < 0) {
      return text.length;
    }
    off = nl + 1;
  }
  return Math.min(off + p.character, text.length);
}

function positionAt(text: string, offset: number): Position {
  const before = text.slice(0, offset);
  const line = before.split('\n').length - 1;
  return { line, character: offset - (before.lastIndexOf('\n') + 1) };
}

function applyEdits(text: string, edits: TextEdit[]): string {
  const spans = edits
    .map((e) => ({ from: offsetAt(text, e.range.start), to: offsetAt(text, e.range.end), text: e.newText }))
    .sort((a, b) => b.from - a.from);
  for (const s of spans) {
    text = text.slice(0, s.from) + s.text + text.slice(s.to);
  }
  return text;
}

/** where the caret at `offset` sits, in viewport pixels (a mirror div copies the textarea's layout) */
function caretRect(ta: HTMLTextAreaElement, offset: number): { left: number; top: number; height: number } {
  const cs = getComputedStyle(ta);
  const m = document.createElement('div');
  for (const k of [
    'font',
    'letterSpacing',
    'lineHeight',
    'padding',
    'border',
    'boxSizing',
    'tabSize',
    'textIndent',
    'wordSpacing',
  ] as const) {
    m.style[k] = cs[k];
  }
  Object.assign(m.style, {
    position: 'absolute',
    visibility: 'hidden',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word',
    width: ta.clientWidth + 'px',
    top: '0',
    left: '-9999px',
  });
  m.textContent = ta.value.slice(0, offset);
  const mark = document.createElement('span');
  mark.textContent = '​';
  m.append(mark);
  document.body.append(m);
  const r = ta.getBoundingClientRect();
  const out = {
    left: r.left + mark.offsetLeft - ta.scrollLeft,
    top: r.top + mark.offsetTop - ta.scrollTop,
    height: parseFloat(cs.lineHeight) || mark.offsetHeight,
  };
  m.remove();
  return out;
}

const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
/** the little markdown the server's hovers use: **bold**, `code` and paragraphs */
const markdown = (s: string) =>
  esc(s)
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\n\n/g, '<br>');

// CompletionItemKind → a one-letter badge
const KIND: Record<number, string> = { 3: 'ƒ', 6: 'n', 7: 'c', 9: 'p', 10: 'k', 12: 'v', 14: '⌘', 17: 'f' };

export function attachLsp(host: LspHost): Lsp {
  const { ta } = host;
  const worker =
    import.meta.env.MODE === 'vscode'
      ? new WebviewWorker()
      : new Worker(new URL('./lsp.worker.ts', import.meta.url), { type: 'module' });
  const client = new LspClient(worker);
  const ready = client.initialize();
  let started = false;
  let legend: string[] = [];
  void ready.then((r) => {
    legend = (r.capabilities.semanticTokensProvider as { legend: { tokenTypes: string[] } }).legend.tokenTypes;
    started = true;
    sync();
  });

  const sent = new Map<string, string>();
  const diags = new Map<string, Diagnostic[]>();
  client.on('textDocument/publishDiagnostics', (p: { uri: string; diagnostics: Diagnostic[] }) => {
    const name = toName(p.uri);
    diags.set(name, p.diagnostics);
    host.onDiagnostics(name);
  });

  /** send what changed since last time; true when the open file did */
  function push(): boolean {
    if (!started) {
      return false;
    }
    const files = host.files();
    let mine = false;
    for (const [name, text] of Object.entries(files)) {
      if (sent.get(name) === text) {
        continue;
      }
      sent.set(name, text);
      client.change(toUri(name), text);
      mine ||= name === host.current();
    }
    for (const name of sent.keys()) {
      if (!(name in files)) {
        sent.delete(name);
        diags.delete(name);
        client.close(toUri(name));
      }
    }
    return mine;
  }
  // a file switch or an edit from the canvas: recolor
  function sync() {
    if (!push() && paintedFor === host.current()) {
      return;
    }
    marks = new Map();
    draw();
    recolor();
  }

  /** a request about the caret in the open file, with the server up to date first */
  async function ask<T>(method: string, extra: object = {}, offset = ta.selectionStart): Promise<T> {
    await ready;
    push();
    const uri = toUri(host.current());
    return client.request<T>(method, { textDocument: { uri }, position: positionAt(ta.value, offset), ...extra });
  }

  function reveal(r: Range) {
    const from = offsetAt(ta.value, r.start);
    ta.focus();
    ta.setSelectionRange(from, offsetAt(ta.value, r.end));
    const c = caretRect(ta, from);
    const box = ta.getBoundingClientRect();
    if (c.top < box.top || c.top + c.height > box.bottom) {
      ta.scrollTop += c.top - box.top - ta.clientHeight / 3;
    }
  }

  function replaceAll(edits: TextEdit[]) {
    const caret = ta.selectionStart;
    const next = applyEdits(ta.value, edits);
    host.commit(next);
    ta.setSelectionRange(caret, caret);
  }

  // ---- completion ---------------------------------------------------------------

  const popup = document.createElement('div');
  popup.className = 'lsp-complete';
  popup.hidden = true;
  popup.setAttribute('role', 'listbox');
  document.body.append(popup);
  let shown: CompletionItem[] = [];
  let active = 0;
  let asked = 0;

  const prefixOf = (it: CompletionItem) => {
    const r = it.textEdit && 'range' in it.textEdit ? it.textEdit.range : undefined;
    return r ? ta.value.slice(offsetAt(ta.value, r.start), ta.selectionStart) : '';
  };

  async function complete(force: boolean) {
    const id = ++asked;
    const items = await ask<CompletionItem[] | null>('textDocument/completion');
    if (id !== asked || document.activeElement !== ta) {
      return;
    }
    const prefix = items?.length ? prefixOf(items[0]) : '';
    const lower = prefix.toLowerCase();
    // the word already typed out is no suggestion
    shown = (items ?? []).filter((it) => it.label !== prefix && it.label.toLowerCase().startsWith(lower)).slice(0, 60);
    // nothing typed yet: only open on request or right after a trigger character
    if (!shown.length || (!prefix && !force && !afterTrigger())) {
      return close();
    }
    active = 0;
    render();
  }

  const afterTrigger = () => /[.[",/:>]\s?$/.test(ta.value.slice(0, ta.selectionStart));

  function render() {
    popup.innerHTML = '';
    shown.forEach((it, i) => {
      const row = document.createElement('div');
      row.className = 'item' + (i === active ? ' active' : '');
      row.setAttribute('role', 'option');
      const kind = document.createElement('span');
      kind.className = 'kind';
      kind.textContent = KIND[it.kind ?? 0] ?? '·';
      const label = document.createElement('span');
      label.className = 'label';
      label.textContent = it.label;
      row.append(kind, label);
      if (it.detail) {
        const d = document.createElement('span');
        d.className = 'detail';
        d.textContent = it.detail;
        row.append(d);
      }
      row.onmousedown = (e) => {
        e.preventDefault();
        accept(i);
      };
      popup.append(row);
    });
    const c = caretRect(ta, ta.selectionStart);
    popup.hidden = false;
    const below = c.top + c.height + popup.offsetHeight < innerHeight;
    popup.style.left = Math.min(c.left, innerWidth - popup.offsetWidth - 8) + 'px';
    popup.style.top = (below ? c.top + c.height + 2 : c.top - popup.offsetHeight - 2) + 'px';
    popup.children[active]?.scrollIntoView({ block: 'nearest' });
  }

  function close() {
    asked++;
    shown = [];
    popup.hidden = true;
  }

  function accept(i: number) {
    const it = shown[i];
    close();
    if (!it) {
      return;
    }
    const edit = it.textEdit && 'range' in it.textEdit ? it.textEdit : undefined;
    const text = edit?.newText ?? it.label;
    const from = edit ? offsetAt(ta.value, edit.range.start) : ta.selectionStart;
    ta.setRangeText(text, from, ta.selectionStart, 'end');
    ta.dispatchEvent(new Event('input'));
    // `key: ` and `name(` want their value next
    if (/[:(]\s?$/.test(text)) {
      void complete(true);
    }
  }

  // ---- hover --------------------------------------------------------------------

  const card = document.createElement('div');
  card.className = 'lsp-hover';
  card.hidden = true;
  document.body.append(card);
  let hoverTimer = 0;

  async function hover() {
    const at = ta.selectionStart;
    if (at !== ta.selectionEnd) {
      return;
    }
    const h = await ask<Hover | null>('textDocument/hover');
    if (!h || ta.selectionStart !== at || !popup.hidden) {
      return;
    }
    const value = typeof h.contents === 'object' && 'value' in h.contents ? h.contents.value : String(h.contents);
    card.innerHTML = markdown(value);
    const c = caretRect(ta, h.range ? offsetAt(ta.value, h.range.start) : at);
    card.hidden = false;
    card.style.left = Math.min(c.left, innerWidth - card.offsetWidth - 8) + 'px';
    card.style.top = c.top - card.offsetHeight - 4 + 'px';
  }
  const hideHover = () => {
    clearTimeout(hoverTimer);
    card.hidden = true;
  };

  // ---- rename / definition ----------------------------------------------------------

  async function rename() {
    try {
      const at = await ask<{ range: Range; placeholder: string }>('textDocument/prepareRename');
      const name = prompt(`Rename ${at.placeholder} to`, at.placeholder)?.trim();
      if (!name || name === at.placeholder) {
        return;
      }
      const edit = await ask<{ changes: Record<string, TextEdit[]> }>('textDocument/rename', { newName: name });
      const edits = edit.changes[toUri(host.current())] ?? [];
      replaceAll(edits);
      host.status(`renamed ${edits.length} place${edits.length === 1 ? '' : 's'}`);
    } catch (e) {
      host.status((e as Error).message);
    }
  }

  async function definition() {
    const loc = await ask<Location | null>('textDocument/definition');
    if (!loc) {
      return host.status('no definition here');
    }
    const name = toName(loc.uri);
    if (name !== host.current()) {
      if (!(name in host.files())) {
        return host.status(`${name} is not open`);
      }
      if (host.open(name) === false) {
        return;
      }
    }
    reveal(loc.range);
  }

  // ---- highlighting ------------------------------------------------------------------
  // the textarea's text is transparent; a <pre> behind it draws the same text in color

  type Deco = { start: number; end: number; cls: string };
  const paint = document.createElement('pre');
  paint.className = 'lsp-paint';
  paint.setAttribute('aria-hidden', 'true');
  const wrap = document.createElement('div');
  wrap.className = 'lsp-wrap';
  ta.replaceWith(wrap);
  wrap.append(paint, ta);
  let colors = new Map<number, Deco[]>();
  let marks = new Map<number, Deco[]>();
  let paintedFor = '';
  let marked: [number, number] | null = null;
  let colorTimer = 0;
  let markTimer = 0;

  function draw() {
    paint.style.width = ta.clientWidth + 'px';
    paint.style.height = ta.clientHeight + 'px';
    let html = '';
    for (const [li, line] of ta.value.split('\n').entries()) {
      if (li) {
        html += '\n';
      }
      const hi = marked && li >= marked[0] && li <= marked[1];
      if (hi) {
        html += '<span class="src-mark">';
      }
      const decos = [...(colors.get(li) ?? []), ...(marks.get(li) ?? [])];
      if (!decos.length) {
        html += esc(line);
      } else {
        const cuts = [...new Set([0, line.length, ...decos.flatMap((d) => [d.start, d.end])])]
          .filter((c) => c <= line.length)
          .sort((a, b) => a - b);
        for (let i = 0; i < cuts.length - 1; i++) {
          const [a, b] = [cuts[i], cuts[i + 1]];
          const cls = decos.filter((d) => d.start <= a && d.end >= b).map((d) => d.cls);
          const text = esc(line.slice(a, b));
          html += cls.length ? `<span class="${cls.join(' ')}">${text}</span>` : text;
        }
      }
      if (hi) {
        html += '</span>';
      }
    }
    // a trailing newline needs a line of its own to scroll to, as in the textarea
    paint.innerHTML = html + ' ';
    paint.scrollTop = ta.scrollTop;
  }

  function byLine(list: (Deco & { line: number })[]) {
    const m = new Map<number, Deco[]>();
    for (const d of list) {
      const row = m.get(d.line);
      if (row) {
        row.push(d);
      } else {
        m.set(d.line, [d]);
      }
    }
    return m;
  }

  /** ask the server for semantic tokens of the open file and paint them */
  function recolor() {
    clearTimeout(colorTimer);
    colorTimer = window.setTimeout(async () => {
      await ready;
      push();
      const [file, text] = [host.current(), ta.value];
      const r = await client.request<{ data: number[] }>('textDocument/semanticTokens/full', {
        textDocument: { uri: toUri(file) },
      });
      if (host.current() !== file || ta.value !== text) {
        return;
      }
      const list: (Deco & { line: number })[] = [];
      for (let i = 0, line = 0, start = 0; i < r.data.length; i += 5) {
        line += r.data[i];
        start = r.data[i] ? r.data[i + 1] : start + r.data[i + 1];
        const cls = `t-${legend[r.data[i + 3]]}` + (r.data[i + 4] & 1 ? ' t-decl' : '');
        list.push({ line, start, end: start + r.data[i + 2], cls });
      }
      colors = byLine(list);
      paintedFor = file;
      draw();
    }, 30);
  }

  /** every mention of the name at the caret */
  function remark() {
    clearTimeout(markTimer);
    markTimer = window.setTimeout(async () => {
      const at = ta.selectionStart;
      const text = ta.value;
      const hs =
        at === ta.selectionEnd
          ? await ask<{ range: Range; kind?: number }[] | null>('textDocument/documentHighlight')
          : null;
      if (ta.value !== text || ta.selectionStart !== at) {
        return;
      }
      const next = byLine(
        // a single mention is no news
        (hs && hs.length > 1 ? hs : []).map((h) => ({
          line: h.range.start.line,
          start: h.range.start.character,
          end: h.range.end.character,
          cls: h.kind === 3 ? 'mark mark-decl' : 'mark',
        })),
      );
      if (!next.size && !marks.size) {
        return;
      }
      marks = next;
      draw();
    }, 120);
  }

  ta.addEventListener('input', () => {
    // the text moved: draw it now with the old colors, recolor shortly
    marks = new Map();
    draw();
    recolor();
    remark();
  });
  ta.addEventListener('scroll', () => (paint.scrollTop = ta.scrollTop));
  ta.addEventListener('keyup', (e) => {
    if (/^(Arrow|Page|Home|End)/.test(e.key)) {
      remark();
    }
  });
  new ResizeObserver(() => draw()).observe(ta);
  draw();

  // ---- events ---------------------------------------------------------------------

  ta.addEventListener('input', (e) => {
    hideHover();
    // typed text only: pasting, undo and our own edits do not pop the list
    if (!(e instanceof InputEvent) || e.inputType !== 'insertText') {
      return close();
    }
    void complete(false);
  });
  // capture, so Tab and Enter reach the popup before the textarea's own handlers
  ta.addEventListener(
    'keydown',
    (e) => {
      hideHover();
      const open = !popup.hidden;
      if (open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        active = (active + (e.key === 'ArrowDown' ? 1 : shown.length - 1)) % shown.length;
        render();
      } else if (open && (e.key === 'Enter' || e.key === 'Tab')) {
        accept(active);
      } else if (open && e.key === 'Escape') {
        close();
      } else if (e.key === ' ' && e.ctrlKey) {
        void complete(true);
      } else if (e.key === 'F2') {
        void rename();
      } else if (e.key === 'F12') {
        void definition();
      } else {
        if (open && (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End')) {
          close();
        }
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
  const dismiss = () => {
    close();
    hideHover();
  };
  ta.addEventListener('blur', dismiss);
  ta.addEventListener('scroll', dismiss);
  ta.addEventListener('click', (e) => {
    close();
    hideHover();
    remark();
    if (e.metaKey || e.ctrlKey) {
      return void definition();
    }
    hoverTimer = window.setTimeout(() => void hover(), 350);
  });

  function mark(lines: [number, number] | null, scroll = false) {
    marked = lines;
    draw();
    if (!lines || !scroll) {
      return;
    }
    const from = offsetAt(ta.value, { line: lines[0], character: 0 });
    const to = offsetAt(ta.value, { line: lines[1] + 1, character: 0 });
    const top = caretRect(ta, from).top;
    const bottom = caretRect(ta, to).top;
    const box = ta.getBoundingClientRect();
    if (top < box.top || bottom > box.bottom) {
      ta.scrollTop += top - box.top - ta.clientHeight / 3;
    }
  }

  return {
    sync,
    mark,
    diagnostics: (file) => diags.get(file) ?? [],
    reveal,
    async fix(d) {
      const actions = await ask<CodeAction[] | null>('textDocument/codeAction', {
        range: d.range,
        context: { diagnostics: [d] },
      });
      const edits = actions?.[0]?.edit?.changes?.[toUri(host.current())];
      if (!edits) {
        return false;
      }
      replaceAll(edits);
      return true;
    },
  };
}
