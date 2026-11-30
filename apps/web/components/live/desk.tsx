"use client";

import { Button, Select, cn } from "@auvyra/ui";
import { ArrowLeftRight, CircleDot, FolderOpen, Headphones, ListMusic, LogOut, Mic, Plus, Radio, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { signOut } from "@/app/dashboard/actions";
import { LIVE_BITRATES, type LiveBridgeStatus, type LiveBridgeTarget } from "@/lib/live-bridge";
import { CART_KEYS, CART_SLOTS, MOST_CART_BYTES, clearCart, loadCarts, saveCart } from "@/lib/live/carts";
import { LiveEngine, STRIPS, type DeckId, type Levels, type StripId, type StripTone } from "@/lib/live/engine";
import { clock, shouldStartNext, titleFromFile } from "@/lib/live/math";
import type { DeskOptions } from "@/lib/live/options";
import { CartWall, ChannelStrip, Deck, Meter, Panel, Toggle, ToneSlider, type CartView, type DeckView } from "./desk-parts";

type Phase = "idle" | "starting" | "connecting" | "live" | "reconnecting" | "stopping";
type MicId = "mic1" | "mic2";

const STRIP_NAMES: Record<StripId, string> = { mic1: "Mic 1", mic2: "Mic 2", computer: "Computer", deckA: "Deck A", deckB: "Deck B", carts: "Jingles" };
const SILENT: Levels = { strips: { mic1: -100, mic2: -100, computer: -100, deckA: -100, deckB: -100, carts: -100 }, left: -100, right: -100, ducking: false };
const EMPTY_DECK: DeckView = { name: null, playing: false, time: 0, duration: 0 };
const FLAT: StripTone = { low: 0, mid: 0, high: 0 };

interface MicOptions {
  on: boolean;
  deviceId: string;
  cleanUp: boolean;
  rumbleFilter: boolean;
  compressor: boolean;
}

/** What the presenter set up last time. Kept in this browser profile, on their own computer. */
interface Saved {
  faders: Record<StripId, number>;
  tones: Record<StripId, StripTone>;
  master: number;
  mics: Record<MicId, MicOptions>;
  ducking: number;
  monitor: boolean;
  bitrate: number;
  automix: boolean;
  fadeSeconds: number;
  sendTitles: boolean;
}

const DEFAULTS: Saved = {
  faders: { mic1: 75, mic2: 75, computer: 75, deckA: 75, deckB: 75, carts: 75 },
  tones: { mic1: FLAT, mic2: FLAT, computer: FLAT, deckA: FLAT, deckB: FLAT, carts: FLAT },
  master: 75,
  mics: { mic1: { on: true, deviceId: "", cleanUp: false, rumbleFilter: true, compressor: true }, mic2: { on: false, deviceId: "", cleanUp: false, rumbleFilter: true, compressor: true } },
  ducking: 12,
  monitor: true,
  bitrate: 192,
  automix: true,
  fadeSeconds: 6,
  sendTitles: true,
};

const STORE = "auvyra-live-desk";

function readSaved(): Saved {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? "{}") as Partial<Saved>;
    return {
      ...DEFAULTS,
      ...saved,
      faders: { ...DEFAULTS.faders, ...saved.faders },
      tones: { ...DEFAULTS.tones, ...saved.tones },
      mics: { mic1: { ...DEFAULTS.mics.mic1, ...saved.mics?.mic1 }, mic2: { ...DEFAULTS.mics.mic2, ...saved.mics?.mic2 } },
    };
  } catch {
    return DEFAULTS;
  }
}

const isTyping = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

/**
 * The broadcast desk. Sound is mixed here in the page; the Auvyra Live app carries the mix to the
 * station. This file is the desk's screen and its rules; the sound itself is in lib/live/engine.
 */
export function Desk({
  presenterName,
  stationName,
  timezone,
  someoneLive,
  side,
  options,
  brand,
}: {
  presenterName: string;
  stationName: string;
  timezone: string;
  someoneLive: string | null;
  /** The station panel, or null when the station has switched it off. */
  side: ReactNode;
  /** What the station's owners chose for every presenter's desk. */
  options: DeskOptions;
  brand: { logoUrl: string | null; primary: string; ink: string } | null;
}) {
  // The page is drawn in the browser only, so what was saved can be read straight away.
  const [stored, setSaved] = useState<Saved>(readSaved);
  // The station's choices win over the presenter's own: a part that is switched off stays off,
  // whatever this browser remembered from before.
  const saved: Saved = {
    ...stored,
    bitrate: options.bitrate || stored.bitrate,
    sendTitles: options.trackNames === "choose" ? stored.sendTitles : options.trackNames === "always",
    mics: { ...stored.mics, mic2: { ...stored.mics.mic2, on: options.secondMic && stored.mics.mic2.on } },
  };
  const [levels, setLevels] = useState<Levels>(SILENT);
  const [peak, setPeak] = useState({ left: -100, right: -100 });
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [muted, setMuted] = useState<Record<StripId, boolean>>({ mic1: false, mic2: false, computer: false, deckA: false, deckB: false, carts: false });
  const [computerOn, setComputerOn] = useState(false);
  const [selected, setSelected] = useState<StripId | null>(null);
  const [decks, setDecks] = useState<Record<DeckId, DeckView>>({ deckA: EMPTY_DECK, deckB: EMPTY_DECK });
  const [fader, setFader] = useState(-1);
  const [queue, setQueue] = useState<{ id: number; file: File }[]>([]);
  const [carts, setCarts] = useState<CartView[]>(() => Array.from({ length: CART_SLOTS }, () => ({ name: null, playing: false })));
  const [editingCarts, setEditingCarts] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [problem, setProblem] = useState("");
  const [notice, setNotice] = useState("");
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [sentKb, setSentKb] = useState(0);
  const [recording, setRecording] = useState<"off" | "on" | "saving">("off");
  const [recordedFile, setRecordedFile] = useState("");

  // Reached without a fresh page load, the desk would still be under the last page's rule against
  // microphones. It then loads itself afresh, once, and opens nothing in the meantime.
  const [allowed] = useState(() => (document as Document & { featurePolicy?: { allowsFeature(name: string): boolean } }).featurePolicy?.allowsFeature("microphone") !== false);
  useEffect(() => {
    if (allowed) return sessionStorage.removeItem("auvyra-desk-reloaded");
    if (sessionStorage.getItem("auvyra-desk-reloaded")) return;
    sessionStorage.setItem("auvyra-desk-reloaded", "1");
    window.location.reload();
  }, [allowed]);

  const engineRef = useRef<LiveEngine | null>(null);
  const buffers = useRef<(AudioBuffer | null)[]>(Array.from({ length: CART_SLOTS }, () => null));
  const airRecorder = useRef<MediaRecorder | null>(null);
  const tapeRecorder = useRef<MediaRecorder | null>(null);
  const phaseRef = useRef<Phase>("idle");
  const mixing = useRef(false);
  const nextId = useRef(1);
  const state = useRef({ saved, queue, fader, decks });
  useEffect(() => {
    phaseRef.current = phase;
    state.current = { saved, queue, fader, decks };
  });

  const bridge = typeof window === "undefined" ? undefined : window.auvyraLive;
  const engine = useCallback(() => (engineRef.current ??= new LiveEngine()), []);
  const change = useCallback((patch: Partial<Saved>) => setSaved((current) => ({ ...current, ...patch })), []);

  useEffect(() => {
    try {
      localStorage.setItem(STORE, JSON.stringify(stored));
    } catch {
      // Storage can be full or switched off. The desk still works; it just forgets.
    }
  }, [stored]);

  // Browsers hold sound back until the first click or key. The first one anywhere on the desk starts it.
  useEffect(() => {
    const wake = () => void engine().resume().catch(() => undefined);
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", wake);
    return () => {
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", wake);
    };
  }, [engine]);

  // ---- Settings that go straight to the sound -----------------------------------------------------

  useEffect(() => {
    const desk = engine();
    for (const id of STRIPS) {
      desk.setFader(id, saved.faders[id]);
      desk.setTone(id, saved.tones[id]);
      desk.setMuted(id, muted[id]);
    }
    desk.setMaster(saved.master);
    desk.setDucking(saved.ducking);
    desk.setMonitor(saved.monitor);
    desk.setCrossfader(fader);
    for (const id of ["mic1", "mic2"] as const) desk.setMicProcessing(id, saved.mics[id]);
    // "saved" is rebuilt on every draw; what it is made from is what matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, stored, options, muted, fader]);

  // ---- Microphones --------------------------------------------------------------------------------

  const mic1 = saved.mics.mic1;
  const mic2 = saved.mics.mic2;
  useEffect(() => {
    const desk = engine();
    let cancelled = false;
    if (!mic1.on || !allowed) return desk.closeMic("mic1");
    desk
      .openMic("mic1", mic1.deviceId, mic1.cleanUp)
      .then((found) => !cancelled && setDevices(found))
      .catch(() => !cancelled && setProblem("Mic 1 could not be opened. Check it is plugged in, and that Windows lets apps use the microphone (Settings, Privacy & security, Microphone)."));
    return () => {
      cancelled = true;
    };
  }, [engine, allowed, mic1.on, mic1.deviceId, mic1.cleanUp]);
  useEffect(() => {
    const desk = engine();
    let cancelled = false;
    if (!mic2.on || !allowed) return desk.closeMic("mic2");
    desk
      .openMic("mic2", mic2.deviceId, mic2.cleanUp)
      .then((found) => !cancelled && setDevices(found))
      .catch(() => !cancelled && setProblem("Mic 2 could not be opened. Choose which microphone it is under Tone."));
    return () => {
      cancelled = true;
    };
  }, [engine, allowed, mic2.on, mic2.deviceId, mic2.cleanUp]);

  const setMic = (id: MicId, patch: Partial<MicOptions>) => change({ mics: { ...saved.mics, [id]: { ...saved.mics[id], ...patch } } });

  async function toggleComputer(on: boolean) {
    const desk = engine();
    setProblem("");
    if (!on) {
      desk.closeComputer();
      return setComputerOn(false);
    }
    try {
      await desk.resume();
      await desk.openComputer();
      setComputerOn(true);
    } catch {
      setComputerOn(false);
      setProblem("This computer's sound could not be captured.");
    }
  }

  // ---- Meters, clocks and what the decks are doing -------------------------------------------------

  useEffect(() => {
    let held = { left: -100, right: -100 };
    let heldAt = 0;
    const timer = setInterval(() => {
      const read = engineRef.current?.levels();
      if (!read) return;
      setLevels(read);
      const at = performance.now();
      // The loudest moment stays on the meter for a second and a half, so a peak is not missed.
      if (read.left > held.left || read.right > held.right || at - heldAt > 1500) {
        held = { left: Math.max(read.left, at - heldAt > 1500 ? -100 : held.left), right: Math.max(read.right, at - heldAt > 1500 ? -100 : held.right) };
        heldAt = at;
        setPeak(held);
      }
    }, 70);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);

  const names = useRef<Record<DeckId, string | null>>({ deckA: null, deckB: null });
  const readDecks = useCallback(() => {
    const desk = engineRef.current;
    if (!desk) return;
    const view = (id: DeckId): DeckView => {
      const element = desk.deck(id);
      return { name: names.current[id], playing: !element.paused && !element.ended, time: element.currentTime || 0, duration: element.duration || 0 };
    };
    setDecks({ deckA: view("deckA"), deckB: view("deckB") });
  }, []);

  const announce = useCallback(
    (name: string) => {
      if (state.current.saved.sendTitles && phaseRef.current === "live") void bridge?.setTitle?.(titleFromFile(name));
    },
    [bridge],
  );

  const loadDeck = useCallback(
    (id: DeckId, file: File) => {
      engine().load(id, file);
      names.current[id] = file.name;
      readDecks();
    },
    [engine, readDecks],
  );

  const playDeck = useCallback(
    async (id: DeckId) => {
      const desk = engine();
      await desk.resume();
      await desk.deck(id).play().catch(() => setProblem("That file could not be played. Try an MP3, WAV, FLAC, OGG or M4A."));
      if (names.current[id]) announce(names.current[id]);
      readDecks();
    },
    [engine, announce, readDecks],
  );

  /** Slides the crossfader to one side over a few seconds, as a hand would. */
  const slideTo = useCallback((target: -1 | 1, seconds: number, after?: () => void) => {
    const from = state.current.fader;
    const started = performance.now();
    mixing.current = true;
    const step = () => {
      const progress = Math.min(1, (performance.now() - started) / (seconds * 1000));
      setFader(from + (target - from) * progress);
      if (progress < 1) return void requestAnimationFrame(step);
      mixing.current = false;
      after?.();
    };
    requestAnimationFrame(step);
  }, []);

  // The automix: near the end of a track, the next one starts on the other deck and the fader crosses over.
  useEffect(() => {
    const timer = setInterval(() => {
      readDecks();
      const desk = engineRef.current;
      const { saved: settings, queue: waiting } = state.current;
      if (!desk || !settings.automix || mixing.current) return;
      for (const id of ["deckA", "deckB"] as const) {
        const other: DeckId = id === "deckA" ? "deckB" : "deckA";
        const playing = desk.deck(id);
        const idle = desk.deck(other);
        if (playing.paused || !idle.paused || !shouldStartNext(playing.currentTime, playing.duration, settings.fadeSeconds)) continue;
        if (!names.current[other] || idle.ended || idle.currentTime > 0.5) {
          const next = waiting[0];
          if (!next) continue;
          setQueue((current) => current.filter((item) => item.id !== next.id));
          loadDeck(other, next.file);
        }
        void playDeck(other);
        slideTo(other === "deckA" ? -1 : 1, settings.fadeSeconds, () => {
          desk.eject(id);
          names.current[id] = null;
          readDecks();
        });
        break;
      }
    }, 400);
    return () => clearInterval(timer);
  }, [readDecks, loadDeck, playDeck, slideTo]);

  function toggleDeck(id: DeckId) {
    const element = engine().deck(id);
    if (element.paused) void playDeck(id);
    else element.pause();
    readDecks();
  }

  function addToQueue(files: FileList | File[]) {
    const tracks = [...files].filter((file) => file.type.startsWith("audio/") || /\.(mp3|wav|flac|ogg|m4a|aac|opus)$/i.test(file.name));
    if (tracks.length === 0) return;
    setQueue((current) => [...current, ...tracks.map((file) => ({ id: nextId.current++, file }))]);
  }

  /** Starts the first waiting track on a free deck, for a presenter who just wants music playing. */
  function startQueue() {
    const next = queue[0];
    if (!next) return;
    const free: DeckId = decks.deckA.playing ? "deckB" : "deckA";
    setQueue((current) => current.slice(1));
    loadDeck(free, next.file);
    setFader(free === "deckA" ? -1 : 1);
    void playDeck(free);
  }

  // ---- Jingles ------------------------------------------------------------------------------------

  useEffect(() => {
    let cancelled = false;
    void loadCarts().then(async (stored) => {
      for (const cart of stored) {
        const buffer = await engine().decode(cart.data.slice(0)).catch(() => null);
        if (cancelled || !buffer) continue;
        buffers.current[cart.slot] = buffer;
        setCarts((current) => current.map((item, slot) => (slot === cart.slot ? { name: cart.name, playing: false } : item)));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [engine]);

  const fireCart = useCallback(
    (slot: number) => {
      const buffer = buffers.current[slot];
      if (!buffer) return;
      const desk = engine();
      void desk.resume();
      const playing = desk.fire(String(slot), buffer, () => setCarts((current) => current.map((item, index) => (index === slot ? { ...item, playing: false } : item))));
      setCarts((current) => current.map((item, index) => (index === slot ? { ...item, playing } : item)));
    },
    [engine],
  );

  async function loadCart(slot: number, file: File) {
    if (file.size > MOST_CART_BYTES) return setProblem("That file is too big for a jingle pad (30 MB at most). Load it on a deck.");
    const data = await file.arrayBuffer();
    const buffer = await engine().decode(data.slice(0)).catch(() => null);
    if (!buffer) return setProblem("That file could not be read as sound.");
    const name = titleFromFile(file.name);
    buffers.current[slot] = buffer;
    setCarts((current) => current.map((item, index) => (index === slot ? { name, playing: false } : item)));
    await saveCart({ slot, name, data });
  }

  function removeCart(slot: number) {
    buffers.current[slot] = null;
    setCarts((current) => current.map((item, index) => (index === slot ? { name: null, playing: false } : item)));
    void clearCart(slot);
  }

  // ---- Keys ---------------------------------------------------------------------------------------

  const cough = useCallback(() => setMuted((current) => ({ ...current, mic1: !current.mic1 })), []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey || isTyping(event.target)) return;
      const slot = (CART_KEYS as readonly string[]).indexOf(event.key);
      // Pads the station has switched off must not play from their keys either.
      if (slot >= 0 && options.jingles) {
        event.preventDefault();
        fireCart(slot);
      } else if (event.key.toLowerCase() === "m") {
        event.preventDefault();
        cough();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fireCart, cough, options.jingles]);
  useEffect(() => bridge?.onHotkey?.((key) => key === "mic" && cough()), [bridge, cough]);

  // ---- On air -------------------------------------------------------------------------------------

  useEffect(() => {
    if (!bridge) return;
    return bridge.onStatus((status: LiveBridgeStatus) => {
      if (typeof status.sentKb === "number") setSentKb(status.sentKb);
      if (status.state === "live") {
        if (phaseRef.current !== "live" && phaseRef.current !== "reconnecting") setStartedAt(Date.now());
        setNotice("");
        setPhase("live");
      } else if (status.state === "reconnecting") {
        setNotice(status.message || "The connection dropped. Trying again…");
        setPhase("reconnecting");
      } else if (status.state === "connecting" && phaseRef.current !== "stopping") {
        setPhase("connecting");
      } else if (status.state === "error") {
        setProblem(status.message || "The connection to the station was lost.");
        setNotice("");
        airRecorder.current?.stop();
        airRecorder.current = null;
        setPhase("idle");
      } else if (status.state === "idle" && phaseRef.current !== "starting") {
        setPhase("idle");
      }
    });
  }, [bridge]);

  const recorderFor = (send: (chunk: ArrayBuffer) => void) => {
    const recorder = new MediaRecorder(engine().output, { mimeType: "audio/webm;codecs=opus", audioBitsPerSecond: 256_000 });
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) void event.data.arrayBuffer().then(send);
    };
    recorder.start(200);
    return recorder;
  };

  async function goLive() {
    if (!bridge) return;
    setProblem("");
    setPhase("starting");
    try {
      const response = await fetch("/api/dashboard/live", { method: "POST", cache: "no-store" });
      const body = (await response.json().catch(() => null)) as { connection?: Omit<LiveBridgeTarget, "bitrate">; message?: string } | null;
      if (!response.ok || !body?.connection) throw new Error(body?.message || "The station would not let you go live.");
      await engine().resume();
      const started = await bridge.start({ ...body.connection, bitrate: saved.bitrate });
      if (!started.ok) throw new Error(started.message || "The app could not connect to the station.");
      airRecorder.current = recorderFor((chunk) => bridge.send(chunk));
      const playing = (["deckA", "deckB"] as const).find((id) => state.current.decks[id].playing);
      if (playing && names.current[playing] && saved.sendTitles) void bridge.setTitle?.(titleFromFile(names.current[playing]));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Something went wrong going live.");
      setPhase("idle");
    }
  }

  async function stopLive() {
    setPhase("stopping");
    airRecorder.current?.stop();
    airRecorder.current = null;
    await bridge?.stop();
    setPhase("idle");
  }

  async function toggleRecording() {
    const tape = bridge?.record;
    if (!tape) return;
    if (recording === "on") {
      setRecording("saving");
      tapeRecorder.current?.stop();
      tapeRecorder.current = null;
      // The last piece is handed over a moment after the recorder stops.
      await new Promise((resolve) => setTimeout(resolve, 400));
      const result = await tape.stop();
      setRecording("off");
      if (result.ok && result.file) setRecordedFile(result.file);
      else setProblem(result.message || "The recording could not be saved.");
      return;
    }
    setRecordedFile("");
    await engine().resume();
    const result = await tape.start();
    if (!result.ok) return setProblem(result.message || "The recording could not be started.");
    tapeRecorder.current = recorderFor((chunk) => tape.write(chunk));
    setRecording("on");
  }

  // Everything is let go when the desk closes, so nothing stays on air and no microphone stays open.
  useEffect(
    () => () => {
      airRecorder.current?.stop();
      tapeRecorder.current?.stop();
      void window.auvyraLive?.stop();
      void window.auvyraLive?.record?.stop();
      engineRef.current?.close();
      engineRef.current = null;
    },
    [],
  );

  // ---- The screen ---------------------------------------------------------------------------------

  const onAir = phase === "live" || phase === "reconnecting";
  const busy = phase === "starting" || phase === "connecting" || phase === "stopping";
  const elapsed = onAir ? (now - startedAt) / 1000 : 0;
  const stationTime = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(now);
  const loud = Math.max(peak.left, peak.right);
  const chosen = selected && (selected === "mic1" || selected === "mic2") ? saved.mics[selected] : null;

  const strip = (id: StripId, power?: { on: boolean; onChange: (on: boolean) => void; label: string }) => (
    <ChannelStrip
      key={id}
      name={STRIP_NAMES[id]}
      decibels={levels.strips[id]}
      position={saved.faders[id]}
      muted={muted[id]}
      onFader={(position) => change({ faders: { ...saved.faders, [id]: position } })}
      onMuted={(next) => setMuted((current) => ({ ...current, [id]: next }))}
      power={power}
      selected={selected === id}
      onSelect={() => setSelected(selected === id ? null : id)}
    />
  );

  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground" style={brand ? ({ "--primary": brand.primary, "--primary-foreground": brand.ink, "--ring": brand.primary } as CSSProperties) : undefined}>
      <style>{`.desk-fader{writing-mode:vertical-lr;direction:rtl;width:1.5rem;height:100%}`}</style>

      <header className={cn("sticky top-0 z-30 flex flex-wrap items-center gap-x-5 gap-y-2 border-b px-4 py-3", onAir ? "border-danger/60 bg-danger/15" : "border-border bg-surface")}>
        {/* eslint-disable-next-line @next/next/no-img-element -- the station's own logo, from any address */}
        {brand?.logoUrl && <img src={brand.logoUrl} alt="" className="h-9 w-auto max-w-32 object-contain" />}
        <div className="min-w-0">
          <p className="truncate font-display text-lg leading-tight font-semibold">{stationName}</p>
          <p className="flex flex-wrap items-center gap-x-3 text-xs text-muted">
            <span className="truncate">{presenterName}</span>
            {/* Not while on air: signing out or leaving would cut the broadcast. */}
            <button type="button" disabled={onAir || busy} onClick={() => void signOut()} className="inline-flex items-center gap-1 underline-offset-2 hover:text-foreground hover:underline disabled:opacity-50">
              <LogOut className="size-3" aria-hidden="true" /> Sign out
            </button>
            {bridge?.changeStation && (
              <button type="button" disabled={onAir || busy} onClick={() => bridge.changeStation?.()} className="inline-flex items-center gap-1 underline-offset-2 hover:text-foreground hover:underline disabled:opacity-50">
                <ArrowLeftRight className="size-3" aria-hidden="true" /> Change station
              </button>
            )}
          </p>
        </div>
        <div
          role="status"
          aria-live="polite"
          className={cn("flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm font-bold tracking-[0.12em] uppercase", onAir ? "border-danger bg-danger text-white" : "border-border bg-elevated text-muted")}
        >
          <Radio className="size-4" aria-hidden="true" />
          {phase === "live" ? "On air" : phase === "reconnecting" ? "Reconnecting" : phase === "connecting" || phase === "starting" ? "Connecting" : phase === "stopping" ? "Stopping" : "Off air"}
        </div>
        <dl className="flex items-center gap-5 font-mono tabular-nums">
          <div>
            <dt className="text-[0.625rem] tracking-[0.14em] text-muted uppercase">On air for</dt>
            <dd className="text-xl leading-tight">{clock(elapsed)}</dd>
          </div>
          <div>
            <dt className="text-[0.625rem] tracking-[0.14em] text-muted uppercase">Station time</dt>
            <dd className="text-xl leading-tight">{stationTime}</dd>
          </div>
          {onAir && (
            <div>
              <dt className="text-[0.625rem] tracking-[0.14em] text-muted uppercase">Sent</dt>
              <dd className="text-xl leading-tight">{(sentKb / 1024).toFixed(1)} MB</dd>
            </div>
          )}
        </dl>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {bridge?.record && options.recording && (
            <Toggle pressed={recording === "on"} onChange={() => void toggleRecording()} tone="danger" disabled={recording === "saving"} label={recording === "on" ? "Stop recording" : "Record the show"}>
              <CircleDot className="size-3.5" aria-hidden="true" />
              {recording === "on" ? "Recording" : recording === "saving" ? "Saving…" : "Record"}
            </Toggle>
          )}
          <label className="flex items-center gap-1.5 text-xs text-muted">
            <span className="sr-only">Sound quality</span>
            <Select aria-label="Sound quality" value={saved.bitrate} disabled={onAir || busy || options.bitrate !== 0} title={options.bitrate ? "Set by your station" : undefined} onChange={(event) => change({ bitrate: Number(event.target.value) })} className="h-9 w-28">
              {LIVE_BITRATES.map((rate) => (
                <option key={rate} value={rate}>
                  {rate} kbps
                </option>
              ))}
            </Select>
          </label>
          {onAir || phase === "connecting" ? (
            <Button type="button" variant="destructive" size="lg" onClick={() => void stopLive()}>
              Stop broadcasting
            </Button>
          ) : (
            <Button type="button" size="lg" onClick={() => void goLive()} disabled={busy || !bridge}>
              Go live
            </Button>
          )}
        </div>
      </header>

      {(problem || notice || recordedFile || (someoneLive && !onAir) || !bridge || options.notice) && (
        <div className="grid gap-2 px-4 pt-3">
          {options.notice && <p className="rounded-md border border-primary/40 bg-primary/10 px-3 py-2 text-sm whitespace-pre-line">{options.notice}</p>}
          {!bridge && <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">You can set the desk up and rehearse here, but going live needs the Auvyra Live app for Windows or Mac: a web browser cannot open the connection your station listens on.</p>}
          {someoneLive && !onAir && <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">{someoneLive} is live right now. If you go live too, AzuraCast will refuse you or cut them off, depending on how it is set up.</p>}
          {notice && <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">{notice}</p>}
          {problem && (
            <p role="alert" className="flex items-start justify-between gap-3 rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-sm">
              {problem}
              <button type="button" onClick={() => setProblem("")} className="shrink-0 text-xs underline underline-offset-2">
                Dismiss
              </button>
            </p>
          )}
          {recordedFile && (
            <p className="flex flex-wrap items-center gap-3 rounded-md border border-success/40 bg-success/10 px-3 py-2 text-sm">
              Recording saved.
              <button type="button" onClick={() => bridge?.record?.reveal(recordedFile)} className="inline-flex items-center gap-1 text-xs underline underline-offset-2">
                <FolderOpen className="size-3.5" aria-hidden="true" /> Show it in its folder
              </button>
            </p>
          )}
        </div>
      )}

      <main className={cn("grid flex-1 gap-4 p-4", side && "xl:grid-cols-[minmax(0,1fr)_22rem]")}>
        <div className="grid content-start gap-4">
          <Panel
            title="Mixer"
            action={
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-2 text-xs text-muted">
                  Talkover
                  <Select aria-label="Talkover: how far music drops when you speak" value={saved.ducking} onChange={(event) => change({ ducking: Number(event.target.value) })} className="h-8 w-28">
                    <option value={0}>Off</option>
                    <option value={6}>Gentle</option>
                    <option value={12}>Normal</option>
                    <option value={20}>Strong</option>
                  </Select>
                </label>
                <Toggle pressed={saved.monitor} onChange={(monitor) => change({ monitor })} label="Hear the decks and jingles through this computer">
                  <Headphones className="size-3.5" aria-hidden="true" /> Monitor
                </Toggle>
              </div>
            }
          >
            <div className="flex gap-3 overflow-x-auto pb-1">
              {strip("mic1", { on: mic1.on, onChange: (on) => setMic("mic1", { on }), label: "Mic 1 on or off" })}
              {options.secondMic && strip("mic2", { on: mic2.on, onChange: (on) => setMic("mic2", { on }), label: "Mic 2 on or off" })}
              {options.computerSound && strip("computer", { on: computerOn, onChange: (on) => void toggleComputer(on), label: "This computer's sound on or off" })}
              {options.decks && strip("deckA")}
              {options.decks && strip("deckB")}
              {options.jingles && strip("carts")}
              <div role="group" aria-label="Master" className="ml-auto flex w-28 shrink-0 flex-col items-center gap-2 rounded-lg border border-primary/50 bg-background/50 p-2">
                <p className="text-xs font-semibold">Master</p>
                <p className={cn("rounded px-1.5 text-[0.6875rem] font-semibold", levels.ducking ? "bg-warning/25 text-foreground" : "text-transparent")} aria-hidden={!levels.ducking}>
                  Talkover
                </p>
                <div className="flex h-44 items-stretch gap-1.5">
                  <Meter decibels={levels.left} label="Master left" className="w-3" />
                  <Meter decibels={levels.right} label="Master right" className="w-3" />
                  <input type="range" min={0} max={100} value={saved.master} aria-label="Master fader" onChange={(event) => change({ master: Number(event.target.value) })} onDoubleClick={() => change({ master: 75 })} className="desk-fader accent-primary" />
                </div>
                <p className={cn("font-mono text-xs tabular-nums", loud > -1 ? "font-bold text-danger" : loud > -9 ? "text-warning" : "text-muted")} aria-label="Loudest recent peak">
                  {loud <= -60 ? "silent" : `${loud.toFixed(1)} dB`}
                </p>
                <p className="text-center text-[0.6875rem] leading-tight text-muted">Keep peaks under -3 dB</p>
              </div>
            </div>

            {selected && (
              <div role="group" aria-label={`${STRIP_NAMES[selected]} tone and options`} className="mt-4 grid gap-3 rounded-lg border border-border bg-background/50 p-3 md:grid-cols-2">
                <div className="grid content-start gap-2">
                  <p className="text-xs font-semibold">{STRIP_NAMES[selected]} tone</p>
                  <ToneSlider label="Bass" value={saved.tones[selected].low} onChange={(low) => change({ tones: { ...saved.tones, [selected]: { ...saved.tones[selected], low } } })} />
                  <ToneSlider label="Mid" value={saved.tones[selected].mid} onChange={(mid) => change({ tones: { ...saved.tones, [selected]: { ...saved.tones[selected], mid } } })} />
                  <ToneSlider label="Treble" value={saved.tones[selected].high} onChange={(high) => change({ tones: { ...saved.tones, [selected]: { ...saved.tones[selected], high } } })} />
                  <p className="text-[0.6875rem] text-muted">Double-click a slider or a fader to put it back.</p>
                </div>
                {chosen && (selected === "mic1" || selected === "mic2") && (
                  <div className="grid content-start gap-2">
                    <label className="grid gap-1 text-xs text-muted">
                      <span className="flex items-center gap-1.5 font-semibold text-foreground">
                        <Mic className="size-3.5" aria-hidden="true" /> Which microphone
                      </span>
                      <Select value={chosen.deviceId} onChange={(event) => setMic(selected, { deviceId: event.target.value })}>
                        <option value="">Windows default</option>
                        {devices.map((device) => (
                          <option key={device.deviceId} value={device.deviceId}>
                            {device.label || "Microphone"}
                          </option>
                        ))}
                      </Select>
                    </label>
                    {(
                      [
                        ["rumbleFilter", "Cut rumble", "Removes hum and desk knocks below the voice."],
                        ["compressor", "Even out the voice", "Brings quiet words up and loud ones down."],
                        ["cleanUp", "Reduce background noise", "For a noisy room. It can make a good microphone sound thin."],
                      ] as const
                    ).map(([key, label, hint]) => (
                      <label key={key} className="flex items-start gap-2 text-xs">
                        <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={chosen[key]} onChange={(event) => setMic(selected, { [key]: event.target.checked })} />
                        <span>
                          {label}
                          <span className="block text-muted">{hint}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                )}
                {selected === "computer" && <p className="text-xs text-muted">Anything this computer plays goes to air while this is on, including notification sounds. The Monitor is silenced meanwhile, or the decks would be sent twice.</p>}
              </div>
            )}
            <p className="mt-3 text-[0.6875rem] text-muted">
              <kbd className="rounded border border-border px-1 font-mono">M</kbd> mutes Mic 1 (the cough button){bridge?.onHotkey ? ", and Ctrl+Shift+M does it from any program" : ""}.{options.jingles ? " Keys 1 to 0, - and = play the jingle pads." : ""}
            </p>
          </Panel>

          {options.decks && (
          <Panel
            title="Decks"
            action={
              <div className="flex flex-wrap items-center gap-2">
                <Toggle pressed={saved.automix} onChange={(automix) => change({ automix })} label="Automix: start the next track and cross over by itself">
                  Automix
                </Toggle>
                <label className="flex items-center gap-1.5 text-xs text-muted">
                  Crossfade
                  <Select aria-label="Crossfade length" value={saved.fadeSeconds} onChange={(event) => change({ fadeSeconds: Number(event.target.value) })} className="h-8 w-20">
                    {[2, 4, 6, 8, 12].map((seconds) => (
                      <option key={seconds} value={seconds}>
                        {seconds} s
                      </option>
                    ))}
                  </Select>
                </label>
                {bridge?.setTitle && options.trackNames === "choose" && (
                  <Toggle pressed={saved.sendTitles} onChange={(sendTitles) => change({ sendTitles })} label="Show listeners the track that is playing">
                    Send track names
                  </Toggle>
                )}
              </div>
            }
          >
            <div className="grid gap-3 lg:grid-cols-2">
              {(["deckA", "deckB"] as const).map((id) => (
                <Deck
                  key={id}
                  label={STRIP_NAMES[id]}
                  view={decks[id]}
                  onLoad={(file) => loadDeck(id, file)}
                  onToggle={() => toggleDeck(id)}
                  onCue={() => ((engine().deck(id).currentTime = 0), readDecks())}
                  onSeek={(time) => ((engine().deck(id).currentTime = time), readDecks())}
                  onEject={() => (engine().eject(id), (names.current[id] = null), readDecks())}
                />
              ))}
            </div>
            <label className="mt-3 grid grid-cols-[auto_1fr_auto] items-center gap-3 text-xs font-semibold">
              A
              <input type="range" min={-1} max={1} step={0.01} value={fader} aria-label="Crossfader" aria-valuetext={fader < -0.9 ? "Deck A" : fader > 0.9 ? "Deck B" : "Both decks"} onChange={(event) => setFader(Number(event.target.value))} className="w-full accent-primary" />
              B
            </label>

            <div className="mt-4">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold">
                  <ListMusic className="size-3.5" aria-hidden="true" /> Up next ({queue.length})
                </h3>
                <label className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border px-2.5 text-xs text-muted hover:text-foreground">
                  <Plus className="size-3.5" aria-hidden="true" /> Add tracks
                  <input type="file" accept="audio/*" multiple className="sr-only" onChange={(event) => (event.target.files && addToQueue(event.target.files), (event.target.value = ""))} />
                </label>
                {queue.length > 0 && !decks.deckA.playing && !decks.deckB.playing && (
                  <Button type="button" size="sm" variant="secondary" onClick={startQueue}>
                    Start the music
                  </Button>
                )}
              </div>
              <ol
                aria-label="Tracks up next"
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => (event.preventDefault(), addToQueue(event.dataTransfer.files))}
                className={cn("mt-2 grid max-h-44 gap-1 overflow-y-auto rounded-lg border border-dashed border-border p-2", queue.length === 0 && "text-xs text-muted")}
              >
                {queue.length === 0 && <li>Drop music files here. With Automix on, each one starts as the last one ends.</li>}
                {queue.map((item, index) => (
                  <li key={item.id} className="flex items-center gap-2 rounded-md bg-elevated px-2 py-1 text-xs">
                    <span className="w-5 text-right text-muted tabular-nums">{index + 1}</span>
                    <span className="min-w-0 flex-1 truncate">{titleFromFile(item.file.name)}</span>
                    <button type="button" aria-label={`Remove ${titleFromFile(item.file.name)} from up next`} onClick={() => setQueue((current) => current.filter((entry) => entry.id !== item.id))} className="text-muted hover:text-danger">
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          </Panel>
          )}

          {options.jingles && (
          <Panel
            title="Jingles"
            action={
              <div className="flex items-center gap-2">
                <Button type="button" size="sm" variant="ghost" onClick={() => engine().stopCarts()}>
                  Stop all
                </Button>
                <Toggle pressed={editingCarts} onChange={setEditingCarts} label="Change which sounds are on the pads">
                  Edit pads
                </Toggle>
              </div>
            }
          >
            <CartWall carts={carts} editing={editingCarts} onFire={fireCart} onLoad={(slot, file) => void loadCart(slot, file)} onClear={removeCart} />
            <p className="mt-2 text-[0.6875rem] text-muted">Your sounds are kept on this computer and are here next time. Press a playing pad again to stop it.</p>
          </Panel>
          )}
        </div>

        {side && (
          <aside aria-label="Station" className="grid min-w-0 grid-cols-1 content-start gap-4">
            {side}
          </aside>
        )}
      </main>
    </div>
  );
}
