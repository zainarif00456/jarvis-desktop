// The one generic renderer: a block of any known type -> a handle. Handles are small objects:
//   el          the DOM node
//   label       a short name for it (reported to the server)
//   text()      its plain text (the copy button)
//   parts()     named things inside it the owner can mention (buttons, nodes, entries, marks)
//   counts()    numbers about it (a log's entries and errors)
//   zoom/expand/reveal/play/focus/lit   what it can do; absent = it cannot
//   children    handles of the blocks inside it (a reveal)
import { renderText, renderHeading } from './text.js';
import { renderTable, renderStats } from './table.js';
import { renderButtons } from './buttons.js';
import { renderImage } from './image.js';
import { renderDiagram } from './diagram.js';
import { renderLog } from './log.js';
import { renderReveal } from './reveal.js';
import { renderDrawing } from './drawing.js';
import { renderUi } from './ui.js';
import { renderTree } from './tree.js';
import { renderCompare } from './compare.js';

const RENDERERS = {
  text: renderText, heading: renderHeading, table: renderTable, stats: renderStats, buttons: renderButtons,
  image: renderImage, diagram: renderDiagram, log: renderLog, reveal: renderReveal, drawing: renderDrawing, ui: renderUi, tree: renderTree, compare: renderCompare,
};

/** Draw one block. A renderer that throws leaves a quiet note in its place, never a blank card. */
export function renderBlock(block, ctx) {
  const draw = RENDERERS[block.type];
  try {
    if (!draw) throw new Error(`no renderer for ${block.type}`);
    const handle = draw(block, { ...ctx, renderBlock: (b) => renderBlock(b, ctx) });
    handle.block = block; handle.type = block.type; handle.id = block.id;
    return handle;
  } catch (err) {
    console.error('card block failed', block.type, err);
    const note = document.createElement('p'); note.className = 'cb cb-note'; note.textContent = 'Part of this card could not be shown.';
    return { el: note, block, type: block.type, id: block.id, label: '', text: () => '' };
  }
}

/** Every handle, depth first. */
export function* handles(list) {
  for (const h of list) { yield h; if (h.children) yield* handles(h.children); }
}
