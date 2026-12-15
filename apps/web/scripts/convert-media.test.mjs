// convert_media's plan (src/media/mediaArgs.ts): the request checked, ffmpeg's arguments, the output's name.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ffmpegArgs, formatDuration, logDurations, mediaTarget, parseRequest, parseTime } from "../src/media/mediaArgs.ts";

test("times in seconds or h:mm:ss", () => {
  assert.equal(parseTime(90, "start"), 90);
  assert.equal(parseTime("90", "start"), 90);
  assert.equal(parseTime("1:30", "start"), 90);
  assert.equal(parseTime("01:02:03.5", "start"), 3723.5);
  assert.equal(parseTime("12.5s", "start"), 12.5);
  assert.equal(parseTime(undefined, "start"), undefined);
  assert.throws(() => parseTime("soon", "start"), /isn't a time/);
  assert.throws(() => parseTime(-1, "start"), /isn't a time/);
});

test("requests are checked against the source", () => {
  assert.throws(() => parseRequest("notes.txt", { format: "mp4" }), /not an audio or video file/);
  assert.throws(() => parseRequest("a.mp4", { format: "avi" }), /isn't one of/);
  assert.throws(() => parseRequest("a.mp4", {}), /Nothing to change/);
  assert.throws(() => parseRequest("a.mp4", { start: 5, end: 2 }), /end must come after start/);
  assert.throws(() => parseRequest("a.wav", { format: "mp3", noAudio: true }), /holds only audio/);
  assert.throws(() => parseRequest("a.mp3", { format: "gif" }), /no video/);
  assert.throws(() => parseRequest("a.mp4", { maxWidth: 640, copy: true }), /can't resize/);
  assert.deepEqual(parseRequest("a.MOV", { format: ".MP4" }), { format: "mp4", noVideo: false, noAudio: false, copy: false, replace: false });
});

test("pulling the audio out picks a format that fits", () => {
  assert.equal(parseRequest("a.mp4", { audioOnly: true }).format, "m4a");
  assert.equal(parseRequest("a.webm", { audioOnly: true }).format, "opus");
  assert.equal(parseRequest("a.mp4", { audioOnly: true, format: "mp3" }).noVideo, true);
  assert.equal(parseRequest("a.mp4", { audioOnly: true, maxWidth: 640 }).maxWidth, undefined);
});

test("the result goes beside the original", () => {
  const r = (path, input) => mediaTarget(path, parseRequest(path, input));
  assert.equal(r("public/clip.mov", { format: "mp4" }), "public/clip.mp4");
  assert.equal(r("public/a.b/clip.mp4", { start: 1, end: 3 }), "public/a.b/clip.trim.mp4");
  assert.equal(r("clip.mp4", { maxWidth: 720, noAudio: true }), "clip.720w.muted.mp4");
  assert.equal(r("clip.mp4", { format: "mp4" }), "clip.converted.mp4");
  assert.equal(r("clip.mp4", { start: 1, replace: true }), "clip.mp4");
  assert.equal(r("clip.mov", { format: "webm", replace: true }), "clip.webm");
});

test("ffmpeg's arguments", () => {
  const args = (path, input) => ffmpegArgs("/in/x", "/out", parseRequest(path, input));
  const trim = args("a.mp4", { start: "0:10", end: 25, maxWidth: 640 });
  assert.deepEqual(trim.slice(0, 6), ["-hide_banner", "-ss", "10", "-i", "/in/x", "-t"]);
  assert.equal(trim[6], "15");
  assert.ok(trim.includes("scale='min(640,iw)':-2"));
  assert.ok(trim.includes("libx264") && trim.includes("aac") && trim.includes("+faststart"));
  assert.equal(trim.at(-1), "/out");
  const audio = args("a.mp4", { format: "mp3" });
  assert.ok(audio.includes("-vn") && audio.includes("libmp3lame") && !audio.includes("libx264"));
  const muted = args("a.webm", { noAudio: true });
  assert.ok(muted.includes("-an") && muted.includes("libvpx-vp9") && !muted.includes("libopus"));
  const copied = args("a.mkv", { start: 2, copy: true, format: "mp4" });
  assert.deepEqual(copied.filter((a) => a === "copy").length, 2);
  const gif = args("a.mp4", { format: "gif", maxWidth: 480 });
  assert.ok(gif.includes("-an") && gif.some((a) => a.includes("palettegen") && a.includes("min(480,iw)")));
});

test("durations from ffmpeg's log", () => {
  const log = ["  Duration: 00:01:02.50, start: 0.000000, bitrate: 900 kb/s", "frame=  10 time=00:00:04.00 bitrate=1", "frame=  20 time=00:00:10.04 bitrate=1"];
  assert.deepEqual(logDurations(log), { input: 62.5, output: 10.04 });
  assert.deepEqual(logDurations([]), {});
  assert.equal(formatDuration(62.5), "1:03");
  assert.equal(formatDuration(3723), "1:02:03");
});
