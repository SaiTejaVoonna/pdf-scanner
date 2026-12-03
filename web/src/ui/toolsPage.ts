import { h } from '../dom';
import { openCombine } from './combineDialog';
import { openCompress } from './compressDialog';
import { icon, type IconName } from './icons';
import { openDetails } from './detailsDialog';
import { openFillForm } from './fillFormDialog';
import { openOrganise } from './organiseDialog';
import { openPassport } from './passportDialog';
import { openPdfPhotos } from './pdfPhotosDialog';
import { openResize } from './resizeDialog';
import { openSplit } from './splitDialog';

const TOOLS: { name: string; note: string; icon: IconName; color: string; open: () => void }[] = [
  { name: 'Compress PDF', note: 'Make a PDF smaller', icon: 'compress', color: '#3552d9', open: () => openCompress() },
  { name: 'Resize photo', note: 'Pixels or file size', icon: 'resize', color: '#8a5cf0', open: openResize },
  { name: 'Combine PDFs', note: 'Join PDFs', icon: 'combine', color: '#2fa84f', open: openCombine },
  { name: 'Split PDF', note: 'Pick pages', icon: 'split', color: '#e08a1e', open: openSplit },
  { name: 'Rearrange pages', note: 'Order, remove, turn', icon: 'rotate', color: '#d6456b', open: openOrganise },
  { name: 'Passport photo', note: 'Exact size, print sheet', icon: 'camera', color: '#2aa198', open: openPassport },
  { name: 'PDF to photos', note: 'Save page pictures', icon: 'image', color: '#7a6ff0', open: openPdfPhotos },
  { name: 'Fill form', note: 'Fillable PDFs', icon: 'edit', color: '#c0792b', open: openFillForm },
  { name: 'PDF details', note: 'Edit or remove', icon: 'document', color: '#6b7a8f', open: openDetails },
];

/** The Tools tab: tools that work on files you already have. Everything runs on this device. */
export function buildTools(): HTMLElement {
  return h('div', { class: 'tools-page' },
    h('div', { class: 'page-head' }, h('h1', { class: 'page-title' }, 'Tools')),
    h('div', { class: 'tool-grid' }, ...TOOLS.map((t) => h('button', { class: 'tool-tile', type: 'button', onclick: t.open },
      h('span', { class: 'tool-ic', style: `background:${t.color}` }, icon(t.icon, 24)),
      h('span', {}, h('strong', {}, t.name), h('span', { class: 'hint' }, t.note))))));
}
