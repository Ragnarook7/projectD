const SPEAKING_RMS_THRESHOLD = 0.022;
const SPEAKING_HOLD_MS = 240;
const METER_INTERVAL_MS = 65;

interface TrackedAudioSource {
  source: MediaStreamAudioSourceNode;
  analyser: AnalyserNode;
  buffer: Uint8Array<ArrayBuffer>;
  lastActiveAt: number;
}

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === "undefined") {
    return null;
  }
  const win = window as Window & { webkitAudioContext?: typeof AudioContext };
  return window.AudioContext ?? win.webkitAudioContext ?? null;
}

function computeNormalizedRms(
  analyser: AnalyserNode,
  buffer: Uint8Array<ArrayBuffer>,
): number {
  analyser.getByteTimeDomainData(buffer);
  let sumSquares = 0;
  for (let i = 0; i < buffer.length; i += 1) {
    const sample = (buffer[i] - 128) / 128;
    sumSquares += sample * sample;
  }
  return Math.sqrt(sumSquares / buffer.length);
}

function setsEqual(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) {
    return false;
  }
  for (const item of a) {
    if (!b.has(item)) {
      return false;
    }
  }
  return true;
}

export class VoiceActivityMonitor {
  private audioContext: AudioContext | null = null;
  private readonly sources = new Map<string, TrackedAudioSource>();
  private timerId: number | null = null;
  private localUserId: string | null = null;
  private localMuted = false;
  private currentSpeaking = new Set<string>();
  private readonly onSpeakingChange: (speakingUserIds: ReadonlySet<string>) => void;

  constructor(onSpeakingChange: (speakingUserIds: ReadonlySet<string>) => void) {
    this.onSpeakingChange = onSpeakingChange;
  }

  private ensureAudioContext(): AudioContext | null {
    if (!this.audioContext) {
      const Ctor = getAudioContextConstructor();
      if (!Ctor) {
        return null;
      }
      this.audioContext = new Ctor();
    }
    if (this.audioContext.state === "suspended") {
      void this.audioContext.resume().catch((err) => {
        console.warn("[vad] AudioContext resume() failed:", err);
      });
    }
    return this.audioContext;
  }

  /**
   * Crée et reprend l'AudioContext dès le clic utilisateur pour éviter
   * le blocage autoplay sur WKWebView / WebKitGTK.
   */
  resumeAudioContext(): void {
    this.ensureAudioContext();
  }

  setLocalStream(userId: string, stream: MediaStream | null, muted: boolean): void {
    this.localUserId = userId;
    this.localMuted = muted;

    if (!stream) {
      this.removeSource(userId);
      return;
    }
    this.attachSource(userId, stream);
  }

  setLocalMuted(muted: boolean): void {
    this.localMuted = muted;
    if (muted && this.localUserId && this.currentSpeaking.has(this.localUserId)) {
      const next = new Set(this.currentSpeaking);
      next.delete(this.localUserId);
      this.currentSpeaking = next;
      this.onSpeakingChange(next);
    }
  }

  addRemoteStream(userId: string, stream: MediaStream): void {
    this.attachSource(userId, stream);
  }

  removeRemoteStream(userId: string): void {
    this.removeSource(userId);
  }

  private attachSource(userId: string, stream: MediaStream): void {
    this.removeSource(userId);
    if (stream.getAudioTracks().length === 0) {
      return;
    }

    const ctx = this.ensureAudioContext();
    if (!ctx) {
      return;
    }

    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.45;
    source.connect(analyser);

    const buffer = new Uint8Array(new ArrayBuffer(analyser.fftSize));
    this.sources.set(userId, {
      source,
      analyser,
      buffer,
      lastActiveAt: 0,
    });
    this.startMeteringIfNeeded();
  }

  private removeSource(userId: string): void {
    const existing = this.sources.get(userId);
    if (existing) {
      existing.source.disconnect();
      existing.analyser.disconnect();
      this.sources.delete(userId);
    }

    if (this.currentSpeaking.has(userId)) {
      const next = new Set(this.currentSpeaking);
      next.delete(userId);
      this.currentSpeaking = next;
      this.onSpeakingChange(next);
    }

    if (this.sources.size === 0) {
      this.stopMetering();
    }
  }

  private startMeteringIfNeeded(): void {
    if (this.timerId !== null || this.sources.size === 0) {
      return;
    }
    this.timerId = window.setInterval(() => {
      this.sampleAll();
    }, METER_INTERVAL_MS);
  }

  private stopMetering(): void {
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  private sampleAll(): void {
    const now = performance.now();
    const nextSpeaking = new Set<string>();

    for (const [userId, tracked] of this.sources.entries()) {
      if (userId === this.localUserId && this.localMuted) {
        tracked.lastActiveAt = 0;
        continue;
      }

      const rms = computeNormalizedRms(tracked.analyser, tracked.buffer);
      if (rms >= SPEAKING_RMS_THRESHOLD) {
        tracked.lastActiveAt = now;
        nextSpeaking.add(userId);
      } else if (now - tracked.lastActiveAt < SPEAKING_HOLD_MS) {
        nextSpeaking.add(userId);
      }
    }

    if (!setsEqual(this.currentSpeaking, nextSpeaking)) {
      this.currentSpeaking = nextSpeaking;
      this.onSpeakingChange(nextSpeaking);
    }
  }

  clearSources(): void {
    this.stopMetering();
    for (const tracked of this.sources.values()) {
      tracked.source.disconnect();
      tracked.analyser.disconnect();
    }
    this.sources.clear();
    this.localUserId = null;
    if (this.currentSpeaking.size > 0) {
      this.currentSpeaking = new Set();
      this.onSpeakingChange(this.currentSpeaking);
    }
  }

  clearAll(): void {
    this.clearSources();
    if (this.audioContext) {
      void this.audioContext.close().catch(() => undefined);
      this.audioContext = null;
    }
  }
}
