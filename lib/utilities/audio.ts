// Sound math kept free of the Web Audio API so it can be tested in Node.

export type NoiseColor = "white" | "pink" | "brown";

/** Fills a buffer with noise. Pink uses Paul Kellet's filter; brown integrates white noise. */
export function fillNoise(out: Float32Array, color: NoiseColor, random: () => number = Math.random) {
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
  for (let i = 0; i < out.length; i++) {
    const white = random() * 2 - 1;
    if (color === "white") out[i] = white * 0.5;
    else if (color === "pink") {
      b0 = 0.99886 * b0 + white * 0.0555179; b1 = 0.99332 * b1 + white * 0.0750759; b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856; b4 = 0.55 * b4 + white * 0.5329522; b5 = -0.7616 * b5 - white * 0.016898;
      out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    } else {
      last = (last + 0.02 * white) / 1.02;
      out[i] = last * 3.5;
    }
  }
  // Fade the ends so the looped buffer doesn't click at the seam.
  const fade = Math.min(2000, out.length >> 3);
  for (let i = 0; i < fade; i++) { const g = i / fade; out[i] *= g; out[out.length - 1 - i] *= g; }
  return out;
}

const noteNames = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
/** Frequency of a MIDI note (A4 = 69 = 440 Hz by default). */
export const noteFrequency = (midi: number, a4 = 440) => a4 * 2 ** ((midi - 69) / 12);
export const noteName = (midi: number) => noteNames[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
/** Nearest note to a frequency, with the offset in cents. */
export function nearestNote(frequency: number, a4 = 440) {
  const midi = 69 + 12 * Math.log2(frequency / a4), rounded = Math.round(midi);
  return { midi: rounded, name: noteName(rounded), cents: Math.round((midi - rounded) * 100) };
}

/** Beat times for a metronome lookahead window. Beat 0 of each bar is the accent. */
export function scheduleBeats(from: number, until: number, nextTime: number, nextBeat: number, bpm: number, beatsPerBar: number, subdivision = 1) {
  const interval = 60 / bpm / subdivision, beats: { time: number; beat: number; sub: number }[] = [];
  let time = nextTime, index = nextBeat;
  while (time < until) {
    if (time >= from - 0.05) beats.push({ time, beat: Math.floor(index / subdivision) % beatsPerBar, sub: index % subdivision });
    time += interval; index++;
  }
  return { beats, nextTime: time, nextBeat: index };
}

/** Tempo from tap times in ms: average of the last intervals, ignoring a long pause. */
export function tapTempo(taps: number[]) {
  const recent = taps.slice(-8), intervals: number[] = [];
  for (let i = 1; i < recent.length; i++) { const gap = recent[i] - recent[i - 1]; if (gap < 2000) intervals.push(gap); }
  if (!intervals.length) return null;
  return Math.round(60000 / (intervals.reduce((a, b) => a + b, 0) / intervals.length));
}

export const tempoName = (bpm: number) => bpm < 60 ? "Largo" : bpm < 76 ? "Adagio" : bpm < 108 ? "Andante" : bpm < 120 ? "Moderato" : bpm < 156 ? "Allegro" : bpm < 176 ? "Vivace" : "Presto";

export function formatClock(ms: number, tenths = false) {
  const total = Math.max(0, ms), h = Math.floor(total / 3600000), m = Math.floor(total % 3600000 / 60000), s = Math.floor(total % 60000 / 1000);
  const base = `${h ? h + ":" + String(m).padStart(2, "0") : String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return tenths ? `${base}.${Math.floor(total % 1000 / 10).toString().padStart(2, "0")}` : base;
}
