"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import type { Problem } from "@/lib/types";
import type { RunResult } from "@/lib/runner";

const Editor = dynamic(() => import("@monaco-editor/react"), {
  ssr: false,
  loading: () => <div className="editor-loading">Loading editor...</div>,
});

type Props = {
  problem: Problem;
  code: string;
  onCode: (c: string) => void;
  run: RunResult | null;
  running: boolean;
  onRun: () => void;
  onSubmit: () => void;
  onHint: () => void;
  onSkip: () => void;
  language: "javascript" | "python";
  onLanguage: (l: "javascript" | "python") => void;
  submitted: boolean;
  busy: boolean;
};

const VISIBLE = 2; // first tests are the examples; the rest stay hidden

export default function CodePanel(p: Props) {
  const [tab, setTab] = useState<"problem" | "results">("problem");
  const pr = p.problem;

  return (
    <div className="code-panel">
      <div className="tabs">
        <button className={tab === "problem" ? "on" : ""} onClick={() => setTab("problem")}>Problem</button>
        <button className={tab === "results" ? "on" : ""} onClick={() => setTab("results")}>
          Tests {p.run && `(${p.run.passed}/${p.run.total})`}
        </button>
      </div>

      {tab === "problem" ? (
        <div className="problem">
          <h3>{pr.title} <span className={`diff ${pr.difficulty}`}>{pr.difficulty}</span> <span className="muted small">{pr.topic}</span></h3>
          <p className="statement">{pr.statement}</p>
          {pr.examples.map((e, i) => (
            <div className="example" key={i}>
              <div><b>Input:</b> <code>{e.input}</code></div>
              <div><b>Output:</b> <code>{e.output}</code></div>
              {e.explanation && <div className="muted small">{e.explanation}</div>}
            </div>
          ))}
          {pr.constraints.length > 0 && (
            <ul className="constraints">{pr.constraints.map((c, i) => <li key={i}>{c}</li>)}</ul>
          )}
        </div>
      ) : (
        <div className="results">
          {!p.run && <p className="muted">Run your code to see test results.</p>}
          {p.run?.compileError && <pre className="err">{p.run.compileError}</pre>}
          {p.run?.results.map((r, i) => (
            <div key={i} className={`test ${r.ok ? "pass" : "fail"}`}>
              <b>{r.ok ? "✓" : "✗"} Test {i + 1}{i >= VISIBLE && " (hidden)"}</b>
              {i < VISIBLE || !r.ok ? (
                <>
                  {i < VISIBLE && <div className="small">Input: <code>{r.args}</code></div>}
                  {i < VISIBLE && <div className="small">Expected: <code>{r.expected}</code></div>}
                  <div className="small">{r.error ? <>Error: <code>{r.error}</code></> : <>Got: <code>{i < VISIBLE ? r.got : "wrong answer"}</code></>}</div>
                </>
              ) : r.ms !== undefined && <span className="muted small"> {r.ms} ms</span>}
            </div>
          ))}
          {p.run && p.run.logs.length > 0 && <pre className="logs">{p.run.logs.join("\n")}</pre>}
        </div>
      )}

      <div className="editor">
        <div className="editor-bar">
          <select className="lang-select" value={p.language} disabled={p.submitted} onChange={(e) => p.onLanguage(e.target.value as "javascript" | "python")} aria-label="Language">
            <option value="javascript">JavaScript</option>
            <option value="python">Python 3</option>
          </select>
        </div>
        <Editor
          height="100%"
          language={p.language}
          theme="vs-dark"
          value={p.code}
          onChange={(v) => p.onCode(v ?? "")}
          options={{ minimap: { enabled: false }, fontSize: 14, scrollBeyondLastLine: false, tabSize: 2, automaticLayout: true, readOnly: p.submitted }}
        />
      </div>

      <div className="row">
        <button className="btn ghost" disabled={p.running || p.submitted} onClick={() => { setTab("results"); p.onRun(); }}>
          {p.running ? "Running..." : "▶ Run tests"}
        </button>
        <button className="btn ghost" disabled={p.busy || p.submitted} onClick={p.onHint}>💡 Hint</button>
        <button className="btn ghost" disabled={p.busy} onClick={p.onSkip}>⏭ Different problem</button>
        <button className="btn" disabled={p.busy || p.running || p.submitted} onClick={p.onSubmit}>
          {p.submitted ? "Submitted" : "Submit code"}
        </button>
      </div>
    </div>
  );
}
