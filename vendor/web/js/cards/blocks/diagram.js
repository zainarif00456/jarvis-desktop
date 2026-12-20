// A diagram: the server drew the Mermaid and rebuilt the SVG from an allow-list; the page checks it
// again (importSvg). The report's DiagramView gives it the camera, node focus and clicks.
import { el } from '../../util.js';
import { DiagramView } from '../../report-parts.js';

export function renderDiagram(block, ctx) {
  const shown = block.svg ? new DiagramView({ svg: block.svg, nodes: block.nodes, edges: [] }, { onSelect: () => ctx.changed(), onChange: () => ctx.changed() }) : null;
  if (!shown || !shown.ok) {
    const why = block.error || 'This diagram could not be drawn.';
    const node = el('div', { class: 'cb cb-diagram failed' }, el('p', { class: 'cb-note', text: why }), block.source ? el('pre', { class: 'cb-src', text: block.source }) : null);
    return { el: node, label: block.title || 'diagram', text: () => block.source || '' };
  }
  const node = el('div', { class: 'cb cb-diagram' }, block.title ? el('div', { class: 'cb-cap', text: block.title }) : null, shown.el);
  const label = (id) => block.nodes.find((n) => n.id === id)?.label || id;
  return {
    el: node, label: block.title || 'diagram', text: () => block.source || block.nodes.map((n) => n.label).join(' > '),
    parts: () => block.nodes.filter((n) => shown.nodeEls.has(n.id)).map((n) => ({ id: n.id, kind: 'node', label: n.label || n.id, state: shown.state.focus.includes(n.id) ? 'lit' : '' })),
    async zoom({ part, level }) {
      if (part) { await shown.focus([part]); return { label: label(part), z: 2 }; }
      if (level === 'in') { const first = [...shown.nodeEls.keys()][0]; if (first) { await shown.focus([first]); return { label: label(first), z: 2 }; } }
      await shown.overview(); return { label: '', z: 1 };
    },
    focus(part) { return part ? shown.focus([part]) : shown.overview(); },
    lit(on, focus) { return on && focus && shown.nodeEls.has(focus) ? shown.focus([focus]) : shown.overview(); },
    destroy() { shown.destroy(); },
  };
}
