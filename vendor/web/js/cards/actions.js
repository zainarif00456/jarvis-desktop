// What a button does. A button carries one action from a FIXED list (cards/spec.py ACTIONS) and a
// target; nothing the card says can run anything else. Clicks by hand and "click open" by voice go
// through the same function, so they cannot drift apart.
//
//   buttonOp(button, steps) -> { op, args }      an operation of the card (card.js `apply`)
//                           |  { special: 'close' | 'copy' | 'ask' }
//
// Pure: no DOM, easy to test.

export const SPECIAL = new Set(['close', 'copy', 'ask']);

/** The step a button points at: a number ("2"), "first" or "last"; null = not a step target. */
function stepIndex(target, count) {
  if (target === 'first') return 0;
  if (target === 'last') return Math.max(0, count - 1);
  const n = Number(target);
  return Number.isInteger(n) && target !== '' ? Math.max(0, Math.min(count - 1, n - 1)) : null;
}

export function buttonOp(button, { steps = 0 } = {}) {
  const target = button.target || '';
  const where = target && target !== 'first' && target !== 'last' ? { block: target } : {};
  switch (button.action) {
    case 'expand': return { op: 'expand', args: { open: true, ...where } };
    case 'collapse': return { op: 'expand', args: { open: false, ...where } };
    case 'toggle': return { op: 'expand', args: { toggle: true, ...where } };
    case 'reveal': return { op: 'reveal', args: { open: true, ...where } };
    case 'hide': return { op: 'reveal', args: { open: false, ...where } };
    case 'next': return { op: 'step', args: { by: 1 } };
    case 'previous': return { op: 'step', args: { by: -1 } };
    case 'step': {
      const to = stepIndex(target, steps);
      return to === null ? { op: 'step', args: { by: 1 } } : { op: 'step', args: { to } };
    }
    case 'zoom_reset': return { op: 'zoom', args: { level: 'reset' } };
    case 'play': return { op: 'play', args: { ...where } };
    case 'pop': return { op: 'play', args: { ...where, pop: true } };
    case 'close': case 'copy': case 'ask': return { special: button.action, target };
    default: return null;
  }
}
