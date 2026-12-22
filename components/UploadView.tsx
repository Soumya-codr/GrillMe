"use client";

import { useRef, useState } from "react";

type Props = {
  resume: string;
  onResume: (t: string) => void;
  role: string;
  roles: string[];
  onRole: (r: string) => void;
  onPdf: (f: File) => void;
  onSample: () => void;
  onGrill: () => void;
  onTailor: () => void;
  wantTailor: boolean;
  busy: boolean;
  ocrUsed?: boolean;
  githubUrl: string;
  onGithubUrl: (u: string) => void;
};

export function Steps({ at }: { at: 0 | 1 | 2 }) {
  const names = ["Resume", "Interview", "Verdict"];
  return (
    <div className="steps-bar">
      {names.map((n, i) => (
        <span key={n} className={i === at ? "on" : i < at ? "done" : ""}>
          <i>{i < at ? "✓" : i + 1}</i> {n}
        </span>
      ))}
    </div>
  );
}

export default function UploadView(p: Props) {
  const [drag, setDrag] = useState(false);
  const [typing, setTyping] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const ready = p.resume.trim().length >= 50;
  const showText = typing || !!p.resume;

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDrag(false);
    const f = e.dataTransfer.files?.[0];
    if (f && f.type === "application/pdf") p.onPdf(f);
  }

  return (
    <section className="upload">
      <Steps at={0} />
      <h1 className="display mid">Hand over the resume.</h1>
      <p className="lede small">
        {p.wantTailor
          ? "Then paste the job. I'll tailor it, and then grill you on exactly what changed."
          : "I'll read it like an interviewer and pick the lines they're going to poke at."}
      </p>

      <div className="desk">
        <div
          className={`paper ${drag ? "drag" : ""} ${showText ? "has" : ""}`}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={onDrop}
        >
          <input ref={fileRef} type="file" accept="application/pdf" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) p.onPdf(f); }} />
          {showText ? (
            <>
              <textarea
                className="paper-text"
                value={p.resume}
                maxLength={12000}
                autoFocus={typing && !p.resume}
                onChange={(e) => p.onResume(e.target.value)}
                placeholder="Paste your resume here..."
              />
              {p.ocrUsed && <div className="paper-warn">read from an image, so give it a quick look for typos ✎</div>}
              <div className="paper-foot">
                <span>{p.resume.trim().split(/\s+/).filter(Boolean).length} words</span>
                <button className="link" onClick={() => { p.onResume(""); setTyping(false); }}>clear</button>
              </div>
            </>
          ) : (
            <button className="paper-empty" onClick={() => fileRef.current?.click()}>
              <div className="ghost-lines" aria-hidden>
                <span style={{ width: "40%", margin: "0 auto 18px" }} />
                <span style={{ width: "92%" }} /><span style={{ width: "78%" }} /><span style={{ width: "85%" }} />
                <span style={{ width: "30%", marginTop: 16 }} /><span style={{ width: "88%" }} /><span style={{ width: "70%" }} />
              </div>
              <div className="paper-cta">
                <b>Drop your PDF here</b>
                <span>or click to choose a file</span>
              </div>
            </button>
          )}
        </div>

        <div className="side-notes">
          <button className="sticky" onClick={p.onSample}>
            No resume handy?
            <b>Use Aarav&apos;s →</b>
            <small>(he lied about Kubernetes)</small>
          </button>
          {!showText && (
            <button className="paste-link" onClick={() => setTyping(true)}>✍️ paste text instead</button>
          )}
          <p className="fine">Nothing is stored. Your resume only lives in this tab.</p>
        </div>
      </div>

      <div className="sentence">
        I&apos;m interviewing for
        <select value={p.role} onChange={(e) => p.onRole(e.target.value)} aria-label="Target role">
          {(p.roles.includes(p.role) ? p.roles : [p.role, ...p.roles]).map((r) => <option key={r}>{r}</option>)}
        </select>
      </div>

      <div className="gh-row">
        <span>🐙</span>
        <input
          value={p.githubUrl}
          onChange={(e) => p.onGithubUrl(e.target.value)}
          placeholder={/github\.com\/[A-Za-z0-9-]+/i.test(p.resume) ? "GitHub found in your resume ✓ (or paste a specific repo)" : "GitHub repo or profile (optional): I'll check your answers against your real code"}
          aria-label="GitHub link"
        />
      </div>

      <div className="cta-row center">
        {p.wantTailor ? (
          <>
            <button className="cta" disabled={p.busy || !ready} onClick={p.onTailor}>Next: paste the job →</button>
            <button className="cta-ghost" disabled={p.busy || !ready} onClick={p.onGrill}>skip, just grill me</button>
          </>
        ) : (
          <>
            <button className="cta" disabled={p.busy || !ready} onClick={p.onGrill}>Grill me →</button>
            <button className="cta-ghost" disabled={p.busy || !ready} onClick={p.onTailor}>🎯 tailor it to a job first</button>
          </>
        )}
      </div>
    </section>
  );
}
