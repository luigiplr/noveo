// convert_media's plan, without ffmpeg itself: the request checked, the ffmpeg arguments for it,
// where the result goes and what ffmpeg's log says about durations. Pure, so it's unit-tested.

export type MediaFormat = "mp4" | "mov" | "mkv" | "webm" | "gif" | "mp3" | "m4a" | "aac" | "ogg" | "opus" | "wav" | "flac";

type Codecs = { video?: string[]; audio?: string[] };

// What each format encodes to. The core is single-threaded, so the video encoders take their
// fastest settings: a tab tool that takes minutes per clip is worse than a slightly bigger file.
const FORMATS: Record<MediaFormat, Codecs> = {
  mp4: { video: ["-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p"], audio: ["-c:a", "aac", "-b:a", "128k"] },
  mov: { video: ["-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p"], audio: ["-c:a", "aac", "-b:a", "128k"] },
  mkv: { video: ["-c:v", "libx264", "-preset", "veryfast", "-crf", "23"], audio: ["-c:a", "aac", "-b:a", "128k"] },
  webm: { video: ["-c:v", "libvpx-vp9", "-crf", "33", "-b:v", "0", "-deadline", "realtime", "-cpu-used", "8"], audio: ["-c:a", "libopus", "-b:a", "96k"] },
  gif: { video: [] },
  mp3: { audio: ["-c:a", "libmp3lame", "-q:a", "2"] },
  m4a: { audio: ["-c:a", "aac", "-b:a", "160k"] },
  aac: { audio: ["-c:a", "aac", "-b:a", "160k"] },
  ogg: { audio: ["-c:a", "libvorbis", "-q:a", "5"] },
  opus: { audio: ["-c:a", "libopus", "-b:a", "96k"] },
  wav: { audio: ["-c:a", "pcm_s16le"] },
  flac: { audio: ["-c:a", "flac"] },
};

export const MEDIA_FORMATS = Object.keys(FORMATS) as MediaFormat[];

/** Extensions read as input, and the format each converts to when none is asked for. */
const INPUT: Record<string, MediaFormat> = {
  mp4: "mp4", m4v: "mp4", mov: "mov", qt: "mov", mkv: "mkv", webm: "webm", avi: "mp4", wmv: "mp4", flv: "mp4", "3gp": "mp4", ts: "mp4", mts: "mp4", m2ts: "mp4", mpg: "mp4", mpeg: "mp4", ogv: "webm", gif: "gif",
  mp3: "mp3", m4a: "m4a", aac: "aac", ogg: "ogg", oga: "ogg", opus: "opus", wav: "wav", flac: "flac", aif: "wav", aiff: "wav", caf: "m4a", wma: "mp3", mka: "ogg", weba: "opus",
};

const AUDIO_EXT = new Set(["mp3", "m4a", "aac", "ogg", "oga", "opus", "wav", "flac", "aif", "aiff", "caf", "wma", "mka", "weba"]);

const extOf = (path: string) => (path.includes(".") ? path.slice(path.lastIndexOf(".") + 1).toLowerCase() : "");
const audioOnlyFormat = (f: MediaFormat) => !FORMATS[f].video;

/** Seconds from 90, "90", "1:30", "01:02:03.5" or "12.5s"; undefined when absent. */
export function parseTime(v: unknown, name: string): number | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  const bad = () => new Error(`${name}: "${String(v)}" isn't a time; use seconds or h:mm:ss.`);
  let n: number;
  if (typeof v === "number") n = v;
  else {
    const s = String(v).trim().replace(/s$/i, "");
    const parts = s.split(":");
    if (parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) throw bad();
    n = parts.reduce((total, p) => total * 60 + Number(p), 0);
  }
  if (!Number.isFinite(n) || n < 0) throw bad();
  return n;
}

export type ConvertRequest = {
  format: MediaFormat;
  start?: number;
  end?: number;
  maxWidth?: number;
  noVideo: boolean;
  noAudio: boolean;
  copy: boolean;
  replace: boolean;
};

/** The tool's input checked against the source file, or an Error saying what's wrong. */
export function parseRequest(path: string, input: Record<string, unknown>): ConvertRequest {
  const ext = extOf(path);
  const source = INPUT[ext];
  if (!source) throw new Error(`${path}: not an audio or video file convert_media reads.`);
  const asked = input.format === undefined || input.format === "" ? undefined : String(input.format).toLowerCase().replace(/^\./, "");
  if (asked !== undefined && !(asked in FORMATS)) throw new Error(`format: "${asked}" isn't one of ${MEDIA_FORMATS.join(", ")}.`);
  const audioOnly = input.audioOnly === true;
  // Pulling the audio out of a video with no format named: AAC into .m4a, otherwise Opus.
  const format: MediaFormat = (asked as MediaFormat | undefined) ?? (audioOnly && !audioOnlyFormat(source) ? (["mp4", "mov"].includes(source) ? "m4a" : "opus") : source);
  const noVideo = audioOnly || audioOnlyFormat(format);
  const noAudio = input.noAudio === true || format === "gif";
  if (noVideo && noAudio) throw new Error(format === "gif" ? "A GIF has no audio, so audioOnly can't make one." : `${format} holds only audio, so noAudio would leave nothing.`);
  if (AUDIO_EXT.has(ext) && format === "gif") throw new Error(`${path} has no video to make a GIF from.`);
  const start = parseTime(input.start, "start");
  const end = parseTime(input.end, "end");
  if (start !== undefined && end !== undefined && end <= start) throw new Error("end must come after start.");
  let maxWidth: number | undefined;
  if (input.maxWidth !== undefined && input.maxWidth !== null) {
    maxWidth = Math.round(Number(input.maxWidth));
    if (!Number.isFinite(maxWidth) || maxWidth < 16) throw new Error("maxWidth must be a number of pixels, 16 or more.");
    if (noVideo) maxWidth = undefined;
  }
  const copy = input.copy === true;
  if (copy && (maxWidth !== undefined || format === "gif")) throw new Error("copy keeps the streams as they are, so it can't resize or make a GIF.");
  const req: ConvertRequest = { format, noVideo, noAudio, copy, replace: input.replace === true };
  if (start !== undefined) req.start = start;
  if (end !== undefined) req.end = end;
  if (maxWidth !== undefined) req.maxWidth = maxWidth;
  if (!asked && !audioOnly && input.noAudio !== true && start === undefined && end === undefined && maxWidth === undefined) throw new Error("Nothing to change: give a format, start or end, maxWidth, audioOnly or noAudio.");
  return req;
}

/** Where the result goes: beside the original (clip.mov → clip.mp4, or clip.trim.mp4 in the same format), or over it. */
export function mediaTarget(path: string, req: ConvertRequest): string {
  const dot = path.lastIndexOf(".");
  const base = path.slice(0, dot);
  const ext = req.format;
  if (req.replace || ext !== extOf(path)) return `${base}.${ext}`;
  const tags = [req.start !== undefined || req.end !== undefined ? "trim" : "", req.maxWidth ? `${req.maxWidth}w` : "", req.noAudio ? "muted" : ""].filter(Boolean);
  return `${base}.${tags.length ? tags.join(".") : "converted"}.${ext}`;
}

/** ffmpeg's arguments to turn `input` into `output` (both paths in its file system). */
export function ffmpegArgs(input: string, output: string, req: ConvertRequest): string[] {
  const args: string[] = ["-hide_banner"];
  // Seeking before -i is fast, and exact when re-encoding; timestamps then start at 0, so the end becomes a length.
  if (req.start) args.push("-ss", String(req.start));
  args.push("-i", input);
  if (req.end !== undefined) args.push("-t", String(req.end - (req.start ?? 0)));
  args.push("-map_metadata", "0");
  const codecs = FORMATS[req.format];
  if (req.noVideo) args.push("-vn");
  else if (req.format === "gif") {
    const scale = req.maxWidth ? `scale='min(${req.maxWidth},iw)':-1:flags=lanczos,` : "";
    args.push("-vf", `fps=12,${scale}split[a][b];[a]palettegen[p];[b][p]paletteuse`, "-loop", "0");
  } else {
    // -2 keeps the height even, which H.264 needs.
    if (req.maxWidth) args.push("-vf", `scale='min(${req.maxWidth},iw)':-2`);
    args.push(...(req.copy ? ["-c:v", "copy"] : codecs.video ?? []));
  }
  if (req.noAudio) args.push("-an");
  else args.push(...(req.copy ? ["-c:a", "copy"] : codecs.audio ?? []));
  args.push("-sn");
  if (req.format === "mp4" || req.format === "mov" || req.format === "m4a") args.push("-movflags", "+faststart");
  args.push(output);
  return args;
}

const clock = (h: string, m: string, s: string) => Number(h) * 3600 + Number(m) * 60 + Number(s);

/** The input's duration ("Duration: …") and how much was written (the last "time=…"), in seconds, from ffmpeg's log. */
export function logDurations(log: string[]): { input?: number; output?: number } {
  const out: { input?: number; output?: number } = {};
  for (const line of log) {
    const d = out.input === undefined && /Duration: (\d+):(\d\d):(\d\d(?:\.\d+)?)/.exec(line);
    if (d) out.input = clock(d[1]!, d[2]!, d[3]!);
    const t = /time=(\d+):(\d\d):(\d\d(?:\.\d+)?)/.exec(line);
    if (t) out.output = clock(t[1]!, t[2]!, t[3]!);
  }
  return out;
}

/** 0:42, 1:02:03 */
export function formatDuration(seconds: number): string {
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}
