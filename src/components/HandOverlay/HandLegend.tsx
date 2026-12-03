/**
 * The key to the camera overlay, kept to the three things a performer actually
 * needs while playing: which hand is which, that the wireframe is tracking, and
 * that the ring around a fingertip is both its note and its volume.
 */
export function HandLegend() {
  return (
    <div className="pointer-events-none absolute bottom-3 left-3 z-20 hidden items-center gap-2.5 rounded-[4px] border-2 border-edge bg-paper/88 px-2.5 py-1.5 font-mono text-[8px] uppercase tracking-[0.14em] text-ink-soft shadow-[2px_2px_0_var(--color-edge)] backdrop-blur sm:flex">
      <span className="flex items-center gap-1">
        <span className="h-2 w-2 rounded-[1px] bg-cobalt" aria-hidden="true" />
        left
      </span>
      <span className="flex items-center gap-1">
        <span className="h-2 w-2 rounded-[1px] bg-coral" aria-hidden="true" />
        right
      </span>
      <span aria-hidden="true" className="text-ink-faint/60">
        ·
      </span>
      <span className="flex items-center gap-1">
        <span
          aria-hidden="true"
          className="h-2 w-2 rounded-full border-2 border-gold"
        />
        ring fill = volume
      </span>
    </div>
  );
}
