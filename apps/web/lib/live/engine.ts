import { crossfade, duckingGain, faderGain, holdVoice, meterFall, toDecibels } from "./math";

/**
 * The desk's sound, in the browser's Web Audio. Every source has a channel strip (tone controls,
 * a fader, a meter); voices and music meet at the master, pass a limiter, and leave as one stream.
 *
 *   mic 1, mic 2 ───────────────────────────────┐
 *   deck A, deck B, carts ──► (monitor) ─┐      ├─► master ─► limiter ─► to air, and the meters
 *   this computer's sound ───────────────┴─► duck ┘
 *
 * Nothing here knows about React or the station: the desk's screen drives it.
 */

export const STRIPS = ["mic1", "mic2", "computer", "deckA", "deckB", "carts"] as const;
export type StripId = (typeof STRIPS)[number];
export type DeckId = "deckA" | "deckB";

export interface StripTone {
  /** Decibels, -12 to 12. */
  low: number;
  mid: number;
  high: number;
}

interface Strip {
  input: GainNode;
  low: BiquadFilterNode;
  mid: BiquadFilterNode;
  high: BiquadFilterNode;
  fader: GainNode;
  analyser: AnalyserNode;
  position: number;
  muted: boolean;
}

interface MicExtras {
  rumble: BiquadFilterNode;
  squeeze: DynamicsCompressorNode;
  stream: MediaStream | null;
  source: MediaStreamAudioSourceNode | null;
}

export interface Levels {
  strips: Record<StripId, number>;
  left: number;
  right: number;
  /** True while a microphone is holding the music down. */
  ducking: boolean;
}

const SAMPLES = 1024;

function peakOf(analyser: AnalyserNode, samples: Float32Array<ArrayBuffer>): number {
  analyser.getFloatTimeDomainData(samples);
  let peak = 0;
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
  return toDecibels(peak);
}

export class LiveEngine {
  readonly context: AudioContext;
  /** What goes to air and to a recording. */
  readonly output: MediaStream;

  private strips = {} as Record<StripId, Strip>;
  private mics = {} as Record<"mic1" | "mic2", MicExtras>;
  private duck: GainNode;
  private monitor: GainNode;
  private master: GainNode;
  private left: AnalyserNode;
  private right: AnalyserNode;
  private samples = new Float32Array(new ArrayBuffer(SAMPLES * 4));
  private decks = {} as Record<DeckId, { element: HTMLAudioElement; blend: GainNode; url: string | null }>;
  private computer: { stream: MediaStream; source: MediaStreamAudioSourceNode } | null = null;
  private playing = new Map<string, AudioBufferSourceNode>();
  private duckDepth = 0;
  private talkingUntil = 0;
  private monitorWanted = true;
  private shown: Levels = { strips: { mic1: -100, mic2: -100, computer: -100, deckA: -100, deckB: -100, carts: -100 }, left: -100, right: -100, ducking: false };
  private shownAt = 0;

  constructor() {
    const context = new AudioContext({ sampleRate: 48_000, latencyHint: "interactive" });
    this.context = context;

    this.master = context.createGain();
    // A limiter: a shout or a hot track is caught here, not clipped at the station.
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -2;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.12;
    const destination = context.createMediaStreamDestination();
    const splitter = context.createChannelSplitter(2);
    this.left = context.createAnalyser();
    this.right = context.createAnalyser();
    this.left.fftSize = this.right.fftSize = SAMPLES;
    this.master.connect(limiter);
    limiter.connect(destination);
    limiter.connect(splitter);
    splitter.connect(this.left, 0);
    splitter.connect(this.right, 1);
    this.output = destination.stream;

    const voices = context.createGain();
    const music = context.createGain();
    const players = context.createGain();
    this.duck = context.createGain();
    this.monitor = context.createGain();
    voices.connect(this.master);
    music.connect(this.duck);
    this.duck.connect(this.master);
    players.connect(music);
    // The presenter hears the decks and carts through this computer. Microphones are never played
    // back, which would howl, and the computer's own sound is already coming out of the speakers.
    players.connect(this.monitor);
    this.monitor.connect(context.destination);

    for (const id of STRIPS) {
      const strip: Strip = {
        input: context.createGain(),
        low: context.createBiquadFilter(),
        mid: context.createBiquadFilter(),
        high: context.createBiquadFilter(),
        fader: context.createGain(),
        analyser: context.createAnalyser(),
        position: 75,
        muted: false,
      };
      strip.low.type = "lowshelf";
      strip.low.frequency.value = 120;
      strip.mid.type = "peaking";
      strip.mid.frequency.value = 1800;
      strip.mid.Q.value = 0.9;
      strip.high.type = "highshelf";
      strip.high.frequency.value = 7000;
      strip.analyser.fftSize = SAMPLES;
      strip.fader.gain.value = faderGain(75);
      strip.low.connect(strip.mid);
      strip.mid.connect(strip.high);
      strip.high.connect(strip.fader);
      strip.fader.connect(strip.analyser);
      strip.fader.connect(id === "mic1" || id === "mic2" ? voices : id === "computer" ? music : players);
      this.strips[id] = strip;
    }

    for (const id of ["mic1", "mic2"] as const) {
      const strip = this.strips[id];
      const rumble = context.createBiquadFilter();
      rumble.type = "highpass";
      rumble.frequency.value = 20;
      const squeeze = context.createDynamicsCompressor();
      squeeze.threshold.value = 0;
      squeeze.ratio.value = 1;
      squeeze.attack.value = 0.005;
      squeeze.release.value = 0.2;
      strip.input.connect(rumble);
      rumble.connect(squeeze);
      squeeze.connect(strip.low);
      this.mics[id] = { rumble, squeeze, stream: null, source: null };
    }
    for (const id of ["computer", "carts"] as const) this.strips[id].input.connect(this.strips[id].low);

    for (const id of ["deckA", "deckB"] as const) {
      const element = new Audio();
      element.preload = "auto";
      const blend = context.createGain();
      context.createMediaElementSource(element).connect(blend);
      blend.connect(this.strips[id].input);
      this.strips[id].input.connect(this.strips[id].low);
      this.decks[id] = { element, blend, url: null };
    }
    this.setCrossfader(0);
  }

  /** Browsers start sound only after a click. Call from one. */
  resume(): Promise<void> {
    return this.context.state === "suspended" ? this.context.resume() : Promise.resolve();
  }

  // ---- Channel strips ----------------------------------------------------------------------------

  private applyFader(id: StripId): void {
    const strip = this.strips[id];
    strip.fader.gain.setTargetAtTime(strip.muted ? 0 : faderGain(strip.position), this.context.currentTime, 0.015);
  }

  setFader(id: StripId, position: number): void {
    this.strips[id].position = position;
    this.applyFader(id);
  }

  setMuted(id: StripId, muted: boolean): void {
    this.strips[id].muted = muted;
    this.applyFader(id);
  }

  setTone(id: StripId, tone: StripTone): void {
    const strip = this.strips[id];
    strip.low.gain.value = tone.low;
    strip.mid.gain.value = tone.mid;
    strip.high.gain.value = tone.high;
  }

  setMaster(position: number): void {
    this.master.gain.setTargetAtTime(faderGain(position), this.context.currentTime, 0.015);
  }

  // ---- Microphones -------------------------------------------------------------------------------

  async openMic(id: "mic1" | "mic2", deviceId: string, cleanUp: boolean): Promise<MediaDeviceInfo[]> {
    this.closeMic(id);
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { deviceId: deviceId ? { exact: deviceId } : undefined, echoCancellation: false, autoGainControl: false, noiseSuppression: cleanUp, channelCount: { ideal: 2 } },
    });
    const source = this.context.createMediaStreamSource(stream);
    source.connect(this.strips[id].input);
    this.mics[id].stream = stream;
    this.mics[id].source = source;
    // A page that has been given a microphone is allowed to start its sound without waiting for a click.
    void this.resume().catch(() => undefined);
    // Names are only given once a microphone has been allowed.
    return (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === "audioinput" && device.deviceId && device.deviceId !== "default" && device.deviceId !== "communications");
  }

  closeMic(id: "mic1" | "mic2"): void {
    const mic = this.mics[id];
    mic.source?.disconnect();
    mic.stream?.getTracks().forEach((track) => track.stop());
    mic.source = null;
    mic.stream = null;
  }

  /** Cuts the rumble below a voice, and evens out loud and quiet speech. */
  setMicProcessing(id: "mic1" | "mic2", options: { rumbleFilter: boolean; compressor: boolean }): void {
    const { rumble, squeeze } = this.mics[id];
    rumble.frequency.value = options.rumbleFilter ? 90 : 20;
    squeeze.threshold.value = options.compressor ? -24 : 0;
    squeeze.ratio.value = options.compressor ? 3.5 : 1;
    squeeze.knee.value = options.compressor ? 12 : 0;
  }

  // ---- This computer's sound ---------------------------------------------------------------------

  async openComputer(): Promise<void> {
    this.closeComputer();
    const stream = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true });
    // The app answers with sound; the picture that comes with it is not wanted.
    stream.getVideoTracks().forEach((track) => track.stop());
    if (stream.getAudioTracks().length === 0) {
      stream.getTracks().forEach((track) => track.stop());
      throw new Error("no sound");
    }
    const source = this.context.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
    source.connect(this.strips.computer.input);
    this.computer = { stream, source };
    this.applyMonitor();
  }

  closeComputer(): void {
    this.computer?.source.disconnect();
    this.computer?.stream.getTracks().forEach((track) => track.stop());
    this.computer = null;
    this.applyMonitor();
  }

  // ---- Monitor -----------------------------------------------------------------------------------

  /** With the computer's sound on air, the decks must not also play out of the speakers: they would be sent twice. */
  private applyMonitor(): void {
    this.monitor.gain.setTargetAtTime(this.monitorWanted && !this.computer ? 1 : 0, this.context.currentTime, 0.02);
  }

  setMonitor(on: boolean): void {
    this.monitorWanted = on;
    this.applyMonitor();
  }

  get monitorBlocked(): boolean {
    return this.computer !== null;
  }

  // ---- Decks -------------------------------------------------------------------------------------

  deck(id: DeckId): HTMLAudioElement {
    return this.decks[id].element;
  }

  load(id: DeckId, file: Blob): void {
    const deck = this.decks[id];
    deck.element.pause();
    if (deck.url) URL.revokeObjectURL(deck.url);
    deck.url = URL.createObjectURL(file);
    deck.element.src = deck.url;
    deck.element.load();
  }

  eject(id: DeckId): void {
    const deck = this.decks[id];
    deck.element.pause();
    deck.element.removeAttribute("src");
    deck.element.load();
    if (deck.url) URL.revokeObjectURL(deck.url);
    deck.url = null;
  }

  /** -1 is all deck A, 1 is all deck B. */
  setCrossfader(position: number): void {
    const { a, b } = crossfade(position);
    this.decks.deckA.blend.gain.setTargetAtTime(a, this.context.currentTime, 0.02);
    this.decks.deckB.blend.gain.setTargetAtTime(b, this.context.currentTime, 0.02);
  }

  // ---- Carts -------------------------------------------------------------------------------------

  decode(data: ArrayBuffer): Promise<AudioBuffer> {
    return this.context.decodeAudioData(data);
  }

  /** Plays a jingle to air. Pressing a playing cart again stops it. Returns whether it is now playing. */
  fire(key: string, buffer: AudioBuffer, ended: () => void): boolean {
    const running = this.playing.get(key);
    if (running) {
      running.stop();
      return false;
    }
    const node = this.context.createBufferSource();
    node.buffer = buffer;
    node.connect(this.strips.carts.input);
    node.onended = () => {
      if (this.playing.get(key) === node) this.playing.delete(key);
      node.disconnect();
      ended();
    };
    this.playing.set(key, node);
    node.start();
    return true;
  }

  stopCarts(): void {
    for (const node of this.playing.values()) node.stop();
  }

  // ---- Talkover and meters -----------------------------------------------------------------------

  /** How many decibels the music drops while a microphone is in use. Zero switches it off. */
  setDucking(depthDecibels: number): void {
    this.duckDepth = depthDecibels;
    if (depthDecibels === 0) this.duck.gain.setTargetAtTime(1, this.context.currentTime, 0.1);
  }

  /** Read a dozen or more times a second: it is also what makes the talkover follow the voice. */
  levels(): Levels {
    const heard = {} as Record<StripId, number>;
    for (const id of STRIPS) heard[id] = peakOf(this.strips[id].analyser, this.samples);
    const now = performance.now();
    const elapsed = this.shownAt ? now - this.shownAt : 0;
    this.shownAt = now;
    const strips = {} as Record<StripId, number>;
    for (const id of STRIPS) strips[id] = meterFall(this.shown.strips[id], heard[id], elapsed);
    // The talkover listens to what is really there now, not to the meter's slow fall.
    this.talkingUntil = holdVoice(Math.max(heard.mic1, heard.mic2), now, this.talkingUntil);
    const ducking = this.duckDepth > 0 && this.talkingUntil > now;
    if (this.duckDepth > 0) {
      // Down quickly so the first word is heard, back up slowly so it is not noticed.
      this.duck.gain.setTargetAtTime(duckingGain(ducking, this.duckDepth), this.context.currentTime, ducking ? 0.06 : 0.45);
    }
    this.shown = { strips, left: meterFall(this.shown.left, peakOf(this.left, this.samples), elapsed), right: meterFall(this.shown.right, peakOf(this.right, this.samples), elapsed), ducking };
    return this.shown;
  }

  /** Everything is let go, so no microphone is left open. */
  close(): void {
    this.closeMic("mic1");
    this.closeMic("mic2");
    this.closeComputer();
    this.stopCarts();
    for (const id of ["deckA", "deckB"] as const) this.eject(id);
    void this.context.close();
  }
}
