import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { t } from "../../i18n";
import { friendlyError } from "../../lib/errors";
import { micFix } from "./textfix";

interface SpeechResult { isFinal: boolean; 0: { transcript: string } }
interface SpeechEvent { resultIndex: number; results: ArrayLike<SpeechResult> }
interface Recognition {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((ev: SpeechEvent) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void; stop(): void;
}
type RecognitionCtor = new () => Recognition;
type MicWindow = Window & { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor; webkitAudioContext?: typeof AudioContext };

interface Seg {
  chunks: Blob[]; text: string; final: boolean; speech: boolean;
  quietSince: number; start: number; lastInterim: number;
  rec: MediaRecorder; mime: string;
}

export interface MicOptions {
  getText(): string;
  setText(t: string): void;
  onChange(): void; // called when a recording ends and the input should regain focus
  toast(t: string): void;
}

const PAUSE_MS = 700, INTERIM_MS = 1500, MAX_SEG_MS = 25000;

// Local Whisper first (interim text every ~1.5 s, a segment is finalised after ~0.7 s of silence);
// if Whisper is missing or fails, the browser's own SpeechRecognition is used.
export function useMic(opts: MicOptions) {
  // Recognition callbacks run long after the render that started them; they read the latest options through this ref.
  const optsRef = useRef(opts);
  useLayoutEffect(() => { optsRef.current = opts; });
  const Rec = (window as MicWindow).SpeechRecognition ?? (window as MicWindow).webkitSpeechRecognition;
  const [whisper, setWhisperState] = useState(false);
  const [shown, setShown] = useState(!!Rec); // once shown, the button stays shown (as in the old UI)
  const [listening, setListening] = useState(false);
  const [busy, setBusyState] = useState(false);
  const whisperRef = useRef(false);
  const busyRef = useRef(false);
  const alive = useRef(true);
  const dropped = useRef(false);
  const base = useRef("");
  const done = useRef("");
  const recRef = useRef<Recognition | null>(null);
  const wStop = useRef<(() => void) | null>(null);

  const setWhisper = (v: boolean) => { whisperRef.current = v; setWhisperState(v); if (v) setShown(true); };
  const setBusy = (v: boolean) => { busyRef.current = v; setBusyState(v); };

  const stop = useCallback(() => {
    dropped.current = true;
    recRef.current?.stop();
    wStop.current?.();
  }, []);

  useEffect(() => {
    alive.current = true;
    if (navigator.mediaDevices && window.MediaRecorder) {
      fetch("/api/stt?warm=1").then(r => r.json()).then(j => { if (alive.current) setWhisper(!!j.available); }).catch(() => {});
    }
    return () => { alive.current = false; stop(); };
  }, [stop]);

  const startBase = () => {
    dropped.current = false;
    done.current = "";
    base.current = optsRef.current.getText();
    if (base.current && base.current.slice(-1) !== " ") base.current += " ";
  };

  async function startWhisper() {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    } catch {
      optsRef.current.toast(t("shell.mic.denied"));
      return;
    }
    if (!alive.current) { stream.getTracks().forEach(t => t.stop()); return; }
    startBase();
    const type = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/webm"].find(t => MediaRecorder.isTypeSupported(t)) ?? "";
    const AC = window.AudioContext ?? (window as MicWindow).webkitAudioContext!;
    const ctx = new AC(), an = ctx.createAnalyser();
    an.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(an);
    const pcm = new Float32Array(an.fftSize);
    const segs: Seg[] = [];
    let cur: Seg, floor = 0.004, live = true, interimBusy = false, failed = false;

    const render = () => {
      if (dropped.current) return;
      optsRef.current.setText(base.current + micFix(segs.map(g => g.text).filter(t => t).join(" ")));
    };
    const post = (g: Seg, fast: boolean) =>
      fetch("/api/transcribe" + (fast ? "?interim=1" : ""), { method: "POST", headers: { "Content-Type": g.mime }, body: new Blob(g.chunks, { type: g.mime }) })
        .then(r => r.json().catch(() => ({})).then(j => {
          if (!r.ok) throw new Error(friendlyError(j.error || "", r.status).message);
          return String(j.text || "").trim();
        }));
    const fail = (err: Error) => {
      if (failed) return;
      failed = true;
      setWhisper(false);
      optsRef.current.toast(t("shell.mic.whisperFailed", { error: err.message }));
      end();
    };
    const checkDone = () => {
      if (live || !segs.every(g => g.final)) return;
      setBusy(false);
      optsRef.current.onChange();
    };
    const finalize = (g: Seg) => {
      if (!g.speech || dropped.current || failed || !g.chunks.length) {
        g.final = true;
        if (!g.speech) g.text = "";
        checkDone();
        return;
      }
      post(g, false).then(t => { g.text = t; }).catch(fail).then(() => { g.final = true; render(); checkDone(); });
    };
    const newSeg = () => {
      const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      const g: Seg = { chunks: [], text: "", final: false, speech: false, quietSince: 0, start: Date.now(), lastInterim: Date.now(), rec, mime: (rec.mimeType || type || "audio/webm").split(";")[0] };
      rec.ondataavailable = ev => { if (ev.data && ev.data.size) g.chunks.push(ev.data); };
      rec.onstop = () => finalize(g);
      rec.start(250);
      segs.push(g);
      return g;
    };
    const cut = () => {
      const old = cur;
      cur = newSeg();
      if (old.rec.state !== "inactive") old.rec.stop();
    };
    const tick = () => {
      if (!live) return;
      an.getFloatTimeDomainData(pcm);
      let sum = 0;
      for (let i = 0; i < pcm.length; i++) sum += pcm[i] * pcm[i];
      const rms = Math.sqrt(sum / pcm.length), now = Date.now(), loud = rms > Math.max(0.012, floor * 3);
      if (!loud) floor = floor * 0.95 + rms * 0.05;
      if (loud) { cur.speech = true; cur.quietSince = 0; } else if (cur.speech && !cur.quietSince) cur.quietSince = now;
      if (cur.speech && ((cur.quietSince && now - cur.quietSince >= PAUSE_MS) || now - cur.start >= MAX_SEG_MS)) { cut(); return; }
      if (cur.speech && !interimBusy && now - cur.lastInterim >= INTERIM_MS && cur.chunks.length) {
        const g = cur;
        g.lastInterim = now;
        interimBusy = true;
        post(g, true).then(t => { if (!g.final && t) { g.text = t; render(); } }).catch(() => {}).then(() => { interimBusy = false; });
      }
    };
    // Not const: end() is set up (and may be called) before the interval starts.
    // eslint-disable-next-line prefer-const
    let timer: number | undefined;
    function end() {
      if (!live) return;
      live = false;
      wStop.current = null;
      clearInterval(timer);
      setListening(false);
      if (cur && cur.rec.state !== "inactive") cur.rec.stop();
      stream.getTracks().forEach(t => t.stop());
      ctx.close().catch(() => {});
      if (!dropped.current && !failed && segs.some(g => !g.final)) setBusy(true);
      checkDone();
    }
    wStop.current = end;
    cur = newSeg();
    timer = window.setInterval(tick, 100);
    setListening(true);
  }

  const startBrowser = () => {
    if (!Rec) { optsRef.current.toast(t("shell.mic.unavailable")); return; }
    startBase();
    const rec = new Rec();
    // TODO: should follow the UI language (see i18n localeTag) once more than one language exists.
    rec.lang = "tr-TR";
    rec.interimResults = true;
    rec.continuous = true;
    rec.onresult = ev => {
      if (dropped.current) return;
      let interim = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const r = ev.results[i];
        if (r.isFinal) done.current += r[0].transcript; else interim += r[0].transcript;
      }
      optsRef.current.setText(base.current + micFix(done.current + interim));
    };
    rec.onerror = ev => {
      if (ev.error === "no-speech" || ev.error === "aborted") return;
      if (ev.error === "not-allowed" || ev.error === "service-not-allowed") optsRef.current.toast(t("shell.mic.denied"));
      else optsRef.current.toast(t("shell.mic.unrecognized", { error: ev.error }));
    };
    rec.onend = () => { recRef.current = null; setListening(false); optsRef.current.onChange(); };
    recRef.current = rec;
    try { rec.start(); setListening(true); } catch { recRef.current = null; optsRef.current.toast(t("shell.mic.startFailed")); }
  };

  const toggle = () => {
    if (busyRef.current) return;
    if (wStop.current) { wStop.current(); return; }
    if (recRef.current) { stop(); return; }
    if (whisperRef.current) { void startWhisper(); return; }
    startBrowser();
  };

  return { visible: shown, listening, busy, whisper, toggle, stop };
}
