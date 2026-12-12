// Kept apart from `server.ts` so `yuhwa/lsp/browser` types never name
// vscode-languageserver's `Connection`.
import type { ServiceOptions } from './service.ts';

export interface ServerOptions {
  /** Source of a file that is not open in the editor, for imports; undefined when missing. */
  readFile?: (path: string) => string | undefined;
  /** Path of a document URI, as imports name it. Default: the URI's path (`file:///a.yu` → `/a.yu`). */
  toPath?: (uri: string) => string;
  /** URI of a path, the reverse of `toPath`. */
  toUri?: (path: string) => string;
  /**
   * Path of the kit a file shares, such as the nearest `yuhwa.kit.yu`; see `ServiceOptions.kit`.
   * Default: the nearest `yuhwa.kit.yu` among the open documents.
   */
  kit?: (file: string | undefined) => string | undefined;
  /** What a file shares, such as the nearest `yuhwa.config.*`'s settings and kit; see `ServiceOptions.shared`. */
  shared?: ServiceOptions['shared'];
  /**
   * Opens a file in the visual editor; `block` picks a Markdown page's yuhwa
   * block by its index. Set, the server offers it as a code action, unless the
   * client turns it off with `initializationOptions: { openEditor: false }`
   * (VS Code has its own command). Rejects with a message to show.
   */
  openEditor?: (path: string, block?: number) => Promise<void>;
  /**
   * Registers the workspace's plugins, given the workspace folder (undefined
   * without one); a throw is shown to the user and the server goes on without.
   * Called again when a `yuhwa.config.*` or `package.json` changes.
   */
  loadPlugins?: (root: string | undefined) => void;
}
