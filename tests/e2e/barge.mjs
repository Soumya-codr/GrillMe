import { chromium } from "playwright";

const errors = [];
const b = await chromium.launch({ channel: "chrome", args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, permissions: ["camera", "microphone"] });

// Fake mic (SpeechRecognition) and fake voice (speechSynthesis) we can drive from the test.
await ctx.addInitScript(() => {
  const log = (window.__log = []);
  class FakeSR {
    constructor() { this.results = []; window.__sr = this; }
    start() { log.push("sr:start"); this.results = []; }
    stop() { log.push("sr:stop"); setTimeout(() => this.onend?.(), 0); }
    abort() { this.stop(); }
  }
  window.SpeechRecognition = FakeSR;
  window.webkitSpeechRecognition = FakeSR;
  // emit a phrase as a new final result
  window.__say = (text) => {
    const sr = window.__sr; if (!sr) return "no-sr";
    const r = [{ transcript: text }]; r.isFinal = true; sr.results.push(r);
    sr.onresult?.({ results: sr.results });
    return "ok";
  };
  let current = null;
  const synth = {
    speaking: false,
    getVoices: () => [],
    addEventListener: () => {},
    speak(u) { current = u; synth.speaking = true; log.push("tts:speak " + u.text.slice(0, 40)); setTimeout(() => u.onstart?.(), 10);
      u.__t = setTimeout(() => { if (current === u) { synth.speaking = false; log.push("tts:end"); u.onend?.(); } }, 20000); },
    cancel() { if (current) { log.push("tts:cancel"); clearTimeout(current.__t); const u = current; current = null; synth.speaking = false; u.onerror?.({ error: "interrupted" }); } },
  };
  Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
});

const p = await ctx.newPage();
let turnN = 0;
await p.route("**/api/claims", (r) => r.fulfill({ json: { claims: [{ id: "c1", text: "Built CampusEats with React and Node", category: "project" }, { id: "c2", text: "JWT auth", category: "skill" }] } }));
await p.route("**/api/turn", (r) => { turnN++; r.fulfill({ json: { action: "question", question: turnN === 1
  ? "Walk me through how you designed the backend for CampusEats and how orders flowed from the app to the database."
  : "You mentioned three routes. What happens on the backend when a user submits an order?" } }); });
p.on("pageerror", (e) => errors.push("pageerror: " + e.message));
p.on("dialog", (d) => d.accept());
const log = () => p.evaluate(() => window.__log.slice());
const caption = () => p.locator(".mcaptions").innerText().catch(() => "");

await p.goto("http://localhost:3000");
await p.getByRole("button", { name: "Grill my resume →" }).click();
await p.getByRole("button", { name: /Use Aarav/ }).click();
await p.getByRole("button", { name: "Grill me →" }).click();
await p.getByText("Ready to get grilled?").waitFor({ timeout: 90000 }).catch(async (e) => { console.log("STUCK. error box:", await p.locator(".error").innerText().catch(()=>"none"), "| pageerrors:", errors.join(";")); process.exit(1); });
await p.getByRole("button", { name: "Join now" }).click();
await p.waitForFunction(() => window.__log.some((l) => l.startsWith("tts:speak")), null, { timeout: 60000 });
await p.waitForTimeout(400);
const q1 = (await caption()).replace(/\n/g, " ");
console.log("1. interviewer asks:", q1.slice(0, 110));
console.log("   status:", await p.locator(".mstatus").innerText().catch(() => ""));
console.log("   mic open while she talks:", (await log()).includes("sr:start"));

// echo: her own words come back through the mic -> must be ignored
const aiWords = q1.replace(/^Grill\s*/, "").split(" ").slice(4, 12).join(" ");
await p.evaluate((t) => window.__say(t), aiWords);
await p.waitForTimeout(300);
await p.waitForTimeout(4000); // past the 2.6s silence timer
const afterEcho = await log();
console.log("   echo NOT sent as an answer:", afterEcho.filter(l=>l.startsWith("tts:speak")).length === 1);
console.log("2. echo ignored (no cancel):", !afterEcho.includes("tts:cancel"), "| box:", JSON.stringify(await p.locator(".mreply input").inputValue()));

await p.evaluate((t) => window.__say("uh " + t), aiWords);
await p.waitForTimeout(3500);
console.log("   echo + filler still ignored:", !(await log()).includes("tts:cancel"));
// real interruption
await p.evaluate(() => window.__say("Sorry to cut in, I used Express with three main routes"));
await p.waitForTimeout(300);
console.log("3. barge-in stopped her:", (await log()).includes("tts:cancel"), "| status:", await p.locator(".mstatus").innerText().catch(() => ""));
console.log("   caption now:", (await caption()).replace(/\n/g, " ").slice(0, 90));
await p.evaluate(() => window.__say("for orders, users and payments"));

// hands-free: after a pause it sends, and the interviewer follows up on it
await p.waitForFunction(() => window.__log.filter((l) => l.startsWith("tts:speak")).length >= 2, null, { timeout: 60000 });
await p.waitForTimeout(300);
const transcriptYou = await p.evaluate(() => document.querySelector(".mcaptions")?.innerText || "");
console.log("4. auto-sent after pause, next question:", transcriptYou.replace(/\n/g, " ").slice(0, 140));

console.log("\nlog:", (await log()).join(" → ").slice(0, 600));
console.log("ERRORS:", errors.length ? errors.join("\n") : "none");
await b.close();
