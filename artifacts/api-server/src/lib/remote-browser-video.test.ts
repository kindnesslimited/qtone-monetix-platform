import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";
import { BrowserVideoStream, MP4_MIME } from "./remote-browser-video";
import { launchVideoBrowser } from "./remote-browser-capture";
import { isPublicIpAddress } from "./remote-browser-address";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

test("reconnecting video cannot stop a newer recorder or overlap capture operations", async () => {
  let inFlight = 0, starts = 0;
  const events: string[] = [];
  const control = {
    isClosed: () => false,
    evaluate: async (_fn: unknown, argument: any) => {
      if (Array.isArray(argument)) return ["video/webm;codecs=vp8,opus"];
      inFlight++;
      assert.equal(inFlight, 1, "capture stop/start must be serialized");
      await new Promise(resolve => setTimeout(resolve, 5));
      if (argument?.mimeTypes) {
        starts++; events.push("start");
        inFlight--;
        return { mimeType: "video/webm;codecs=vp8,opus", width: 390, height: 700 };
      }
      events.push("stop"); inFlight--;
      return undefined;
    },
  } as unknown as Page;
  const page = {
    bringToFront: async () => undefined,
    keyboard: { down: async () => undefined, up: async () => undefined, press: async () => undefined },
  } as unknown as Page;
  const video = new BrowserVideoStream(control);
  const start = () => video.start(page, ["video/webm;codecs=vp8,opus"], { width: 390, height: 700 }, () => {}, () => {});
  await Promise.all([start(), video.stop(), start(), video.stop()]);
  assert.equal(starts, 2);
  assert.equal(events.at(-1), "stop");
  assert.equal(inFlight, 0);
});

test("native phone-format capture contains moving video and audible tab audio", { skip: process.env.RUN_BROWSER_INTEGRATION !== "1" }, async () => {
  const browser = await launchVideoBrowser("/repl/tools/bin/chromium", { width: 390, height: 700 }, isPublicIpAddress);
  const video = new BrowserVideoStream(browser.capturePage);
  const directory = await mkdtemp(join(tmpdir(), "browser-audio-check-"));
  try {
    const page = browser.context.pages().find(page => page !== browser.capturePage)!;
    await page.goto("https://example.com");
    await page.evaluate(async () => {
      const audio = new (globalThis as any).AudioContext();
      const tone = audio.createOscillator();
      tone.frequency.value = 440;
      tone.connect(audio.destination);
      tone.start();
      await audio.resume();
      const movie = (globalThis as any).document.createElement("video");
      movie.src = "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.webm";
      movie.muted = true; movie.loop = true; movie.autoplay = true;
      movie.style.width = "100%";
      (globalThis as any).document.body.prepend(movie);
      await movie.play();
    });
    await video.bind();
    const chunks: Buffer[] = [];
    let firstByteMs = 0;
    const start = performance.now();
    await video.start(page, [MP4_MIME], { width: 390, height: 700 }, () => {}, chunk => {
      if (!firstByteMs) firstByteMs = Math.round(performance.now() - start);
      chunks.push(chunk);
    });
    await new Promise(resolve => setTimeout(resolve, 5000));
    await video.stop();
    const path = join(directory, "synthetic-audio.mp4");
    await writeFile(path, Buffer.concat(chunks));
    const pcm = spawnSync("ffmpeg", ["-v", "error", "-i", path, "-map", "0:a:0", "-f", "f32le", "-ac", "1", "-ar", "8000", "pipe:1"], { maxBuffer: 1_000_000, timeout: 5000 });
    assert.equal(pcm.status, 0, pcm.stderr?.toString());
    let sum = 0;
    for (let offset = 0; offset < pcm.stdout.length; offset += 4) sum += pcm.stdout.readFloatLE(offset) ** 2;
    const rms = Math.sqrt(sum / (pcm.stdout.length / 4));
    assert.ok(rms > .01, "decoded sound must be audible, not a silent audio track");
    const frames = spawnSync("ffmpeg", ["-v", "error", "-i", path, "-an", "-vf", "fps=2,scale=32:32", "-f", "framemd5", "pipe:1"], { maxBuffer: 1_000_000, timeout: 5000 });
    assert.equal(frames.status, 0, frames.stderr?.toString());
    const hashes = new Set(frames.stdout.toString().split("\n").filter(line => line && !line.startsWith("#")).map(line => line.split(",").at(-1)?.trim()));
    assert.ok(hashes.size > 1, "actual captured public-video pixels must change, not just frame counters");
    console.log({ firstByteMs, distinctVideoFrames: hashes.size, decodedAudioSamples: pcm.stdout.length / 4, audioRms: Math.round(rms * 1000) / 1000 });
  } finally {
    await video.stop();
    await browser.cleanup();
    await rm(directory, { recursive: true, force: true });
  }
});
