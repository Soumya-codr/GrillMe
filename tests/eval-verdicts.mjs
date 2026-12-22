// Verdict accuracy check: runs labelled interviews through /api/turn and scores the verdicts.
// Usage: npm run eval   (server must be running on BASE, default http://localhost:3000)
import fs from "node:fs";

const BASE = process.env.BASE || "http://localhost:3000";
const cases = JSON.parse(fs.readFileSync(new URL("./verdict-cases.json", import.meta.url)));
let right = 0, falseCap = 0;
for (const c of cases) {
  const t0 = Date.now();
  const res = await fetch(`${BASE}/api/turn`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": "eval" },
    body: JSON.stringify({ claim: { id: "c1", text: c.claim }, role: "Software Engineer Intern", turns: c.turns.map(([question, answer]) => ({ question, answer })) }),
  }).then((r) => r.json());
  const got = res.verdict?.status ?? "none";
  const ok = got === c.expect;
  if (ok) right++;
  if (got === "larp" && c.expect !== "larp") falseCap++;
  console.log(`${ok ? "✓" : "✗"} ${c.name.padEnd(16)} expected ${c.expect.padEnd(7)} got ${got.padEnd(7)} ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
console.log(`\nAccuracy: ${right}/${cases.length} (${Math.round((right / cases.length) * 100)}%) · false CAPs on honest answers: ${falseCap}`);
process.exit(falseCap > 0 ? 1 : 0);
