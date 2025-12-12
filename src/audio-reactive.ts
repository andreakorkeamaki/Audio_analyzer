export type SignalKey = "level" | "bass" | "mid" | "treble";

const DEFAULT_BANDS = {
  bass: [20, 160],
  mid: [160, 2000],
  treble: [2000, 10000],
} as const;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export class AudioReactive {
  audioCtx: AudioContext | null = null;
  analyser: AnalyserNode | null = null;
  source: MediaElementAudioSourceNode | null = null;
  audioEl: HTMLAudioElement | null = null;

  freqData: Uint8Array | null = null;
  timeData: Uint8Array | null = null;

  spectrum: number[] = [];
  level = 0;
  bass = 0;
  mid = 0;
  treble = 0;
  isReady = false;
  isPlaying = false;

  private smooth(current: number, target: number, factor = 0.2) {
    return current + (target - current) * factor;
  }

  initFromAudioElement(audioEl: HTMLAudioElement) {
    this.audioEl = audioEl;
    if (!this.audioCtx) {
      this.audioCtx = new AudioContext();
    }

    if (!this.analyser) {
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0.85;
    }

    if (!this.source) {
      this.source = this.audioCtx.createMediaElementSource(audioEl);
      this.source.connect(this.analyser!);
      this.analyser!.connect(this.audioCtx.destination);
    }

    this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
    this.timeData = new Uint8Array(this.analyser.fftSize);
    this.spectrum = new Array(this.analyser.frequencyBinCount).fill(0);
    this.isReady = true;
  }

  setFile(file: File) {
    if (!this.audioEl) {
      throw new Error("Audio element not initialized");
    }
    const url = URL.createObjectURL(file);
    this.audioEl.src = url;
    this.audioEl.load();
    this.isReady = true;
  }

  async togglePlay() {
    if (!this.audioEl) return;
    if (this.audioCtx?.state === "suspended") {
      await this.audioCtx.resume();
    }
    if (this.audioEl.paused) {
      await this.audioEl.play();
    } else {
      this.audioEl.pause();
    }
    this.isPlaying = !this.audioEl.paused;
  }

  private bandEnergy(minHz: number, maxHz: number) {
    if (!this.analyser || !this.freqData || !this.audioCtx) return 0;
    const nyquist = this.audioCtx.sampleRate / 2;
    const freqStep = nyquist / this.freqData.length;
    const start = Math.max(0, Math.floor(minHz / freqStep));
    const end = Math.min(this.freqData.length - 1, Math.ceil(maxHz / freqStep));
    if (end <= start) return 0;

    let sum = 0;
    let count = 0;
    for (let i = start; i <= end; i += 1) {
      sum += this.freqData[i] / 255;
      count += 1;
    }
    return count ? sum / count : 0;
  }

  update() {
    if (!this.isReady || !this.analyser || !this.freqData || !this.timeData) {
      return;
    }

    this.analyser.getByteFrequencyData(this.freqData);
    for (let i = 0; i < this.freqData.length; i += 1) {
      this.spectrum[i] = this.freqData[i] / 255;
    }

    this.analyser.getByteTimeDomainData(this.timeData);
    let sumSquares = 0;
    for (let i = 0; i < this.timeData.length; i += 1) {
      const centered = (this.timeData[i] - 128) / 128;
      sumSquares += centered * centered;
    }
    const rms = clamp01(Math.sqrt(sumSquares / this.timeData.length));
    this.level = this.smooth(this.level, rms);

    const bassEnergy = clamp01(
      this.bandEnergy(DEFAULT_BANDS.bass[0], DEFAULT_BANDS.bass[1]),
    );
    const midEnergy = clamp01(
      this.bandEnergy(DEFAULT_BANDS.mid[0], DEFAULT_BANDS.mid[1]),
    );
    const trebleEnergy = clamp01(
      this.bandEnergy(DEFAULT_BANDS.treble[0], DEFAULT_BANDS.treble[1]),
    );

    this.bass = this.smooth(this.bass, bassEnergy);
    this.mid = this.smooth(this.mid, midEnergy);
    this.treble = this.smooth(this.treble, trebleEnergy);
    this.isPlaying = !!this.audioEl && !this.audioEl.paused;
  }
}
