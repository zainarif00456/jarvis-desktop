// Finding a part of a block by what the speaker calls it: its id, its full id (`block.id`), its label
// or a word of it ("the Log in button", "spec.py"). Used by the blocks that have named parts (a drawn
// interface, a file tree, two options side by side, a picture's callouts).

const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

/** items: [{ id (full), keys: [names...] }]; returns the one item `name` means, or null. */
export function pickPart(items, name) {
  const q = norm(name);
  if (!q) return null;
  const exact = items.find((it) => norm(it.id) === q || it.keys.some((k) => norm(k) === q));
  if (exact) return exact;
  const local = items.find((it) => norm(it.id).split('.').pop() === q);
  if (local) return local;
  const words = q.split(' ').filter((w) => w.length > 1 && !['the', 'button', 'field', 'box', 'file', 'folder'].includes(w));
  if (!words.length) return null;
  const scored = items.map((it) => ({ it, n: words.filter((w) => it.keys.some((k) => norm(k).includes(w))).length })).filter((s) => s.n > 0);
  scored.sort((a, b) => b.n - a.n);
  return scored[0]?.it || null;
}
