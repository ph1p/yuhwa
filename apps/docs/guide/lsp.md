# Language server

`yuhwa-lsp` brings yuhwa to any editor that speaks the Language Server
Protocol. The [visual editor](./editor) uses it too, running in a Web Worker.

```sh
npm install -g yuhwa-lsp
yuhwa-lsp            # stdio, the same as yuhwa-lsp --stdio
yuhwa-lsp --version
```

## Features

| feature | what you get |
| --- | --- |
| diagnostics | the same errors and warnings as `yuhwa check`, as you type |
| quick fixes | one click for `did you mean "…"` suggestions |
| completion | node names, classes, shapes, colours, prop keys and values, settings |
| hover | what a name is, its label, group and classes |
| go to definition, references | across imported files |
| highlights | every use of the name under the caret |
| rename | a node, group, class or `def`, everywhere it is used |
| document symbols, folding | groups, panels and blocks |
| semantic tokens | colouring that knows names from keywords and values |
| formatting | two-space indents, trimmed lines, one blank line at most |

Files are matched by the `.yuhwa` extension. Imports are read from disk
relative to the importing file; open files win over what is on disk.

Formatting only changes whitespace. The lines inside a panel or node body
(`timeline t { … }`, `api [card] { … }`) keep their own indentation, since
a plugin may read it; the block moves as a whole.

### Protocol details

The server works with simple and full clients alike:

- **Transports**: `--stdio` (the default), `--node-ipc`, `--socket=<port>`,
  `--pipe=<name>`.
- **Positions** are UTF-16, as the protocol defaults to.
- **Sync** is incremental. Clients that send the whole text work too.
- **Diagnostics** are pulled (`textDocument/diagnostic`) when the client says
  it can, and pushed (`publishDiagnostics`) otherwise. Never both.
- **Settings**: the server needs none. `workspace/didChangeConfiguration` is
  accepted and ignored.

## VS Code

The extension lives in `packages/yuhwa-vscode`. It adds highlighting
(also inside ` ```yuhwa ` blocks in Markdown), brackets and comments, and
starts the bundled server. It is not on the Marketplace yet. Build it and
link it into your extensions folder:

```sh
pnpm install
pnpm --filter yuhwa-vscode build
ln -s "$PWD/packages/yuhwa-vscode" ~/.vscode/extensions/ph1p.yuhwa-vscode
```

Restart VS Code. To use a `yuhwa-lsp` of your own instead of the bundled
one, set `yuhwa.server.path`. `yuhwa.trace.server` logs the traffic.

## Neovim

Neovim 0.11 or later:

```lua
vim.filetype.add({ extension = { yuhwa = 'yuhwa' } })

vim.lsp.config('yuhwa', {
  cmd = { 'yuhwa-lsp', '--stdio' },
  filetypes = { 'yuhwa' },
  root_markers = { '.git' },
})
vim.lsp.enable('yuhwa')
```

Format with `vim.lsp.buf.format()`.

## Helix

In `~/.config/helix/languages.toml`:

```toml
[language-server.yuhwa]
command = "yuhwa-lsp"
args = ["--stdio"]

[[language]]
name = "yuhwa"
scope = "source.yuhwa"
file-types = ["yuhwa"]
comment-token = "//"
indent = { tab-width = 2, unit = "  " }
language-servers = ["yuhwa"]
```

## Zed

Zed only starts language servers that an extension registers, and a new
language needs an extension too. Settings alone are not enough. There is no
yuhwa extension for Zed yet.

## Sublime Text

Install the [LSP](https://packagecontrol.io/packages/LSP) package. Sublime
needs a syntax that claims `.yuhwa` files; save this as
`Packages/User/yuhwa.sublime-syntax`:

```yaml
%YAML 1.2
---
name: yuhwa
file_extensions: [yuhwa]
scope: source.yuhwa
contexts:
  main:
    - match: '^\s*#.*$|(^|\s)//.*$'
      scope: comment.line.yuhwa
```

Then in *Preferences › Package Settings › LSP › Settings*:

```json
{
  "clients": {
    "yuhwa": {
      "enabled": true,
      "command": ["yuhwa-lsp", "--stdio"],
      "selector": "source.yuhwa"
    }
  }
}
```

## Emacs

With eglot (built in since Emacs 29):

```elisp
(define-derived-mode yuhwa-mode prog-mode "yuhwa"
  (setq-local comment-start "// "))
(add-to-list 'auto-mode-alist '("\\.yuhwa\\'" . yuhwa-mode))

(with-eval-after-load 'eglot
  (add-to-list 'eglot-server-programs '(yuhwa-mode "yuhwa-lsp" "--stdio")))
```

With lsp-mode, keep `yuhwa-mode` from above and add:

```elisp
(with-eval-after-load 'lsp-mode
  (add-to-list 'lsp-language-id-configuration '(yuhwa-mode . "yuhwa"))
  (lsp-register-client
   (make-lsp-client :new-connection (lsp-stdio-connection '("yuhwa-lsp" "--stdio"))
                    :activation-fn (lsp-activate-on "yuhwa")
                    :server-id 'yuhwa-lsp)))
```

## Kate

First give `.yuhwa` files a mode: *Settings › Configure Kate › Open/Save ›
Modes & Filetypes*, add a filetype `yuhwa` with the extension `*.yuhwa`.
Then add a server in *LSP Client › User Server Settings*:

```json
{
  "servers": {
    "yuhwa": {
      "command": ["yuhwa-lsp", "--stdio"],
      "highlightingModeRegex": "^yuhwa$"
    }
  }
}
```

## JetBrains IDEs

Install the [LSP4IJ](https://plugins.jetbrains.com/plugin/23257-lsp4ij)
plugin. In *Settings › Languages & Frameworks › Language Servers*, add a server:

- **Command**: `yuhwa-lsp --stdio`
- **Mappings › File name patterns**: `*.yuhwa`, language id `yuhwa`

## Vim

With [vim-lsp](https://github.com/prabirshrestha/vim-lsp):

```vim
autocmd BufRead,BufNewFile *.yuhwa setfiletype yuhwa

if executable('yuhwa-lsp')
  autocmd User lsp_setup call lsp#register_server({
        \ 'name': 'yuhwa-lsp',
        \ 'cmd': {server_info -> ['yuhwa-lsp', '--stdio']},
        \ 'allowlist': ['yuhwa'],
        \ })
endif
```

With [coc.nvim](https://github.com/neoclide/coc.nvim), in `coc-settings.json`
(and the `setfiletype` line above):

```json
{
  "languageserver": {
    "yuhwa": {
      "command": "yuhwa-lsp",
      "args": ["--stdio"],
      "filetypes": ["yuhwa"]
    }
  }
}
```

## Other editors

Any client that can start a server over stdio works the same way: the
command is `yuhwa-lsp --stdio`, the file extension is `.yuhwa`, the
language id is `yuhwa`.

## In the browser

The server also runs in a Web Worker, with a small client for the page. This is
how the visual editor gets its diagnostics, completion and colouring.

```ts
// yuhwa.worker.ts
import { startWorkerServer } from 'yuhwa-lsp/browser';

startWorkerServer({
  // optional: source of an imported file that is not open
  readFile: (path) => undefined,
});
```

```ts
// page
import { LspClient } from 'yuhwa-lsp/client';

const worker = new Worker(new URL('./yuhwa.worker.ts', import.meta.url), { type: 'module' });
const lsp = new LspClient(worker);
await lsp.initialize();

lsp.on('textDocument/publishDiagnostics', ({ uri, diagnostics }) => {
  console.log(uri, diagnostics);
});

lsp.open('file:///main.yuhwa', source);
lsp.change('file:///main.yuhwa', newSource);

const items = await lsp.request('textDocument/completion', {
  textDocument: { uri: 'file:///main.yuhwa' },
  position: { line: 3, character: 7 },
});
```

`LspClient` is plain JSON-RPC over `postMessage` with no dependencies. Use
`request` for any LSP method the server lists in its capabilities.

## Without a protocol

`YuhwaService` from `yuhwa-lsp` is the language service itself: plain
methods that take the source text and a position and return LSP-shaped
results. Use it to build editor features without a connection.

```ts
import { YuhwaService } from 'yuhwa-lsp';

const service = new YuhwaService();
service.diagnostics(source, '/main.yuhwa');
service.completion(source, { line: 3, character: 7 }, '/main.yuhwa');
```
