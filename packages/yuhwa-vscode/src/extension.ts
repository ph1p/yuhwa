/**
 * Starts the yuhwa language server for `.yuhwa` files. Every language
 * feature comes from the server; this file only connects VS Code to it.
 */
import * as vscode from 'vscode';
import {
  LanguageClient,
  TransportKind,
  type LanguageClientOptions,
  type ServerOptions,
} from 'vscode-languageclient/node';

let client: LanguageClient | undefined;

function serverOptions(context: vscode.ExtensionContext): ServerOptions {
  const path = vscode.workspace.getConfiguration('yuhwa').get<string>('server.path')?.trim();
  if (path) return { command: path, args: ['--stdio'], transport: TransportKind.stdio };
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

async function stop(): Promise<void> {
  const c = client;
  client = undefined;
  if (c) await c.stop();
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  context.subscriptions.push(
    vscode.commands.registerCommand('yuhwa.restartServer', async () => {
      await stop();
      await start(context);
    }),
    vscode.workspace.onDidChangeConfiguration(async (e) => {
      if (!e.affectsConfiguration('yuhwa.server.path')) return;
      await stop();
      await start(context);
    }),
  );
  await start(context);
}

export function deactivate(): Promise<void> {
  return stop();
}
