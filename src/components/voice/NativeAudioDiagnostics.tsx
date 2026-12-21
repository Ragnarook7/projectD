import {
  MAX_OUTPUT_GAIN,
  MIN_OUTPUT_GAIN,
  type NativeAudioLevelEvent,
} from "../../core/audio/nativeAudio";

interface NativeAudioDiagnosticsProps {
  isRunning: boolean;
  isToggling: boolean;
  error: string | null;
  level: NativeAudioLevelEvent | null;
  vadThreshold: number;
  outputGain: number;
  isMuted: boolean;
  isDeafened: boolean;
  compact?: boolean;
  onToggleLoopback: () => Promise<void>;
  onChangeVadThreshold: (next: number) => void;
  onChangeOutputGain: (next: number) => void;
}

const METER_MAX_RMS = 0.25;

function toMeterPercent(rms: number): number {
  return Math.min(100, Math.max(0, (rms / METER_MAX_RMS) * 100));
}

function formatDbfs(dbfs: number | undefined): string {
  if (dbfs === undefined || !Number.isFinite(dbfs) || dbfs <= -95.5) {
    return "-∞ dBFS";
  }
  return `${dbfs.toFixed(1)} dBFS`;
}

export function NativeAudioDiagnostics({
  isRunning,
  isToggling,
  error,
  level,
  vadThreshold,
  outputGain,
  isMuted,
  isDeafened,
  compact = false,
  onToggleLoopback,
  onChangeVadThreshold,
  onChangeOutputGain,
}: NativeAudioDiagnosticsProps) {
  const rms = isRunning ? (level?.rms ?? 0) : 0;
  const meterPercent = toMeterPercent(rms);
  const thresholdPercent = toMeterPercent(vadThreshold);
  const isSpeaking = isRunning && Boolean(level?.isSpeaking);
  const formatText =
    level && level.sampleRate > 0
      ? level.sampleRate === 48000 && level.channels === 1
        ? "48000 Hz · 1 ch (Opus)"
        : `${level.sampleRate} Hz · ${level.channels} ch → 48000 Hz · 1 ch`
      : "Cible : 48000 Hz · 1 ch (Opus 20 ms)";

  return (
    <div
      className={
        compact
          ? "space-y-2 rounded-lg border border-zinc-800 bg-zinc-950/80 p-2"
          : "space-y-3 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5"
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          disabled={isToggling}
          onClick={() => void onToggleLoopback()}
          className={`cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
            isRunning
              ? "border-rose-500/50 bg-rose-950/60 text-rose-200 hover:bg-rose-900/70"
              : "border-indigo-500/50 bg-indigo-600/90 text-white hover:bg-indigo-500"
          }`}
        >
          {isToggling
            ? "Chargement..."
            : isRunning
              ? "Arrêter le test micro"
              : "Tester mon micro (boucle locale Opus)"}
        </button>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
            isSpeaking
              ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
              : "border-zinc-700/80 bg-zinc-900 text-zinc-400"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              isSpeaking ? "bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)]" : "bg-zinc-500"
            }`}
          />
          {isMuted || isDeafened
            ? isDeafened
              ? "Casque coupé"
              : "Micro muet"
            : isSpeaking
              ? "Voix détectée"
              : isRunning
                ? "À l'écoute"
                : "Inactif"}
        </span>
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between text-[11px] tabular-nums">
          <span className="text-zinc-400">Niveau micro (RMS)</span>
          <span className={isSpeaking ? "font-semibold text-emerald-300" : "text-zinc-300"}>
            {formatDbfs(isRunning ? level?.dbfs : undefined)}
          </span>
        </div>

        <div className="relative h-2.5 w-full overflow-hidden rounded-full border border-zinc-800 bg-zinc-900">
          <div
            className={`h-full transition-[width] duration-75 ${
              isSpeaking ? "bg-emerald-400" : "bg-indigo-500"
            }`}
            style={{ width: `${meterPercent.toFixed(1)}%` }}
          />
          <div
            title={`Seuil VAD : ${vadThreshold.toFixed(3)}`}
            className="pointer-events-none absolute inset-y-0 w-0.5 bg-amber-300"
            style={{ left: `${thresholdPercent.toFixed(1)}%` }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-zinc-400 tabular-nums">
          <span className="font-mono">{formatText}</span>
          {isRunning && level && (
            <span>
              Opus : {level.framesEncoded} enc / {level.framesDecoded} déc
            </span>
          )}
        </div>
      </div>

      <div className={compact ? "grid grid-cols-1 gap-2" : "grid grid-cols-1 gap-3 sm:grid-cols-2"}>
        <label className="block space-y-1">
          <div className="flex items-center justify-between text-[11px] text-zinc-300 tabular-nums">
            <span>Seuil VAD</span>
            <span className="font-mono text-amber-300">{vadThreshold.toFixed(3)}</span>
          </div>
          <input
            type="range"
            min={0.002}
            max={0.25}
            step={0.002}
            value={vadThreshold}
            onChange={(event) => onChangeVadThreshold(Number(event.target.value))}
            className="h-1.5 w-full cursor-pointer accent-amber-400"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex items-center justify-between text-[11px] text-zinc-300 tabular-nums">
            <span>Volume retour test</span>
            <span className="font-mono text-indigo-300">
              {Math.round(outputGain * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={MIN_OUTPUT_GAIN}
            max={MAX_OUTPUT_GAIN}
            step={0.05}
            value={outputGain}
            onChange={(event) => onChangeOutputGain(Number(event.target.value))}
            className="h-1.5 w-full cursor-pointer accent-indigo-500"
          />
        </label>
      </div>

      {error !== null && (
        <p className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-2.5 py-1.5 text-[11px] text-rose-200">
          {error}
        </p>
      )}
    </div>
  );
}
