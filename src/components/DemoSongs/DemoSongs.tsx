import { useMemo, useState } from "react";
import type { RefObject } from "react";
import type { AudioEngine } from "../../lib/audio-engine";
import {
  DEMO_SONGS,
  readCustomSongs,
  removeCustomSong,
} from "../../lib/demo-songs";
import type { CustomSong, DemoSong } from "../../lib/demo-songs";
import { useDemoSong } from "../../hooks/useDemoSong";
import { Select } from "../ui/Select";
import { MelodyComposer } from "./MelodyComposer";

interface DemoSongsProps {
  engineRef: RefObject<AudioEngine | null>;
  audioReady: boolean;
}

const DEFAULT_SONG_ID = DEMO_SONGS[0]?.id ?? "";

/**
 * Example melodies for auditioning the instrument without a camera. Pick a
 * song, hear it through the current instrument, and keep an eye on the sounding
 * note against the length of the phrase — which is what a composer checks
 * first. Melodies the composer writes are saved in this browser.
 */
export function DemoSongs({ engineRef, audioReady }: DemoSongsProps) {
  const demo = useDemoSong(engineRef, audioReady);
  const [customSongs, setCustomSongs] = useState<readonly CustomSong[]>(readCustomSongs);
  const [selectedId, setSelectedId] = useState(DEFAULT_SONG_ID);
  const [autoPlay, setAutoPlay] = useState(true);

  const songs = useMemo<readonly DemoSong[]>(
    () => [...DEMO_SONGS, ...customSongs],
    [customSongs],
  );

  const selected = songs.find((song) => song.id === selectedId) ?? songs[0] ?? null;
  const selectedIsPlaying = demo.song !== null && demo.song.id === selected?.id;

  const choose = (id: string) => {
    setSelectedId(id);
    const song = songs.find((entry) => entry.id === id);
    if (!song) return;
    if (autoPlay && audioReady) demo.play(song);
    else demo.stop();
  };

  const toggleAuto = () => {
    const next = !autoPlay;
    setAutoPlay(next);
    if (next && audioReady && selected) demo.play(selected);
  };

  const handleSaved = (song: CustomSong, next: CustomSong[]) => {
    setCustomSongs(next);
    setSelectedId(song.id);
    if (audioReady) demo.play(song);
  };

  const handleRemove = (song: DemoSong) => {
    if (demo.song?.id === song.id) demo.stop();
    setCustomSongs(removeCustomSong(song.id));
    if (selectedId === song.id) setSelectedId(DEFAULT_SONG_ID);
  };

  return (
    <div className="panel tone-lemon flex flex-col gap-1.5 px-2.5 py-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[9px] font-semibold uppercase tracking-[0.24em] text-gold">
          Demo songs
        </span>
        <button
          type="button"
          aria-pressed={autoPlay}
          onClick={toggleAuto}
          title="Start the melody as soon as it is picked"
          className={`rounded-[2px] border px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-[0.14em] transition-colors ${
            autoPlay
              ? "border-edge bg-gold text-ink"
              : "border-edge/50 bg-transparent text-ink-faint hover:text-ink"
          }`}
        >
          auto {autoPlay ? "on" : "off"}
        </button>
      </div>

      <Select
        label="Song"
        meta={selected?.custom ? "yours" : undefined}
        value={selected?.id ?? ""}
        options={songs.map((song) => ({
          value: song.id,
          label: song.title,
          hint: song.custom ? "yours" : `${song.bpm} bpm`,
        }))}
        onChange={choose}
        caption={
          audioReady
            ? autoPlay
              ? "Picking a song starts it immediately."
              : "Picking a song loads it; press play to hear it."
            : "Enable sound first to preview a song."
        }
      />

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={!audioReady || !selected}
          onClick={() => {
            if (selected) demo.toggle(selected);
          }}
          aria-pressed={selectedIsPlaying}
          className={`flex-1 rounded-[3px] border-2 border-edge px-2 py-1 text-[9px] font-semibold uppercase tracking-[0.16em] shadow-[2px_2px_0_var(--color-edge)] transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
            selectedIsPlaying
              ? "bg-gold text-ink"
              : "bg-paper-soft text-ink-soft hover:bg-surface-raised hover:text-ink"
          }`}
        >
          {selectedIsPlaying ? "■ stop" : "▶ play"}
        </button>
        {selected?.custom && (
          <button
            type="button"
            onClick={() => handleRemove(selected)}
            className="shrink-0 font-mono text-[8px] uppercase tracking-[0.14em] text-ink-faint hover:text-ember"
          >
            remove
          </button>
        )}
      </div>

      {demo.song ? (
        <div className="rounded-[3px] border-2 border-edge/70 bg-paper-soft px-2 py-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-display text-[16px] font-bold leading-none text-ink">
              {demo.note ?? "—"}
            </span>
            <span className="font-mono text-[8px] uppercase tracking-[0.14em] text-ink-faint">
              {demo.noteIndex + 1} / {demo.song.notes.length} notes
            </span>
          </div>
          <p className="mt-1 truncate text-[9px] leading-snug text-ink-faint">
            {demo.song.title} · {demo.song.composer} · {demo.song.bpm} bpm
          </p>
        </div>
      ) : (
        selected && (
          <p className="truncate text-[9px] leading-snug text-ink-faint">
            {selected.title} · {selected.composer} · {selected.bpm} bpm
          </p>
        )
      )}

      <MelodyComposer onSaved={handleSaved} />
    </div>
  );
}
