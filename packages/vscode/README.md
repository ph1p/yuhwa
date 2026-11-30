# yuhwa for VS Code

[yuhwa](https://ph1p.github.io/yuhwa/) diagrams in VS Code:

- highlighting for `.yu` files and ` ```yuhwa ` blocks in Markdown, including style spans like `{red, size: 18 | text}`
- diagnostics and quick fixes as you type
- completion, hover, go to definition, references, rename
- symbols, folding and formatting

The language server (`yuhwa-lsp`, from the `yuhwa` package) is bundled.

## Settings

| setting              | what it does                                    |
| -------------------- | ----------------------------------------------- |
| `yuhwa.server.path`  | a `yuhwa-lsp` to run instead of the bundled one |
| `yuhwa.trace.server` | log the messages to and from the server         |

_yuhwa: Restart language server_ restarts it.

## Install from source

Not on the Marketplace yet. From the repository root:

```sh
pnpm install
pnpm --filter ./packages/vscode package
code --install-extension packages/vscode/yuhwa.vsix
```

Cursor: `cursor --install-extension`. VSCodium: `codium --install-extension`.
Or _Extensions › … › Install from VSIX…_.

MIT
