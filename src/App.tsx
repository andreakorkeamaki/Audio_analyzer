import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { AudioReactive, SignalKey } from "./audio-reactive";

type Curve = "linear" | "pow2" | "sqrt";

type MappingSource =
  | { type: "signal"; key: SignalKey }
  | { type: "bin"; binIndex: number };

type MappingConfig = {
  id: string;
  name: string;
  min: number;
  max: number;
  outMin: number;
  outMax: number;
  source: MappingSource;
  curve: Curve;
};

type MappingLive = {
  value: number;
  sourceValue: number;
};

const defaultMappings: MappingConfig[] = [
  {
    id: "p1",
    name: "Pulse Width",
    min: 0,
    max: 1,
    outMin: 0,
    outMax: 1,
    source: { type: "signal", key: "level" },
    curve: "linear",
  },
  {
    id: "p2",
    name: "Filter Cutoff (Hz)",
    min: 200,
    max: 8000,
    outMin: 200,
    outMax: 8000,
    source: { type: "signal", key: "bass" },
    curve: "pow2",
  },
  {
    id: "p3",
    name: "Reverb Mix",
    min: 0,
    max: 1,
    outMin: 0,
    outMax: 1,
    source: { type: "signal", key: "mid" },
    curve: "sqrt",
  },
  {
    id: "p4",
    name: "Delay Time (s)",
    min: 0.1,
    max: 0.8,
    outMin: 0.1,
    outMax: 0.8,
    source: { type: "signal", key: "treble" },
    curve: "linear",
  },
  {
    id: "p5",
    name: "Visualizer Glow",
    min: 0,
    max: 2,
    outMin: 0,
    outMax: 2,
    source: { type: "bin", binIndex: 4 },
    curve: "linear",
  },
  {
    id: "p6",
    name: "Pan",
    min: -1,
    max: 1,
    outMin: -1,
    outMax: 1,
    source: { type: "bin", binIndex: 32 },
    curve: "linear",
  },
];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function applyCurve(value: number, curve: Curve) {
  const v = clamp01(value);
  if (curve === "pow2") return v * v;
  if (curve === "sqrt") return Math.sqrt(v);
  return v;
}

function getSourceValue(reactive: AudioReactive, source: MappingSource) {
  if (source.type === "signal") {
    return reactive[source.key] ?? 0;
  }
  return reactive.spectrum[source.binIndex] ?? 0;
}

function mapValue(
  reactive: AudioReactive,
  mapping: MappingConfig,
): MappingLive {
  const raw = clamp01(getSourceValue(reactive, mapping.source));
  const curved = applyCurve(raw, mapping.curve);
  const scaled = mapping.outMin + (mapping.outMax - mapping.outMin) * curved;
  const clamped = Math.min(mapping.max, Math.max(mapping.min, scaled));
  return { value: clamped, sourceValue: raw };
}

function formatNumber(value: number) {
  if (Math.abs(value) >= 1000) return value.toFixed(0);
  if (Math.abs(value) >= 10) return value.toFixed(1);
  return value.toFixed(3);
}

function Meter({
  label,
  value,
  accent,
}: {
  label: string;
  value: number;
  accent?: string;
}) {
  return (
    <div className="meter">
      <div className="meter-label">
        <span>{label}</span>
        <span className="meter-value">{value.toFixed(3)}</span>
      </div>
      <div className="meter-bar">
        <div
          className="meter-fill"
          style={{ width: `${clamp01(value) * 100}%`, background: accent }}
        />
      </div>
    </div>
  );
}

export default function App() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const reactiveRef = useRef<AudioReactive>(new AudioReactive());
  const mappingRef = useRef<MappingConfig[]>(defaultMappings);

  const [isReady, setIsReady] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [signals, setSignals] = useState({
    level: 0,
    bass: 0,
    mid: 0,
    treble: 0,
  });
  const [spectrum, setSpectrum] = useState<number[]>([]);
  const [mappings, setMappings] = useState<MappingConfig[]>(defaultMappings);
  const [liveValues, setLiveValues] = useState<MappingLive[]>(
    defaultMappings.map(() => ({ value: 0, sourceValue: 0 })),
  );
  const [copyStatus, setCopyStatus] = useState<string | null>(null);

  useEffect(() => {
    mappingRef.current = mappings;
  }, [mappings]);

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const reactive = reactiveRef.current;
      reactive.update();
      setSignals({
        level: reactive.level,
        bass: reactive.bass,
        mid: reactive.mid,
        treble: reactive.treble,
      });
      setSpectrum([...reactive.spectrum.slice(0, 96)]);
      setIsPlaying(reactive.isPlaying);

      const nextValues = mappingRef.current.map((m) =>
        mapValue(reactive, m),
      );
      setLiveValues(nextValues);

      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const handleFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const audioEl = audioRef.current;
    if (!audioEl) return;

    const reactive = reactiveRef.current;
    reactive.initFromAudioElement(audioEl);
    reactive.setFile(file);
    setIsReady(true);
  };

  const togglePlay = async () => {
    await reactiveRef.current.togglePlay();
    setIsPlaying(reactiveRef.current.isPlaying);
  };

  const handleSourceChange = (id: string, next: string) => {
    setMappings((prev) =>
      prev.map((m) =>
        m.id === id
          ? {
              ...m,
              source:
                next === "bin" ? { type: "bin", binIndex: 0 } : { type: "signal", key: next as SignalKey },
            }
          : m,
      ),
    );
  };

  const handleBinChange = (id: string, binIndex: number) => {
    setMappings((prev) =>
      prev.map((m) =>
        m.id === id && m.source.type === "bin"
          ? { ...m, source: { ...m.source, binIndex: Math.max(0, binIndex) } }
          : m,
      ),
    );
  };

  const handleCurveChange = (id: string, curve: Curve) => {
    setMappings((prev) => prev.map((m) => (m.id === id ? { ...m, curve } : m)));
  };

  const handleOutRangeChange = (
    id: string,
    key: "outMin" | "outMax",
    value: number,
  ) => {
    setMappings((prev) =>
      prev.map((m) => (m.id === id ? { ...m, [key]: value } : m)),
    );
  };

  const copyMapping = async () => {
    const exportConfig = mappings.map(({ id, ...rest }) => rest);
    try {
      await navigator.clipboard.writeText(
        JSON.stringify(exportConfig, null, 2),
      );
      setCopyStatus("Copied mapping JSON to clipboard");
    } catch (err) {
      setCopyStatus("Clipboard not available");
    } finally {
      setTimeout(() => setCopyStatus(null), 1800);
    }
  };

  return (
    <div className="page">
      <header className="hero">
        <div>
          <p className="eyebrow">Audio → Signals → Parameters</p>
          <h1>Audio Reactive Playground</h1>
          <p className="lede">
            Upload an audio file, analyze it in real time, and map the signals
            to parameters with custom ranges and curves.
          </p>
          <div className="controls">
            <label className="file-upload">
              <input
                type="file"
                accept="audio/*"
                onChange={handleFile}
                aria-label="Upload audio file"
              />
              <span>Upload audio</span>
            </label>
            <button
              className="play-button"
              disabled={!isReady}
              onClick={togglePlay}
            >
              {isPlaying ? "Pause" : "Play"}
            </button>
            <button className="ghost" onClick={copyMapping}>
              Copy mapping JSON
            </button>
            {copyStatus && <span className="hint">{copyStatus}</span>}
          </div>
          <audio ref={audioRef} preload="auto" controls className="audio-el" />
        </div>
      </header>

      <section className="panel">
        <div className="panel-header">
          <h2>Signals</h2>
          <p>Realtime level, band energies, and spectrum bins.</p>
        </div>
        <div className="meters">
          <Meter label="Level" value={signals.level} accent="linear-gradient(90deg,#4ade80,#22c55e)" />
          <Meter label="Bass" value={signals.bass} accent="linear-gradient(90deg,#60a5fa,#3b82f6)" />
          <Meter label="Mid" value={signals.mid} accent="linear-gradient(90deg,#a78bfa,#8b5cf6)" />
          <Meter label="Treble" value={signals.treble} accent="linear-gradient(90deg,#f472b6,#ec4899)" />
        </div>
        <div className="spectrum">
          {spectrum.map((v, i) => (
            <div
              key={i}
              className="spectrum-bar"
              style={{ height: `${clamp01(v) * 100}%` }}
              title={`Bin ${i}: ${v.toFixed(3)}`}
            />
          ))}
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2>Parameter Mapping</h2>
          <p>Select a signal or spectrum bin, tweak ranges, and see the mapped values live.</p>
        </div>
        <div className="mapping-grid">
          {mappings.map((mapping, idx) => {
            const live = liveValues[idx] ?? { value: 0, sourceValue: 0 };
            return (
              <div className="mapping-card" key={mapping.id}>
                <div className="mapping-top">
                  <div>
                    <p className="label">{mapping.name}</p>
                    <p className="sub">
                      Range {mapping.min} → {mapping.max}
                    </p>
                  </div>
                  <div className="mapping-value">
                    {formatNumber(live.value)}
                    <span className="sub"> src {formatNumber(live.sourceValue)}</span>
                  </div>
                </div>
                <div className="mapping-fields">
                  <label>
                    <span>Source</span>
                    <select
                      value={
                        mapping.source.type === "signal"
                          ? mapping.source.key
                          : "bin"
                      }
                      onChange={(e) =>
                        handleSourceChange(mapping.id, e.target.value)
                      }
                    >
                      <option value="level">Level</option>
                      <option value="bass">Bass</option>
                      <option value="mid">Mid</option>
                      <option value="treble">Treble</option>
                      <option value="bin">Spectrum bin</option>
                    </select>
                  </label>
                  {mapping.source.type === "bin" && (
                    <label>
                      <span>Bin index</span>
                      <input
                        type="number"
                        min={0}
                        max={reactiveRef.current.analyser?.frequencyBinCount ?? 1024}
                        value={mapping.source.binIndex}
                        onChange={(e) =>
                          handleBinChange(mapping.id, Number(e.target.value))
                        }
                      />
                    </label>
                  )}
                  <label>
                    <span>Curve</span>
                    <select
                      value={mapping.curve}
                      onChange={(e) =>
                        handleCurveChange(mapping.id, e.target.value as Curve)
                      }
                    >
                      <option value="linear">Linear</option>
                      <option value="pow2">Pow2</option>
                      <option value="sqrt">Sqrt</option>
                    </select>
                  </label>
                  <label>
                    <span>Output min</span>
                    <input
                      type="number"
                      value={mapping.outMin}
                      onChange={(e) =>
                        handleOutRangeChange(mapping.id, "outMin", Number(e.target.value))
                      }
                    />
                  </label>
                  <label>
                    <span>Output max</span>
                    <input
                      type="number"
                      value={mapping.outMax}
                      onChange={(e) =>
                        handleOutRangeChange(mapping.id, "outMax", Number(e.target.value))
                      }
                    />
                  </label>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
