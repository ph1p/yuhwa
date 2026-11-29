# yuhwa for VS Code

[yuhwa](https://ph1p.github.io/yuhwa/) diagrams in VS Code:

- highlighting for `.yuhwa` files and ` ```yuhwa ` blocks in Markdown
- diagnostics and quick fixes as you type
- completion, hover, go to definition, references, rename
- symbols, folding and formatting

The language server ([`yuhwa-lsp`](../yuhwa-lsp)) is bundled.

## Settings

| setting | what it does |
| --- | --- |
| `yuhwa.server.path` | a `yuhwa-lsp` to run instead of the bundled one |
| `yuhwa.trace.server` | log the messages to and from the server |

*yuhwa: Restart language server* restarts it.

## Install from source

```sh
pnpm install
pnpm --filter yuhwa-vscode build
ln -s "$PWD/packages/yuhwa-vscode" ~/.vscode/extensions/ph1p.yuhwa-vscode
```

MIT
