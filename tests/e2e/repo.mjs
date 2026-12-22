// GitHub grounding: resume with a GitHub link -> repo read -> a false tech claim gets caught with code proof.
import { chromium } from "playwright";
import fs from "node:fs";
const errors = [];
const b = await chromium.launch({ channel: "chrome", args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--use-file-for-fake-audio-capture=tests/fixtures/silent.wav"] });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, permissions: ["camera", "microphone"] });
await ctx.addInitScript(() => { Object.defineProperty(window, "webkitSpeechRecognition", { value: undefined }); Object.defineProperty(window, "SpeechRecognition", { value: undefined }); });
const p = await ctx.newPage();
p.on("pageerror", (e) => errors.push(e.message));
p.on("dialog", (d) => d.accept());
await p.goto("http://localhost:3000");
await p.getByRole("button", { name: "Grill my resume →" }).click();
await p.getByRole("button", { name: /paste text instead/ }).click();
await p.locator(".paper-text").fill(fs.readFileSync("tests/fixtures/soumya.txt", "utf8"));
console.log("gh placeholder:", await p.locator(".gh-row input").getAttribute("placeholder"));
await p.getByRole("button", { name: "Grill me →" }).click();
await p.getByText("Ready to get grilled?").waitFor({ timeout: 120000 });
await p.locator(".repo-tag.on").waitFor({ timeout: 30000 }).catch(() => {});
console.log("repo tag:", await p.locator(".repo-tag").innerText());
const claims = await p.locator(".trial-line").allInnerTexts();
console.log("claims:", claims.map((c) => c.replace(/\n/g, " ")).join(" || ").slice(0, 400));
const idx = claims.findIndex((c) => /mergeship/i.test(c));
console.log("MergeShip claim index:", idx);
await p.getByRole("button", { name: "Join now" }).click();
await p.locator(".mcaptions").waitFor({ timeout: 60000 });
const say = async (t) => {
  await p.locator(".mreply input").fill(t);
  await p.locator(".msend:not([disabled])").waitFor({ timeout: 90000 });
  await p.locator(".msend").click();
  await p.waitForFunction(() => !/thinking/.test(document.querySelector(".mstatus")?.textContent || ""), null, { timeout: 60000 });
  await p.waitForTimeout(600);
};
console.log("Q1:", (await p.locator(".mcaptions").innerText()).replace(/\n/g, " ").slice(0, 200));
for (const a of ["I cached everything in Redis with a one hour TTL and used Kafka to queue the jobs.", "Redis cluster, three nodes, and Kafka consumers for each job type.", "Because Redis and Kafka scale.", "It's in the backend service."]) {
  if (await p.locator(".tstamp").count()) break;
  await say(a);
  console.log("  ->", (await p.locator(".mcaptions").innerText()).replace(/\n/g, " ").slice(0, 170));
}
await p.locator(".tstamp").first().waitFor({ timeout: 90000 });
console.log("stamp:", await p.locator(".tstamp").first().innerText());
console.log("repo facts:", await p.locator(".repo-facts").innerText().catch(() => "(none)"));
await p.screenshot({ path: `/tmp/grillme-repo.png` });
console.log("ERRORS:", errors.length ? errors.join("\n") : "none");
await b.close();
