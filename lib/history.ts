"use client";

// Interview history kept in the browser only, so students can see a line go
// CAP -> SHAKY -> DEFENDED across sessions. No account, nothing sent anywhere.

import type { Verdict } from "./types";

const KEY = "grillme.history";
const MAX_SESSIONS = 50;

export type SessionRecord = {
  at: number;
  role: string;
  score: number | null;
  lines: { text: string; status: Verdict["status"] }[];
};

/** Same claim worded slightly differently by the model should still match. */
export const lineKey = (t: string) =>
  t.toLowerCase().replace(/^i\s+/, "").replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim().split(" ").slice(0, 8).join(" ");

export function loadHistory(): SessionRecord[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function saveSession(rec: SessionRecord) {
  if (!rec.lines.length) return;
  try {
    localStorage.setItem(KEY, JSON.stringify([rec, ...loadHistory()].slice(0, MAX_SESSIONS)));
  } catch {}
}

/** Statuses of this line in earlier sessions, oldest first (excludes the current session). */
export function pastStatuses(text: string, history: SessionRecord[], skipFirst = true): Verdict["status"][] {
  const k = lineKey(text);
  const rows = skipFirst ? history.slice(1) : history;
  return rows
    .map((s) => s.lines.find((l) => lineKey(l.text) === k)?.status)
    .filter((s): s is Verdict["status"] => !!s)
    .reverse();
}

/** Lines that were not defended last time they were tested. */
export function weakLines(history: SessionRecord[]): string[] {
  const latest = new Map<string, { text: string; status: Verdict["status"] }>();
  for (const s of history) for (const l of s.lines) if (!latest.has(lineKey(l.text))) latest.set(lineKey(l.text), l);
  return [...latest.values()].filter((l) => l.status !== "legit").map((l) => l.text);
}

export function clearHistory() {
  try { localStorage.removeItem(KEY); } catch {}
}
