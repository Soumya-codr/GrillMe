// Runs every browser test against a running dev server (http://localhost:3000).
// Needs Google Chrome installed. Usage: npm run test:e2e
import { spawnSync } from "node:child_process";
const tests = ["barge", "pdfup2", "tailor", "repo", "skip"];
let failed = 0;
for (const t of tests) {
  console.log(`\n=== ${t}`);
  const r = spawnSync("node", [`tests/e2e/${t}.mjs`], { stdio: "inherit", timeout: 10 * 60_000 });
  if (r.status !== 0) failed++;
}
console.log(failed ? `\n${failed} test file(s) failed` : "\nAll e2e tests passed");
process.exit(failed ? 1 : 0);
