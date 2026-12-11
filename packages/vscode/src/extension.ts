/**
 * Starts the yuhwa language server for `.yu` files. Every language feature
 * comes from the server, including formatting the yuhwa blocks of Markdown
 * files; this file only connects VS Code to it.
 */
import * as vscode from 'vscode';
import {
  LanguageClient,
  TransportKind,
  type LanguageClientOptions,
  type ServerOptions,
  type TextEdit,
} from 'vscode-languageclient/node';
import { registerVisualEditor } from './visual-editor.ts';

let client: LanguageClient | undefined;

function serverOptions(context: vscode.ExtensionContext): ServerOptions {
  const path = vscode.workspace.getConfiguration('yuhwa').get<string>('server.path')?.trim();
  if (path) {
    return { command: path, args: ['--stdio'], transport: TransportKind.stdio };
  }
  const module = context.asAbsolutePath('dist/server.mjs');
  return { run: { module, transport: TransportKind.ipc }, debug: { module, transport: TransportKind.ipc } };
}

async function start(context: vscode.ExtensionContext): Promise<void> {
  const options: LanguageClientOptions = {
    documentSelector: [
      { scheme: 'file', language: 'yuhwa' },
      { scheme: 'untitled', language: 'yuhwa' },
    ],
  };
  client = new LanguageClient('yuhwa', 'yuhwa', serverOptions(context), options);
  await client.start();
}

/**
 * Formats the yuhwa blocks of a Markdown file. The server gets the text with
 * `yuhwa/formatMarkdown`, so it never opens the file and adds no other
 * feature to Markdown.
 */
const markdownFormatter: vscode.DocumentFormattingEditProvider = {
  async provideDocumentFormattingEdits(doc, _options, token) {
    const c = client;
    if (!c) {
      return [];
    }
    const edits = await c.sendRequest<TextEdit[]>('yuhwa/formatMarkdown', { text: doc.getText() }, token);
    return c.protocol2CodeConverter.asTextEdits(edits);
  },
};

async function stop(): Promise<void> {
  const c = client;
  client = undefined;
  if (c) {
    await c.stop();
  }
}

async function restart(context: vscode.ExtensionContext): Promise<void> {
  await stop();
  await start(context);
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  registerVisualEditor(context);
  context.subscriptions.push(
    vscode.languages.registerDocumentFormattingEditProvider({ language: 'markdown' }, markdownFormatter),
    vscode.commands.registerCommand('yuhwa.restartServer', () => restart(context)),
    vscode.workspace.onDidChangeConfiguration(async (e) => {
      if (e.affectsConfiguration('yuhwa.server.path')) {
        await restart(context);
      }
    }),
  );
  await start(context);
}

export function deactivate(): Promise<void> {
  return stop();
}
