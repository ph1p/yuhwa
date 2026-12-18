/** Copy and download the diagram, and the share link. */
import { renderSvg, svgToCanvas } from 'yuhwa';
import { layoutCanvas } from './canvas-options.ts';
import { $, status } from './dom.ts';
import { host } from './session.ts';
import { S } from './state.ts';

function exportSvg(): string {
  // the light side: an export looks the same whatever the editor's color scheme
  return renderSvg(S.diagram, layoutCanvas('light'), { idPrefix: 'yuhwa' });
}

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    status(`${what} copied`);
  } catch {
    status('clipboard blocked');
  }
}

function downloadBlob(blob: Blob, extension: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = (S.diagram.settings.title || 'diagram').toLowerCase().replace(/[^\w]+/g, '-') + extension;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

$('#copy-svg').onclick = () => copy(exportSvg(), 'SVG');
$('#copy-md').onclick = () => copy('```yuhwa\n' + S.source.replace(/\s*$/, '') + '\n```\n', 'Markdown');
$('#download').onclick = () => downloadBlob(new Blob([exportSvg()], { type: 'image/svg+xml' }), '.svg');
// twice the natural size, so the PNG stays sharp on high-density screens
$('#download-png').onclick = async () => {
  try {
    const canvas = await svgToCanvas(exportSvg(), { scale: 2 });
    canvas.toBlob((png) => (png ? downloadBlob(png, '.png') : status('PNG export failed')), 'image/png');
  } catch {
    status('PNG export failed');
  }
};
$('#share').onclick = () => {
  S.files[S.current] = S.source;
  void copy(host.share(S.files, S.current), 'link');
};

// the export menu shuts after a pick, on a click elsewhere and on Escape
const exportMenu = $<HTMLDetailsElement>('#export');
exportMenu.querySelector('.menu-list')!.addEventListener('click', (event) => {
  if ((event.target as Element).closest('button')) {
    exportMenu.open = false;
  }
});
document.addEventListener('pointerdown', (event) => {
  if (exportMenu.open && !exportMenu.contains(event.target as Node)) {
    exportMenu.open = false;
  }
});
// it is a role="menu", so the arrows, Home and End move between its items
const menuItems = [...exportMenu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
const MENU_KEYS: Record<string, (current: number) => number> = {
  ArrowDown: (current) => (current + 1) % menuItems.length,
  ArrowUp: (current) => (current - 1 + menuItems.length) % menuItems.length,
  Home: () => 0,
  End: () => menuItems.length - 1,
};
exportMenu.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    exportMenu.open = false;
    exportMenu.querySelector('summary')!.focus();
    return;
  }
  const step = MENU_KEYS[event.key];
  if (!step) {
    return;
  }
  event.preventDefault();
  exportMenu.open = true;
  // from the summary, ArrowUp and End land on the last item, ArrowDown and Home on the first
  const current = menuItems.indexOf(document.activeElement as HTMLButtonElement);
  const fromSummary = event.key === 'ArrowUp' || event.key === 'End' ? menuItems.length - 1 : 0;
  const next = current < 0 ? fromSummary : step(current);
  menuItems[next]!.focus();
});
