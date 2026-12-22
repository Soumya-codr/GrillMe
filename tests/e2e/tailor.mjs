import { chromium } from "playwright";
import fs from "node:fs";

const errors = [];
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, permissions: ["camera", "microphone"] });
const page = await ctx.newPage();
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text().slice(0, 300)); });
let popups = 0;
ctx.on("page", () => popups++);

await page.goto("http://localhost:3000");
await page.getByRole("button", { name: "Grill my resume →" }).click();
await page.getByRole("button", { name: /Use Aarav/ }).click();
await page.getByRole("button", { name: /tailor it to a job first/ }).click();
await page.locator(".tailor textarea").fill(fs.readFileSync("tests/fixtures/jd.txt", "utf8"));
await page.getByRole("button", { name: "Match my resume" }).click();
await page.locator(".ring-score").waitFor({ timeout: 90000 });
log("match:", (await page.locator(".match").innerText()).replace(/\n/g, " | "));
log("edits:", await page.locator(".edit").count(), "| checked:", await page.locator(".edit input:checked").count());
await page.screenshot({ path: `/tmp/grillme-${Date.now()}.png`, fullPage: true });

// toggle one edit off -> score should change
const before = await page.locator(".ring-score b").innerText();
await page.locator(".edit input").first().click();
const after = await page.locator(".ring-score b").innerText();
log("score toggling first edit off:", before, "->", after);
await page.locator(".edit input").first().click();

// preview reflects edits
await page.locator(".preview-text summary").click();
const preview = await page.locator(".preview-text pre").innerText();
const firstAfter = (await page.locator(".edit .after").first().innerText()).trim();
log("preview contains first rewrite:", preview.includes(firstAfter));

// save version, reload page, version persists
await page.getByRole("button", { name: "Save version" }).click();
await page.getByRole("button", { name: "Download PDF" }).click();
await page.waitForTimeout(1000);
log("PDF popup opened:", popups > 0);

// grill on this version
await page.getByRole("button", { name: /Now defend these lines/ }).click();
await page.getByText("Ready to get grilled?").waitFor({ timeout: 90000 });
log("setup:", (await page.locator(".tailored-tag").innerText()));
log("claims:", (await page.locator(".setup .claim").allInnerTexts()).join(" || ").slice(0, 400));
await page.screenshot({ path: `/tmp/grillme-${Date.now()}.png` });

// versions persist after reload
await page.reload();
await page.getByRole("button", { name: "Grill my resume →" }).click();
await page.getByRole("button", { name: /Use Aarav/ }).click();
await page.getByRole("button", { name: /tailor it to a job first/ }).click();
log("saved versions after reload:", await page.locator(".version").count(), "|", (await page.locator(".version").first().innerText()).replace(/\n/g, " "));

console.log("\nERRORS:", errors.length ? "\n" + errors.join("\n") : "none");
await browser.close();
