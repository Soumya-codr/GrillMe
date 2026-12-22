"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { CamIcon, CamOffIcon, EndIcon, HandsIcon, MicIcon, MicOffIcon, RepeatIcon, SendIcon } from "./Icons";

type Props = {
  title: string;
  aiSpeaking: boolean;
  aiThinking: boolean;
  aiCaption: string;
  youCaption: string;
  listening: boolean;
  micOn: boolean;
  camOn: boolean;
  handsFree: boolean;
  secondsLeft: number | null;
  stream: MediaStream | null;
  answer: string;
  canSend: boolean;
  onAnswerChange: (t: string) => void;
  onSend: () => void;
  onToggleMic: () => void;
  onToggleCam: () => void;
  onToggleHandsFree: () => void;
  onRepeat: () => void;
  onEnd: () => void;
  panel: ReactNode;
  panelTitle: string;
  wide?: boolean; // coding round: give the side panel more room
  canInterrupt?: boolean; // she's asking a question and the mic is open
  interrupted?: boolean; // the candidate just cut in
};

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

function Wave({ on }: { on: boolean }) {
  return (
    <span className={`wave ${on ? "on" : ""}`} aria-hidden>
      <i /><i /><i />
    </span>
  );
}

export default function Room(p: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [clock, setClock] = useState("");
  const [panelOpen, setPanelOpen] = useState(true);

  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = p.camOn ? p.stream : null;
  }, [p.stream, p.camOn]);

  useEffect(() => {
    const tick = () => setClock(new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }));
    tick();
    const t = setInterval(tick, 15000);
    return () => clearInterval(t);
  }, []);

  const status = p.aiThinking
    ? "thinking…"
    : p.interrupted
      ? "okay, go ahead…"
      : p.aiSpeaking
        ? p.canInterrupt ? "speaking · just talk to cut in" : "speaking"
        : p.listening ? "listening to you" : "";

  return (
    <div className={`meet ${p.wide ? "wide" : ""} ${panelOpen ? "" : "nopanel"}`}>
      <div className="meet-body">
        <div className="meet-stage">
          <div className={`mtile ai ${p.aiSpeaking ? "talking" : ""}`}>
            <div className="mavatar">G</div>
            <div className="mname">Grill <span className="tag-ai">AI interviewer</span></div>
            <div className="mcorner"><Wave on={p.aiSpeaking} /></div>
            {status && <div className="mstatus">{status}</div>}
          </div>

          <div className={`mtile you ${p.listening ? "talking" : ""}`}>
            {p.camOn && p.stream ? <video ref={videoRef} autoPlay muted playsInline /> : <div className="mavatar you">You</div>}
            <div className="mname">You</div>
            <div className="mcorner">{p.micOn ? <Wave on={p.listening} /> : <span className="muted-dot"><MicOffIcon size={16} /></span>}</div>
          </div>

          {(p.aiCaption || p.youCaption) && (
            <div className="mcaptions">
              {p.youCaption ? (
                <p><b className="you">You</b>{p.youCaption}</p>
              ) : (
                <p><b>Grill</b>{p.aiCaption}</p>
              )}
            </div>
          )}
        </div>

        {panelOpen && (
          <aside className="mpanel">
            <div className="mpanel-head">
              <span>{p.panelTitle}</span>
              <button className="x" onClick={() => setPanelOpen(false)} aria-label="Close panel">✕</button>
            </div>
            <div className="mpanel-body">{p.panel}</div>
          </aside>
        )}
      </div>

      <div className="mreply">
        <input
          value={p.answer}
          maxLength={1500}
          onChange={(e) => p.onAnswerChange(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && p.canSend) p.onSend(); }}
          placeholder={p.micOn ? (p.handsFree ? "Just talk. I send when you pause. Or type here…" : "Talk or type, then press Enter…") : "Type your answer and press Enter…"}
        />
        <button className="msend" disabled={!p.canSend} onClick={p.onSend} aria-label="Send"><SendIcon size={18} /></button>
      </div>

      <footer className="mbar">
        <div className="mbar-left">
          <span>{clock}</span><span className="pipe">|</span><span className="mtitle">{p.title}</span>
          {p.secondsLeft !== null && <span className={`mtimer ${p.secondsLeft < 60 ? "danger" : ""}`}>{fmt(p.secondsLeft)} left</span>}
        </div>
        <div className="mbar-mid">
          <button className={`mbtn ${p.micOn ? "" : "off"}`} onClick={p.onToggleMic} title={p.micOn ? "Turn off mic" : "Turn on mic"}>
            {p.micOn ? <MicIcon /> : <MicOffIcon />}
          </button>
          <button className={`mbtn ${p.camOn ? "" : "off"}`} onClick={p.onToggleCam} title={p.camOn ? "Turn off camera" : "Turn on camera"}>
            {p.camOn ? <CamIcon /> : <CamOffIcon />}
          </button>
          <button className={`mbtn ${p.handsFree ? "lit" : ""}`} onClick={p.onToggleHandsFree} title="Hands-free: auto-send when you pause">
            <HandsIcon />
          </button>
          <button className="mbtn" onClick={p.onRepeat} title="Repeat the question"><RepeatIcon /></button>
          <button className="mbtn end" onClick={p.onEnd} title="Leave and see your verdict"><EndIcon size={26} /></button>
        </div>
        <div className="mbar-right">
          <button className={`mlink ${panelOpen ? "on" : ""}`} onClick={() => setPanelOpen(!panelOpen)}>{p.panelTitle}</button>
        </div>
      </footer>
    </div>
  );
}
