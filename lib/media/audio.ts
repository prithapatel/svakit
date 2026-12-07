// Audio processing on plain PCM (one Float32Array per channel), so it runs the same in Node tests and
// the browser. Decoding comes from the browser (decodeAudioData); encoding WAV happens here.

export type Pcm = { sampleRate: number; channels: Float32Array[] };
export const frames = (p: Pcm) => p.channels[0]?.length ?? 0;
export const duration = (p: Pcm) => frames(p) / p.sampleRate;
const map = (p: Pcm, fn: (c: Float32Array, i: number) => Float32Array): Pcm => ({ sampleRate: p.sampleRate, channels: p.channels.map(fn) });
const dbToGain = (db: number) => 10 ** (db / 20);
const gainToDb = (g: number) => g > 0 ? 20 * Math.log10(g) : -Infinity;

export function trim(p: Pcm, start: number, end: number): Pcm {
  const a = Math.max(0, Math.round(start * p.sampleRate)), b = Math.min(frames(p), Math.round(end * p.sampleRate));
  return map(p, (c) => c.slice(a, Math.max(a, b)));
}
/** Cuts a section out and joins what's left, with a short crossfade so there's no click. */
export function cut(p: Pcm, start: number, end: number, fadeMs = 10): Pcm {
  const before = trim(p, 0, start), after = trim(p, end, duration(p));
  return concat([before, after], fadeMs / 1000);
}

export type Curve = "linear" | "exponential" | "logarithmic";
const shape = (t: number, curve: Curve) => curve === "linear" ? t : curve === "exponential" ? t * t : Math.sqrt(t);
export function fade(p: Pcm, fadeIn: number, fadeOut: number, curve: Curve = "linear"): Pcm {
  const n = frames(p), fi = Math.min(n, Math.round(fadeIn * p.sampleRate)), fo = Math.min(n, Math.round(fadeOut * p.sampleRate));
  return map(p, (c) => {
    const out = c.slice();
    for (let i = 0; i < fi; i++) out[i] *= shape(i / fi, curve);
    for (let i = 0; i < fo; i++) out[n - 1 - i] *= shape(i / fo, curve);
    return out;
  });
}

/** Changes volume by `db`. With `limit`, peaks are softly held under 0 dBFS instead of clipping. */
export function gain(p: Pcm, db: number, limit = true): Pcm {
  const g = dbToGain(db);
  return map(p, (c) => c.map((v) => { const x = v * g; // Soft knee from 0.9 that never quite reaches 0.99, so nothing sits at full scale.
    return limit && Math.abs(x) > 0.9 ? Math.sign(x) * (0.9 + 0.09 * Math.tanh((Math.abs(x) - 0.9) / 0.09)) : x; }));
}

export type Stats = { peak: number; peakDb: number; rms: number; rmsDb: number; clipped: number; dcOffset: number; silentShare: number; lufs: number };
/** Levels: peak and RMS in dBFS, an integrated loudness estimate (BS.1770 K-weighting, gated), clipping, and DC offset. */
export function stats(p: Pcm): Stats {
  let peak = 0, sum = 0, clipped = 0, dc = 0, silent = 0;
  const n = frames(p), ch = p.channels.length || 1;
  for (const c of p.channels) for (let i = 0; i < c.length; i++) {
    const a = Math.abs(c[i]); if (a > peak) peak = a; sum += c[i] * c[i]; dc += c[i];
    if (a >= 0.999) clipped++;
  }
  const block = Math.max(1, Math.round(p.sampleRate * 0.05));
  for (let i = 0; i < n; i += block) { let m = 0; for (const c of p.channels) for (let k = i; k < Math.min(n, i + block); k++) m = Math.max(m, Math.abs(c[k])); if (m < 0.001) silent++; }
  const rms = Math.sqrt(sum / Math.max(1, n * ch));
  return { peak, peakDb: gainToDb(peak), rms, rmsDb: gainToDb(rms), clipped, dcOffset: dc / Math.max(1, n * ch), silentShare: n ? silent / Math.ceil(n / block) : 0, lufs: loudness(p) };
}

/** Integrated loudness (LUFS) per ITU-R BS.1770-4: K-weighting, 400 ms blocks, absolute and relative gates. */
export function loudness(p: Pcm) {
  const fs = p.sampleRate, n = frames(p);
  if (n < fs * 0.4) return -Infinity;
  // Pre-filter (high shelf) and RLB high-pass, coefficients for any sample rate via bilinear transform.
  const shelf = biquadShelf(fs), hp = biquadHighpass(fs);
  const weighted = p.channels.slice(0, 5).map((c) => filter(filter(c, shelf), hp));
  const blockLen = Math.round(fs * 0.4), hop = Math.round(fs * 0.1), z: number[] = [];
  for (let start = 0; start + blockLen <= n; start += hop) {
    let total = 0;
    for (const w of weighted) { let s = 0; for (let i = start; i < start + blockLen; i++) s += w[i] * w[i]; total += s / blockLen; }
    z.push(total);
  }
  const lk = (power: number) => -0.691 + 10 * Math.log10(power);
  const abs = z.filter((v) => lk(v) > -70);
  if (!abs.length) return -Infinity;
  const relGate = lk(abs.reduce((a, b) => a + b, 0) / abs.length) - 10;
  const rel = abs.filter((v) => lk(v) > relGate);
  return lk(rel.reduce((a, b) => a + b, 0) / rel.length);
}
type Biquad = [number, number, number, number, number];
function biquadShelf(fs: number): Biquad {
  const f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
  const K = Math.tan(Math.PI * f0 / fs), Vh = 10 ** (G / 20), Vb = Vh ** 0.4996667741545416, a0 = 1 + K / Q + K * K;
  return [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0];
}
function biquadHighpass(fs: number): Biquad {
  const f0 = 38.13547087602444, Q = 0.5003270373238773, K = Math.tan(Math.PI * f0 / fs), a0 = 1 + K / Q + K * K;
  return [1 / a0, -2 / a0, 1 / a0, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0];
}
function filter(x: Float32Array, [b0, b1, b2, a1, a2]: Biquad) {
  const y = new Float32Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; }
  return y;
}

export type NormalizeMode = { kind: "peak"; db: number } | { kind: "loudness"; lufs: number; ceilingDb: number };
/** Peak normalization, or loudness normalization (like streaming services) with a peak ceiling. */
export function normalize(p: Pcm, mode: NormalizeMode): { pcm: Pcm; changeDb: number } {
  const s = stats(p);
  if (s.peak === 0) return { pcm: p, changeDb: 0 };
  let change = mode.kind === "peak" ? mode.db - s.peakDb : mode.lufs - s.lufs;
  if (mode.kind === "loudness") change = Math.min(change, mode.ceilingDb - s.peakDb);
  return { pcm: gain(p, change, false), changeDb: change };
}

export const reverse = (p: Pcm): Pcm => map(p, (c) => c.slice().reverse());

export function toMono(p: Pcm): Pcm {
  if (p.channels.length <= 1) return p;
  const n = frames(p), out = new Float32Array(n);
  for (const c of p.channels) for (let i = 0; i < n; i++) out[i] += c[i] / p.channels.length;
  return { sampleRate: p.sampleRate, channels: [out] };
}
export const toStereo = (p: Pcm): Pcm => p.channels.length >= 2 ? { sampleRate: p.sampleRate, channels: p.channels.slice(0, 2) } : { sampleRate: p.sampleRate, channels: [p.channels[0], p.channels[0].slice()] };
/** One channel only (left or right) to both sides, for recordings with sound on one side. */
export const pickChannel = (p: Pcm, index: number): Pcm => { const c = p.channels[Math.min(index, p.channels.length - 1)]; return { sampleRate: p.sampleRate, channels: [c, c.slice()] }; };
export const swapChannels = (p: Pcm): Pcm => p.channels.length < 2 ? p : { sampleRate: p.sampleRate, channels: [p.channels[1], p.channels[0], ...p.channels.slice(2)] };

/** Resamples with cubic (Catmull-Rom) interpolation; good quality for speech and music edits. */
function resample(p: Pcm, rate: number): Pcm {
  if (rate === p.sampleRate) return p;
  const ratio = p.sampleRate / rate, n = Math.max(1, Math.round(frames(p) / ratio));
  return { sampleRate: rate, channels: p.channels.map((c) => {
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = i * ratio, k = Math.floor(x), t = x - k;
      const y0 = c[Math.max(0, k - 1)] ?? 0, y1 = c[k] ?? 0, y2 = c[Math.min(c.length - 1, k + 1)] ?? 0, y3 = c[Math.min(c.length - 1, k + 2)] ?? 0;
      out[i] = y1 + 0.5 * t * (y2 - y0 + t * (2 * y0 - 5 * y1 + 4 * y2 - y3 + t * (3 * (y1 - y2) + y3 - y0)));
    }
    return out;
  }) };
}
/** Plays faster or slower like a tape: duration and pitch change together. */
export const speed = (p: Pcm, factor: number): Pcm => ({ ...resample({ ...p, sampleRate: p.sampleRate * factor }, p.sampleRate), sampleRate: p.sampleRate });

/**
 * Time-stretch without changing pitch (WSOLA): overlapping windows are re-placed at the new rate,
 * each nudged within a small search range to the offset that best continues the previous one.
 */
export function tempo(p: Pcm, factor: number): Pcm {
  if (Math.abs(factor - 1) < 1e-6) return p;
  const fs = p.sampleRate, win = Math.round(fs * 0.04), hopOut = win >> 1, search = Math.round(fs * 0.012);
  const n = frames(p), outLen = Math.max(1, Math.round(n / factor));
  const mono = p.channels.length === 1 ? p.channels[0] : toMono(p).channels[0];
  const window = new Float32Array(win).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (win - 1)));
  const outs = p.channels.map(() => new Float32Array(outLen + win)), norm = new Float32Array(outLen + win);
  let prevStart = 0;
  for (let out = 0; out < outLen; out += hopOut) {
    const target = Math.round(out * factor);
    let best = Math.min(Math.max(0, target), Math.max(0, n - win));
    if (out > 0) {
      // Pick the offset whose start best matches where the previous window was heading.
      const natural = prevStart + hopOut;
      let bestScore = -Infinity;
      for (let d = -search; d <= search; d += 2) {
        const cand = target + d;
        if (cand < 0 || cand + win > n) continue;
        let score = 0;
        for (let i = 0; i < hopOut; i += 4) score += mono[cand + i] * (mono[natural + i] ?? 0);
        if (score > bestScore) { bestScore = score; best = cand; }
      }
    }
    for (let ch = 0; ch < p.channels.length; ch++) { const src = p.channels[ch], dst = outs[ch]; for (let i = 0; i < win && best + i < n; i++) dst[out + i] += src[best + i] * window[i]; }
    for (let i = 0; i < win; i++) norm[out + i] += window[i];
    prevStart = best;
  }
  return { sampleRate: fs, channels: outs.map((o) => { const r = new Float32Array(outLen); for (let i = 0; i < outLen; i++) r[i] = norm[i] > 1e-3 ? o[i] / norm[i] : o[i]; return r; }) };
}
/** Shifts pitch by `semitones` and keeps the length: stretch the time, then resample back. */
export function pitch(p: Pcm, semitones: number): Pcm {
  const ratio = 2 ** (semitones / 12);
  const stretched = tempo(p, 1 / ratio);
  const out = speed(stretched, ratio);
  // Match the original length exactly.
  return { sampleRate: p.sampleRate, channels: out.channels.map((c) => { const r = new Float32Array(frames(p)); r.set(c.subarray(0, r.length)); return r; }) };
}

/** Joins clips, resampling to the first clip's rate and channel count, with an optional crossfade. */
export function concat(clips: Pcm[], crossfade = 0): Pcm {
  const valid = clips.filter((c) => frames(c) > 0);
  if (!valid.length) return { sampleRate: clips[0]?.sampleRate ?? 44100, channels: [new Float32Array(0)] };
  const rate = valid[0].sampleRate, chs = Math.max(...valid.map((c) => c.channels.length));
  const ready = valid.map((c) => { const r = resample(c, rate); return chs === 2 && r.channels.length === 1 ? toStereo(r) : r; });
  const xf = Math.round(crossfade * rate);
  const total = ready.reduce((s, c, i) => s + frames(c) - (i ? Math.min(xf, frames(c), frames(ready[i - 1])) : 0), 0);
  const out = Array.from({ length: chs }, () => new Float32Array(total));
  let pos = 0;
  ready.forEach((clip, k) => {
    const overlap = k ? Math.min(xf, frames(clip), frames(ready[k - 1])) : 0;
    pos -= overlap;
    for (let ch = 0; ch < chs; ch++) {
      const src = clip.channels[Math.min(ch, clip.channels.length - 1)], dst = out[ch];
      for (let i = 0; i < src.length; i++) {
        if (i < overlap) { const t = i / overlap; dst[pos + i] = dst[pos + i] * Math.cos(t * Math.PI / 2) + src[i] * Math.sin(t * Math.PI / 2); }
        else dst[pos + i] = src[i];
      }
    }
    pos += frames(clip);
  });
  return { sampleRate: rate, channels: out };
}

/** Finds and removes silent stretches longer than `minSilence`, keeping `padding` of quiet around speech. */
export function removeSilence(p: Pcm, thresholdDb: number, minSilence: number, padding: number): { pcm: Pcm; removed: [number, number][] } {
  const fs = p.sampleRate, n = frames(p), block = Math.max(1, Math.round(fs * 0.01)), limit = dbToGain(thresholdDb);
  const loud: boolean[] = [];
  for (let i = 0; i < n; i += block) { let m = 0; for (const c of p.channels) for (let k = i; k < Math.min(n, i + block); k++) m = Math.max(m, Math.abs(c[k])); loud.push(m >= limit); }
  const removed: [number, number][] = [];
  let runStart = -1;
  const close = (end: number) => {
    const s = runStart * block / fs, e = end * block / fs;
    if (e - s >= minSilence) { const a = runStart === 0 ? 0 : s + padding, b = end >= loud.length ? n / fs : e - padding; if (b > a) removed.push([a, Math.min(b, n / fs)]); }
  };
  loud.forEach((l, i) => { if (!l && runStart < 0) runStart = i; if (l && runStart >= 0) { close(i); runStart = -1; } });
  if (runStart >= 0) close(loud.length);
  if (!removed.length) return { pcm: p, removed };
  const keep: Pcm[] = [];
  let at = 0;
  for (const [a, b] of removed) { if (a > at) keep.push(trim(p, at, a)); at = b; }
  if (at < n / fs) keep.push(trim(p, at, n / fs));
  return { pcm: concat(keep, 0.005), removed };
}

/** Min/max pairs per bucket, for drawing a waveform. */
export function peaks(p: Pcm, buckets: number): { min: Float32Array; max: Float32Array } {
  const n = frames(p), min = new Float32Array(buckets), max = new Float32Array(buckets);
  for (let b = 0; b < buckets; b++) {
    const a = Math.floor(b * n / buckets), e = Math.max(a + 1, Math.floor((b + 1) * n / buckets));
    let lo = 0, hi = 0;
    for (const c of p.channels) for (let i = a; i < Math.min(e, n); i++) { if (c[i] < lo) lo = c[i]; if (c[i] > hi) hi = c[i]; }
    min[b] = lo; max[b] = hi;
  }
  return { min, max };
}

/** In-place radix-2 FFT. */
function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ar = re[i + k], ai = im[i + k], br = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci, bi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ar + br; im[i + k] = ai + bi; re[i + k + len / 2] = ar - br; im[i + k + len / 2] = ai - bi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}
/** Magnitudes in dB for `columns` time slices of `size`-point FFTs (Hann window). Rows run from 0 Hz up. */
export function spectrogram(p: Pcm, columns: number, size = 2048): { data: Float32Array[]; binHz: number } {
  const mono = toMono(p).channels[0], n = mono.length, window = new Float64Array(size).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1)));
  const data: Float32Array[] = [];
  for (let col = 0; col < columns; col++) {
    const center = Math.floor((col + 0.5) * n / columns), start = center - size / 2;
    const re = new Float64Array(size), im = new Float64Array(size);
    for (let i = 0; i < size; i++) re[i] = (mono[start + i] ?? 0) * window[i];
    fft(re, im);
    const mags = new Float32Array(size / 2);
    for (let k = 0; k < size / 2; k++) mags[k] = 20 * Math.log10(Math.hypot(re[k], im[k]) / (size / 4) + 1e-12);
    data.push(mags);
  }
  return { data, binHz: p.sampleRate / size };
}
/** The strongest frequency in the whole clip, for a quick "what tone is this" readout. */
export function dominantFrequency(p: Pcm) {
  const { data, binHz } = spectrogram(p, 8, 8192);
  const avg = new Float32Array(data[0].length);
  for (const col of data) for (let k = 0; k < col.length; k++) avg[k] += 10 ** (col[k] / 20);
  let best = 1; for (let k = 2; k < avg.length; k++) if (avg[k] > avg[best]) best = k;
  return best * binHz;
}

// ---- Generators ----
export function sweep(f0: number, f1: number, seconds: number, mode: "linear" | "log", sampleRate = 48000, amplitude = 0.5): Pcm {
  const n = Math.round(seconds * sampleRate), out = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / n, f = mode === "linear" ? f0 + (f1 - f0) * t : f0 * (f1 / f0) ** t;
    phase += (2 * Math.PI * f) / sampleRate; out[i] = Math.sin(phase) * amplitude;
  }
  return fade({ sampleRate, channels: [out] }, 0.01, 0.01);
}
export const dtmfFrequencies: Record<string, [number, number]> = {
  "1": [697, 1209], "2": [697, 1336], "3": [697, 1477], A: [697, 1633], "4": [770, 1209], "5": [770, 1336], "6": [770, 1477], B: [770, 1633],
  "7": [852, 1209], "8": [852, 1336], "9": [852, 1477], C: [852, 1633], "*": [941, 1209], "0": [941, 1336], "#": [941, 1477], D: [941, 1633],
};
/** Telephone keypad tones; commas add a pause. */
export function dtmf(sequence: string, toneMs = 120, gapMs = 80, sampleRate = 48000): Pcm {
  const parts: Pcm[] = [];
  for (const ch of sequence.toUpperCase()) {
    if (ch === ",") { parts.push({ sampleRate, channels: [new Float32Array(Math.round(sampleRate * 0.5))] }); continue; }
    const f = dtmfFrequencies[ch]; if (!f) continue;
    const n = Math.round(sampleRate * toneMs / 1000), tone = new Float32Array(n);
    for (let i = 0; i < n; i++) tone[i] = 0.35 * (Math.sin(2 * Math.PI * f[0] * i / sampleRate) + Math.sin(2 * Math.PI * f[1] * i / sampleRate));
    parts.push(fade({ sampleRate, channels: [tone] }, 0.005, 0.005), { sampleRate, channels: [new Float32Array(Math.round(sampleRate * gapMs / 1000))] });
  }
  return concat(parts.length ? parts : [{ sampleRate, channels: [new Float32Array(0)] }]);
}
/** Two tones, one per ear, `beat` Hz apart. Needs headphones to hear the beat. */
export function binaural(carrier: number, beat: number, seconds: number, sampleRate = 48000, amplitude = 0.3, noise = 0): Pcm {
  const n = Math.round(seconds * sampleRate), l = new Float32Array(n), r = new Float32Array(n);
  let b = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    b = noise ? 0.997 * b + 0.003 * (Math.random() * 2 - 1) * 8 : 0; // gentle brown-ish noise bed
    l[i] = amplitude * Math.sin(2 * Math.PI * (carrier - beat / 2) * t) + noise * b;
    r[i] = amplitude * Math.sin(2 * Math.PI * (carrier + beat / 2) * t) + noise * b;
  }
  return fade({ sampleRate, channels: [l, r] }, Math.min(2, seconds / 4), Math.min(2, seconds / 4));
}

// ---- WAV ----
export function encodeWav(p: Pcm, bits: 16 | 24 | 32 = 16): Uint8Array {
  const ch = p.channels.length, n = frames(p), bytes = bits / 8, dataLen = n * ch * bytes;
  const buf = new ArrayBuffer(44 + dataLen), v = new DataView(buf);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); v.setUint32(4, 36 + dataLen, true); str(8, "WAVE"); str(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, bits === 32 ? 3 : 1, true); v.setUint16(22, ch, true); v.setUint32(24, p.sampleRate, true);
  v.setUint32(28, p.sampleRate * ch * bytes, true); v.setUint16(32, ch * bytes, true); v.setUint16(34, bits, true); str(36, "data"); v.setUint32(40, dataLen, true);
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) {
    const s = Math.max(-1, Math.min(1, p.channels[c][i]));
    if (bits === 16) { v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); o += 2; }
    else if (bits === 24) { const x = Math.round(s < 0 ? s * 0x800000 : s * 0x7fffff); v.setUint8(o, x & 255); v.setUint8(o + 1, (x >> 8) & 255); v.setUint8(o + 2, (x >> 16) & 255); o += 3; }
    else { v.setFloat32(o, s, true); o += 4; }
  }
  return new Uint8Array(buf);
}
/** Reads PCM WAV (8/16/24/32-bit integer or 32-bit float), mostly for tests. */
export function decodeWav(bytes: Uint8Array): Pcm {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let o = 12, fmt = 1, ch = 1, rate = 44100, bits = 16;
  while (o + 8 <= bytes.length) {
    const id = String.fromCharCode(...bytes.subarray(o, o + 4)), len = v.getUint32(o + 4, true);
    if (id === "fmt ") { fmt = v.getUint16(o + 8, true); ch = v.getUint16(o + 10, true); rate = v.getUint32(o + 12, true); bits = v.getUint16(o + 22, true); }
    if (id === "data") {
      const bps = bits / 8, n = Math.floor(len / (bps * ch)), out = Array.from({ length: ch }, () => new Float32Array(n));
      let p = o + 8;
      for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) {
        out[c][i] = fmt === 3 ? v.getFloat32(p, true) : bits === 16 ? v.getInt16(p, true) / 0x8000 : bits === 24 ? (((v.getUint8(p) | (v.getUint8(p + 1) << 8) | (v.getInt8(p + 2) << 16))) / 0x800000) : bits === 8 ? (v.getUint8(p) - 128) / 128 : v.getInt32(p, true) / 0x80000000;
        p += bps;
      }
      return { sampleRate: rate, channels: out };
    }
    o += 8 + len + (len & 1);
  }
  throw new Error("This WAV file has no audio data.");
}
