/** The page's elements and small DOM helpers. */
import { GRID, type Point } from 'yuhwa';

// ---- dom ----------------------------------------------------------------------

export const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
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
// ---- helpers ------------------------------------------------------------------

// one grid for snapping and for the dots drawn on the canvas (GRID diagram units)
export const snap = (v: number, e?: { altKey: boolean }): number =>
  e?.altKey ? Math.round(v) : Math.round(v / GRID) * GRID;
export const status = (s: string): void => {
  statusEl.textContent = s;
  if (s) {
    setTimeout(() => statusEl.textContent === s && (statusEl.textContent = ''), 2000);
  }
};

export function b64encode(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (const b of bytes) {
    bin += String.fromCharCode(b);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function b64decode(s: string): string {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

export function svgEl(): SVGSVGElement | null {
  return stage.querySelector('svg');
}

export function toSvg(e: { clientX: number; clientY: number }): Point {
  const svg = svgEl()!;
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse());
  return { x: p.x, y: p.y };
}
