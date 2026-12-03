import { useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import type { AudioEngine } from "../lib/audio-engine";
import type { DemoSong } from "../lib/demo-songs";
import type { PianoNote } from "../types/piano";

export interface UseDemoSongResult {
  song: DemoSong | null;
  playing: boolean;
  /** Index of the note currently sounding within the song. */
  noteIndex: number;
  note: PianoNote | null;
  play: (song: DemoSong) => void;
  toggle: (song: DemoSong) => void;
  stop: () => void;
}

/**
 * Plays a melody through the live instrument. It only calls the engine's own
 * noteOn/noteOff, so the demo takes the same voice and volume as the
 * performer's hands, and stops cleanly when the tab goes away.
 */
export function useDemoSong(
  engineRef: RefObject<AudioEngine | null>,
  enabled: boolean,
): UseDemoSongResult {
  const [song, setSong] = useState<DemoSong | null>(null);
  const [noteIndex, setNoteIndex] = useState(0);
  const timers = useRef<Set<number>>(new Set());
  const sounding = useRef<{ note: PianoNote; token: number } | null>(null);
  const token = useRef(0);

  const clearTimers = useCallback(() => {
    for (const id of timers.current) window.clearTimeout(id);
    timers.current.clear();
  }, []);

  const releaseSounding = useCallback(() => {
    const current = sounding.current;
    sounding.current = null;
    if (current) engineRef.current?.noteOff(current.note);
  }, [engineRef]);

  const stop = useCallback(() => {
    clearTimers();
    releaseSounding();
    setSong(null);
    setNoteIndex(0);
  }, [clearTimers, releaseSounding]);

  const play = useCallback(
    (next: DemoSong) => {
      const engine = engineRef.current;
      if (!engine || next.notes.length === 0) return;

      clearTimers();
      releaseSounding();
      setSong(next);
      setNoteIndex(0);

      const beatMs = 60000 / next.bpm;

      const step = (index: number) => {
        const entry = next.notes[index];
        if (!entry) {
          setSong(null);
          setNoteIndex(0);
          return;
        }

        const tokenForNote = ++token.current;
        const durationMs = Math.max(90, entry.beats * beatMs);

        engine.noteOn(entry.note, 0.82);
        sounding.current = { note: entry.note, token: tokenForNote };
        setNoteIndex(index);

        // Gate slightly short of the beat so repeated notes re-articulate.
        const offId = window.setTimeout(() => {
          timers.current.delete(offId);
          engine.noteOff(entry.note);
          if (sounding.current?.token === tokenForNote) sounding.current = null;
        }, durationMs * 0.88);
        timers.current.add(offId);

        const nextId = window.setTimeout(() => {
          timers.current.delete(nextId);
          step(index + 1);
        }, durationMs);
        timers.current.add(nextId);
      };

      step(0);
    },
    [clearTimers, engineRef, releaseSounding],
  );

  const toggle = useCallback(
    (next: DemoSong) => {
      if (song?.id === next.id) stop();
      else play(next);
    },
    [play, song, stop],
  );

  // Losing sound (browser suspension, engine restart) should not leave a
  // scheduled melody running silently against a stale voice.
  useEffect(() => {
    if (enabled || !song) return;
    stop();
  }, [enabled, song, stop]);

  useEffect(
    () => () => {
      clearTimers();
      sounding.current = null;
    },
    [clearTimers],
  );

  return {
    song,
    playing: song !== null,
    noteIndex,
    note: song?.notes[noteIndex]?.note ?? null,
    play,
    toggle,
    stop,
  };
}
