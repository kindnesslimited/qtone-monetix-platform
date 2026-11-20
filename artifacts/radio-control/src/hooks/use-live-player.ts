import { useCallback, useEffect, useRef, useState } from 'react';

export type PlayerState = 'idle' | 'buffering' | 'playing' | 'reconnecting' | 'error';

export function liveReconnectDelayMs(attempt: number, immediate = false): number {
  if (immediate) return 100;
  const safeAttempt = Math.max(0, Math.trunc(attempt));
  return Math.min(30_000, 1_000 * 2 ** Math.min(safeAttempt, 5));
}

export function useLivePlayer(streamUrl: string | undefined) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const reconnectTimerRef = useRef<number | undefined>(undefined);
  const stallTimerRef = useRef<number | undefined>(undefined);
  const wantsPlaybackRef = useRef(false);
  const reconnectCountRef = useRef(0);
  const reconnectRef = useRef<(immediate?: boolean) => void>(() => {});
  const [state, setState] = useState<PlayerState>('idle');
  const [volume, setVolumeState] = useState(0.8);
  const [muted, setMutedState] = useState(false);

  const clearRecoveryTimers = useCallback(() => {
    if (reconnectTimerRef.current !== undefined) window.clearTimeout(reconnectTimerRef.current);
    if (stallTimerRef.current !== undefined) window.clearTimeout(stallTimerRef.current);
    reconnectTimerRef.current = undefined;
    stallTimerRef.current = undefined;
  }, []);

  const release = useCallback(() => {
    clearRecoveryTimers();
    const a = audioRef.current;
    if (!a) return;
    a.pause();
    a.removeAttribute('src');
    a.load();
  }, [clearRecoveryTimers]);

  const resumePlayback = useCallback((audio: HTMLAudioElement) => {
    void audio.play().catch((error: unknown) => {
      if (!wantsPlaybackRef.current || audioRef.current !== audio) return;
      if (error instanceof Error && error.name === 'NotAllowedError') {
        wantsPlaybackRef.current = false;
        clearRecoveryTimers();
        setState('error');
      } else reconnectRef.current();
    });
  }, [clearRecoveryTimers]);

  const scheduleReconnect = useCallback((immediate = false) => {
    if (!wantsPlaybackRef.current) return;
    if (!audioRef.current || !streamUrl) {
      setState('error');
      return;
    }
    if (reconnectTimerRef.current !== undefined) return;

    const attempt = reconnectCountRef.current++;
    const delayMs = liveReconnectDelayMs(attempt, immediate);
    setState('reconnecting');
    reconnectTimerRef.current = window.setTimeout(() => {
      reconnectTimerRef.current = undefined;
      const audio = audioRef.current;
      if (!wantsPlaybackRef.current || !audio || !streamUrl) return;

      // A fresh GET recovers streams that end at the hosting proxy's
      // per-response lifetime without requiring the listener to press Play.
      audio.removeAttribute('src');
      audio.load();
      audio.src = streamUrl;
      audio.load();
      // Source reloads preserve the listener's latest volume/mute settings.
      resumePlayback(audio);
    }, delayMs);
  }, [streamUrl, resumePlayback]);

  reconnectRef.current = scheduleReconnect;

  useEffect(() => {
    const a = new Audio();
    a.preload = 'none';
    audioRef.current = a;
    const hasSrc = () => !!a.getAttribute('src');
    let lastPosition = a.currentTime;
    let lastProgress = Date.now();
    const clearStallTimer = () => {
      if (stallTimerRef.current !== undefined) window.clearTimeout(stallTimerRef.current);
      stallTimerRef.current = undefined;
    };
    const watchForStall = () => {
      if (!wantsPlaybackRef.current || a.paused || stallTimerRef.current !== undefined) return;
      stallTimerRef.current = window.setTimeout(() => {
        stallTimerRef.current = undefined;
        if (wantsPlaybackRef.current && !a.paused && a.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) {
          reconnectRef.current(a.currentTime >= 210);
        }
      }, a.currentTime >= 210 ? 3000 : 15_000);
    };
    a.addEventListener('loadstart', () => {
      if (hasSrc()) {
        lastPosition = a.currentTime;
        lastProgress = Date.now();
        setState('buffering');
      }
    });
    a.addEventListener('waiting', () => {
      if (hasSrc()) {
        setState('buffering');
        watchForStall();
      }
    });
    a.addEventListener('stalled', () => {
      if (hasSrc() && !a.paused) {
        setState('buffering');
        watchForStall();
      }
    });
    a.addEventListener('playing', () => {
      clearStallTimer();
      reconnectCountRef.current = 0;
      setState('playing');
    });
    a.addEventListener('pause', () => {
      if ((!hasSrc() || a.paused) && !wantsPlaybackRef.current) {
        setState(s => (s === 'error' ? s : 'idle'));
      }
    });
    a.addEventListener('ended', () => {
      // A completed long response is the known relay lifetime boundary. Start
      // its replacement immediately; keep backoff for short failures/off-air.
      reconnectRef.current(a.currentTime >= 120);
    });
    a.addEventListener('error', () => {
      if (hasSrc() && wantsPlaybackRef.current) reconnectRef.current(a.currentTime >= 120);
    });
    const watchdog = window.setInterval(() => {
      if (!wantsPlaybackRef.current || !hasSrc() || a.paused) return;
      if (a.currentTime !== lastPosition) {
        lastPosition = a.currentTime;
        lastProgress = Date.now();
      } else if (Date.now() - lastProgress >= (a.currentTime >= 210 ? 3000 : 12_000)) reconnectRef.current(a.currentTime >= 210);
    }, 1000);
    const onOnline = () => {
      if (wantsPlaybackRef.current && hasSrc() && (a.error || a.ended || a.readyState < 3)) {
        clearRecoveryTimers();
        reconnectRef.current(true);
      }
    };
    window.addEventListener('online', onOnline);
    return () => {
      wantsPlaybackRef.current = false;
      clearRecoveryTimers();
      window.clearInterval(watchdog);
      window.removeEventListener('online', onOnline);
      a.pause();
      a.removeAttribute('src');
      a.load();
      audioRef.current = null;
    };
  }, [clearRecoveryTimers]);

  useEffect(() => { if (audioRef.current) { audioRef.current.volume = volume; audioRef.current.muted = muted; } }, [volume, muted]);

  const play = useCallback(() => {
    const a = audioRef.current;
    if (!a || !streamUrl) return;
    wantsPlaybackRef.current = true;
    reconnectCountRef.current = 0;
    clearRecoveryTimers();
    setState('buffering');
    a.src = streamUrl;
    a.volume = volume;
    a.muted = muted;
    a.load();
    resumePlayback(a);
  }, [streamUrl, volume, muted, clearRecoveryTimers, resumePlayback]);

  const pause = useCallback(() => {
    wantsPlaybackRef.current = false;
    reconnectCountRef.current = 0;
    release();
    setState('idle');
  }, [release]);

  // Stop the connection if the stream address changes underneath us.
  useEffect(() => () => {
    wantsPlaybackRef.current = false;
    release();
  }, [streamUrl, release]);
  useEffect(() => { setState('idle'); }, [streamUrl]);

  return {
    state, volume, muted, play, pause,
    toggle: () => (state === 'idle' || state === 'error' ? play() : pause()),
    setVolume: (v: number) => { setVolumeState(v); if (v > 0) setMutedState(false); },
    toggleMute: () => setMutedState(m => !m),
  };
}
