import { midiToNote } from "../types/piano";
import type { PianoNote } from "../types/piano";

/**
 * Short monophonic melodies used to audition an instrument. Songs are plain
 * note tables, so the player and the picker stay independent of any score
 * format. Built-in entries are public domain; anything the composer writes is
 * stored locally and never leaves the browser.
 */
export interface DemoSongNote {
  note: PianoNote;
  beats: number;
}

export interface DemoSong {
  id: string;
  title: string;
  composer: string;
  bpm: number;
  notes: readonly DemoSongNote[];
  /** Present on melodies the composer entered in this browser. */
  custom?: boolean;
  /** The note line a custom melody was parsed from, kept so it can be saved. */
  melody?: string;
}

type RawNote = readonly [PianoNote, number];

function phrase(notes: readonly RawNote[]): DemoSongNote[] {
  return notes.map(([note, beats]) => ({ note, beats }));
}

export const DEMO_SONGS: readonly DemoSong[] = [
  {
    id: "ode-to-joy",
    title: "Ode to Joy",
    composer: "Beethoven · 1824",
    bpm: 112,
    notes: phrase([
      ["E4", 1],
      ["E4", 1],
      ["F4", 1],
      ["G4", 1],
      ["G4", 1],
      ["F4", 1],
      ["E4", 1],
      ["D4", 1],
      ["C4", 1],
      ["C4", 1],
      ["D4", 1],
      ["E4", 1],
      ["E4", 1.5],
      ["D4", 0.5],
      ["D4", 2],
    ]),
  },
  {
    id: "fur-elise",
    title: "Für Elise",
    composer: "Beethoven · 1810",
    bpm: 96,
    notes: phrase([
      ["E5", 0.5],
      ["D#5", 0.5],
      ["E5", 0.5],
      ["D#5", 0.5],
      ["E5", 0.5],
      ["B4", 0.5],
      ["D5", 0.5],
      ["C5", 0.5],
      ["A4", 1.5],
      ["C4", 0.5],
      ["E4", 0.5],
      ["A4", 0.5],
      ["B4", 1.5],
      ["E4", 0.5],
      ["G#4", 0.5],
      ["B4", 0.5],
      ["C5", 1.5],
      ["E4", 0.5],
      ["E5", 0.5],
      ["D#5", 0.5],
      ["E5", 0.5],
      ["D#5", 0.5],
      ["E5", 0.5],
      ["B4", 0.5],
      ["D5", 0.5],
      ["C5", 0.5],
      ["A4", 1.5],
    ]),
  },
  {
    id: "twinkle",
    title: "Twinkle, Twinkle",
    composer: "Traditional · 1761",
    bpm: 104,
    notes: phrase([
      ["C4", 1],
      ["C4", 1],
      ["G4", 1],
      ["G4", 1],
      ["A4", 1],
      ["A4", 1],
      ["G4", 2],
      ["F4", 1],
      ["F4", 1],
      ["E4", 1],
      ["E4", 1],
      ["D4", 1],
      ["D4", 1],
      ["C4", 2],
    ]),
  },
  {
    id: "jingle-bells",
    title: "Jingle Bells",
    composer: "Pierpont · 1857",
    bpm: 120,
    notes: phrase([
      ["E4", 1],
      ["E4", 1],
      ["E4", 2],
      ["E4", 1],
      ["E4", 1],
      ["E4", 2],
      ["E4", 1],
      ["G4", 1],
      ["C4", 1],
      ["D4", 1],
      ["E4", 4],
      ["F4", 1],
      ["F4", 1],
      ["F4", 2],
      ["F4", 1],
      ["E4", 1],
      ["E4", 1],
      ["E4", 1],
      ["E4", 0.5],
      ["D4", 0.5],
      ["D4", 1],
      ["E4", 1],
      ["D4", 2],
      ["G4", 2],
    ]),
  },
  {
    id: "happy-birthday",
    title: "Happy Birthday",
    composer: "Hill · 1893",
    bpm: 108,
    notes: phrase([
      ["G4", 0.75],
      ["G4", 0.25],
      ["A4", 1],
      ["G4", 1],
      ["C5", 1],
      ["B4", 2],
      ["G4", 0.75],
      ["G4", 0.25],
      ["A4", 1],
      ["G4", 1],
      ["D5", 1],
      ["C5", 2],
      ["G4", 0.75],
      ["G4", 0.25],
      ["G5", 1],
      ["E5", 1],
      ["C5", 1],
      ["B4", 1],
      ["A4", 2],
      ["F5", 0.75],
      ["F5", 0.25],
      ["E5", 1],
      ["C5", 1],
      ["D5", 1],
      ["C5", 2],
    ]),
  },
  {
    id: "amazing-grace",
    title: "Amazing Grace",
    composer: "Traditional · 1779",
    bpm: 78,
    notes: phrase([
      ["G3", 1],
      ["C4", 2],
      ["E4", 0.5],
      ["C4", 0.5],
      ["E4", 2],
      ["D4", 1],
      ["C4", 2],
      ["A3", 0.5],
      ["G3", 0.5],
      ["A3", 1],
      ["C4", 2],
      ["A3", 1],
      ["G3", 1],
      ["G3", 2],
    ]),
  },
  {
    id: "greensleeves",
    title: "Greensleeves",
    composer: "Traditional · 1580",
    bpm: 96,
    notes: phrase([
      ["A3", 1],
      ["C4", 2],
      ["D4", 1],
      ["E4", 1.5],
      ["F4", 0.5],
      ["E4", 1],
      ["D4", 2],
      ["B3", 1],
      ["G3", 1.5],
      ["A3", 0.5],
      ["B3", 1],
      ["C4", 2],
      ["A3", 3],
    ]),
  },
];

export function findDemoSong(id: string): DemoSong | null {
  return DEMO_SONGS.find((song) => song.id === id) ?? null;
}

/* ------------------------------------------------------------------ */
/* Melody text: "E4:1 E4:1 F#4:0.5 Bb3:2"                              */
/* ------------------------------------------------------------------ */

const STORAGE_KEY = "sing-tone:demo-songs";
const MAX_CUSTOM_SONGS = 20;
const MAX_NOTES = 512;

const SEMITONES: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

const NOTE_TOKEN = /^([A-Ga-g])([#b]?)(\d?)(?::(\d+(?:\.\d+)?))?$/;

export type MelodyParseResult =
  | { ok: true; notes: DemoSongNote[] }
  | { ok: false; error: string };

/**
 * Parses a whitespace-separated note line. Each token is a note name with an
 * optional octave (default 4), an optional sharp or flat, and an optional
 * length in beats after a colon. Bar lines and commas are ignored so a line
 * copied from a lead sheet reads naturally.
 */
export function parseMelody(text: string): MelodyParseResult {
  const tokens = text.split(/[\s,|]+/).filter(Boolean);

  if (tokens.length === 0) {
    return { ok: false, error: "Enter at least one note, like C4 D4 E4." };
  }
  if (tokens.length > MAX_NOTES) {
    return { ok: false, error: `Melodies are limited to ${MAX_NOTES} notes.` };
  }

  const notes: DemoSongNote[] = [];

  for (const [index, token] of tokens.entries()) {
    const match = NOTE_TOKEN.exec(token);
    const letter = match?.[1];
    if (!match || !letter) {
      return {
        ok: false,
        error: `Note ${index + 1} (“${token}”) is not a note name. Try C4, F#3 or Bb5.`,
      };
    }

    const octave = match[3] ? Number(match[3]) : 4;
    const accidental = match[2] === "#" ? 1 : match[2] === "b" ? -1 : 0;
    const midi = (octave + 1) * 12 + (SEMITONES[letter.toUpperCase()] ?? 0) + accidental;

    if (midi < 12 || midi > 108) {
      return {
        ok: false,
        error: `Note ${index + 1} (“${token}”) is outside C0–C8.`,
      };
    }

    const beats = match[4] ? Number(match[4]) : 1;
    if (!Number.isFinite(beats) || beats < 0.125 || beats > 8) {
      return {
        ok: false,
        error: `Note ${index + 1} (“${token}”) needs a length between 0.125 and 8 beats.`,
      };
    }

    notes.push({ note: midiToNote(midi), beats });
  }

  return { ok: true, notes };
}

/* ------------------------------------------------------------------ */
/* Composer melodies, kept in this browser only                        */
/* ------------------------------------------------------------------ */

export interface CustomSong extends DemoSong {
  custom: true;
  melody: string;
}

export interface CustomSongInput {
  title: string;
  bpm: number;
  melody: string;
}

export type SaveCustomSongResult =
  | { ok: true; song: CustomSong; songs: CustomSong[] }
  | { ok: false; error: string };

interface StoredSong {
  id: string;
  title: string;
  bpm: number;
  melody: string;
}

function toStoredSongs(songs: readonly CustomSong[]): StoredSong[] {
  return songs.map(({ id, title, bpm, melody }) => ({ id, title, bpm, melody }));
}

function persist(songs: readonly CustomSong[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(toStoredSongs(songs)));
  } catch {
    // Storage is best-effort; the melody still plays for this session.
  }
}

function toCustomSong(stored: StoredSong): CustomSong | null {
  const parsed = parseMelody(stored.melody);
  if (!parsed.ok || parsed.notes.length === 0) return null;
  return {
    id: stored.id,
    title: stored.title,
    composer: "Your melody",
    bpm: stored.bpm,
    notes: parsed.notes,
    melody: stored.melody,
    custom: true,
  };
}

export function readCustomSongs(): CustomSong[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    const songs: CustomSong[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== "object") continue;
      const record = entry as Record<string, unknown>;
      if (
        typeof record.id !== "string" ||
        typeof record.title !== "string" ||
        typeof record.melody !== "string" ||
        typeof record.bpm !== "number" ||
        !Number.isFinite(record.bpm)
      ) {
        continue;
      }
      const song = toCustomSong({
        id: record.id,
        title: record.title,
        bpm: record.bpm,
        melody: record.melody,
      });
      if (song) songs.push(song);
    }
    return songs.slice(0, MAX_CUSTOM_SONGS);
  } catch {
    return [];
  }
}

export function saveCustomSong(input: CustomSongInput): SaveCustomSongResult {
  const title = input.title.trim().slice(0, 60);
  if (!title) return { ok: false, error: "Give the melody a title." };

  const bpm = Math.round(input.bpm);
  if (!Number.isFinite(bpm) || bpm < 40 || bpm > 240) {
    return { ok: false, error: "Tempo must be between 40 and 240 bpm." };
  }

  const parsed = parseMelody(input.melody);
  if (!parsed.ok) return parsed;
  if (parsed.notes.length < 2) {
    return { ok: false, error: "Add at least two notes." };
  }

  const existing = readCustomSongs();
  if (existing.length >= MAX_CUSTOM_SONGS) {
    return {
      ok: false,
      error: `Remove a saved melody first (limit ${MAX_CUSTOM_SONGS}).`,
    };
  }

  const song: CustomSong = {
    id: `custom-${Date.now().toString(36)}`,
    title,
    composer: "Your melody",
    bpm,
    notes: parsed.notes,
    melody: input.melody.trim(),
    custom: true,
  };

  const songs = [...existing, song];
  persist(songs);
  return { ok: true, song, songs };
}

export function removeCustomSong(id: string): CustomSong[] {
  const songs = readCustomSongs().filter((song) => song.id !== id);
  persist(songs);
  return songs;
}
