// Video and media containers through Mediabunny (WebCodecs): reading metadata, converting, trimming,
// resizing, cropping, rotating, compressing, retiming, and grabbing frames. Browser only; loaded lazily.

import type { InputVideoTrack, Quality } from "mediabunny";

let loader: Promise<typeof import("mediabunny")> | null = null;
let mp3Ready = false;
/** Loads Mediabunny on first use (and the MP3 encoder, which browsers don't have natively). */
async function media() {
  loader ??= import("mediabunny");
  const m = await loader;
  if (!mp3Ready) {
    mp3Ready = true;
    if (!(await m.canEncodeAudio("mp3"))) { const { registerMp3Encoder } = await import("@mediabunny/mp3-encoder"); registerMp3Encoder(); }
  }
  return m;
}

export class MediaError extends Error {}

export type Probe = {
  container: string; mime: string; duration: number; size: number;
  video: null | { codec: string; width: number; height: number; displayWidth: number; displayHeight: number; rotation: number; fps: number; bitrate: number; frames: number; decodable: boolean };
  audio: null | { codec: string; sampleRate: number; channels: number; bitrate: number; decodable: boolean };
  tracks: number; tags: Record<string, string>;
};

async function open(file: Blob) {
  const m = await media();
  const input = new m.Input({ source: new m.BlobSource(file), formats: m.ALL_FORMATS });
  if (!(await input.canRead().catch(() => false))) throw new MediaError("This file isn’t a video or audio format this browser can read. Try MP4, MOV, WebM, MKV, MP3, M4A, WAV, OGG, or FLAC.");
  return input;
}

export async function probe(file: File): Promise<Probe> {
  const input = await open(file);
  const format = await input.getFormat();
  const [video, audio, tracks] = await Promise.all([input.getPrimaryVideoTrack(), input.getPrimaryAudioTrack(), input.getTracks()]);
  const duration = await input.computeDuration().catch(() => 0);
  let v: Probe["video"] = null, a: Probe["audio"] = null;
  if (video) {
    const stats = await video.computePacketStats(300).catch(() => ({ averagePacketRate: 0, averageBitrate: 0, packetCount: 0 }));
    v = { codec: String(video.codec ?? "unknown"), width: video.codedWidth, height: video.codedHeight, displayWidth: video.displayWidth, displayHeight: await video.getDisplayHeight(), rotation: video.rotation, fps: stats.averagePacketRate, bitrate: (await video.getAverageBitrate().catch(() => null)) ?? stats.averageBitrate, frames: Math.round(stats.averagePacketRate * duration), decodable: await video.canDecode() };
  }
  if (audio) a = { codec: String(audio.codec ?? "unknown"), sampleRate: audio.sampleRate, channels: audio.numberOfChannels, bitrate: (await audio.getAverageBitrate().catch(() => null)) ?? 0, decodable: await audio.canDecode() };
  const rawTags = await input.getMetadataTags().catch(() => ({}));
  const tags: Record<string, string> = {};
  for (const [k, val] of Object.entries(rawTags)) if (val !== undefined && val !== null && typeof val !== "object") tags[k] = String(val);
  if ((rawTags as { date?: Date }).date instanceof Date) tags.date = (rawTags as { date: Date }).date.toISOString();
  return { container: format.name, mime: format.mimeType, duration, size: file.size, video: v, audio: a, tracks: tracks.length, tags };
}

export type Container = "mp4" | "webm" | "mov" | "mkv" | "m4a" | "mp3" | "wav" | "ogg";
export const containers: Record<Container, { label: string; ext: string; audioOnly: boolean }> = {
  mp4: { label: "MP4 (H.264)", ext: "mp4", audioOnly: false }, webm: { label: "WebM (VP9 / AV1)", ext: "webm", audioOnly: false },
  mov: { label: "MOV", ext: "mov", audioOnly: false }, mkv: { label: "MKV", ext: "mkv", audioOnly: false },
  m4a: { label: "M4A (AAC)", ext: "m4a", audioOnly: true }, mp3: { label: "MP3", ext: "mp3", audioOnly: true },
  wav: { label: "WAV", ext: "wav", audioOnly: true }, ogg: { label: "OGG (Opus)", ext: "ogg", audioOnly: true },
};

export type ConvertOptions = {
  container: Container;
  trim?: { start: number; end: number };
  width?: number; height?: number; fit?: "contain" | "cover" | "fill";
  crop?: { left: number; top: number; width: number; height: number };
  rotate?: 0 | 90 | 180 | 270; flip?: boolean;
  quality?: "very-low" | "low" | "medium" | "high" | "very-high"; videoBitrate?: number; frameRate?: number;
  muteAudio?: boolean; dropVideo?: boolean; speed?: number; mono?: boolean;
};

async function quality(q: ConvertOptions["quality"]): Promise<Quality | undefined> {
  const m = await media();
  return q ? ({ "very-low": m.QUALITY_VERY_LOW, low: m.QUALITY_LOW, medium: m.QUALITY_MEDIUM, high: m.QUALITY_HIGH, "very-high": m.QUALITY_VERY_HIGH })[q] : undefined;
}

/** Converts a file with the given changes. Streams (copies) tracks when nothing needs re-encoding. */
export async function convert(file: File, o: ConvertOptions, onProgress?: (p: number) => void, signal?: AbortSignal): Promise<Blob> {
  const m = await media();
  const input = await open(file);
  const format = {
    mp4: () => new m.Mp4OutputFormat({ fastStart: "in-memory" }), webm: () => new m.WebMOutputFormat(), mov: () => new m.MovOutputFormat({ fastStart: "in-memory" }), mkv: () => new m.MkvOutputFormat(),
    m4a: () => new m.Mp4OutputFormat({ fastStart: "in-memory" }), mp3: () => new m.Mp3OutputFormat(), wav: () => new m.WavOutputFormat(), ogg: () => new m.OggOutputFormat(),
  }[o.container]();
  const output = new m.Output({ format, target: new m.BufferTarget() });
  const speed = o.speed && o.speed !== 1 ? o.speed : 1;
  const sourceRate = (await input.getPrimaryAudioTrack())?.sampleRate ?? 48000;
  const vq = await quality(o.quality);
  const conversion = await m.Conversion.init({
    input, output,
    trim: o.trim,
    video: containers[o.container].audioOnly || o.dropVideo ? { discard: true } : {
      width: o.width, height: o.height, fit: o.width && o.height ? o.fit ?? "contain" : undefined, crop: o.crop, rotate: o.rotate, flip: o.flip,
      // Bake rotation into the frames: some players ignore rotation metadata.
      ...(o.rotate || o.flip ? { allowTransformationMetadata: false } : {}),
      frameRate: o.frameRate, quality: o.videoBitrate ? undefined : vq, ...(o.videoBitrate ? { bitrate: o.videoBitrate } : {}),
      forceTranscode: !!(o.crop || o.width || o.height || vq || o.videoBitrate || speed !== 1),
      ...(speed !== 1 ? { process: (sample) => { sample.setTimestamp(sample.timestamp / speed); sample.setDuration(sample.duration / speed); return sample; } } : {}),
    },
    audio: o.muteAudio ? { discard: true } : {
      numberOfChannels: o.mono ? 1 : undefined,
      // Retime audio like a tape: the same samples played at a higher or lower rate (the pitch follows).
      ...(speed !== 1 ? { forceTranscode: true, process: (s) => { const data = new Float32Array(s.allocationSize({ planeIndex: 0, format: "f32" }) / 4); s.copyTo(data, { planeIndex: 0, format: "f32" }); return new m.AudioSample({ data, format: "f32", numberOfChannels: s.numberOfChannels, sampleRate: s.sampleRate * speed, timestamp: s.timestamp / speed }); }, processedSampleRate: Math.round(sourceRate * speed) } : {}),
    },
  });
  if (!conversion.isValid) {
    const reasons = conversion.discardedTracks.map((d) => `${d.track.type} track: ${d.reason.replace(/_/g, " ")}`).join("; ");
    throw new MediaError(`This browser can’t make ${containers[o.container].label} from this file (${reasons || "no usable tracks"}). Try another output format.`);
  }
  conversion.onProgress = (p) => onProgress?.(p);
  signal?.addEventListener("abort", () => { void conversion.cancel(); });
  await conversion.execute();
  const buffer = (output.target as InstanceType<typeof m.BufferTarget>).buffer;
  if (!buffer) throw new MediaError("Nothing was produced.");
  return new Blob([buffer], { type: format.mimeType });
}

/** Frames at the given times, drawn to canvases of `width` (height follows the aspect ratio). */
export async function frames(file: File, times: number[], width?: number, onFrame?: (canvas: HTMLCanvasElement | OffscreenCanvas, time: number, index: number) => void) {
  const m = await media();
  const input = await open(file);
  const track = await input.getPrimaryVideoTrack();
  if (!track) throw new MediaError("This file has no video.");
  if (!(await track.canDecode())) throw new MediaError(`This browser can’t decode ${track.codec ?? "this"} video.`);
  const sink = new m.CanvasSink(track, { width, poolSize: 0 });
  let i = 0;
  const out: { canvas: HTMLCanvasElement | OffscreenCanvas; time: number }[] = [];
  for await (const result of sink.canvasesAtTimestamps(times)) {
    if (result) { out.push({ canvas: result.canvas, time: result.timestamp }); onFrame?.(result.canvas, result.timestamp, i); }
    i++;
  }
  return out;
}
export type { InputVideoTrack };

export type AudioExport = "wav16" | "wav24" | "mp3" | "m4a" | "ogg";
export const audioExports: Record<AudioExport, { label: string; ext: string }> = {
  wav16: { label: "WAV (16-bit)", ext: "wav" }, wav24: { label: "WAV (24-bit)", ext: "wav" }, mp3: { label: "MP3", ext: "mp3" }, m4a: { label: "M4A (AAC)", ext: "m4a" }, ogg: { label: "OGG (Opus)", ext: "ogg" },
};
/** Encodes PCM to a compressed format with the browser's encoders (MP3 through Mediabunny's encoder). */
export async function encodeAudio(channels: Float32Array[], sampleRate: number, format: Exclude<AudioExport, "wav16" | "wav24">, kbps = 192): Promise<Blob> {
  const m = await media();
  const outFormat = format === "mp3" ? new m.Mp3OutputFormat() : format === "m4a" ? new m.Mp4OutputFormat() : new m.OggOutputFormat();
  const codec = format === "mp3" ? "mp3" : format === "m4a" ? "aac" : "opus";
  if (!(await m.canEncodeAudio(codec, { numberOfChannels: channels.length, sampleRate: format === "ogg" ? 48000 : sampleRate, bitrate: kbps * 1000 }))) throw new MediaError(`This browser can’t encode ${audioExports[format].label}. Choose WAV or another format.`);
  const output = new m.Output({ format: outFormat, target: new m.BufferTarget() });
  const source = new m.AudioBufferSource({ codec, bitrate: kbps * 1000 });
  output.addAudioTrack(source);
  await output.start();
  // Feed it in one-second pieces so encoders never get one huge buffer.
  const chunk = sampleRate;
  for (let i = 0; i < channels[0].length; i += chunk) {
    const len = Math.min(chunk, channels[0].length - i);
    const buffer = new AudioBuffer({ length: len, sampleRate, numberOfChannels: channels.length });
    channels.forEach((c, k) => buffer.copyToChannel(c.slice(i, i + len), k));
    await source.add(buffer);
  }
  await output.finalize();
  return new Blob([(output.target as InstanceType<typeof m.BufferTarget>).buffer!], { type: outFormat.mimeType });
}
