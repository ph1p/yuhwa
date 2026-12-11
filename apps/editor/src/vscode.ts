type EditorMessage =
  | { type: 'ready' }
  | { type: 'edit'; before: string; source: string }
  | { type: 'save' }
  | { type: 'open'; file: string };

type VSCodeHost = { postMessage(message: EditorMessage): void };

declare function acquireVsCodeApi(): VSCodeHost;

export const vscodeHost: VSCodeHost | undefined =
  typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : undefined;

export type HostMessage =
  | { type: 'project'; name: string; source: string; files: Record<string, string>; kit?: string }
  | { type: 'imports'; files: Record<string, string>; kit?: string }
  | { type: 'source'; source: string }
  | { type: 'status'; text: string };
