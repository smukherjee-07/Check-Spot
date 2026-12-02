import type { AlarmSettings, AlarmTone } from './reminderTypes.ts';

type AudioContextConstructor = typeof AudioContext;
type PlayingSource = AudioBufferSourceNode | OscillatorNode;

export class AlarmEngine {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private sources = new Set<PlayingSource>();
  private cleanupNodes = new Map<PlayingSource, AudioNode[]>();
  private cycleTimer: number | null = null;
  private previewTimer: number | null = null;
  private playing = false;
  private generation = 0;
  private unlocked = false;
  private startPromise: Promise<void> | null = null;

  private audioContextConstructor(): AudioContextConstructor {
    const ctor = window.AudioContext;
    if (!ctor) throw new Error('Web Audio is unavailable in this browser.');
    return ctor;
  }

  private getContext(): AudioContext {
    if (!this.context || this.context.state === 'closed') {
      const Context = this.audioContextConstructor();
      this.context = new Context();
      this.master = this.context.createGain();
      this.master.gain.value = 0.65;
      this.master.connect(this.context.destination);
    }
    return this.context;
  }

  isPlaying(): boolean { return this.playing || this.startPromise !== null; }
  isReady(): boolean { return this.context?.state === 'running'; }

  async prepare(): Promise<void> {
    if (this.unlocked) return;
    try {
      const context = this.getContext();
      await context.resume();
      this.unlocked = context.state === 'running';
    } catch {
      // A later user gesture or playback attempt may unlock audio.
    }
  }

  async unlockFromUserGesture(): Promise<void> {
    const context = this.getContext();
    await context.resume();
    this.unlocked = context.state === 'running';
    if (!this.unlocked) throw new Error('The browser did not enable alarm audio. Check the site sound settings and try again.');
  }

  async validateCustomSound(blob: Blob): Promise<void> {
    if (!blob.size) throw new Error('The audio file is empty.');
    const context = this.getContext();
    try {
      await context.decodeAudioData(await blob.arrayBuffer());
    } catch {
      throw new Error('This audio file could not be decoded by the browser.');
    }
  }

  async preview(settings: AlarmSettings, customSound?: Blob): Promise<void> {
    await this.play(settings, customSound);
    this.previewTimer = window.setTimeout(() => this.stop(), 2500);
  }

  async play(settings: AlarmSettings, customSound?: Blob): Promise<void> {
    if (this.startPromise) return this.startPromise;
    this.stop();
    this.startPromise = this.startPlayback(settings, customSound);
    const start = this.startPromise;
    try { await start; } finally { if (this.startPromise === start) this.startPromise = null; }
  }

  async playFromUserGesture(settings: AlarmSettings, customSound?: Blob): Promise<void> {
    this.stop();
    await this.play(settings, customSound);
  }

  private async startPlayback(settings: AlarmSettings, customSound?: Blob): Promise<void> {
    const generation = this.generation;
    const context = this.getContext();
    await context.resume();
    if (!this.master || generation !== this.generation) return;
    if (context.state !== 'running') throw new Error('Alarm audio is paused by the browser. Tap Enable alarm sound to start playback.');
    this.master.gain.setTargetAtTime(Math.max(0, Math.min(1, settings.volume)), context.currentTime, 0.02);
    this.playing = true;

    if (settings.tone === 'custom' && customSound) {
      try {
        const buffer = await context.decodeAudioData(await customSound.arrayBuffer());
        if (generation !== this.generation || !this.master) return;
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        source.connect(this.master);
        this.track(source);
        source.start();
        return;
      } catch {
        // A legacy or newly corrupted Blob falls through to a built-in tone.
      }
    }
    const tone: AlarmTone = settings.tone === 'custom' ? 'classic' : settings.tone;
    this.playToneCycle(tone, generation);
  }

  setVolume(volume: number): void {
    if (!this.context || !this.master) return;
    this.master.gain.setTargetAtTime(Math.max(0, Math.min(1, volume)), this.context.currentTime, 0.025);
  }

  stop(): void {
    this.generation += 1;
    this.playing = false;
    this.startPromise = null;
    if (this.cycleTimer !== null) window.clearTimeout(this.cycleTimer);
    if (this.previewTimer !== null) window.clearTimeout(this.previewTimer);
    this.cycleTimer = null;
    this.previewTimer = null;
    for (const source of this.sources) {
      try { source.stop(); } catch { /* A source may have ended naturally. */ }
      try { source.disconnect(); } catch { /* Already disconnected. */ }
      for (const node of this.cleanupNodes.get(source) ?? []) {
        try { node.disconnect(); } catch { /* Already disconnected. */ }
      }
    }
    this.sources.clear();
    this.cleanupNodes.clear();
  }

  async dispose(): Promise<void> {
    this.stop();
    const context = this.context;
    this.context = null;
    this.master = null;
    this.unlocked = false;
    if (context && context.state !== 'closed') await context.close();
  }

  private track(source: PlayingSource, ...connectedNodes: AudioNode[]): void {
    this.sources.add(source);
    this.cleanupNodes.set(source, connectedNodes);
    source.onended = () => {
      this.sources.delete(source);
      this.cleanupNodes.delete(source);
      try { source.disconnect(); } catch { /* Already disconnected. */ }
      for (const node of connectedNodes) {
        try { node.disconnect(); } catch { /* Already disconnected. */ }
      }
    };
  }

  private playToneCycle(tone: Exclude<AlarmTone, 'custom'>, generation: number): void {
    if (!this.playing || generation !== this.generation) return;
    const context = this.getContext();
    if (tone === 'classic') this.beep([880, 660], 0.22);
    else if (tone === 'digital') this.beep([1175], 0.11);
    else if (tone === 'chime') this.beep([523, 659, 784], 0.28);
    else if (tone === 'siren') this.sweep();
    else this.pulse();
    this.cycleTimer = window.setTimeout(() => this.playToneCycle(tone, generation), 950);
    void context;
  }

  private beep(frequencies: number[], duration: number): void {
    const context = this.getContext();
    const master = this.master;
    if (!master) return;
    frequencies.forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const start = context.currentTime + index * (duration + 0.035);
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(frequency, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.7, start + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      oscillator.connect(gain);
      gain.connect(master);
      this.track(oscillator, gain);
      oscillator.start(start);
      oscillator.stop(start + duration + 0.01);
    });
  }

  private sweep(): void {
    const context = this.getContext();
    if (!this.master) return;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const start = context.currentTime;
    oscillator.type = 'sawtooth';
    oscillator.frequency.setValueAtTime(520, start);
    oscillator.frequency.linearRampToValueAtTime(980, start + 0.38);
    oscillator.frequency.linearRampToValueAtTime(520, start + 0.76);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.48, start + 0.04);
    gain.gain.setValueAtTime(0.48, start + 0.72);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.78);
    oscillator.connect(gain);
    gain.connect(this.master);
    this.track(oscillator, gain);
    oscillator.start(start);
    oscillator.stop(start + 0.8);
  }

  private pulse(): void {
    const context = this.getContext();
    if (!this.master) return;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const start = context.currentTime;
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(440, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(0.34, start + 0.12);
    gain.gain.linearRampToValueAtTime(0.0001, start + 0.72);
    oscillator.connect(gain);
    gain.connect(this.master);
    this.track(oscillator, gain);
    oscillator.start(start);
    oscillator.stop(start + 0.75);
  }
}

export const alarmEngine = new AlarmEngine();
