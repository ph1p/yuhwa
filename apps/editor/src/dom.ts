/** The page's elements and small DOM helpers. */
import { GRID, type Point } from 'yuhwa';

export const $ = <T extends HTMLElement>(selector: string) => document.querySelector(selector) as T;
export const ta: HTMLTextAreaElement = $<HTMLTextAreaElement>('#source');
export const stage: HTMLDivElement = $<HTMLDivElement>('#stage');
export const diagBox: HTMLDivElement = $<HTMLDivElement>('#diagnostics');
export const inspector: HTMLElement = $<HTMLElement>('#inspector');
const statusEl = $<HTMLSpanElement>('#status');
export const themeSel: HTMLSelectElement = $<HTMLSelectElement>('#theme');
export const dirSel: HTMLSelectElement = $<HTMLSelectElement>('#direction');
export const curveSel: HTMLSelectElement = $<HTMLSelectElement>('#curve');
export const templateSel: HTMLSelectElement = $<HTMLSelectElement>('#template');
export const saveBtn: HTMLButtonElement = $<HTMLButtonElement>('#save');
export const summaryEl: HTMLSpanElement = $<HTMLSpanElement>('#summary');
export const zoomFit: HTMLButtonElement = $<HTMLButtonElement>('#zoom-fit');
export const tabsEl: HTMLDivElement = $<HTMLDivElement>('#tabs');
export const insertSel: HTMLSelectElement = $<HTMLSelectElement>('#insert');

// one grid for snapping and for the dots drawn on the canvas (GRID diagram units)
export const snap = (value: number, event?: { altKey: boolean }): number =>
  event?.altKey ? Math.round(value) : Math.round(value / GRID) * GRID;
export const status = (message: string): void => {
  statusEl.textContent = message;
  if (message) {
    setTimeout(() => statusEl.textContent === message && (statusEl.textContent = ''), 2000);
  }
};

export function b64encode(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function b64decode(encoded: string): string {
  const binary = atob(encoded.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
}

export function svgEl(): SVGSVGElement | null {
  return stage.querySelector('svg');
}

export function toSvg(event: { clientX: number; clientY: number }): Point {
  const svg = svgEl()!;
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM()!.inverse());
  return { x: point.x, y: point.y };
}
