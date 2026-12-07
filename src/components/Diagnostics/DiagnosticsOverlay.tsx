import { useSyncExternalStore } from "react";
import {
  getDiagnostics,
  subscribeDiagnostics,
} from "../../lib/diagnostics";

/**
 * Optional developer readout for the live engine. It is closed by default and
 * only draws numbers — the landmark skeleton, fingertips and markers are part
 * of the instrument itself, so they stay on the stage.
 */
export function DiagnosticsOverlay({ onClose }: { onClose: () => void }) {
  const d = useSyncExternalStore(
    subscribeDiagnostics,
    getDiagnostics,
    getDiagnostics,
  );

  const rows: Array<[string, string]> = [
    ["tracking", `${d.trackingFps} fps · ${d.hands} hands`],
    ["delegate", d.delegate],
    ["inference", `${d.inferenceMs.toFixed(1)} ms`],
    ["analysis", `${d.analysisMs.toFixed(1)} ms × ${d.analysisHz}/s`],
    ["gesture → audio", `${d.latencyMs || 0} ms`],
    ["voices", `${d.voices}${d.lead ? ` · ${d.lead}` : ""}`],
    ["level", d.voices > 0 ? d.level.toFixed(2) : "—"],
    ["fingers", d.handsLine],
  ];

  return (
    <div className="pointer-events-auto fixed bottom-12 left-3 z-[70] w-[278px] rounded-[4px] border-2 border-edge bg-surface/97 p-2 font-mono text-[9px] text-ink shadow-[4px_4px_0_var(--color-edge)]">
      <div className="flex items-center justify-between gap-2 border-b-2 border-edge pb-1">
        <span className="uppercase tracking-[0.18em]">engine diagnostics</span>
        <button
          type="button"
          onClick={onClose}
          className="rounded-[2px] border border-edge px-1 py-0.5 uppercase tracking-[0.1em]"
        >
          hide
        </button>
      </div>
      <dl className="mt-1 flex flex-col gap-0.5">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-2">
            <dt className="text-ink-faint">{label}</dt>
            <dd className="text-right text-ink">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-1.5 text-[8px] leading-snug text-ink-faint">
        analysis rate should equal tracking rate; higher means frames are being
        reprocessed.
      </p>
    </div>
  );
}
