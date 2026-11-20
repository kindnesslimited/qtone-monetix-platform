/** Recover live HTTP audio without renewing preview/payment authorization. */
export function attachLiveRadioRecovery(
  audio: HTMLAudioElement,
  source: string,
  status: (message: string | null) => void,
  environment: {
    timers?: Pick<typeof globalThis, 'setTimeout' | 'clearTimeout' | 'setInterval' | 'clearInterval'>;
    now?: () => number;
    network?: EventTarget;
    visibility?: Document;
  } = {},
) {
  const timers = environment.timers ?? globalThis;
  const now = environment.now ?? Date.now;
  const network = environment.network ?? (typeof window !== 'undefined' ? window : undefined);
  const visibility = environment.visibility ?? (typeof document !== 'undefined' ? document : undefined);
  let wanted = true;
  let disposed = false;
  let resetting = false;
  let attempt = 0;
  let generation = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let lastTime = audio.currentTime;
  let lastProgress = now();
  const cancelRetry = () => {
    if (retry !== undefined) timers.clearTimeout(retry);
    retry = undefined;
  };
  const recover = (immediate = false) => {
    if (!wanted || disposed || retry !== undefined) return;
    const delay = immediate ? 100 : Math.min(30_000, 1000 * 2 ** Math.min(attempt++, 5));
    status('Reconnecting…');
    retry = timers.setTimeout(() => {
      retry = undefined;
      if (!wanted || disposed) return;
      resetting = true;
      generation++;
      audio.removeAttribute('src');
      audio.load();
      audio.src = source;
      audio.load();
      lastTime = 0;
      lastProgress = now();
      play();
      resetting = false;
    }, delay);
  };
  const play = () => {
    const started = generation;
    void audio.play().catch((error: unknown) => {
      if (disposed || !wanted || started !== generation) return;
      if (error instanceof Error && error.name === 'NotAllowedError') {
        wanted = false;
        cancelRetry();
        status('Tap Play to listen.');
      } else recover();
    });
  };
  const onPlay = () => { wanted = true; lastProgress = now(); };
  const onPlaying = () => {
    cancelRetry();
    attempt = 0;
    lastTime = audio.currentTime;
    lastProgress = now();
    status(null);
  };
  const onPause = () => {
    if (!resetting && audio.paused && !audio.ended && !audio.error) {
      wanted = false;
      generation++;
      cancelRetry();
      status(null);
    }
  };
  const onEnded = () => recover(audio.currentTime >= 120);
  const onError = () => recover(audio.currentTime >= 120);
  const checkProgress = () => {
    if (!wanted || disposed) return;
    if (audio.currentTime > lastTime) {
      lastTime = audio.currentTime;
      lastProgress = now();
    } else {
      // Some mobile decoders freeze at the relay lifetime boundary without
      // emitting ended/error. Do not leave the listener silent for 12 seconds.
      const longResponse = audio.currentTime >= 210;
      if (now() - lastProgress >= (longResponse ? 3000 : 12_000)) recover(longResponse);
    }
  };
  const onOnline = () => {
    if (!wanted || disposed) return;
    if (retry !== undefined || audio.error || audio.ended) { cancelRetry(); recover(true); }
    else checkProgress();
  };
  const onVisible = () => { if (visibility?.visibilityState === 'visible') checkProgress(); };
  const events = { play: onPlay, playing: onPlaying, pause: onPause, ended: onEnded, error: onError };
  for (const [name, listener] of Object.entries(events)) audio.addEventListener(name, listener);
  network?.addEventListener('online', onOnline);
  visibility?.addEventListener('visibilitychange', onVisible);
  const watchdog = timers.setInterval(checkProgress, 1000);
  play();
  return {
    stop() {
      wanted = false;
      generation++;
      cancelRetry();
      audio.autoplay = false;
      audio.pause();
      // Clear a failed source so the native Play control remains usable after Stop.
      if (audio.error) { audio.src = source; audio.load(); }
      status(null);
    },
    dispose() {
      disposed = true;
      wanted = false;
      generation++;
      cancelRetry();
      timers.clearInterval(watchdog);
      for (const [name, listener] of Object.entries(events)) audio.removeEventListener(name, listener);
      network?.removeEventListener('online', onOnline);
      visibility?.removeEventListener('visibilitychange', onVisible);
    },
  };
}
