"use client";

import { useEffect, useMemo, useState } from "react";
import type { ResumeDoc, ResumeVersion, Tailoring } from "@/lib/types";
import { renderPlain, renderResume } from "@/lib/resumeHtml";

type Props = {
  resume: string;
  busy: boolean;
  onTailor: (jd: string) => Promise<Tailoring | undefined>;
  /** Start the interview on this version, focusing on the lines that changed. */
  onGrill: (text: string, jd: string, title: string, focus: string[]) => void;
  onBack: () => void;
  onError: (m: string) => void;
};

const STORE = "grillme.versions";
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
const strip = (s: string) => s.replace(/^\s*[-•*]\s*/, "");

/** Replace each accepted original line in place, keeping its bullet prefix. */
function applyEdits(resume: string, edits: Tailoring["edits"]): string {
  const lines = resume.split("\n");
  for (const e of edits) {
    const target = norm(strip(e.original));
    const i = lines.findIndex((l) => norm(strip(l)) === target) ?? -1;
    const j = i !== -1 ? i : lines.findIndex((l) => norm(l).includes(target.slice(0, 40)));
    if (j === -1) continue;
    const prefix = lines[j].match(/^\s*[-•*]\s*/)?.[0] ?? "";
    lines[j] = prefix + strip(e.rewritten);
  }
  return lines.join("\n");
}

function loadVersions(): ResumeVersion[] {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/**
 * Open the print window right away (so pop-up blockers allow it), then fill it with
 * the formatted resume once the server has split the text into sections.
 */
async function printResume(name: string, text: string): Promise<boolean> {
  const w = window.open("", "_blank");
  if (!w) return false;
  w.document.write('<p style="font:14px sans-serif;padding:40px">Formatting your resume...</p>');
  let html: string;
  try {
    const res = await fetch("/api/structure", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resume: text }) });
    const data = await res.json();
    html = res.ok && !data.error ? renderResume(data as ResumeDoc) : renderPlain(name, text);
  } catch {
    html = renderPlain(name, text);
  }
  w.document.open();
  w.document.write(html);
  w.document.close();
  return true;
}

export default function TailorView(p: Props) {
  const [jd, setJd] = useState("");
  const [result, setResult] = useState<Tailoring | null>(null);
  const [accepted, setAccepted] = useState<Set<string>>(new Set());
  const [versions, setVersions] = useState<ResumeVersion[]>([]);
  const [saved, setSaved] = useState(false);

  useEffect(() => setVersions(loadVersions()), []);

  async function match() {
    setSaved(false);
    const r = await p.onTailor(jd);
    if (!r) return;
    setResult(r);
    // Safe edits on by default; stretches need a conscious opt-in.
    setAccepted(new Set(r.edits.filter((e) => !e.stretch).map((e) => e.id)));
  }

  const chosen = useMemo(() => result?.edits.filter((e) => accepted.has(e.id)) ?? [], [result, accepted]);
  const tailored = useMemo(() => (result ? applyEdits(p.resume, chosen) : p.resume), [p.resume, result, chosen]);
  const name = result ? [result.company, result.title].filter(Boolean).join(" · ") : "";

  // Live score: only count surfaced keywords from edits the user actually accepted.
  const score = useMemo(() => {
    if (!result || !result.keywords.length) return 0;
    const surfaced = new Set(chosen.flatMap((e) => e.keywords.map((k) => k.toLowerCase())));
    const pts = result.keywords.reduce((a, k) => {
      if (k.status === "present") return a + 1;
      if (surfaced.has(k.name.toLowerCase())) return a + 1;
      return a + (k.status === "hidden" ? 0.5 : 0);
    }, 0);
    return Math.round((pts / result.keywords.length) * 100);
  }, [result, chosen]);

  function toggle(id: string) {
    setSaved(false);
    setAccepted((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  function save() {
    if (!result) return;
    const v: ResumeVersion = { id: String(Date.now()), name: name || "Tailored resume", text: tailored, jd, score, createdAt: Date.now() };
    const all = [v, ...versions].slice(0, 20);
    try {
      localStorage.setItem(STORE, JSON.stringify(all));
      setVersions(all);
      setSaved(true);
    } catch {
      p.onError("Couldn't save in this browser.");
    }
  }

  function remove(id: string) {
    const all = versions.filter((v) => v.id !== id);
    localStorage.setItem(STORE, JSON.stringify(all));
    setVersions(all);
  }

  const chip = { present: "✅", hidden: "🟡", missing: "❌" } as const;

  return (
    <section className="tailor">
      <div className="card">
        <div className="row between">
          <h2>Tailor to a job</h2>
          <button className="link" onClick={p.onBack}>← Back</button>
        </div>
        <p className="muted small">Paste the job description. You keep one master resume; I change only the lines that matter for this job, and never add skills you don&apos;t have.</p>
        <textarea rows={8} value={jd} maxLength={8000} onChange={(e) => setJd(e.target.value)} placeholder="Paste the full job description here..." />
        <div className="row">
          <button className="btn" disabled={p.busy || jd.trim().length < 80} onClick={match}>Match my resume</button>
        </div>

        {versions.length > 0 && (
          <div className="versions">
            <h3>My versions ({versions.length})</h3>
            {versions.map((v) => (
              <div key={v.id} className="version">
                <span><b>{v.name}</b> <span className="muted small">· {v.score}% match · {new Date(v.createdAt).toLocaleDateString()}</span></span>
                <span className="row" style={{ marginTop: 0 }}>
                  <button className="link" onClick={async () => { if (!(await printResume(v.name, v.text))) p.onError("Allow pop-ups to download."); }}>PDF</button>
                  <button className="link" onClick={() => p.onGrill(v.text, v.jd, v.name, [])}>Grill me</button>
                  <button className="link" onClick={() => remove(v.id)}>Delete</button>
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {result && (
        <div className="card">
          <div className="match">
            <div className="ring-score"><b>{score}%</b><span>match</span></div>
            <div>
              <h3>{name}</h3>
              <div className="muted small">Before: {result.scoreBefore}% → with your accepted edits: {score}%</div>
            </div>
          </div>

          <div className="chips">
            {result.keywords.map((k) => <span key={k.name} className={`chip ${k.status}`}>{chip[k.status]} {k.name}</span>)}
          </div>
          <p className="muted small">✅ on your resume · 🟡 you have it, but not in the JD&apos;s words · ❌ real gap</p>

          <h3>Suggested edits ({result.edits.length})</h3>
          {result.edits.length === 0 && <p className="muted">Your resume already reads well for this job. No edits needed.</p>}
          {result.edits.map((e) => (
            <label key={e.id} className={`edit ${e.stretch ? "stretch" : ""} ${accepted.has(e.id) ? "on" : ""}`}>
              <input type="checkbox" checked={accepted.has(e.id)} onChange={() => toggle(e.id)} />
              <div>
                <div className="before">{strip(e.original)}</div>
                <div className="after">{strip(e.rewritten)}</div>
                <div className="muted small">{e.why}{e.keywords.length ? ` · adds: ${e.keywords.join(", ")}` : ""}</div>
                {e.stretch && (
                  <div className="warn">⚠️ Stretch: your resume doesn&apos;t show <b>{e.unbacked.join(", ")}</b>. Keep it only if it&apos;s true. GrillMe will test you on it.</div>
                )}
              </div>
            </label>
          ))}

          {result.advice && <p className="advice">💡 {result.advice}</p>}

          <details className="preview-text">
            <summary>Preview tailored resume</summary>
            <pre>{tailored}</pre>
          </details>

          <div className="row">
            <button className="btn ghost" onClick={save} disabled={saved}>{saved ? "Saved ✓" : "Save version"}</button>
            <button className="btn ghost" onClick={async () => { if (!(await printResume(name, tailored))) p.onError("Allow pop-ups to download."); }}>Download PDF</button>
            <button className="btn" disabled={p.busy} onClick={() => p.onGrill(tailored, jd, result.title, chosen.map((e) => strip(e.rewritten)))}>
              Now defend these lines →
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
