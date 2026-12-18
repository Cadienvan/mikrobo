// A model whose reasoning has degenerated says the same few sentences over and over, and never gets out of it.
const WINDOW_CHARS = 3000; // only the end of the text matters
const MIN_BLOCK_CHARS = 40; // below this a "repeat" is just a short phrase
const REPEATS = 3;
const MAX_BLOCK_SENTENCES = 4;

export function isRepeating(text: string): boolean {
  const units = text
    .slice(-WINDOW_CHARS)
    .split(/(?<=[.!?:])\s+|\n+/)
    .map((u) => u.trim())
    .filter(Boolean);
  // While it streams the text mostly ends halfway through a sentence: that piece is left out, or the end never matches.
  if (!/[.!?:]\s*$|\n\s*$/.test(text)) units.pop();
  for (let size = 1; size <= MAX_BLOCK_SENTENCES; size++) {
    if (units.length < size * REPEATS) continue;
    const block = units.slice(-size).join("\n");
    if (block.length < MIN_BLOCK_CHARS) continue;
    let same = true;
    for (let i = 2; i <= REPEATS && same; i++) same = units.slice(-size * i, -size * (i - 1)).join("\n") === block;
    if (same) return true;
  }
  return false;
}
