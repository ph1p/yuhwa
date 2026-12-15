/**
 * The TextMate grammar of the VS Code extension, for Shiki-based sites: hand
 * it to the highlighter, and `no-render` blocks (with `sourceLang: 'yuhwa'`)
 * and ```yuhwa blocks the site does not render are highlighted like in the
 * editor. Known as `yuhwa` and `yu`.
 *
 *   import yuhwaGrammar from 'yuhwa/grammar';
 *   // VitePress: markdown: { languages: [yuhwaGrammar] }
 */
import grammar from '../../../vscode/syntaxes/yuhwa.tmLanguage.json' with { type: 'json' };

/** a Shiki `LanguageRegistration` (structural, so yuhwa does not depend on Shiki) */
export interface YuhwaGrammar {
  name: string;
  scopeName: string;
  aliases: string[];
  patterns: unknown[];
  repository: Record<string, unknown>;
  [key: string]: unknown;
}

const yuhwaGrammar: YuhwaGrammar = { ...(grammar as unknown as YuhwaGrammar), aliases: ['yu'] };

export default yuhwaGrammar;
export { yuhwaGrammar };
