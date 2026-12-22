"use client";

// Browser voice helpers: text-to-speech for the interviewer and
// speech-to-text for the candidate, with hands-free "stop talking to send".

import { useCallback, useEffect, useRef, useState } from "react";
import { isTTSReady, speakKokoro, speakKokoroLive, startVAD, type Playback, type VadHandle } from "./liveVoice";

/* eslint-disable @typescript-eslint/no-explicit-any */
const getSR = (): any =>
  typeof window !== "undefined" && ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

// Female English voices, best-sounding first. Names differ per OS/browser:
// Veena = Indian English (macOS, if installed), Google * = Chrome online voices,
// Samantha/Karen/Moira/Tessa = macOS, Zira/Aria/Jenny = Windows/Edge.
const FEMALE = [
  "Veena", "Google UK English Female", "Google US English", "Samantha", "Microsoft Aria", "Microsoft Jenny",
  "Microsoft Zira", "Karen", "Moira", "Tessa", "Catherine", "Martha", "Kathy", "Shelley", "Flo", "Sandy",
];
// Never fall back to these (male or novelty voices).
const AVOID = /rishi|daniel|alex|fred|aaron|albert|arthur|gordon|ralph|reed|rocko|eddy|grandpa|junior|male|david|mark|guy|bad news|bahh|bells|boing|bubbles|cellos|jester|organ|superstar|trinoids|whisper|wobble|zarvox|good news/i;

let cachedVoice: SpeechSynthesisVoice | undefined;
if (typeof window !== "undefined" && window.speechSynthesis) {
  // Voices load asynchronously in Chrome; reset the cache when the list arrives.
  window.speechSynthesis.addEventListener?.("voiceschanged", () => { cachedVoice = undefined; });
}

function pickVoice(): SpeechSynthesisVoice | undefined {
  if (cachedVoice) return cachedVoice;
  const voices = window.speechSynthesis.getVoices().filter((v) => /^en/i.test(v.lang));
  for (const name of FEMALE) {
    const v = voices.find((x) => x.name.toLowerCase().startsWith(name.toLowerCase()));
    if (v) return (cachedVoice = v);
  }
  return (cachedVoice = voices.find((v) => /female/i.test(v.name)) ?? voices.find((v) => !AVOID.test(v.name)));
}

export function useSpeaker(enabled: boolean) {
  const [speaking, setSpeaking] = useState(false);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const playRef = useRef<Playback | null>(null);
  const tokenRef = useRef(0);

  const stop = useCallback(() => {
    tokenRef.current++;
    playRef.current?.stop();
    playRef.current = null;
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
    setSpeaking(false);
  }, []);

  /** Browser built-in voice: used until the in-page voice has loaded, or if it fails. */
  const speakBuiltin = useCallback((text: string, end: () => void) => {
    if (!window.speechSynthesis) return end();
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const v = pickVoice();
    if (v) u.voice = v;
    u.rate = 1.03;
    u.pitch = 1.05;
    u.onstart = () => setSpeaking(true);
    u.onend = end;
    u.onerror = end;
    // Chrome sometimes never fires onend; fall back to a length-based timeout.
    setTimeout(end, 2000 + text.length * 90);
    window.speechSynthesis.speak(u);
  }, []);

  const speak = useCallback((text: string, onEnd?: () => void) => {
    if (!text || typeof window === "undefined" || !enabledRef.current) {
      onEnd?.();
      return;
    }
    stop();
    const token = ++tokenRef.current;
    let finished = false;
    const end = () => {
      if (finished) return;
      finished = true;
      if (token === tokenRef.current) setSpeaking(false);
      onEnd?.();
    };
    if (!isTTSReady()) return speakBuiltin(text, end);
    setSpeaking(true); // show "speaking" right away, audio follows in ~0.3-1s
    const play = speakKokoro(text);
    playRef.current = play;
    play.done.then(end, () => {
      // In-page voice failed mid-way: say it with the built-in voice instead.
      if (token === tokenRef.current && !finished) speakBuiltin(text, end);
    });
  }, [stop, speakBuiltin]);

  /**
   * Streaming speech: call feed(textSoFar) as the AI reply streams in; complete sentences
   * start playing right away. finish(finalText) speaks whatever is left.
   * With the built-in browser voice (no streaming), it just speaks the final text.
   */
  const live = useCallback((onEnd: () => void) => {
    stop();
    const token = ++tokenRef.current;
    let finished = false;
    const end = () => {
      if (finished) return;
      finished = true;
      if (token === tokenRef.current) setSpeaking(false);
      onEnd();
    };
    if (!isTTSReady() || !enabledRef.current) {
      return {
        feed: (_t: string) => {},
        finish: (t: string) => (enabledRef.current ? speakBuiltin(t, end) : end()),
        cancel: () => {},
      };
    }
    setSpeaking(true);
    const play = speakKokoroLive();
    playRef.current = play;
    let queued = 0; // chars of the text already handed to the voice
    const take = (t: string, all: boolean) => {
      const rest = t.slice(queued);
      // complete sentences only, unless this is the final text
      const m = all ? rest : (rest.match(/^[\s\S]*?[.!?](?=\s)/)?.[0] ?? "");
      if (!m) return;
      queued += m.length;
      play.push(m);
      if (!all) take(t, false);
    };
    play.done.then(end, () => { if (token === tokenRef.current && !finished) end(); });
    return {
      feed: (t: string) => take(t, false),
      finish: (t: string) => {
        take(t, true);
        play.close();
      },
      cancel: () => { play.stop(); },
    };
  }, [stop, speakBuiltin]);

  useEffect(() => () => stop(), [stop]);
  return { speaking, speak, stop, live };
}

/**
 * Voice activity detection on an echo-cancelled mic. Calls onStart the moment a person
 * starts talking (the interviewer's own voice is removed by the browser's AEC).
 */
export function useVoiceActivity(active: boolean, onStart: () => void, onEnd?: () => void) {
  const [ready, setReady] = useState(false);
  const cb = useRef(onStart);
  cb.current = onStart;
  const endCb = useRef(onEnd);
  endCb.current = onEnd;
  useEffect(() => {
    if (!active) return;
    let handle: VadHandle | null = null;
    let cancelled = false;
    startVAD(() => cb.current(), () => endCb.current?.())
      .then((h) => { if (cancelled) h.destroy(); else { handle = h; setReady(true); } })
      .catch((e) => console.warn("[grillme] VAD unavailable, using word-based interrupt", e));
    return () => { cancelled = true; handle?.destroy(); setReady(false); };
  }, [active]);
  return { ready };
}

/**
 * True if a recognized phrase is mostly the interviewer's own words coming back
 * through the speakers (echo), not the candidate talking.
 */
/** Words the candidate said that the interviewer did NOT just say. */
export function novelWords(heard: string, aiText: string): string[] {
  const ai = new Set(aiText.toLowerCase().match(/[a-z0-9']+/g) ?? []);
  return (heard.toLowerCase().match(/[a-z0-9']+/g) ?? []).filter((w) => !ai.has(w) && w.length > 1);
}

export function looksLikeEcho(heard: string, aiText: string): boolean {
  const words = (t: string) => t.toLowerCase().match(/[a-z0-9']+/g) ?? [];
  const h = words(heard);
  if (!h.length) return true;
  const ai = new Set(words(aiText));
  if (!ai.size) return false;
  const overlap = h.filter((w) => ai.has(w)).length / h.length;
  return overlap >= 0.5;
}

type ListenerOpts = {
  /** Called with the full answer after the candidate stops talking (hands-free). */
  onSilence?: (text: string) => void;
  /** Called on every new bit of (non-echo) speech, used to interrupt the interviewer. */
  onSpeech?: (text: string) => void;
  /** Return true to drop a recognized phrase (echo of the interviewer). */
  isEcho?: (phrase: string) => boolean;
  silenceMs?: number;
  onError?: (msg: string) => void;
};

export function useListener({ onSilence, onSpeech, isEcho, silenceMs = 1500, onError }: ListenerOpts) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [text, setText] = useState("");
  const recRef = useRef<any>(null);
  const wantRef = useRef(false); // we want to be listening (Chrome stops by itself, so we restart)
  const baseRef = useRef("");
  const silenceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const textRef = useRef("");
  const cbRef = useRef({ onSilence, onSpeech, isEcho, onError });
  cbRef.current = { onSilence, onSpeech, isEcho, onError };
  // Results before this index belong to text we already cleared (reset) in this session.
  const cutRef = useRef(0);
  const countRef = useRef(0);
  // Phrases already judged as echo stay dropped even after the interviewer stops.
  const echoIdx = useRef<Set<number>>(new Set());

  useEffect(() => setSupported(!!getSR()), []);

  const clearSilence = () => {
    if (silenceTimer.current) clearTimeout(silenceTimer.current);
    silenceTimer.current = null;
  };

  const update = (t: string) => {
    textRef.current = t;
    setText(t);
  };

  const stop = useCallback(() => {
    wantRef.current = false;
    clearSilence();
    try { recRef.current?.stop(); } catch {}
    recRef.current = null;
    setListening(false);
  }, []);

  const begin = useCallback(() => {
    const SR = getSR();
    if (!SR) return;
    const rec = new SR();
    rec.lang = "en-IN";
    rec.continuous = true;
    rec.interimResults = true;
    baseRef.current = textRef.current ? textRef.current.trimEnd() + " " : "";
    cutRef.current = 0;
    countRef.current = 0;
    echoIdx.current = new Set();
    rec.onresult = (e: any) => {
      let t = "";
      countRef.current = e.results.length;
      for (let i = cutRef.current; i < e.results.length; i++) {
        const phrase = e.results[i][0].transcript as string;
        if (echoIdx.current.has(i)) continue;
        if (cbRef.current.isEcho?.(phrase)) {
          if (e.results[i].isFinal) echoIdx.current.add(i);
          continue;
        }
        t += phrase;
      }
      const next = (baseRef.current + t).replace(/\s+/g, " ").trimStart();
      if (next.trim() === textRef.current.trim()) return; // only echo changed
      update(next);
      if (t.trim()) cbRef.current.onSpeech?.(next);
      clearSilence();
      if (cbRef.current.onSilence) {
        silenceTimer.current = setTimeout(() => {
          const final = textRef.current.trim();
          if (final) cbRef.current.onSilence?.(final);
        }, silenceMs);
      }
    };
    rec.onerror = (e: any) => {
      if (e?.error === "not-allowed" || e?.error === "service-not-allowed") {
        wantRef.current = false;
        cbRef.current.onError?.("Mic blocked. Allow microphone access, or type your answer.");
      }
    };
    rec.onend = () => {
      if (wantRef.current) {
        try { begin(); } catch { setListening(false); }
      } else setListening(false);
    };
    try {
      rec.start();
      recRef.current = rec;
      setListening(true);
    } catch {
      setListening(false);
    }
  }, [silenceMs]);

  const start = useCallback(() => {
    if (wantRef.current) return;
    wantRef.current = true;
    begin();
  }, [begin]);

  // Clear the answer box and ignore everything recognized so far in this session.
  const reset = useCallback(() => {
    clearSilence();
    baseRef.current = "";
    cutRef.current = countRef.current;
    update("");
  }, []);

  useEffect(() => () => stop(), [stop]);
  return { supported, listening, text, setText: update, start, stop, reset };
}
