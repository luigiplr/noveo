// convert_media: convert, trim, resize or strip a project's audio or video with ffmpeg.wasm in the
// tab (src/media/ffmpeg.ts); the plan and its ffmpeg arguments are src/media/mediaArgs.ts.
import type { HostTool } from "./types";
import { ffmpegArgs, formatDuration, logDurations, MEDIA_FORMATS, mediaTarget, parseRequest } from "@/media/mediaArgs";
import { appPath, kb, readBytes, removeFile, writeBytes } from "./projectFiles";

const MAX_BYTES = 500 * 2 ** 20;
const TIMEOUT_S = 600;

export function convertMediaTool(changed: (path: string) => void): HostTool {
  return {
    name: "convert_media",
    description: `Converts one audio or video file in the tab with ffmpeg: change the format (${MEDIA_FORMATS.join(", ")}), trim with start/end, pull out the audio (audioOnly), scale video down to maxWidth, or drop the audio (noAudio). Writes the result beside the original (clip.mov → clip.mp4; same format → clip.trim.mp4) unless replace is true. Encodes H.264/AAC for mp4/mov/mkv, VP9/Opus for webm. Up to ${MAX_BYTES / 2 ** 20} MB in; stops after ${TIMEOUT_S / 60} minutes.`,
    idempotent: false,
    writes: true,
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "App-relative path, e.g. public/videos/intro.mov." },
        format: { type: "string", enum: MEDIA_FORMATS, description: "Output format. Default: the source's own." },
        start: { type: "string", description: "Start time: seconds (90) or h:mm:ss." },
        end: { type: "string", description: "End time: seconds (90) or h:mm:ss." },
        maxWidth: { type: "number", description: "Scale video down to this width, keeping the aspect ratio." },
        audioOnly: { type: "boolean", description: "Keep only the audio. Default format m4a from mp4/mov, opus otherwise." },
        noAudio: { type: "boolean", description: "Drop the audio track." },
        copy: { type: "boolean", description: "Keep the streams as they are, no re-encode: fast, but cuts land on keyframes and the codecs must suit the format." },
        replace: { type: "boolean", description: "Overwrite the original (deleted if the extension changes). Default false." },
      },
      required: ["path"],
    },
    async execute(input: Record<string, unknown>, { signal }) {
      const path = appPath(String(input.path ?? ""));
      const req = parseRequest(path, input);
      const bytes = await readBytes(path, MAX_BYTES);
      if (!bytes) return `${path}: not found.`;
      const size = bytes.length;
      const target = appPath(mediaTarget(path, req));
      const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
      const { runFfmpeg, MediaStopped } = await import("@/media/ffmpeg");
      let out;
      try {
        out = await runFfmpeg({ name: `input.${ext}`, bytes, outName: `output.${req.format}`, args: (i, o) => ffmpegArgs(i, o, req) }, TIMEOUT_S * 1000, signal);
      } catch (e) {
        if (e instanceof MediaStopped) return `${e.message} ffmpeg was restarted; nothing was written.`;
        throw e;
      }
      if (!out.bytes.length) return `${path}: ffmpeg wrote an empty file, so nothing was saved.`;
      await writeBytes(target, out.bytes);
      changed(target);
      let note = "";
      if (req.replace && target !== path) {
        await removeFile(path);
        changed(path);
        note = `; ${path} deleted, update references to it`;
      }
      const d = logDurations(out.log);
      const length = d.input !== undefined && d.output !== undefined ? `, ${formatDuration(d.input)} → ${formatDuration(d.output)}` : d.output !== undefined ? `, ${formatDuration(d.output)}` : "";
      return `${path} → ${target}: ${kb(size)} → ${kb(out.bytes.length)}${length}${note}`;
    },
  };
}
