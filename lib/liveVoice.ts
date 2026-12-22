"use client";

/**
 * Gemini-Live-style voice without any extra API key. Everything runs in the browser:
 *
 * 1. The interviewer's voice is generated in the page (Kokoro TTS, female "af_heart")
 *    and played through Web Audio. Because the sound comes from the page itself,
 *    Chrome's acoustic echo cancellation (AEC) can subtract it from the mic.
 * 2. The mic is opened with echoCancellation on, and a voice activity detector
 *    (Silero VAD) listens to that cleaned signal. The moment a human voice starts
 *    (~100-250 ms), we fire onSpeechStart so the interviewer can stop mid-sentence.
 *
 * If either model fails to load, callers fall back to the browser's built-in voice.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

const KOKORO_MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX";
export const KOKORO_VOICE = "af_heart"; // warm female voice

let ctx: AudioContext | null = null;
let outGain: GainNode | null = null;
export function audioCtx(): AudioContext {
  if (!ctx) ctx = new AudioContext();
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}
/** All interviewer audio goes through this node so we can lower her volume ("duck"). */
function output(): GainNode {
  const ac = audioCtx();
  if (!outGain) { outGain = ac.createGain(); outGain.connect(ac.destination); }
  return outGain;
}
/** Smoothly lower (e.g. 0.3) or restore (1) the interviewer's volume. */
export function duck(level: number) {
  const g = output();
  g.gain.cancelScheduledValues(audioCtx().currentTime);
  g.gain.setTargetAtTime(level, audioCtx().currentTime, 0.05);
}

// ---------------- TTS (Kokoro, in-browser) ----------------

// onnxruntime prints "[W:onnxruntime ... VerifyEachNodeIsAssignedToAnEp]" via console.error.
// It's a harmless performance note, but Next.js dev shows every console.error as an "Issue".
if (typeof window !== "undefined" && !(window as any).__ortQuiet) {
  (window as any).__ortQuiet = true;
  const orig = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    if (typeof args[0] === "string" && args[0].includes("[W:onnxruntime")) return;
    orig(...args);
  };
}

let ttsPromise: Promise<any> | null = null;
let ttsReady = false;
let lastPct = 0;
const progressListeners = new Set<(pct: number) => void>();

/** Phones: a 300 MB model and WebGPU TTS is too heavy, use the built-in voice. */
export function isMobile() {
  if (typeof navigator === "undefined") return false;
  return (navigator as any).userAgentData?.mobile === true || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

export function loadTTS(onProgress?: (pct: number) => void): Promise<any> {
  if (onProgress) { progressListeners.add(onProgress); onProgress(lastPct); }
  if (!ttsPromise) {
    ttsPromise = (async () => {
      // Measured on an M-series Mac: WebGPU makes a 4.5s sentence in ~1.8s; plain WASM takes ~10s,
      // which is too slow for a live call. Without WebGPU we keep the built-in browser voice.
      if (isMobile()) throw new Error("mobile: using built-in voice");
      const gpu = typeof navigator !== "undefined" ? (navigator as any).gpu : null;
      if (!gpu || !(await gpu.requestAdapter().catch(() => null))) throw new Error("WebGPU not available");
      const { KokoroTTS } = await import("kokoro-js");
      const files = new Map<string, number>();
      const tts = await KokoroTTS.from_pretrained(KOKORO_MODEL, {
        dtype: "fp32",
        device: "webgpu",
        progress_callback: (p: any) => {
          if (p?.status === "progress" && p.file) {
            files.set(p.file, p.progress ?? 0);
            const vals = [...files.values()];
            lastPct = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
            progressListeners.forEach((l) => l(lastPct));
          }
        },
      });
      ttsReady = true;
      return tts;
    })().catch((e) => {
      ttsPromise = null;
      throw e;
    });
  }
  return ttsPromise;
}

export const isTTSReady = () => ttsReady;

/** Split into short sentences so the first one starts playing quickly. */
function chunks(text: string): string[] {
  const parts = text.match(/[^.!?]+[.!?]*\s*/g) ?? [text];
  const out: string[] = [];
  for (const p of parts) {
    const t = p.trim();
    if (!t) continue;
    if (out.length && out[out.length - 1].length < 25) out[out.length - 1] += " " + t;
    else out.push(t);
  }
  return out;
}

// Short acknowledgments played the instant the candidate stops talking, so there's
// never dead air while the AI thinks. Generated once, then reused (zero latency).
const ACKS = ["Mm-hm.", "Okay.", "Got it.", "Right.", "Okay, interesting.", "Hmm, okay."];
const ackBuffers: AudioBuffer[] = [];
export async function prepareAcks() {
  if (ackBuffers.length) return;
  const tts = await loadTTS();
  const ac = audioCtx();
  for (const t of ACKS) {
    const raw = await tts.generate(t, { voice: KOKORO_VOICE, speed: 1.1 });
    const buf = ac.createBuffer(1, raw.audio.length, raw.sampling_rate);
    buf.copyToChannel(new Float32Array(raw.audio), 0);
    ackBuffers.push(buf);
  }
}
let lastAck = -1;
/** Play a random short acknowledgment. Returns false if none are ready. */
export function playAck(): boolean {
  if (!ackBuffers.length) return false;
  let i = Math.floor(Math.random() * ackBuffers.length);
  if (i === lastAck) i = (i + 1) % ackBuffers.length;
  lastAck = i;
  const src = audioCtx().createBufferSource();
  src.buffer = ackBuffers[i];
  src.connect(output());
  src.start();
  return true;
}

export type Playback = { stop: () => void; done: Promise<"ended" | "stopped"> };

/**
 * Speak `text` sentence by sentence. Generation of sentence N+1 overlaps playback of N.
 * stop() cuts the audio instantly (used for barge-in).
 */
export function speakKokoro(text: string, onStart?: () => void): Playback {
  let stopped = false;
  let current: AudioBufferSourceNode | null = null;
  const ac = audioCtx();

  const done = (async (): Promise<"ended" | "stopped"> => {
    const tts = await loadTTS();
    const parts = chunks(text);
    let next: Promise<any> | null = parts.length ? tts.generate(parts[0], { voice: KOKORO_VOICE, speed: 1.1 }) : null;
    let started = false;
    for (let i = 0; i < parts.length; i++) {
      const raw = await next;
      if (stopped) return "stopped";
      next = i + 1 < parts.length ? tts.generate(parts[i + 1], { voice: KOKORO_VOICE, speed: 1.1 }) : null;
      const samples: Float32Array = raw.audio;
      const buf = ac.createBuffer(1, samples.length, raw.sampling_rate);
      buf.copyToChannel(new Float32Array(samples), 0);
      const src = ac.createBufferSource();
      src.buffer = buf;
      src.connect(output());
      current = src;
      const ended = new Promise<void>((res) => (src.onended = () => res()));
      src.start();
      if (!started) { started = true; onStart?.(); }
      await ended;
      if (stopped) return "stopped";
    }
    return "ended";
  })();

  return {
    stop: () => {
      stopped = true;
      try { current?.stop(); } catch {}
    },
    done,
  };
}

// ---------------- VAD (Silero, in-browser, on an echo-cancelled mic) ----------------

export type VadHandle = { pause: () => void; start: () => void; destroy: () => void };

export async function startVAD(onSpeechStart: () => void, onSpeechEnd?: () => void): Promise<VadHandle> {
  const { MicVAD } = await import("@ricky0123/vad-web");
  const vad = await MicVAD.new({
    model: "v5",
    baseAssetPath: "/vad/",
    onnxWASMBasePath: "/vad/",
    audioContext: audioCtx(),
    startOnLoad: true,
    // hide harmless "nodes not assigned to EP" warnings
    ortConfig: (ort: any) => { ort.env.logLevel = "error"; },
    getStream: () =>
      navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      }),
    positiveSpeechThreshold: 0.6,
    negativeSpeechThreshold: 0.45,
    minSpeechMs: 250,
    redemptionMs: 600,
    onSpeechStart: () => {},
    // "Real" start = enough consecutive speech frames, so a cough or click doesn't count.
    onSpeechRealStart: () => onSpeechStart(),
    onSpeechEnd: () => onSpeechEnd?.(),
    onVADMisfire: () => {},
  } as any);
  return {
    pause: () => vad.pause(),
    start: () => vad.start(),
    destroy: () => vad.destroy(),
  };
}

// ---------------- live (streaming) playback ----------------

export type LivePlayback = Playback & { push: (sentence: string) => void; close: () => void };

/**
 * Speak sentences as they arrive from a streaming AI reply. The first sentence starts
 * playing as soon as it's generated; the next one is generated while the current plays.
 */
export function speakKokoroLive(): LivePlayback {
  const queue: string[] = [];
  let closed = false;
  let stopped = false;
  let wake: (() => void) | null = null;
  let current: AudioBufferSourceNode | null = null;
  const ac = audioCtx();
  const poke = () => { const w = wake; wake = null; w?.(); };

  const done = (async (): Promise<"ended" | "stopped"> => {
    const tts = await loadTTS();
    const gen = (t: string) => tts.generate(t, { voice: KOKORO_VOICE, speed: 1.1 });
    let pre: Promise<any> | null = null;
    for (;;) {
      if (stopped) return "stopped";
      if (!queue.length && !pre) {
        if (closed) return "ended";
        await new Promise<void>((r) => (wake = r));
        continue;
      }
      const raw = await (pre ?? gen(queue.shift()!));
      pre = null;
      if (stopped) return "stopped";
      if (queue.length) pre = gen(queue.shift()!); // overlap generation with playback
      const buf = ac.createBuffer(1, raw.audio.length, raw.sampling_rate);
      buf.copyToChannel(new Float32Array(raw.audio), 0);
      const src = ac.createBufferSource();
      src.buffer = buf;
      src.connect(output());
      current = src;
      const ended = new Promise<void>((res) => (src.onended = () => res()));
      src.start();
      await ended;
    }
  })();

  return {
    push: (s) => { if (s.trim()) { queue.push(s.trim()); poke(); } },
    close: () => { closed = true; poke(); },
    stop: () => { stopped = true; try { current?.stop(); } catch {} poke(); },
    done,
  };
}
