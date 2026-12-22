// Runs candidate JavaScript against tests inside a throwaway Web Worker.
// The worker has no DOM, network APIs are disabled, and it is killed after a time limit,
// so an infinite loop can't freeze the page.

import type { TestCase } from "./types";

export type TestResult = { ok: boolean; got?: string; expected: string; args: string; error?: string; ms?: number };
export type RunResult = { compileError?: string; results: TestResult[]; logs: string[]; passed: number; total: number };

const TIME_LIMIT_MS = 3000;

const WORKER_SRC = `
const show = (v) => { try { return v === undefined ? "undefined" : JSON.stringify(v); } catch { return String(v); } };
const eq = (a, b) => {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) < 1e-6 || (Number.isNaN(a) && Number.isNaN(b));
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => eq(x, b[i]));
  if (a && b && typeof a === "object" && typeof b === "object") {
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => eq(a[k], b[k]));
  }
  return a === b;
};
self.onmessage = (e) => {
  const { code, fn, tests } = e.data;
  // No network from candidate or reference code.
  self.fetch = undefined; self.XMLHttpRequest = undefined; self.WebSocket = undefined;
  self.importScripts = undefined; self.EventSource = undefined;
  const logs = [];
  const log = (...a) => { if (logs.length < 50) logs.push(a.map((x) => typeof x === "string" ? x : show(x)).join(" ").slice(0, 300)); };
  console.log = log; console.info = log; console.warn = log; console.error = log;
  let f;
  try {
    f = new Function('"use strict";\\n' + code + "\\n;return typeof " + fn + " === 'function' ? " + fn + " : undefined;")();
  } catch (err) {
    self.postMessage({ compileError: String(err && err.message || err), results: [], logs });
    return;
  }
  if (typeof f !== "function") {
    self.postMessage({ compileError: "Function " + fn + " is not defined. Keep the given function name.", results: [], logs });
    return;
  }
  const results = tests.map((t) => {
    const r = { ok: false, expected: show(t.expected), args: show(t.args).slice(1, -1) };
    try {
      const t0 = performance.now();
      const got = f(...structuredClone(t.args));
      r.ms = Math.round((performance.now() - t0) * 100) / 100;
      r.got = show(got);
      r.ok = eq(got, t.expected);
    } catch (err) {
      r.error = String(err && err.message || err);
    }
    return r;
  });
  self.postMessage({ results, logs });
};`;

// ---------------- Python (Pyodide in a worker) ----------------
// The first run downloads Python for the browser (~10 MB, cached after). The time limit
// only starts once Python has loaded, so a slow download isn't reported as an infinite loop.
const PYODIDE = "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/";
const PY_WORKER_SRC = `
import { loadPyodide } from "${PYODIDE}pyodide.mjs";
let py = null;
self.onmessage = async (e) => {
  const { code, fn, tests } = e.data;
  try {
    if (!py) py = await loadPyodide({ indexURL: "${PYODIDE}" });
  } catch (err) {
    self.postMessage({ compileError: "Couldn't load Python: " + (err && err.message || err), results: [], logs: [] });
    return;
  }
  self.postMessage({ loaded: true });
  const logs = [];
  py.setStdout({ batched: (s) => { if (logs.length < 50) logs.push(String(s).slice(0, 300)); } });
  py.setStderr({ batched: (s) => { if (logs.length < 50) logs.push(String(s).slice(0, 300)); } });
  try {
    py.runPython(code);
  } catch (err) {
    self.postMessage({ compileError: String(err && err.message || err).split("\\n").slice(-3).join("\\n"), results: [], logs });
    return;
  }
  const f = py.globals.get(fn);
  if (!f) { self.postMessage({ compileError: "Function " + fn + " is not defined. Keep the given function name.", results: [], logs }); return; }
  const show = (v) => { try { return v === undefined ? "None" : JSON.stringify(v); } catch { return String(v); } };
  const eq = (a, b) => {
    if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) < 1e-6;
    if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => eq(x, b[i]));
    if (a && b && typeof a === "object" && typeof b === "object") { const ka = Object.keys(a), kb = Object.keys(b); return ka.length === kb.length && ka.every((k) => eq(a[k], b[k])); }
    return a === b;
  };
  const toJs = (v) => (v && typeof v.toJs === "function" ? v.toJs({ dict_converter: Object.fromEntries }) : v);
  const results = tests.map((t) => {
    const r = { ok: false, expected: show(t.expected), args: show(t.args).slice(1, -1) };
    try {
      const args = t.args.map((a) => py.toPy(structuredClone(a)));
      const t0 = performance.now();
      const out = f(...args);
      r.ms = Math.round((performance.now() - t0) * 100) / 100;
      const got = toJs(out);
      if (out && out.destroy) out.destroy();
      args.forEach((a) => a && a.destroy && a.destroy());
      r.got = show(got);
      r.ok = eq(got, t.expected);
    } catch (err) {
      r.error = String(err && err.message || err).split("\\n").filter(Boolean).slice(-1)[0];
    }
    return r;
  });
  self.postMessage({ results, logs });
};`;

let pyUrl: string | null = null;
let pyWorker: Worker | null = null; // kept warm between runs (Python takes a few seconds to boot)

export function runPython(code: string, fn: string, tests: TestCase[]): Promise<RunResult> {
  if (!pyUrl) pyUrl = URL.createObjectURL(new Blob([PY_WORKER_SRC], { type: "text/javascript" }));
  const worker = pyWorker ?? new Worker(pyUrl, { type: "module" });
  pyWorker = worker;
  const total = tests.length;
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const loadTimer = setTimeout(() => finish({ compileError: "Python took too long to load. Check your internet and try again.", results: [], logs: [] }), 60_000);
    const finish = (d: Omit<RunResult, "passed" | "total">, kill = false) => {
      clearTimeout(loadTimer);
      if (timer) clearTimeout(timer);
      worker.onmessage = null;
      if (kill) { worker.terminate(); pyWorker = null; }
      resolve({ ...d, passed: d.results.filter((r) => r.ok).length, total });
    };
    worker.onmessage = (e: MessageEvent) => {
      if (e.data?.loaded) {
        clearTimeout(loadTimer);
        timer = setTimeout(() => finish({ compileError: `Time limit exceeded (${TIME_LIMIT_MS / 1000}s). Infinite loop?`, results: [], logs: [] }, true), TIME_LIMIT_MS);
        return;
      }
      finish(e.data);
    };
    worker.onerror = (e) => finish({ compileError: e.message || "Runtime error", results: [], logs: [] }, true);
    worker.postMessage({ code, fn, tests });
  });
}

/** Warm up Python in the background (call when the user picks Python). */
export function preloadPython() {
  runPython("def _w():\n    return 1", "_w", []).catch(() => {});
}

export const starterFor = (lang: "javascript" | "python", fn: string, params: string[]) =>
  lang === "python"
    ? `def ${fn}(${params.join(", ")}):\n    # Write your solution here\n    pass\n`
    : `function ${fn}(${params.join(", ")}) {\n  // Write your solution here\n\n}\n`;

let workerUrl: string | null = null;

export function runTests(code: string, fn: string, tests: TestCase[]): Promise<RunResult> {
  if (!workerUrl) workerUrl = URL.createObjectURL(new Blob([WORKER_SRC], { type: "text/javascript" }));
  const worker = new Worker(workerUrl);
  const total = tests.length;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      worker.terminate();
      resolve({ compileError: `Time limit exceeded (${TIME_LIMIT_MS / 1000}s). Infinite loop?`, results: [], logs: [], passed: 0, total });
    }, TIME_LIMIT_MS);
    worker.onmessage = (e: MessageEvent) => {
      clearTimeout(timer);
      worker.terminate();
      const d = e.data as Omit<RunResult, "passed" | "total">;
      resolve({ ...d, passed: d.results.filter((r) => r.ok).length, total });
    };
    worker.onerror = (e) => {
      clearTimeout(timer);
      worker.terminate();
      resolve({ compileError: e.message || "Runtime error", results: [], logs: [], passed: 0, total });
    };
    worker.postMessage({ code, fn, tests });
  });
}

/**
 * The model writes tests AND a reference solution. Keep only tests the reference solution
 * passes, so a wrong "expected" value never marks a correct candidate as failing.
 */
export async function verifiedTests(reference: string, fn: string, tests: TestCase[]): Promise<TestCase[]> {
  if (!reference.trim()) return tests;
  const run = await runTests(reference, fn, tests);
  if (run.compileError) return tests; // reference broken: fall back to model tests
  return tests.filter((_, i) => run.results[i]?.ok);
}
