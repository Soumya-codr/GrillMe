// OpenAI-compatible chat client that always returns parsed JSON.
// Works with OpenAI, NVIDIA, Groq, OpenRouter... via LLM_BASE_URL.
//
// Routing (same API key for all models):
//  - "fast" tier  (LLM_MODEL): live interview questions, where silence hurts.
//  - "accurate"   (LLM_ACCURATE_MODEL): verdicts, reports, reviews, tailoring, problems.
//    The accurate model RACES the fast one: if it answers within `accurateWaitMs` we use it,
//    otherwise the fast answer (already in flight) is returned with no extra wait.
//  - Health-based ordering: every call updates each model's latency + failure stats, and
//    models are tried healthiest-first. A model that keeps failing is skipped, and probed
//    again in the background later.

import { NextResponse } from "next/server";

const BASE_URL = process.env.LLM_BASE_URL || "https://api.openai.com/v1";
const MODEL = process.env.LLM_MODEL || "gpt-4o-mini";
const ACCURATE_MODEL = process.env.LLM_ACCURATE_MODEL || "";
const FALLBACKS = (process.env.LLM_FALLBACK_MODELS || "").split(",").map((m) => m.trim()).filter(Boolean);
const DEFAULT_TIMEOUT_MS = 25_000;
// Reasoning models can spend 60s+ "thinking". Only sent when enabled (OpenAI rejects it).
const NO_THINKING = process.env.LLM_NO_THINKING === "1";

/** Error whose message is safe to show to the user. */
export class UserError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

// ---------------- health stats ----------------

type Health = { ewmaMs: number; fails: number; downUntil: number; calls: number };
const health = new Map<string, Health>();
const h = (m: string) => {
  let x = health.get(m);
  if (!x) health.set(m, (x = { ewmaMs: 3000, fails: 0, downUntil: 0, calls: 0 }));
  return x;
};
function recordOk(m: string, ms: number) {
  const x = h(m);
  x.ewmaMs = x.calls ? x.ewmaMs * 0.7 + ms * 0.3 : ms;
  x.fails = 0;
  x.downUntil = 0;
  x.calls++;
}
function recordFail(m: string) {
  const x = h(m);
  x.fails++;
  x.calls++;
  // 1st failure: 30s off, then 1 min, 2 min... capped at 5 min.
  x.downUntil = Date.now() + Math.min(5 * 60_000, 30_000 * 2 ** (x.fails - 1));
}
const isUp = (m: string) => h(m).downUntil < Date.now();
export function healthReport() {
  return Object.fromEntries([...health].map(([m, x]) => [m, { avgMs: Math.round(x.ewmaMs), fails: x.fails, up: isUp(m) }]));
}

// ---------------- daily usage caps (protect the API key) ----------------

const DAILY_TOTAL = Number(process.env.DAILY_LLM_LIMIT) || 20_000;
const DAILY_PER_IP = Number(process.env.DAILY_LLM_LIMIT_PER_IP) || 600;
let day = "";
let totalToday = 0;
const perIp = new Map<string, number>();
function useQuota(ip: string) {
  const d = new Date().toISOString().slice(0, 10);
  if (d !== day) { day = d; totalToday = 0; perIp.clear(); }
  if (totalToday >= DAILY_TOTAL) throw new UserError("GrillMe is very busy today. Please try again in a few hours.", 503);
  const n = perIp.get(ip) ?? 0;
  if (n >= DAILY_PER_IP) throw new UserError("You've hit today's practice limit. Come back tomorrow!", 429);
  totalToday++;
  perIp.set(ip, n + 1);
}

// ---------------- model calls ----------------

function key() {
  const k = process.env.LLM_API_KEY || process.env.OPENAI_API_KEY;
  if (!k) throw new Error("LLM_API_KEY is not set");
  return k;
}

function body(model: string, system: string, user: string, maxTokens?: number, stream = false) {
  return JSON.stringify({
    model,
    temperature: 0.4,
    ...(maxTokens ? { max_tokens: maxTokens } : {}),
    ...(stream ? { stream: true } : {}),
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    ...(NO_THINKING ? { chat_template_kwargs: { enable_thinking: false } } : {}),
  });
}

/** Some models wrap JSON in ```json fences or add text around it. */
export function parseJsonLoose(text: string): unknown {
  const m = text.match(/\{[\s\S]*\}/);
  return JSON.parse(m ? m[0] : text);
}

async function callModel(model: string, system: string, user: string, timeoutMs: number, signal?: AbortSignal, maxTokens?: number): Promise<unknown> {
  const t0 = Date.now();
  try {
    const res = await fetch(`${BASE_URL}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key()}` },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
      body: body(model, system, user, maxTokens),
    });
    if (!res.ok) throw new Error(`LLM ${model} ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = await res.json();
    const out = parseJsonLoose(data?.choices?.[0]?.message?.content ?? "");
    recordOk(model, Date.now() - t0);
    return out;
  } catch (e) {
    if (!(signal?.aborted)) recordFail(model); // a race we cancelled isn't the model's fault
    throw e;
  }
}

/** Candidate models for a tier, healthiest and fastest first. */
function candidates(primary: string): string[] {
  const all = [primary, MODEL, ...FALLBACKS].filter((m, i, a) => m && a.indexOf(m) === i);
  const up = all.filter(isUp);
  const list = up.length ? up : all;
  // Keep the primary first if healthy; sort the backups by measured speed.
  const [first, ...rest] = list[0] === primary ? list : [null, ...list];
  rest.sort((a, b) => h(a!).ewmaMs - h(b!).ewmaMs);
  return [first, ...rest].filter(Boolean) as string[];
}

/** Try models in health order within one total deadline. */
async function sequential(primary: string, system: string, user: string, budget: number, maxTokens?: number, signal?: AbortSignal) {
  const deadline = Date.now() + budget;
  const order = candidates(primary);
  let lastErr: unknown;
  for (let i = 0; i < order.length; i++) {
    const model = order[i];
    const last = i === order.length - 1;
    for (let attempt = 0; attempt < 2; attempt++) {
      const left = deadline - Date.now();
      if (left < 1500) throw lastErr ?? new Error("LLM timed out");
      const cap = maxTokens ? 6_000 : 15_000; // don't let one stuck model eat the budget
      try {
        return await callModel(model, system, user, last ? left : Math.min(left, cap), signal, maxTokens);
      } catch (e) {
        lastErr = e;
        if (signal?.aborted) throw e;
        const hard = e instanceof Error && (e.name === "TimeoutError" || /LLM \S+ (5\d\d|404|429)/.test(e.message));
        if (hard) break; // next model; bad JSON gets one retry on the same model
      }
    }
  }
  throw lastErr;
}

export type LlmOpts = { timeoutMs?: number; maxTokens?: number; tier?: "fast" | "accurate"; accurateWaitMs?: number };

/** maxTokens: keep live replies short. timeoutMs: total budget across models. */
export async function llmJson(system: string, user: string, opts: LlmOpts = {}): Promise<unknown> {
  const budget = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const wantsAccurate = opts.tier === "accurate" && ACCURATE_MODEL && ACCURATE_MODEL !== MODEL;
  if (!wantsAccurate) return sequential(MODEL, system, user, budget, opts.maxTokens);

  // Accurate model known to be down: don't wait for it at all.
  if (!isUp(ACCURATE_MODEL)) {
    probe(ACCURATE_MODEL);
    return sequential(MODEL, system, user, budget, opts.maxTokens);
  }

  // Race: start both. Prefer the accurate answer if it lands within accurateWaitMs.
  const wait = Math.min(opts.accurateWaitMs ?? 20_000, budget);
  const ctrlA = new AbortController();
  const ctrlF = new AbortController();
  const acc = callModel(ACCURATE_MODEL, system, user, wait, ctrlA.signal, opts.maxTokens).then(
    (v) => ({ ok: true as const, v }),
    (e) => ({ ok: false as const, e })
  );
  const fast = sequential(MODEL, system, user, budget, opts.maxTokens, ctrlF.signal).then(
    (v) => ({ ok: true as const, v }),
    (e) => ({ ok: false as const, e })
  );
  const a = await acc;
  if (a.ok) { ctrlF.abort(); return a.v; }
  const f = await fast;
  if (f.ok) return f.v;
  throw a.e ?? f.e;
}

// Background health probe: a tiny request so a recovered model comes back automatically.
const probing = new Set<string>();
function probe(model: string) {
  if (probing.has(model) || h(model).downUntil - Date.now() > 15_000) return;
  probing.add(model);
  callModel(model, 'Return JSON {"ok":true}', "ping", 20_000, undefined, 10)
    .catch(() => {})
    .finally(() => probing.delete(model));
}

/**
 * Streaming JSON call on the fast model. `onText` gets the raw text so far (partial JSON),
 * so the client can start speaking the first sentence before the reply is complete.
 * Falls back to a normal call if streaming fails before any text arrives.
 */
export async function llmJsonStream(system: string, user: string, onText: (soFar: string) => void, opts: LlmOpts = {}): Promise<unknown> {
  const model = candidates(MODEL)[0];
  const t0 = Date.now();
  let text = "";
  try {
    const res = await fetch(`${BASE_URL}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key()}` },
      signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000),
      body: body(model, system, user, opts.maxTokens, true),
    });
    if (!res.ok || !res.body) throw new Error(`LLM ${model} ${res.status}`);
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        const l = line.trim();
        if (!l.startsWith("data:")) continue;
        const payload = l.slice(5).trim();
        if (payload === "[DONE]") continue;
        try {
          const d = JSON.parse(payload)?.choices?.[0]?.delta?.content;
          if (d) { text += d; onText(text); }
        } catch {}
      }
    }
    const out = parseJsonLoose(text);
    recordOk(model, Date.now() - t0);
    return out;
  } catch (e) {
    recordFail(model);
    if (text) throw e; // client already heard part of it; let the route handle the error
    return sequential(MODEL, system, user, opts.timeoutMs ?? DEFAULT_TIMEOUT_MS, opts.maxTokens);
  }
}

// ---------------- request guards ----------------

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = Number(process.env.RATE_LIMIT_PER_MIN) || 40;
const hits = new Map<string, number[]>();
const ipOf = (req: Request) => (req.headers.get("x-forwarded-for")?.split(",")[0] || req.headers.get("x-real-ip") || "local").trim();

export function rateLimit(req: Request) {
  const ip = ipOf(req);
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_PER_WINDOW) throw new UserError("Slow down a little. Try again in a minute.", 429);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < WINDOW_MS)) hits.delete(k);
  useQuota(ip);
}

/** Read the JSON body or fail with a clean 400. Also applies the rate limit + daily cap. */
export async function readJson(req: Request): Promise<Record<string, unknown>> {
  rateLimit(req);
  try {
    const b = await req.json();
    if (b && typeof b === "object") return b as Record<string, unknown>;
  } catch {}
  throw new UserError("Invalid request body.");
}

/** Log the real error server-side, send a safe message to the client. */
export function fail(e: unknown) {
  if (e instanceof UserError) return NextResponse.json({ error: e.message }, { status: e.status });
  console.error("[grillme]", e);
  return NextResponse.json({ error: "The AI interviewer tripped. Please try again." }, { status: 502 });
}

// ---- small validators (never trust model output or client input) ----
export const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
export const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export function oneOf<T extends string>(v: unknown, options: readonly T[], fallback: T): T {
  const s = typeof v === "string" ? v.trim().toLowerCase() : "";
  return (options as readonly string[]).includes(s) ? (s as T) : fallback;
}

/** Pull the (possibly unfinished) value of a string field out of partial JSON text. */
export function partialField(text: string, field: string): string {
  const m = text.match(new RegExp(`"${field}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)`));
  if (!m) return "";
  return m[1].replace(/\\n/g, " ").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
}
