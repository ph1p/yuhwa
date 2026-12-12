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
import { registerVisualEditor, type SharedOptions } from './visual-editor.ts';

let client: LanguageClient | undefined;

function serverOptions(context: vscode.ExtensionContext): ServerOptions {
  const path = vscode.workspace.getConfiguration('yuhwa').get<string>('server.path')?.trim();
  if (path) {
    return { command: path, args: ['--stdio'], transport: TransportKind.stdio };
  }
  const module = context.asAbsolutePath('dist/server.mjs');
  return { run: { module, transport: TransportKind.ipc }, debug: { module, transport: TransportKind.ipc } };
}

async function start(context: vscode.ExtensionContext) {
  const options: LanguageClientOptions = {
    documentSelector: [
      { scheme: 'file', language: 'yuhwa' },
      { scheme: 'untitled', language: 'yuhwa' },
    ],
    // the extension opens the visual editor itself, in a webview
    initializationOptions: { openEditor: false },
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
    const activeClient = client;
    if (!activeClient) {
      return [];
    }
    const edits = await activeClient.sendRequest<TextEdit[]>('yuhwa/formatMarkdown', { text: doc.getText() }, token);
    return activeClient.protocol2CodeConverter.asTextEdits(edits);
  },
};

async function stop() {
  const running = client;
  client = undefined;
  if (running) {
    await running.stop();
  }
}

async function restart(context: vscode.ExtensionContext) {
  await stop();
  await start(context);
}

export async function activate(context: vscode.ExtensionContext) {
  registerVisualEditor(context, async (uri) =>
    client?.sendRequest<SharedOptions>('yuhwa/shared', { uri: uri.toString() }),
  );
  context.subscriptions.push(
    vscode.languages.registerDocumentFormattingEditProvider({ language: 'markdown' }, markdownFormatter),
    vscode.commands.registerCommand('yuhwa.restartServer', () => restart(context)),
    vscode.workspace.onDidChangeConfiguration(async (event) => {
      if (event.affectsConfiguration('yuhwa.server.path')) {
        await restart(context);
      }
    }),
  );
  await start(context);
}

export function deactivate() {
  return stop();
}
