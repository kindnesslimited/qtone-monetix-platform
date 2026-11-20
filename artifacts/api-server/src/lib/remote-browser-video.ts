import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import type { Page } from "playwright-core";
import { VIDEO_MIME_TYPES, startTabVideo, stopTabVideo } from "./remote-browser-capture";

export const MP4_MIME = "video/mp4;codecs=avc1.42C033,mp4a.40.2";

/** A continuous encoded media stream, not a sequence of screenshots.
 * iPhone clients that cannot append WebM receive locally transcoded H.264/AAC.
 */
export class BrowserVideoStream {
  private transcoder?: ChildProcessWithoutNullStreams;
  private generation = 0;
  private ready = false;
  private pending: Buffer[] = [];
  private operations = Promise.resolve();
  private onChunk: (chunk: Buffer) => void = () => {};
  constructor(private control: Page) {}

  async bind() {
    await this.control.exposeFunction("deliverVideo", (encoded: string, generation: number) => {
      if (generation !== this.generation) return;
      if (typeof encoded !== "string" || encoded.length > 16_000_000) return;
      const bytes = Buffer.from(encoded, "base64");
      if (this.transcoder) {
        if (this.transcoder.stdin.writableLength > 8_000_000) {
          this.onFailure("The connection cannot keep up with this video. Reconnect to retry.");
          void this.stop();
          return;
        }
        this.transcoder.stdin.write(bytes);
      } else if (this.ready) this.onChunk(bytes);
      else this.pending.push(bytes);
    });
  }

  onFailure: (message: string) => void = () => {};

  private serialized<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.operations.then(operation);
    this.operations = result.then(() => undefined, () => undefined);
    return result;
  }

  start(page: Page, offered: string[], size: { width: number; height: number },
    begin: (mime: string) => void, chunk: (data: Buffer) => void) {
    return this.serialized(() => this.startUnlocked(page, offered, size, begin, chunk));
  }

  private async startUnlocked(page: Page, offered: string[], size: { width: number; height: number },
    begin: (mime: string) => void, chunk: (data: Buffer) => void) {
    await this.stopUnlocked();
    const generation = this.generation;
    this.onChunk = chunk;
    this.pending = [];
    const supported = await this.control.evaluate(types => types.filter(t => (globalThis as any).MediaRecorder.isTypeSupported(t)), VIDEO_MIME_TYPES);
    if (!supported.length) throw new Error("Chromium video encoding is unavailable");
    let mime = offered.find(type => supported.includes(type));
    if (!mime && offered.includes(MP4_MIME)) {
      mime = MP4_MIME;
      const encoder = spawn("ffmpeg", [
        "-hide_banner", "-loglevel", "error", "-flags", "low_delay",
        "-analyzeduration", "0", "-probesize", "32768", "-i", "pipe:0",
        "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2",
        "-c:v", "libx264", "-preset", "ultrafast", "-tune", "zerolatency",
        "-profile:v", "baseline", "-level:v", "5.1", "-pix_fmt", "yuv420p",
        "-r", "30", "-g", "30", "-keyint_min", "30", "-sc_threshold", "0", "-crf", "18",
        "-c:a", "aac", "-b:a", "128k", "-ar", "48000",
        "-movflags", "frag_keyframe+empty_moov+default_base_moof", "-frag_duration", "100000",
        "-f", "mp4", "pipe:1",
      ], { stdio: ["pipe", "pipe", "pipe"], env: { PATH: process.env.PATH, LANG: "C.UTF-8" } });
      this.transcoder = encoder;
      encoder.stderr.resume(); // Never log media, URLs, cookies or FFmpeg input.
      encoder.stdin.on("error", () => {});
      encoder.on("error", () => this.onFailure("The phone video encoder is unavailable."));
      encoder.stdout.on("data", (data: Buffer) => {
        if (generation !== this.generation) return;
        if (this.ready) this.onChunk(data); else this.pending.push(data);
      });
      encoder.on("exit", code => {
        if (generation === this.generation && code) this.onFailure("Video encoding stopped. Reconnect to retry.");
      });
    }
    if (!mime) throw new Error("No compatible video format");
    try {
      await startTabVideo(this.control, page, { ...size, generation, mimeTypes: mime === MP4_MIME ? [supported[0]] : [mime] });
      if (generation !== this.generation) return;
      begin(mime);
      this.ready = true;
      for (const bytes of this.pending) this.onChunk(bytes);
      this.pending = [];
    } catch (error) { await this.stopUnlocked(); throw error; }
  }

  stop() { return this.serialized(() => this.stopUnlocked()); }

  private async stopUnlocked() {
    this.generation++;
    this.ready = false;
    this.pending = [];
    const process = this.transcoder;
    this.transcoder = undefined;
    if (process && process.exitCode === null && process.signalCode === null) {
      await new Promise<void>(resolve => {
        let finished = false;
        const done = () => { if (!finished) { finished = true; clearTimeout(timer); resolve(); } };
        const timer = setTimeout(() => {
          process.kill("SIGKILL");
          process.stdout.destroy(); process.stderr.destroy();
          done();
        }, 1000);
        timer.unref();
        process.once("close", done);
        process.stdin.end();
        process.kill("SIGTERM");
      });
    }
    await stopTabVideo(this.control);
  }
}
