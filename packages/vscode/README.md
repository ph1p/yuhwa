# yuhwa for VS Code

[yuhwa](https://ph1p.github.io/yuhwa/) diagrams in VS Code:

- highlighting for `.yu` files and ` ```yuhwa ` blocks in Markdown, including style spans like `{red, size: 18 | text}`
- diagnostics and quick fixes as you type
- completion, hover, go to definition, references, rename
- symbols, folding and formatting
- a visual editor tab for `.yu` and `.yuhwa` diagrams

The language server (`yuhwa-lsp`, from the `yuhwa` package) is bundled.

## Visual editor

Right-click a diagram in Explorer and choose **Open With… → Yuhwa Visual Editor**, or run
**yuhwa: Open Visual Editor** while its source tab is active. The visual tab edits the same document.
Save with VS Code's normal save command. Choose **Reopen Editor With… → Text Editor** to return to source.

Use **Source** and **Inspector** above the canvas to fold either sidebar. Narrow tabs start with the canvas only.

## Settings

| setting              | what it does                                    |
| -------------------- | ----------------------------------------------- |
| `yuhwa.server.path`  | a `yuhwa-lsp` to run instead of the bundled one |
| `yuhwa.trace.server` | log the messages to and from the server         |

_yuhwa: Restart language server_ restarts it.

## Install

From the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=ph1p.yuhwa-vscode), or:

```sh
code --install-extension ph1p.yuhwa-vscode
```

## Install from source

For Cursor, VSCodium or a local build, from the repository root:

```sh
pnpm install
pnpm --filter ./packages/vscode package
code --install-extension packages/vscode/yuhwa.vsix
```

Cursor: `cursor --install-extension`. VSCodium: `codium --install-extension`.
Or _Extensions › … › Install from VSIX…_.

## Develop the extension

With the VS Code `code` command on your PATH, run this from the repository root:

```sh
pnpm dev:vscode
```

This opens the repository in an Extension Development Host and rebuilds the
extension and visual editor as you make changes. Run **Developer: Reload
Window** in that host to load a new build. Closing the host stops both watchers.

MIT
