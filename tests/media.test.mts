import assert from "node:assert/strict";
import test from "node:test";
import * as A from "../lib/media/audio.ts";

const fs = 48000;
const tone = (f: number, seconds: number, amp = 0.5, rate = fs): A.Pcm => ({ sampleRate: rate, channels: [new Float32Array(Math.round(rate * seconds)).map((_, i) => amp * Math.sin(2 * Math.PI * f * i / rate))] });
const near = (a: number, b: number, tol: number, msg = "") => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} ≉ ${b}`);
const silence = (seconds: number): A.Pcm => ({ sampleRate: fs, channels: [new Float32Array(Math.round(fs * seconds))] });

test("loudness and levels match BS.1770 references", () => {
  // A full-scale 1 kHz sine is −3.01 LUFS by definition of the K-weighting calibration.
  near(A.loudness(tone(1000, 5, 1)), -3.01, 0.05, "1 kHz full scale");
  near(A.loudness({ sampleRate: fs, channels: [tone(1000, 5, 1).channels[0], tone(1000, 5, 1).channels[0]] }), -0.0, 0.06, "stereo adds 3 dB");
  near(A.loudness(tone(1000, 5, 0.1)), -23.01, 0.05);
  assert.equal(A.loudness(silence(2)), -Infinity);
  const s = A.stats(tone(440, 2, 0.5));
  near(s.peakDb, -6.02, 0.01); near(s.rmsDb, -9.03, 0.01);
  assert.equal(A.stats(tone(440, 1, 1.2)).clipped > 0, true);
});

test("normalize, gain, and fades", () => {
  const n = A.normalize(tone(1000, 3, 0.1), { kind: "loudness", lufs: -14, ceilingDb: -1 });
  near(A.loudness(n.pcm), -14, 0.05);
  const capped = A.normalize(tone(1000, 3, 0.5), { kind: "loudness", lufs: -3, ceilingDb: -1 });
  near(A.stats(capped.pcm).peakDb, -1, 0.05, "the ceiling wins over the loudness target");
  near(A.stats(A.normalize(tone(440, 1, 0.25), { kind: "peak", db: -1 }).pcm).peakDb, -1, 0.01);
  assert.ok(A.stats(A.gain(tone(440, 1, 0.9), 12)).peak < 1, "boosted peaks are limited, not clipped");
  near(A.stats(A.gain(tone(440, 1, 0.25), 6, false)).peakDb, -6.02 + 6 - 6.02, 0.02);
  const f = A.fade(tone(440, 2, 0.5), 0.5, 0.5);
  assert.equal(f.channels[0][0], 0);
  near(Math.abs(f.channels[0][f.channels[0].length - 1]), 0, 0.01);
  assert.ok(Math.max(...f.channels[0].slice(fs, fs + 200).map(Math.abs)) > 0.45, "the middle is untouched");
});

test("trim, cut, concat with crossfade, reverse, channels", () => {
  const t = tone(440, 4);
  near(A.duration(A.trim(t, 1, 2.5)), 1.5, 1e-3);
  near(A.duration(A.cut(t, 1, 2, 0)), 3, 1e-3);
  near(A.duration(A.concat([tone(440, 1), tone(440, 1)])), 2, 1e-3);
  near(A.duration(A.concat([tone(440, 1), tone(440, 1)], 0.25)), 1.75, 1e-3);
  // Clips at other rates are resampled to the first clip's rate.
  const mixed = A.concat([tone(440, 1, 0.5, 48000), tone(440, 1, 0.5, 44100)]);
  assert.equal(mixed.sampleRate, 48000); near(A.duration(mixed), 2, 2e-3);
  const r = A.reverse({ sampleRate: fs, channels: [Float32Array.from([1, 2, 3])] });
  assert.deepEqual([...r.channels[0]], [3, 2, 1]);
  const st = A.toStereo(t); assert.equal(st.channels.length, 2);
  const m = A.toMono({ sampleRate: fs, channels: [Float32Array.from([1, 0]), Float32Array.from([0, 1])] });
  assert.deepEqual([...m.channels[0]], [0.5, 0.5]);
  assert.deepEqual([...A.swapChannels({ sampleRate: fs, channels: [Float32Array.of(1), Float32Array.of(2)] }).channels.map((c) => c[0])], [2, 1]);
  assert.deepEqual([...A.pickChannel({ sampleRate: fs, channels: [Float32Array.of(1), Float32Array.of(2)] }, 1).channels.map((c) => c[0])], [2, 2]);
});

test("speed, tempo, and pitch change the right things", () => {
  const t = tone(440, 2);
  const fast = A.speed(t, 2);
  near(A.duration(fast), 1, 1e-3); near(A.dominantFrequency(fast), 880, 8, "speed raises pitch");
  const slow = A.tempo(t, 0.5);
  near(A.duration(slow), 4, 0.01); near(A.dominantFrequency(slow), 440, 8, "tempo keeps pitch");
  const quick = A.tempo(t, 1.5);
  near(A.duration(quick), 2 / 1.5, 0.01); near(A.dominantFrequency(quick), 440, 8);
  const up = A.pitch(t, 12);
  near(A.duration(up), 2, 1e-3, "pitch keeps length"); near(A.dominantFrequency(up), 880, 10);
  const down = A.pitch(t, -5);
  near(A.dominantFrequency(down), 440 * 2 ** (-5 / 12), 8);
  // The stretched result shouldn't be quieter or full of gaps.
  near(A.stats(slow).rmsDb, A.stats(t).rmsDb, 1.5);
});

test("silence removal keeps padding and speech", () => {
  const clip = A.concat([tone(440, 1), silence(2), tone(440, 1), silence(0.3), tone(440, 0.5)]);
  const r = A.removeSilence(clip, -40, 0.5, 0.1);
  assert.equal(r.removed.length, 1, "the 0.3 s pause is shorter than the minimum and stays");
  near(r.removed[0][0], 1.1, 0.02); near(r.removed[0][1], 2.9, 0.02);
  near(A.duration(r.pcm), A.duration(clip) - 1.8, 0.03);
  assert.equal(A.removeSilence(tone(440, 1), -40, 0.5, 0.1).removed.length, 0);
  // Leading and trailing silence goes too, keeping the padding next to the speech.
  const padded = A.removeSilence(A.concat([silence(1), tone(440, 1), silence(1)]), -40, 0.5, 0.1);
  near(A.duration(padded.pcm), 1.2, 0.03);
});

test("WAV round trip and generators", () => {
  const t = A.concat([tone(440, 0.1, 0.5)]);
  for (const bits of [16, 24, 32] as const) {
    const back = A.decodeWav(A.encodeWav(t, bits));
    assert.equal(back.sampleRate, fs); assert.equal(A.frames(back), A.frames(t));
    const err = Math.max(...back.channels[0].map((v, i) => Math.abs(v - t.channels[0][i])));
    assert.ok(err < (bits === 16 ? 1e-4 : 1e-6), `${bits}-bit error ${err}`);
  }
  const wav = A.encodeWav({ sampleRate: 44100, channels: [new Float32Array(10), new Float32Array(10)] });
  assert.equal(new TextDecoder().decode(wav.subarray(0, 4)), "RIFF"); assert.equal(wav.length, 44 + 10 * 2 * 2);
  const d = A.dtmf("5"); const spec = A.spectrogram(d, 2, 4096);
  const top = [...spec.data[1]].map((v, k) => [v, k * spec.binHz]).sort((a, b) => b[0] - a[0]).slice(0, 6).map(([, hz]) => hz);
  assert.ok(top.some((hz) => Math.abs(hz - 770) < 15) && top.some((hz) => Math.abs(hz - 1336) < 15), `DTMF 5 is 770+1336 Hz: ${top}`);
  near(A.duration(A.dtmf("12,3", 100, 50)), 0.15 * 3 + 0.5, 1e-3);
  near(A.dominantFrequency(A.sweep(2000, 2000, 1, "log")), 2000, 10);
  const b = A.binaural(200, 10, 4);
  assert.equal(b.channels.length, 2);
  near(A.dominantFrequency({ sampleRate: b.sampleRate, channels: [b.channels[0]] }), 195, 6);
  near(A.dominantFrequency({ sampleRate: b.sampleRate, channels: [b.channels[1]] }), 205, 6);
  const p = A.peaks(tone(440, 1), 100);
  assert.equal(p.max.length, 100); near(Math.max(...p.max), 0.5, 0.01); near(Math.min(...p.min), -0.5, 0.01);
});
