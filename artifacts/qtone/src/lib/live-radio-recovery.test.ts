import test from 'node:test';
import assert from 'node:assert/strict';
import { attachLiveRadioRecovery } from './live-radio-recovery';

function fixture() {
  let clock = 0;
  let counter = 0;
  const jobs = new Map<number, { at: number; run: () => void; every: number }>();
  const add = (run: () => void, delay: number, every = 0) => { const id = ++counter; jobs.set(id, { at: clock + delay, run, every }); return id; };
  const timers = {
    setTimeout: (run: () => void, delay: number) => add(run, delay),
    clearTimeout: (id: number) => { jobs.delete(id); },
    setInterval: (run: () => void, delay: number) => add(run, delay, delay),
    clearInterval: (id: number) => { jobs.delete(id); },
  } as unknown as Pick<typeof globalThis, 'setTimeout' | 'clearTimeout' | 'setInterval' | 'clearInterval'>;
  class Audio extends EventTarget {
    autoplay = true;
    currentTime = 0; paused = false; ended = false; error: unknown = null;
    src = '/authorized-radio'; plays = 0; loads = 0; failure: Error | null = null;
    play() { this.plays++; if (this.failure) return Promise.reject(this.failure); this.paused = false; this.dispatchEvent(new Event('play')); return Promise.resolve(); }
    pause() { this.paused = true; this.dispatchEvent(new Event('pause')); }
    load() { this.loads++; this.currentTime = 0; this.error = null; this.ended = false; }
    removeAttribute() { this.src = ''; }
  }
  const audio = new Audio();
  const network = new EventTarget();
  const statuses: Array<string | null> = [];
  const recovery = attachLiveRadioRecovery(audio as unknown as HTMLAudioElement, '/authorized-radio', s => statuses.push(s), { timers, now: () => clock, network });
  const advance = (ms: number) => {
    const end = clock + ms;
    while (true) {
      const next = [...jobs].filter(([, job]) => job.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      const [id, job] = next;
      clock = job.at;
      if (job.every) job.at += job.every; else jobs.delete(id);
      job.run();
    }
    clock = end;
  };
  return { audio, network, recovery, statuses, advance, jobs };
}

test('a four-minute response ending requests fresh authorized audio immediately', () => {
  const f = fixture();
  f.audio.currentTime = 240; f.audio.ended = true;
  f.audio.dispatchEvent(new Event('ended'));
  f.advance(99); assert.equal(f.audio.loads, 0);
  f.advance(1); assert.equal(f.audio.loads, 2);
  assert.equal(f.audio.src, '/authorized-radio');
  assert.equal(f.audio.plays, 2);
  f.recovery.dispose();
});
test('short source errors back off and duplicate errors do not multiply requests', () => {
  const f = fixture();
  f.audio.dispatchEvent(new Event('error'));
  f.audio.dispatchEvent(new Event('error'));
  f.advance(1000); assert.equal(f.audio.plays, 2);
  f.audio.dispatchEvent(new Event('error'));
  f.advance(1999); assert.equal(f.audio.plays, 2);
  f.advance(1); assert.equal(f.audio.plays, 3);
  f.recovery.dispose();
});
test('manual pause, stop and unmount cancel pending retries', () => {
  for (const action of ['pause', 'stop', 'dispose'] as const) {
    const f = fixture();
    f.audio.dispatchEvent(new Event('error'));
    if (action === 'pause') f.audio.pause(); else f.recovery[action]();
    f.advance(60_000);
    assert.equal(f.audio.plays, 1, action);
    f.recovery.dispose();
    assert.equal(f.jobs.size, 0);
  }
});
test('frozen playback recovers even without a native stalled event', () => {
  const f = fixture();
  f.advance(13_000);
  assert.equal(f.audio.plays, 2);
  f.recovery.dispose();
});
test('Stop clears a failed source without autoplay and permits later manual Play', () => {
  const f = fixture();
  f.audio.error = new Error('Connection lost');
  f.audio.dispatchEvent(new Event('error'));
  f.recovery.stop();
  assert.equal(f.audio.autoplay, false);
  assert.equal(f.audio.error, null);
  f.advance(30_000); assert.equal(f.audio.plays, 1);
  void f.audio.play();
  f.audio.dispatchEvent(new Event('playing'));
  f.audio.currentTime = 240; f.audio.ended = true;
  f.audio.dispatchEvent(new Event('ended'));
  f.advance(100); assert.equal(f.audio.plays, 3);
  f.recovery.dispose();
});
test('healthy advancing audio is not interrupted', () => {
  const f = fixture();
  for (let i = 0; i < 120; i++) { f.audio.currentTime += 3; f.advance(3000); }
  assert.equal(f.audio.loads, 0);
  f.recovery.dispose();
});
test('a frozen four-minute response recovers without waiting for ended or twelve seconds', () => {
  const f = fixture();
  f.audio.currentTime = 240;
  f.audio.dispatchEvent(new Event('playing'));
  f.advance(3099);
  assert.equal(f.audio.loads, 0);
  f.advance(1);
  assert.equal(f.audio.loads, 2);
  assert.equal(f.audio.src, '/authorized-radio');
  f.recovery.dispose();
});
test('network restoration bypasses pending backoff', () => {
  const f = fixture();
  f.audio.dispatchEvent(new Event('error'));
  f.network.dispatchEvent(new Event('online'));
  f.advance(100);
  assert.equal(f.audio.plays, 2);
  f.recovery.dispose();
});
test('mobile autoplay refusal waits for a real user gesture, not an endless retry', async () => {
  const f = fixture();
  f.audio.failure = Object.assign(new Error('User gesture required'), { name: 'NotAllowedError' });
  f.audio.dispatchEvent(new Event('error'));
  f.advance(1000);
  await Promise.resolve();
  f.advance(60_000);
  assert.equal(f.audio.plays, 2);
  assert.equal(f.statuses.at(-1), 'Tap Play to listen.');
  f.recovery.dispose();
});
