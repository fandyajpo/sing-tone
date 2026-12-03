import { useState } from "react";
import { saveCustomSong } from "../../lib/demo-songs";
import type { CustomSong } from "../../lib/demo-songs";

interface MelodyComposerProps {
  onSaved: (song: CustomSong, songs: CustomSong[]) => void;
}

const FIELD_CLASS =
  "w-full rounded-[3px] border-2 border-edge bg-paper px-2 py-1 text-[10.5px] text-ink outline-none placeholder:text-ink-faint/70 focus-visible:shadow-[2px_2px_0_var(--color-cobalt)]";

/**
 * A composer types a monophonic line as note names and the instrument plays it
 * back. Copying a melody by hand keeps the app free of published
 * transcriptions while still letting someone audition a song they are working
 * on; the line is saved in this browser only.
 */
export function MelodyComposer({ onSaved }: MelodyComposerProps) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [bpm, setBpm] = useState("100");
  const [melody, setMelody] = useState("");
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setTitle("");
    setBpm("100");
    setMelody("");
    setError(null);
  };

  const save = () => {
    const result = saveCustomSong({ title, bpm: Number(bpm), melody });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onSaved(result.song, result.songs);
    reset();
    setOpen(false);
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="self-start font-mono text-[8.5px] uppercase tracking-[0.16em] text-gold underline decoration-dotted underline-offset-2 hover:text-ink"
      >
        + add your own melody
      </button>
    );
  }

  return (
    <div className="flex flex-col gap-1.5 rounded-[3px] border-2 border-edge/70 bg-paper-soft px-2 py-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-mono text-[8px] uppercase tracking-[0.18em] text-gold">
          New melody
        </span>
        <button
          type="button"
          onClick={() => {
            reset();
            setOpen(false);
          }}
          className="font-mono text-[8px] uppercase tracking-[0.14em] text-ink-faint hover:text-ink"
        >
          cancel
        </button>
      </div>

      <label className="flex flex-col gap-1">
        <span className="text-[8.5px] uppercase tracking-[0.18em] text-ink-faint">
          Title
        </span>
        <input
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Song name"
          maxLength={60}
          className={FIELD_CLASS}
        />
      </label>

      <label className="flex w-20 flex-col gap-1">
        <span className="text-[8.5px] uppercase tracking-[0.18em] text-ink-faint">
          bpm
        </span>
        <input
          value={bpm}
          onChange={(event) => setBpm(event.target.value)}
          inputMode="numeric"
          className={`${FIELD_CLASS} font-mono`}
        />
      </label>

      <label className="flex flex-col gap-1">
        <span className="text-[8.5px] uppercase tracking-[0.18em] text-ink-faint">
          Notes
        </span>
        <textarea
          value={melody}
          onChange={(event) => setMelody(event.target.value)}
          rows={3}
          placeholder="E4:1 E4:1 F#4:0.5 G4:2"
          spellCheck={false}
          className={`${FIELD_CLASS} resize-y font-mono leading-relaxed`}
        />
      </label>

      <p className="text-[9px] leading-snug text-ink-faint">
        Note name, optional octave (default 4) and length in beats after a colon.
        Flats are fine: Bb3. Bars and commas are ignored.
      </p>

      {error && (
        <p role="status" className="text-[9px] leading-snug text-ember">
          {error}
        </p>
      )}

      <button
        type="button"
        onClick={save}
        className="self-start rounded-[3px] border-2 border-edge bg-gold px-2 py-1 text-[9px] font-semibold uppercase tracking-[0.16em] text-ink shadow-[2px_2px_0_var(--color-edge)] hover:bg-gold-soft"
      >
        save &amp; play
      </button>
    </div>
  );
}
