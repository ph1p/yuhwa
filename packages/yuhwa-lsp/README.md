# yuhwa-lsp

Language server for [yuhwa](https://ph1p.github.io/yuhwa/) diagrams:
diagnostics, quick fixes, completion, hover, go to definition, references,
rename, symbols, folding, semantic colouring and formatting.

```sh
npm install -g yuhwa-lsp
yuhwa-lsp --stdio
```

Point your editor's LSP client at `yuhwa-lsp --stdio` for `.yuhwa` files.
Also `--node-ipc`, `--socket=<port>` and `--pipe=<name>`; stdio is the default.
Pull or push diagnostics, incremental sync, UTF-16 positions.
Setup for VS Code, Neovim, Helix, Sublime, Emacs, Kate, JetBrains, Vim and the
browser: [language server guide](https://ph1p.github.io/yuhwa/guide/lsp).

| import | for |
| --- | --- |
| `yuhwa-lsp` | `YuhwaService`, the language service without a protocol |
| `yuhwa-lsp/server` | `startServer(connection)` on any LSP connection |
| `yuhwa-lsp/browser` | `startWorkerServer()` inside a Web Worker |
| `yuhwa-lsp/client` | `LspClient`, a small client for that worker |

MIT
