"use client";

import { useRef, useState } from "react";
import { Steps } from "./UploadView";
import { pastStatuses, type SessionRecord } from "@/lib/history";
import { toPng } from "html-to-image";
import type { Claim, CodeReview, Line, Problem, Report, Verdict } from "@/lib/types";
import type { RunResult } from "@/lib/runner";

export const ICON: Record<Verdict["status"], string> = { legit: "✅", larp: "🧢", unclear: "🤷" };
export const LABEL: Record<Verdict["status"], string> = { legit: "Legit", larp: "LARP detected", unclear: "Unclear" };

type Props = {
  role: string;
  claims: Claim[];
  verdicts: Verdict[];
  report: Report | null;
  review: CodeReview | null;
  problem: Problem | null;
  code: string;
  run: RunResult | null;
  lines: Line[];
  onRetryClaim: (c: Claim) => void;
  onRetryWeak: () => void;
  onAppeal: (claimId: string, argument: string) => Promise<string | undefined>;
  history: SessionRecord[];
  onNew: () => void;
  onError: (m: string) => void;
};

function rank(score: number) {
  if (score >= 85) return "Built Different";
  if (score >= 65) return "Actually Cooked";
  if (score >= 40) return "Mid-LARPer";
  return "Certified LARPer";
}

export default function ReportView(p: Props) {
  const cardRef = useRef<HTMLDivElement>(null);
  const scores = [p.report?.score, p.review?.score].filter((s): s is number => typeof s === "number");
  const overall = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0;
  const title = p.report && !p.review ? p.report.title : rank(overall);
  const judged = p.claims.filter((c) => p.verdicts.some((v) => v.claimId === c.id));
  const defended = p.verdicts.filter((v) => v.status === "legit").length;
  const weak = p.claims.length - defended;
  const shaky = p.verdicts.filter((v) => v.status !== "legit").length;
  const untested = p.claims.length - judged.length;
  const retryLabel = [shaky ? `Fix ${shaky} weak line${shaky > 1 ? "s" : ""}` : "", untested ? `${shaky ? "finish" : "Finish"} ${untested} untested` : ""].filter(Boolean).join(" + ");

  // Export the share card at social sizes. The card is re-laid out at a fixed CSS size,
  // then rendered at 2x: Instagram portrait 1080x1350, LinkedIn 1200x627.
  async function download(format: "instagram" | "linkedin") {
    if (!cardRef.current) return;
    const [w, hgt] = format === "instagram" ? [540, 675] : [600, 313.5];
    try {
      const url = await toPng(cardRef.current, {
        pixelRatio: 2,
        width: w,
        height: hgt,
        backgroundColor: "#111",
        style: { width: `${w}px`, height: `${hgt}px`, margin: "0", borderRadius: "0", boxSizing: "border-box" },
      });
      const a = document.createElement("a");
      a.href = url;
      a.download = `grillme-${format}.png`;
      a.click();
    } catch {
      p.onError("Couldn't create the image.");
    }
  }

  async function exportAs(format: "instagram" | "linkedin") {
    const el = cardRef.current;
    if (!el) return;
    el.classList.add(`export-${format}`);
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    await download(format);
    el.classList.remove(`export-${format}`);
  }

  const statusLabel = (st: string) => (st === "legit" ? "DEFENDED" : st === "larp" ? "CAP" : st === "unclear" ? "SHAKY" : "UNTESTED");
  const firstReport = p.history.length <= 1;

  return (
    <section className="report v2">
      <Steps at={2} />

      {/* ---- the share card: dark, bold, made for a screenshot ---- */}
      <div className="share" ref={cardRef}>
        <div className="share-top">🔥 GrillMe <span>· {p.role}</span></div>
        <div className="share-main">
          {p.report ? (
            <div className="share-big">{defended}<i>/{p.claims.length}</i></div>
          ) : (
            <div className="share-big">{overall}<i>/100</i></div>
          )}
          <div>
            <div className="share-label">{p.report ? "resume lines I can actually defend" : "coding round score"}</div>
            <div className="share-rank">{title}</div>
          </div>
        </div>
        {p.report && (
          <div className="share-lines">
            {p.claims.map((c) => {
              const st = p.verdicts.find((x) => x.claimId === c.id)?.status ?? "untested";
              return <div key={c.id} className={st}><b>{statusLabel(st)}</b> {c.text}</div>;
            })}
          </div>
        )}
        {p.review && p.problem && <div className="share-code">💻 {p.problem.title} · {p.run ? `${p.run.passed}/${p.run.total} tests` : "not run"} · {p.review.score}/100</div>}
        <div className="share-foot">the more you LARP here, the less you LARP there</div>
      </div>

      <div className="cta-row center">
        {p.report && weak > 0 ? (
          <button className="cta" onClick={p.onRetryWeak}>{retryLabel} →</button>
        ) : p.report ? (
          <span className="all-good">Every line held up. Go apply. 🎯</span>
        ) : null}
        <button className="cta-ghost" onClick={() => exportAs("instagram")}>share for Instagram</button>
        <button className="cta-ghost" onClick={() => exportAs("linkedin")}>share for LinkedIn</button>
        <button className="cta-ghost" onClick={p.onNew}>new interview</button>
      </div>

      {p.report?.summary && <p className="verdict-summary">&ldquo;{p.report.summary}&rdquo;</p>}

      {/* ---- the graded resume ---- */}
      {p.report && (
        <div className="graded">
          <div className="graded-h">
            <span>Your resume, graded</span>
            {!firstReport && <span className="graded-sub">with your history from {p.history.length - 1} earlier session{p.history.length > 2 ? "s" : ""}</span>}
          </div>
          {p.claims.map((c) => {
            const v = p.verdicts.find((x) => x.claimId === c.id);
            const st = v?.status ?? "untested";
            const item = p.report!.items.find((x) => x.claimId === c.id);
            const past = pastStatuses(c.text, p.history);
            return (
              <div key={c.id} className={`gline ${st}`}>
                <div className="gline-top">
                  <span className="gtext">{c.text}</span>
                  <span className={`gstamp ${st}`}>{statusLabel(st)}</span>
                </div>

                {past.length > 0 && (
                  <div className="gpath">
                    {[...past, st].map((s2, i) => (
                      <span key={i} className={s2}>{statusLabel(s2)}{i < past.length ? " →" : ""}</span>
                    ))}
                  </div>
                )}

                {v && (
                  <div className="gnote">
                    {v.reason}
                    {v.confidence === "low" && st !== "legit" && <span className="lowconf"> (not 100% sure)</span>}
                    {v.appealed && <span className="lowconf"> · re-reviewed</span>}
                  </div>
                )}
                {v?.evidence && <div className="gquote">you said: &ldquo;{v.evidence}&rdquo;</div>}
                {v?.repoFacts?.length ? (
                  <div className="gfacts">🔎 checked in your code: {v.repoFacts.map((f) => (
                    <span key={f.tech} className={f.found ? "yes" : "no"}>{f.found ? "✓" : "✗"} {f.tech}{f.found ? ` (${f.where})` : " not found"}</span>
                  ))}</div>
                ) : null}
                {item?.studyTopics.length ? <div className="gstudy"><b>to study:</b> {item.studyTopics.join(" · ")}</div> : null}
                {item?.honestRewrite && st !== "legit" && (
                  <div className="grewrite"><b>write it like this instead:</b> {item.honestRewrite}</div>
                )}
                {item?.honestRewrite && st === "legit" && (
                  <div className="grewrite ok"><b>even sharper:</b> {item.honestRewrite}</div>
                )}

                <div className="gactions">
                  {st !== "legit" && <button className="link" onClick={() => p.onRetryClaim(c)}>{v ? "retry this line" : "answer this line"}</button>}
                  {v && st !== "legit" && !v.appealed && <Appeal onSubmit={(arg) => p.onAppeal(c.id, arg)} />}
                </div>
                {v?.appealNote && <div className="appeal-result">{v.appealNote}</div>}
              </div>
            );
          })}
        </div>
      )}

      {p.review && p.problem && (
        <>
          <h2>Coding round: {p.problem.title}</h2>
          <div className="item">
            {p.review.areas.map((a) => (
              <div key={a.name} className="area">
                <div className="row between"><span>{a.name}</span><b>{a.rating}/5</b></div>
                <div className="bar"><div style={{ width: `${a.rating * 20}%` }} /></div>
                {a.note && <div className="muted small">{a.note}</div>}
              </div>
            ))}
          </div>
          <div className="item">
            <h3>Code review</h3>
            <p><b>Correctness:</b> {p.review.code.correctness}</p>
            <p><b>Edge cases:</b> {p.review.code.edgeCases}</p>
            <p><b>Efficiency:</b> {p.review.code.efficiency}</p>
            <p><b>Readability:</b> {p.review.code.readability}</p>
          </div>
          <div className="item two">
            <div><h3>Strengths</h3><ul>{p.review.strengths.map((s, i) => <li key={i}>{s}</li>)}</ul></div>
            <div><h3>Improve</h3><ul>{p.review.improvements.map((s, i) => <li key={i}>{s}</li>)}</ul></div>
          </div>
          <details className="item">
            <summary>Your final code</summary>
            <pre className="codeblock">{p.code}</pre>
          </details>
          {p.problem.referenceSolution && (
            <details className="item">
              <summary>Reference solution</summary>
              <pre className="codeblock">{p.problem.referenceSolution}</pre>
            </details>
          )}
        </>
      )}

      {p.lines.length > 0 && (
        <details className="item">
          <summary>Full transcript ({p.lines.length} messages)</summary>
          <div className="transcript">
            {p.lines.map((l, i) => (
              <div key={i} className={`tl ${l.who}`}><b>{l.who === "ai" ? "Grill" : "You"}</b> <span className="muted small">[{l.round}]</span> {l.text}</div>
            ))}
          </div>
        </details>
      )}
    </section>
  );
}

/** "I disagree" box: the student explains, the AI re-reviews (it can only upgrade). */
function Appeal({ onSubmit }: { onSubmit: (argument: string) => Promise<string | undefined> }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  if (result) return <div className="appeal-result">{result}</div>;
  if (!open) return <button className="link" onClick={() => setOpen(true)}>I disagree</button>;
  return (
    <div className="appeal">
      <textarea rows={3} value={text} maxLength={1500} onChange={(e) => setText(e.target.value)}
        placeholder="Tell me what I missed. Be specific: how it worked, a number, a trade-off, what broke." />
      <div className="row">
        <button className="btn" disabled={busy || text.trim().length < 15} onClick={async () => {
          setBusy(true);
          const r = await onSubmit(text);
          setBusy(false);
          if (r) setResult(r);
        }}>{busy ? "Re-reviewing…" : "Re-review my answer"}</button>
        <button className="link" onClick={() => setOpen(false)}>cancel</button>
      </div>
    </div>
  );
}
