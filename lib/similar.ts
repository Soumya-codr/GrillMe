// Cheap "is this the same question again?" check (word overlap), used to stop repeats.
const STOP = new Set("a an the and or of to in on for with how what why did you your was were is are do does that this it be".split(" "));
const words = (t: string) => new Set((t.toLowerCase().match(/[a-z0-9']+/g) ?? []).filter((w) => !STOP.has(w) && w.length > 2));

export function similarity(a: string, b: string): number {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return 0;
  let both = 0;
  for (const w of A) if (B.has(w)) both++;
  return both / Math.min(A.size, B.size);
}

export const isRepeat = (q: string, previous: string[], threshold = 0.6) => previous.some((p) => similarity(q, p) >= threshold);
