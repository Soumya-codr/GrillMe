"use client";

import { useEffect, useState } from "react";

type Props = { onStart: () => void; onTailor: () => void };

// The interview every student has lived through, played back line by line.
const SCRIPT: { who: "them" | "you"; text: string }[] = [
  { who: "them", text: "I see you built scalable microservices on Kubernetes." },
  { who: "you", text: "Yes sir, with auto-scaling." },
  { who: "them", text: "Nice. What metric triggered the scaling?" },
  { who: "you", text: "Umm… Kubernetes does it automatically?" },
  { who: "them", text: "Okay. And why microservices for a canteen app?" },
  { who: "you", text: "…" },
];

export default function Landing({ onStart, onTailor }: Props) {
  const [shown, setShown] = useState(0);

  useEffect(() => {
    if (shown >= SCRIPT.length + 1) return;
    const t = setTimeout(() => setShown((s) => s + 1), shown === 0 ? 900 : 1300);
    return () => clearTimeout(t);
  }, [shown]);

  const stamped = shown > SCRIPT.length;

  return (
    <div className="land">
      <section className="land-hero">
        <div className="land-copy">
          <p className="kicker">for everyone who wrote &ldquo;proficient in Kubernetes&rdquo; after one YouTube video</p>
          <h1 className="display">
            Your resume says <em>expert.</em>
            <br />
            The second follow-up
            <br />
            says <span className="scribble">otherwise.</span>
          </h1>
          <p className="lede">
            Every AI tool makes your resume look better. <b>GrillMe checks if it&apos;s true.</b> A voice
            interviewer reads your resume and keeps asking &ldquo;why?&rdquo; until it finds the lines you can&apos;t defend. Before the real interviewer does.
          </p>
          <div className="cta-row">
            <button className="cta" onClick={onStart}>Grill my resume →</button>
            <button className="cta-ghost" onClick={onTailor}>I&apos;m applying to a specific job</button>
          </div>
          <p className="fine">Free · no signup · nothing stored · works best in Chrome</p>
        </div>

        <div className="sheet-wrap" aria-hidden>
          <div className="sheet">
            <div className="sheet-name">AARAV MEHTA</div>
            <div className="sheet-contact">aarav@college.edu · github.com/aarav</div>
            <div className="sheet-h">PROJECTS</div>
            <div className="sheet-line">CampusEats: food ordering app in React + Node, 300+ students used it.</div>
            <div className="sheet-line hl">Built a scalable microservices architecture on Kubernetes with auto-scaling.
              <span className="note n1">says who?</span>
            </div>
            <div className="sheet-line">Implemented JWT auth with role-based access.</div>
            <div className="sheet-line hl2">Trained an ML model with 92% accuracy.
              <span className="note n2">on what data??</span>
            </div>
            <div className="sheet-h">SKILLS</div>
            <div className="sheet-line">React, Node, MongoDB, Docker, <span className="circle">Kubernetes</span>, TensorFlow, AWS</div>
            <div className={`stamp ${stamped ? "on" : ""}`}>🧢 CAP</div>
          </div>

          <div className="call">
            <div className="call-top"><span className="rec">● REC</span> Technical round · 00:04:12</div>
            {SCRIPT.slice(0, shown).map((l, i) => (
              <div key={i} className={`bubble ${l.who}`}>{l.text}</div>
            ))}
          </div>
        </div>
      </section>

      <section className="land-truth">
        <p className="big-quote">
          &ldquo;Walk me through it&rdquo; is easy.<br />
          <span>&ldquo;Why not the other way?&rdquo;</span> is where interviews are lost.
        </p>
      </section>

      <section className="land-how">
        <ol className="how">
          <li>
            <span className="how-n">01</span>
            <div><h3>Drop your resume</h3><p>Or paste a job description, and we&apos;ll tailor only the lines that matter. No fake skills added. Ever.</p></div>
          </li>
          <li>
            <span className="how-n">02</span>
            <div><h3>Get on the call</h3><p>Camera, mic, an interviewer who listens and digs. Every claim gets up to three follow-ups. Add a live coding round if you want.</p></div>
          </li>
          <li>
            <span className="how-n">03</span>
            <div><h3>See what you can defend</h3><p>Every line marked <b className="ok">defended</b> or <b className="cap">🧢 cap</b>, with your own words as proof, what to study, and an honest rewrite.</p></div>
          </li>
          <li>
            <span className="how-n">04</span>
            <div><h3>Fix it. Retry it.</h3><p>Go back at the lines you lost on until they hold up. Then walk into the real one.</p></div>
          </li>
        </ol>
      </section>

      <section className="land-end">
        <h2 className="display small">The more you LARP here,<br /><em>the less you LARP there.</em></h2>
        <button className="cta" onClick={onStart}>Start the interview →</button>
      </section>
    </div>
  );
}
