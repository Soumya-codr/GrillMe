"use client";

import { useEffect, useRef, useState } from "react";
import Room from "@/components/Room";
import { api, apiStream } from "@/lib/client";
import CodePanel from "@/components/CodePanel";
import ReportView, { ICON, LABEL } from "@/components/ReportView";
import TailorView from "@/components/TailorView";
import Landing from "@/components/Landing";
import UploadView, { Steps } from "@/components/UploadView";
import { CamIcon, CamOffIcon, MicIcon, MicOffIcon } from "@/components/Icons";
import { looksLikeEcho, novelWords, useListener, useSpeaker, useVoiceActivity } from "@/lib/voice";
import { audioCtx, duck, loadTTS, playAck, prepareAcks } from "@/lib/liveVoice";
import { loadHistory, saveSession, type SessionRecord } from "@/lib/history";
import type { Lang } from "@/lib/lang";
import type { RepoContext } from "@/lib/repo";
import { preloadPython, runPython, runTests, starterFor, verifiedTests, type RunResult } from "@/lib/runner";
import { SAMPLE_RESUME } from "@/lib/sample";
import {
  DIFFICULTIES, ROUND_MINUTES, TOPICS,
  type Claim, type CodePhase, type CodeReview, type Difficulty, type Line, type Mode,
  type Problem, type Report, type Tailoring, type Turn, type Verdict,
} from "@/lib/types";

type Stage = "landing" | "upload" | "tailor" | "setup" | "room" | "wrapping" | "report";

const ROLES = ["Software Engineer Intern", "Frontend Developer", "Backend Developer", "ML/AI Intern", "Data Analyst", "Product Manager Intern"];
const MODE_INFO: Record<Mode, { name: string; desc: string }> = {
  viva: { name: "Defend my resume", desc: "Every claim, up to 3 follow-ups each. About 10 minutes." },
  full: { name: "Resume + live coding", desc: "The resume grilling, then one DSA problem in a live editor." },
  coding: { name: "Only coding", desc: "Skip the resume. One problem, real tests, explain as you go." },
};

function RepoFacts({ facts }: { facts: NonNullable<Verdict["repoFacts"]> }) {
  return (
    <div className="repo-facts">
      <span>checked in your code:</span>
      {facts.map((f) => (
        <b key={f.tech} className={f.found ? "yes" : "no"} title={f.where}>{f.found ? "✓" : "✗"} {f.tech}{f.found ? "" : " not found"}</b>
      ))}
    </div>
  );
}

export default function Home() {
  // ---------- setup ----------
  const [stage, setStage] = useState<Stage>("landing");
  const [resume, setResume] = useState("");
  const [role, setRole] = useState(ROLES[0]);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [mode, setMode] = useState<Mode>("viva");
  const [difficulty, setDifficulty] = useState<Difficulty>("medium");
  const [topic, setTopic] = useState<string>("Random");
  const [lang, setLang] = useState<Lang>("english");
  const [jd, setJd] = useState("");
  const [githubUrl, setGithubUrl] = useState("");
  const [repo, setRepo] = useState<RepoContext | null>(null);
  const [repoNote, setRepoNote] = useState("");
  const [wantTailor, setWantTailor] = useState(false);
  const [ocrUsed, setOcrUsed] = useState(false);
  const repoRef = useRef<RepoContext | null>(null);
  const [focus, setFocus] = useState<string[]>([]);

  // ---------- room / devices ----------
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [camOn, setCamOn] = useState(true);
  const [micOn, setMicOn] = useState(true);
  const [handsFree, setHandsFree] = useState(true);
  const [round, setRound] = useState<"viva" | "coding">("viva");
  const [aiCaption, setAiCaption] = useState("");
  const [lines, setLines] = useState<Line[]>([]);

  // ---------- viva ----------
  const [idx, setIdx] = useState(0);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState("");
  const [verdicts, setVerdicts] = useState<Verdict[]>([]);
  const [lastVerdict, setLastVerdict] = useState<Verdict | null>(null);

  // ---------- coding ----------
  const [problem, setProblem] = useState<Problem | null>(null);
  const [code, setCode] = useState("");
  const [codeLang, setCodeLang] = useState<"javascript" | "python">("javascript");
  const codeLangRef = useRef<"javascript" | "python">("javascript");
  const [run, setRun] = useState<RunResult | null>(null);
  const [running, setRunning] = useState(false);
  const [phase, setPhase] = useState<CodePhase>("understand");
  const [submitted, setSubmitted] = useState(false);
  const [deadline, setDeadline] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // ---------- results ----------
  const [report, setReport] = useState<Report | null>(null);
  const [review, setReview] = useState<CodeReview | null>(null);
  const [busy, setBusy] = useState("");
  const [history, setHistory] = useState<SessionRecord[]>([]);
  useEffect(() => { repoRef.current = repo; }, [repo]);
  useEffect(() => setHistory(loadHistory()), []);
  const [error, setError] = useState("");

  // Async flows (speech callbacks, timers) must read the latest values, not stale closures.
  const problemJob = useRef<Promise<Problem> | null>(null);
  const seenProblems = useRef<string[]>([]);
  const problemStartLine = useRef(0); // transcript index where the current problem began
  const S = useRef({ micOn, handsFree, stage, round, claims, verdicts, turns, idx, problem, code, run, phase, mode, submitted, lines, question, ending: false });
  S.current = { ...S.current, micOn, handsFree, stage, round, claims, verdicts, turns, idx, problem, code, run, phase, mode, submitted, lines, question };

  const speaker = useSpeaker(true);
  // ----- live turn-taking: the candidate can cut in while the interviewer is talking -----
  const voiceRef = useRef({
    speaking: false, interruptible: false, barged: false, aiText: "", echoUntil: 0,
    duckTimer: 0 as ReturnType<typeof setTimeout> | 0,
    falseBarges: 0, // times she stopped but no real answer followed (= speaker echo)
    echoProne: false, // after repeated false stops, only interrupt on clear words
    voiceOn: false, // VAD currently hears a person
    lastVoiceAt: 0,
    holdTimer: 0 as ReturnType<typeof setTimeout> | 0,
  });
  const [interrupted, setInterrupted] = useState(false);
  const answerRef = useRef("");
  const typedRef = useRef(false);
  const sendingRef = useRef(false); // answer box was typed in (don't wipe it as "echo")

  const listener = useListener({
    // Drop phrases that are just the interviewer's voice coming back through the speakers.
    isEcho: (phrase) => {
      const v = voiceRef.current;
      return (v.speaking || Date.now() < v.echoUntil) && looksLikeEcho(phrase, v.aiText);
    },
    // Real speech while she's talking = barge-in: stop her and let the candidate speak.
    // She only stops when we hear NEW words she didn't say herself (her own voice
    // coming back through the speakers can't pass this check).
    onSpeech: (t) => {
      const v = voiceRef.current;
      if (!v.speaking || !v.interruptible || v.barged) return;
      if (novelWords(t, v.aiText).length < (v.echoProne ? 3 : 2)) return;
      bargeIn();
    },
    onSilence: (t) => {
      const v = voiceRef.current;
      if (v.speaking && !v.barged) return; // she's still talking; wait for the candidate
      // Never send her own words back to the AI as if the candidate said them.
      if (novelWords(t, v.aiText).length < 2) { listener.reset(); return; }
      if (S.current.handsFree) send(t);
    },
    onError: (m) => { setError(m); setMicOn(false); },
  });

  /** Stop the interviewer because the candidate clearly started talking. */
  function bargeIn() {
    const v = voiceRef.current;
    if (!v.speaking || !v.interruptible || v.barged) return;
    v.barged = true;
    if (v.duckTimer) clearTimeout(v.duckTimer);
    setInterrupted(true);
    speaker.stop();
    duck(1);
    // If no real answer follows, this was echo, not the candidate.
    const sentBefore = S.current.lines.length;
    setTimeout(() => {
      if (S.current.lines.length > sentBefore || S.current.stage !== "room") return;
      if (v.voiceOn || Date.now() - v.lastVoiceAt < 3000) return; // they're still talking
      if (novelWords(answerRef.current, v.aiText).length >= 3) return; // they're still answering
      v.falseBarges++;
      if (v.falseBarges >= 2 && !v.echoProne) {
        v.echoProne = true;
        setError("Your speakers are feeding her voice into the mic. Use headphones to interrupt smoothly; for now she'll only stop when you clearly talk.");
      }
      // Resume the question she was cut off on.
      if (!v.speaking && S.current.lines.at(-1)?.who === "ai") speakLive(v.aiText);
    }, 4500);
  }

  /**
   * Voice detected on the echo-cancelled mic. Lower her right away; if the voice keeps
   * going for ~0.7s (her own echo fades once she's quieter, a person doesn't), stop her.
   */
  function maybeInterrupt() {
    const v = voiceRef.current;
    if (endTurnTimer.current) clearTimeout(endTurnTimer.current);
    v.voiceOn = true;
    v.lastVoiceAt = Date.now();
    if (!v.speaking || !v.interruptible || v.barged) return;
    duck(0.15);
    if (v.holdTimer) clearTimeout(v.holdTimer);
    v.holdTimer = setTimeout(() => {
      if (v.voiceOn && v.speaking && !v.barged) bargeIn();
    }, v.echoProne ? 1400 : 700);
    if (v.duckTimer) clearTimeout(v.duckTimer);
    v.duckTimer = setTimeout(() => { if (!v.barged && !v.voiceOn) duck(1); }, 1600);
  }

  const endTurnTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  function voiceEnded() {
    const v = voiceRef.current;
    v.voiceOn = false;
    v.lastVoiceAt = Date.now();
    // Fast end-of-turn: the person stopped talking; send ~0.7s later unless they resume.
    if (endTurnTimer.current) clearTimeout(endTurnTimer.current);
    endTurnTimer.current = setTimeout(() => {
      if (v.voiceOn || !S.current.handsFree) return;
      if (v.speaking && !v.barged) return;
      const t = answerRef.current.trim();
      if (t && !typedRef.current && novelWords(t, v.aiText).length >= 2) send(t);
    }, 700);
    if (v.holdTimer) clearTimeout(v.holdTimer);
    if (!v.barged) setTimeout(() => { if (!v.voiceOn && !v.barged) duck(1); }, 400);
  }

  // Start downloading the interviewer voice as soon as the site opens (when the browser is idle),
  // so it's usually ready by the time they reach the join screen.
  useEffect(() => {
    const start = () => loadTTS().then(() => { setVoiceReady(true); prepareAcks().catch(() => {}); }).catch(() => setVoicePct(-1));
    const w = window as unknown as { requestIdleCallback?: (cb: () => void) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(start);
    else setTimeout(start, 1500);
  }, []);

  // Show voice download progress on the join screen.
  const [voicePct, setVoicePct] = useState<number | null>(null);
  const [voiceReady, setVoiceReady] = useState(false);
  useEffect(() => {
    if (stage !== "setup" || voiceReady) return;
    setVoicePct(0);
    loadTTS((pct) => setVoicePct(pct)).then(() => { setVoiceReady(true); prepareAcks().catch(() => {}); }).catch(() => setVoicePct(-1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);

  // Gemini-style barge-in: voice activity on the echo-cancelled mic stops her within ~200ms.
  const vad = useVoiceActivity(stage === "room" && micOn, () => maybeInterrupt(), () => voiceEnded());

  // ---------- helpers ----------
  async function guard<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
    setError("");
    setBusy(label);
    try {
      return await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy("");
    }
  }

  function addLine(l: Line) {
    S.current.lines = [...S.current.lines, l];
    setLines(S.current.lines);
  }

  /** Interviewer speaks; when done, the mic opens again (turn-taking like a real call). */
  /**
   * Interviewer speaks. Questions are interruptible: the mic stays open, and if the
   * candidate starts talking she stops mid-sentence. Transitions (verdicts, "let's
   * switch to coding") play through, then `after` runs.
   */
  function aiSay(text: string, r: "viva" | "coding", after?: () => void) {
    addLine({ who: "ai", text, round: r });
    setAiCaption(text);
    speakLive(text, after);
  }

  /** Put the call in "she's talking" mode (mic stays open for interruptions on questions). */
  function prepSpeech(text: string, after?: () => void) {
    const v = voiceRef.current;
    v.speaking = true;
    v.interruptible = !after;
    v.barged = false;
    v.aiText = text;
    duck(1);
    setInterrupted(false);
    if (!typedRef.current) listener.reset();
    if (S.current.micOn && !after) listener.start();
    else listener.stop();
  }

  function speechEnded(after?: () => void) {
    const v = voiceRef.current;
    v.speaking = false;
    v.echoUntil = Date.now() + 1200; // tail of her voice can still reach the mic
    if (!v.barged && !typedRef.current) listener.reset(); // anything heard while she talked was echo
    if (S.current.ending || S.current.stage !== "room") return;
    if (after) return after();
    if (S.current.micOn) listener.start();
  }

  function speakLive(text: string, after?: () => void) {
    prepSpeech(text, after);
    speaker.speak(text, () => speechEnded(after));
  }

  /**
   * Start speaking a reply while it's still streaming from the AI. Returns delta/final
   * handlers. If the final text differs from what streamed, it restarts with the final text.
   */
  function streamedSpeech(intro: string, round: "viva" | "coding") {
    let h: ReturnType<typeof speaker.live> | null = null;
    let streamed = "";
    return {
      delta(t: string) {
        if (S.current.ending) return;
        const full = intro + t;
        if (!h) {
          prepSpeech(full);
          h = speaker.live(() => speechEnded());
        }
        streamed = full;
        voiceRef.current.aiText = full;
        setAiCaption(full);
        h.feed(full);
      },
      /** Returns true if it handled the speech; false = caller should aiSay() normally. */
      final(text: string, after?: () => void): boolean {
        const full = intro + text;
        if (!h) return false;
        if (after || !full.startsWith(streamed.trimEnd().slice(0, Math.max(0, streamed.trimEnd().length - 2)))) {
          h.cancel();
          return false;
        }
        addLine({ who: "ai", text: full, round });
        setAiCaption(full);
        voiceRef.current.aiText = full;
        h.finish(full);
        return true;
      },
    };
  }

  // ---------- stage: upload -> setup ----------
  async function onPdf(file: File) {
    await guard("Reading PDF...", async () => {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/pdf", { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (data.code === "no_text") {
        // Image-only PDF: read it in the browser instead of giving up.
        setBusy("Your PDF is an image. Reading it… 0%");
        const { ocrPdf } = await import("@/lib/ocr");
        const text = await ocrPdf(file, (pct) => setBusy(`Your PDF is an image. Reading it… ${pct}%`));
        if (text.length < 50) throw new Error("Couldn't read text from this PDF. Paste the text instead.");
        setResume(text);
        setOcrUsed(true);
        return;
      }
      if (!res.ok) throw new Error(data.error || "Couldn't read PDF.");
      setResume(data.text);
      setOcrUsed(false);
    });
  }

  async function analyze(opts?: { text: string; jd: string; role: string; focus: string[] }) {
    const text = opts?.text ?? resume;
    const body = opts ? { resume: opts.text, role: opts.role, jd: opts.jd, focus: opts.focus } : { resume, role, jd, focus };
    // Read their GitHub repo in parallel (never blocks the interview if it fails).
    const hasLink = /github\.com\/[A-Za-z0-9-]+/i.test(githubUrl || text);
    setRepo(null);
    setRepoNote(hasLink ? "Reading your GitHub code…" : "");
    const repoJob = hasLink
      ? api<RepoContext>("/api/repo", { url: githubUrl, resume: text }).then(
          (r) => { setRepo(r); setRepoNote(""); return r; },
          (e) => { setRepoNote(e instanceof Error ? e.message : "Couldn't read the repo."); return null; }
        )
      : Promise.resolve(null);
    // Give the repo a moment so claims can be picked with it in mind, but don't wait long.
    const early = await Promise.race([repoJob, new Promise<null>((r) => setTimeout(() => r(null), 3500))]);
    const out = await guard("Analyzing your resume...", () =>
      api<{ claims: Claim[] }>("/api/claims", { ...body, repoSummary: early ? `${early.repo}: ${early.description}. Uses ${early.deps.slice(0, 25).join(", ")}` : "" })
    );
    if (!out) return;
    setClaims(out.claims);
    setStage("setup");
  }

  async function tailor(jdText: string) {
    return guard("Matching your resume to the job...", () => api<Tailoring>("/api/tailor", { resume, jd: jdText }));
  }

  /** From the tailor screen: interview on the tailored version, starting with the changed lines. */
  function grillVersion(text: string, jdText: string, title: string, focusLines: string[]) {
    const r = title || role;
    setResume(text);
    setJd(jdText);
    setFocus(focusLines);
    setRole(r);
    setMode("viva");
    analyze({ text, jd: jdText, role: r, focus: focusLines });
  }

  async function enableCamera() {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 360 }, audio: false });
      setStream(s);
      setCamOn(true);
    } catch {
      setCamOn(false);
      setError("Camera blocked or unavailable. You can still do the interview without it.");
    }
  }

  function stopCamera() {
    stream?.getTracks().forEach((t) => t.stop());
    setStream(null);
  }

  useEffect(() => {
    if (stage === "setup" && !stream) enableCamera();
    if (stage === "landing" || stage === "upload" || stage === "report") stopCamera();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);

  // ---------- start ----------
  async function joinRoom() {
    audioCtx(); // unlock audio playback inside the click
    S.current.ending = false;
    S.current.lines = [];
    setLines([]);
    setTurns([]);
    setVerdicts([]);
    setLastVerdict(null);
    setReport(null);
    setReview(null);
    setProblem(null);
    setRun(null);
    setSubmitted(false);
    setDeadline(null);
    setAiCaption("");
    setStage("room");
    S.current.stage = "room";
    // Full loop: prepare the coding problem in the background while the viva runs.
    problemJob.current = mode === "full" ? prepareProblem() : null;
    problemJob.current?.catch(() => { problemJob.current = null; });
    if (mode === "coding") {
      await startCoding(true);
    } else {
      setRound("viva");
      setIdx(0);
      await askNext(claims[0], [], true);
    }
  }

  // ---------- viva round ----------
  async function askNext(c: Claim, ct: Turn[], greet = false) {
    setQuestion("");
    setLastVerdict(null);
    const intro = greet ? "Hi, I'm Grill. I've gone through your resume, so let's get into it. " : "";
    const live = streamedSpeech(intro, "viva");
    const out = await guard("Thinking...", () =>
      apiStream<{ action: "question" | "verdict"; question?: string; verdict?: Verdict }>("/api/turn", { claim: c, role, turns: ct, lang, repo: repoRef.current },
        (d) => { if (d.question) live.delta(d.question); })
    );
    if (!out || S.current.ending) return;
    if (out.action === "verdict" && out.verdict) {
      const v = out.verdict;
      const all = [...S.current.verdicts.filter((x) => x.claimId !== c.id), v];
      S.current.verdicts = all;
      setVerdicts(all);
      setLastVerdict(v);
      aiSay(`${LABEL[v.status]}. ${v.roast}`, "viva", () => setTimeout(() => nextClaim(all), 600));
    } else if (out.question) {
      setQuestion(out.question);
      if (!live.final(out.question)) aiSay(intro + out.question, "viva");
    }
  }

  async function nextClaim(all: Verdict[]) {
    if (S.current.ending) return;
    const judged = new Set(all.map((v) => v.claimId));
    const cl = S.current.claims;
    const next = cl.findIndex((c) => !judged.has(c.id));
    if (next !== -1) {
      setIdx(next);
      return askNext(cl[next], []);
    }
    if (S.current.mode === "full") {
      aiSay("That's the resume part done. Let's switch to a coding problem.", "viva", () => startCoding(false));
    } else {
      finishAll();
    }
  }

  async function vivaAnswer(text: string) {
    const c = S.current.claims[S.current.idx];
    if (!c || !S.current.question) return;
    const all = [...S.current.turns, { claimId: c.id, question: S.current.question, answer: text }];
    S.current.turns = all;
    setTurns(all);
    await askNext(c, all.filter((t) => t.claimId === c.id));
  }

  // ---------- coding round ----------
  async function startCoding(greet: boolean) {
    setRound("coding");
    S.current.round = "coding";
    const p = await guard("Preparing your problem...", () => problemJob.current ?? prepareProblem());
    problemJob.current = null;
    if (!p || S.current.ending) return;
    seenProblems.current = [...seenProblems.current, p.title].slice(-5);
    problemStartLine.current = S.current.lines.length;
    setProblem(p);
    S.current.problem = p;
    const starter = starterFor(codeLangRef.current, p.functionName, p.params);
    setCode(starter);
    S.current.code = starter;
    setRun(null);
    setSubmitted(false);
    setPhase("understand");
    S.current.phase = "understand";
    setDeadline(Date.now() + ROUND_MINUTES[p.difficulty] * 60_000);
    await codeTurn("start", undefined, greet);
  }

  /**
   * Generate a problem and keep only the tests its own reference solution passes.
   * If too few tests survive (model made mistakes), try once more and keep the better one.
   */
  async function prepareProblem(): Promise<Problem> {
    const skills = S.current.claims.map((c) => c.text).join("; ");
    let best: Problem | null = null;
    let lastErr: unknown;
    const seen = (t: string) => seenProblems.current.some((x) => x.toLowerCase().slice(0, 12) === t.toLowerCase().slice(0, 12));
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        // On a skip with "Random", ask for a different topic too, so it isn't Two Sum again.
        const t = topic === "Random" && seenProblems.current.length ? TOPICS[1 + Math.floor(Math.random() * (TOPICS.length - 1))] : topic;
        const raw: Problem = await api<Problem>("/api/problem", { difficulty, topic: t, skills, avoid: [...seenProblems.current, ...(best ? [best.title] : [])].slice(-5) });
        if (seen(raw.title)) continue; // model repeated a problem we already did
        const good = await verifiedTests(raw.referenceSolution, raw.functionName, raw.tests);
        const p: Problem = { ...raw, tests: good.length >= 2 ? good : raw.tests };
        if (!best || good.length > best.tests.length) best = p;
        if (good.length >= 4) break;
      } catch (e) {
        lastErr = e;
      }
    }
    if (!best) throw lastErr instanceof Error ? lastErr : new Error("Couldn't prepare a problem.");
    return best;
  }

  /** Swap to a fresh problem (candidate asked to skip). Keeps the same call going. */
  async function nextProblem() {
    if (S.current.ending) return;
    const prev = S.current.problem;
    const prevCode = S.current.code;
    setProblem(null);
    S.current.problem = null;
    setRun(null);
    S.current.run = null;
    setSubmitted(false);
    await startCoding(false);
    // Couldn't get a new one (AI slow/down): put the old problem back instead of a blank panel.
    if (!S.current.problem && prev && !S.current.ending) {
      setProblem(prev);
      S.current.problem = prev;
      setCode(prevCode);
      S.current.code = prevCode;
      aiSay("Sorry, I couldn't load a new problem right now. Let's keep going with this one, or press Different problem again in a moment.", "coding");
    }
  }

  async function skipProblem() {
    addLine({ who: "you", text: "Can we try a different problem?", round: "coding" });
    await codeTurn("skip");
  }

  async function codeTurn(event: "start" | "answer" | "submitted" | "hint" | "timeup" | "skip", _text?: string, greet = false) {
    const st = S.current;
    if (!st.problem) return;
    const intro = greet ? "Hi, I'm Grill, I'll be your interviewer today. " : "";
    const live = streamedSpeech(intro, "coding");
    const out = await guard("Thinking...", () =>
      apiStream<{ say: string; phase: CodePhase; done: boolean; skip?: boolean }>("/api/code-turn", {
        event,
        lang,
        phase: st.phase,
        problem: { title: st.problem!.title, statement: st.problem!.statement },
        code: st.code,
        language: codeLangRef.current,
        run: st.run ? { passed: st.run.passed, total: st.run.total, error: st.run.compileError } : null,
        // Only this problem's conversation, so an old "skip" doesn't skip the new one.
        transcript: st.lines.slice(problemStartLine.current).filter((l) => l.round === "coding"),
      }, (d) => { if (d.say) live.delta(d.say); })
    );
    if (!out || S.current.ending) return;
    setPhase(out.phase);
    S.current.phase = out.phase;
    const say = intro + out.say;
    if (out.skip) { live.final(out.say, () => {}); aiSay(say, "coding", () => nextProblem()); }
    else if (out.done) { live.final(out.say, () => {}); aiSay(say, "coding", () => finishAll()); }
    else if (!live.final(out.say)) aiSay(say, "coding");
  }

  async function doRun() {
    const p = S.current.problem;
    if (!p) return null;
    setRunning(true);
    const r = codeLangRef.current === "python"
      ? await runPython(S.current.code, p.functionName, p.tests)
      : await runTests(S.current.code, p.functionName, p.tests);
    setRun(r);
    S.current.run = r;
    setRunning(false);
    return r;
  }

  async function submitCode() {
    await doRun();
    setSubmitted(true);
    addLine({ who: "you", text: "(Submitted my code.)", round: "coding" });
    await codeTurn("submitted");
  }

  async function hint() {
    addLine({ who: "you", text: "Can I get a hint?", round: "coding" });
    await codeTurn("hint");
  }

  // Countdown for the coding round.
  useEffect(() => {
    if (!deadline || stage !== "room") return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [deadline, stage]);
  const secondsLeft = deadline && round === "coding" ? Math.max(0, Math.round((deadline - now) / 1000)) : null;
  const timeUpSent = useRef(false);
  useEffect(() => {
    if (secondsLeft === 0 && !timeUpSent.current && stage === "room") {
      timeUpSent.current = true;
      codeTurn("timeup");
    }
    if (secondsLeft && secondsLeft > 0) timeUpSent.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [secondsLeft, stage]);

  // ---------- talking ----------
  const answer = listener.text;
  answerRef.current = answer;
  function send(raw?: string) {
    const text = (raw ?? listener.text).trim();
    const v = voiceRef.current;
    if (!text || busy || (v.speaking && !v.interruptible)) return;
    // Two end-of-turn signals (VAD + silence timer) can fire together: send once.
    const prev = S.current.lines.at(-1);
    if (prev?.who === "you" && prev.text === text) return;
    if (sendingRef.current) return;
    sendingRef.current = true;
    setTimeout(() => (sendingRef.current = false), 800);
    if (v.speaking) { v.barged = true; speaker.stop(); duck(1); } // typed answer also cuts her off
    setInterrupted(false);
    listener.stop();
    listener.reset();
    typedRef.current = false;
    addLine({ who: "you", text, round: S.current.round });
    playAck(); // instant "Mm-hm" while the AI thinks
    if (S.current.round === "viva") vivaAnswer(text);
    else codeTurn("answer", text);
  }

  function toggleMic() {
    if (micOn) { listener.stop(); setMicOn(false); }
    else { setMicOn(true); if (!voiceRef.current.speaking || voiceRef.current.interruptible) listener.start(); }
  }

  function toggleCam() {
    if (camOn) { stopCamera(); setCamOn(false); }
    else enableCamera();
  }

  function repeat() {
    const lastAi = [...S.current.lines].reverse().find((l) => l.who === "ai");
    if (lastAi) speakLive(lastAi.text);
  }

  // ---------- finish ----------
  async function finishAll() {
    if (S.current.ending) return;
    S.current.ending = true;
    listener.stop();
    speaker.stop();
    setStage("wrapping");
    const st = S.current;
    const jobs: Promise<void>[] = [];
    if (st.verdicts.length) {
      jobs.push(api<Report>("/api/report", { claims: st.claims, verdicts: st.verdicts, role }).then(setReport));
    }
    if (st.problem) {
      jobs.push(
        api<CodeReview>("/api/code-review", {
          problem: { title: st.problem.title, statement: st.problem.statement },
          code: st.code,
          language: codeLangRef.current,
          run: st.run ? { passed: st.run.passed, total: st.run.total } : null,
          transcript: st.lines.filter((l) => l.round === "coding"),
        }).then(setReview)
      );
    }
    if (!jobs.length) {
      setError("You ended before answering anything, so there's nothing to score yet.");
      setStage("setup");
      return;
    }
    const results = await Promise.allSettled(jobs);
    if (st.verdicts.length) {
      const pts = { legit: 100, unclear: 50, larp: 0 } as const;
      saveSession({
        at: Date.now(),
        role,
        score: Math.round(st.verdicts.reduce((a, v) => a + pts[v.status], 0) / st.verdicts.length),
        lines: st.verdicts.map((v) => ({ text: st.claims.find((c) => c.id === v.claimId)?.text ?? "", status: v.status })).filter((l) => l.text),
      });
      setHistory(loadHistory());
    }
    if (results.every((r) => r.status === "rejected")) {
      setError("Couldn't generate your report. Please try again.");
    }
    setStage("report");
  }

  function endInterview() {
    if (confirm("End the interview and see your report?")) finishAll();
  }

  /** Candidate disagrees with a verdict: the AI re-reviews with their argument. Never downgrades. */
  async function appeal(claimId: string, argument: string): Promise<string | undefined> {
    const c = claims.find((x) => x.id === claimId);
    const v = S.current.verdicts.find((x) => x.claimId === claimId);
    if (!c || !v) return;
    const out = await guard("Re-reviewing your answer...", () =>
      api<{ status: Verdict["status"]; confidence: "high" | "low"; reason: string; changed: boolean }>("/api/appeal", {
        claim: c, verdict: v, argument, lang, turns: S.current.turns.filter((t) => t.claimId === claimId),
      })
    );
    if (!out) return;
    const note = out.changed ? `Re-reviewed: changed to ${LABEL[out.status]}. ${out.reason}` : `Re-reviewed: verdict stays. ${out.reason}`;
    const nv: Verdict = { ...v, status: out.status, confidence: out.confidence, reason: out.changed ? out.reason : v.reason, appealed: true, appealNote: note };
    const all = S.current.verdicts.map((x) => (x.claimId === claimId ? nv : x));
    S.current.verdicts = all;
    setVerdicts(all);
    if (lastVerdict?.claimId === claimId) setLastVerdict(nv);
    if (report) {
      const pts = { legit: 100, unclear: 50, larp: 0 } as const;
      setReport({ ...report, score: Math.round(all.reduce((a, x) => a + pts[x.status], 0) / all.length) });
    }
    return note;
  }

  /** Re-interview every line that wasn't defended, keeping the ones that were. */
  async function retryWeak() {
    const keep = S.current.verdicts.filter((v) => v.status === "legit");
    const weak = claims.filter((c) => !keep.some((v) => v.claimId === c.id));
    if (!weak.length) return;
    S.current.verdicts = keep;
    setVerdicts(keep);
    setAiCaption("");
    setLastVerdict(null);
    setTurns((t) => t.filter((x) => keep.some((v) => v.claimId === x.claimId)));
    setReport(null);
    setReview(null);
    setProblem(null);
    setMode("viva");
    S.current.mode = "viva";
    S.current.ending = false;
    setRound("viva");
    setIdx(claims.findIndex((x) => x.id === weak[0].id));
    setStage("room");
    S.current.stage = "room";
    await askNext(weak[0], []);
  }

  async function retryClaim(c: Claim) {
    const v = S.current.verdicts.filter((x) => x.claimId !== c.id);
    S.current.verdicts = v;
    setVerdicts(v);
    setAiCaption("");
    setLastVerdict(null);
    setTurns((t) => t.filter((x) => x.claimId !== c.id));
    setReport(null);
    setReview(null);
    setProblem(null);
    setMode("viva");
    S.current.mode = "viva";
    S.current.ending = false;
    setRound("viva");
    setIdx(claims.findIndex((x) => x.id === c.id));
    setStage("room");
    S.current.stage = "room";
    await askNext(c, []);
  }

  // ---------- render ----------
  const claim = claims[idx];
  const claimTurns = turns.filter((t) => t.claimId === claim?.id);
  const canSend = !!answer.trim() && !busy && !(speaker.speaking && !voiceRef.current.interruptible) && (round === "coding" ? !!problem : !!question);

  const vivaPanel = (
    <div className="trial-sheet">
      {claims.map((c, i) => {
        const v = verdicts.find((x) => x.claimId === c.id);
        const live = i === idx && round === "viva" && !v;
        return (
          <div key={c.id} className={`tline ${live ? "live" : ""} ${v ? v.status : ""}`}>
            <span className="hl-text">{c.text}</span>
            {live && (
              <span className="qdots" title="Questions on this line">
                {[0, 1, 2, 3].map((d) => <i key={d} className={d < claimTurns.length ? "used" : d === claimTurns.length ? "now" : ""} />)}
              </span>
            )}
            {v && <span className={`tstamp ${v.status}`}>{v.status === "legit" ? "DEFENDED" : v.status === "larp" ? "CAP" : "SHAKY"}</span>}
          </div>
        );
      })}
      {lastVerdict && (
        <div className={`pen-note ${lastVerdict.status}`}>
          <p>{lastVerdict.reason}</p>
          {lastVerdict.evidence && <p className="quote">you said: &ldquo;{lastVerdict.evidence}&rdquo;</p>}
          {lastVerdict.repoFacts?.length ? <RepoFacts facts={lastVerdict.repoFacts} /> : null}
        </div>
      )}
      {mode === "full" && <div className="next-up">next: live coding round →</div>}
    </div>
  );

  const codePanel = problem ? (
    <CodePanel
      problem={problem}
      code={code}
      onCode={(c) => { setCode(c); S.current.code = c; }}
      run={run}
      running={running}
      onRun={doRun}
      onSubmit={submitCode}
      onHint={hint}
      onSkip={skipProblem}
      language={codeLang}
      onLanguage={(l) => {
        const pr = S.current.problem;
        // Swap the starter only if they haven't written anything yet.
        const untouched = pr && S.current.code.trim() === starterFor(codeLangRef.current, pr.functionName, pr.params).trim();
        codeLangRef.current = l;
        setCodeLang(l);
        if (l === "python") preloadPython();
        if (pr && untouched) { const st = starterFor(l, pr.functionName, pr.params); setCode(st); S.current.code = st; }
      }}
      submitted={submitted}
      busy={!!busy || speaker.speaking}
    />
  ) : (
    <div className="muted">Preparing your problem...</div>
  );

  return (
    <main className={stage === "room" ? "wrap full" : "wrap"}>
      {stage !== "room" && (
        <header className="top">
          <button className="logo" onClick={() => setStage("landing")}>🔥 GrillMe</button>
        </header>
      )}

      {error && <div className="error" role="alert">{error} <button className="x" onClick={() => setError("")}>✕</button></div>}

      {stage === "landing" && <Landing onStart={() => setStage("upload")} onTailor={() => { setStage("upload"); setWantTailor(true); }} />}

      {stage === "upload" && (
        <UploadView
          resume={resume}
          onResume={(t) => { setResume(t); if (!t) setOcrUsed(false); }}
          role={role}
          roles={ROLES}
          onRole={setRole}
          onPdf={onPdf}
          onSample={() => setResume(SAMPLE_RESUME)}
          onGrill={() => { setJd(""); setFocus([]); analyze(); }}
          onTailor={() => setStage("tailor")}
          wantTailor={wantTailor}
          busy={!!busy}
          ocrUsed={ocrUsed}
          githubUrl={githubUrl}
          onGithubUrl={setGithubUrl}
        />
      )}

      {stage === "tailor" && (
        <TailorView resume={resume} busy={!!busy} onTailor={tailor} onGrill={grillVersion} onBack={() => setStage("upload")} onError={setError} />
      )}

      {stage === "setup" && (
        <section className="prejoin">
          <Steps at={1} />
          <div className="prejoin-grid">
            <div className="prejoin-video">
              <div className="pv">
                {stream && camOn ? <video autoPlay muted playsInline ref={(v) => { if (v && v.srcObject !== stream) v.srcObject = stream; }} /> : <div className="pv-off">Camera is off</div>}
                <div className="pv-controls">
                  <button className={`mbtn ${micOn ? "" : "off"}`} onClick={() => setMicOn(!micOn)} title="Mic">{micOn ? <MicIcon /> : <MicOffIcon />}</button>
                  <button className={`mbtn ${camOn && stream ? "" : "off"}`} onClick={toggleCam} title="Camera">{camOn && stream ? <CamIcon /> : <CamOffIcon />}</button>
                </div>
              </div>
              <p className="fine voice-load">
                {voiceReady ? "🎙 Interviewer voice ready. Talk over her any time, like a real call." : voicePct === -1 ? "Using your browser's voice (this browser can't run the live voice). Interrupting works best with headphones." : voicePct !== null ? `Loading interviewer voice… ${voicePct}% (one-time download, cached after)` : ""}
              </p>
              <p className="fine">{listener.supported ? "🎧 Headphones work best: you can cut in while she talks, like a real call. Video never leaves your device." : "Voice needs Chrome or Edge. You can still type."}</p>
            </div>

            <div className="prejoin-side">
              <h1 className="display mid">Ready to get grilled?</h1>
              <p className={`repo-tag ${repo ? "on" : ""}`}>
                {repo ? <>📁 Checking your answers against <b>{repo.repo}</b> · {repo.files.length} files read</> : repoNote || "No GitHub linked. Add one on the resume screen to get grilled on your real code."}
              </p>
              {jd && <p className="tailored-tag">🎯 Tailored for <b>{role}</b>{focus.length ? `. The ${focus.length} line${focus.length > 1 ? "s" : ""} you changed go first.` : "."}</p>}

              <div className="trial">
                <div className="trial-h">Lines on trial</div>
                {claims.map((c, i) => (
                  <div key={c.id} className="trial-line"><span className="trial-n">{i + 1}</span><span className="hl-text">{c.text}</span></div>
                ))}
              </div>

              <div className="rounds">
                {(Object.keys(MODE_INFO) as Mode[]).map((m) => (
                  <button key={m} className={`round ${mode === m ? "on" : ""}`} onClick={() => setMode(m)}>
                    <span className="radio" /> <span><b>{MODE_INFO[m].name}</b><small>{MODE_INFO[m].desc}</small></span>
                  </button>
                ))}
              </div>

              {mode !== "viva" && (
                <div className="sentence left">
                  Coding:
                  <select value={difficulty} onChange={(e) => setDifficulty(e.target.value as Difficulty)} aria-label="Difficulty">
                    {DIFFICULTIES.map((d) => <option key={d} value={d}>{d} · {ROUND_MINUTES[d]} min</option>)}
                  </select>
                  <select value={topic} onChange={(e) => setTopic(e.target.value)} aria-label="Topic">
                    {TOPICS.map((t) => <option key={t}>{t}</option>)}
                  </select>
                </div>
              )}

              <div className="sentence left lang-pick">
                Interviewer speaks
                <select value={lang} onChange={(e) => setLang(e.target.value as Lang)} aria-label="Language">
                  <option value="english">English</option>
                  <option value="hinglish">Hinglish</option>
                </select>
              </div>

              <div className="cta-row">
                <button className="join" disabled={!!busy || !claims.length} onClick={joinRoom}>Join now</button>
                <button className="cta-ghost" onClick={() => setStage("upload")}>change resume</button>
              </div>
            </div>
          </div>
        </section>
      )}

      {stage === "room" && (
        <Room
          title={round === "viva" ? "Resume viva" : `Coding round${problem ? ` · ${problem.title}` : ""}`}
          aiSpeaking={speaker.speaking}
          canInterrupt={micOn && (vad.ready || listener.supported) && voiceRef.current.interruptible}
          interrupted={interrupted}
          aiThinking={!!busy}
          aiCaption={aiCaption}
          youCaption={listener.listening ? answer : ""}
          listening={listener.listening}
          micOn={micOn && listener.supported}
          camOn={camOn}
          handsFree={handsFree}
          secondsLeft={secondsLeft}
          stream={stream}
          answer={answer}
          canSend={canSend}
          onAnswerChange={(t) => { typedRef.current = !!t; listener.setText(t); }}
          onSend={() => send()}
          onToggleMic={toggleMic}
          onToggleCam={toggleCam}
          onToggleHandsFree={() => setHandsFree(!handsFree)}
          onRepeat={repeat}
          onEnd={endInterview}
          panel={round === "viva" ? vivaPanel : codePanel}
          panelTitle={round === "viva" ? "Lines on trial" : "Problem & editor"}
          wide={round === "coding"}
        />
      )}

      {stage === "wrapping" && (
        <section className="hero">
          <h2>Scoring your interview...</h2>
          <p className="sub">Reviewing your answers, your code and the transcript.</p>
        </section>
      )}

      {stage === "report" && (
        <ReportView
          role={role}
          claims={claims}
          verdicts={verdicts}
          report={report}
          review={review}
          problem={problem}
          code={code}
          run={run}
          lines={lines}
          onRetryClaim={retryClaim}
          onRetryWeak={retryWeak}
          onAppeal={appeal}
          history={history}
          onNew={() => { setWantTailor(false); setStage("upload"); }}
          onError={setError}
        />
      )}

      {busy && stage !== "room" && <div className="busy" aria-live="polite">{busy}</div>}
    </main>
  );
}
