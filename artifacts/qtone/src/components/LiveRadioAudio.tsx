import { useEffect, useRef, useState } from 'react';
import { attachLiveRadioRecovery } from '../lib/live-radio-recovery';

export function LiveRadioAudio({ slug, name }: { slug: string; name: string }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const recoveryRef = useRef<ReturnType<typeof attachLiveRadioRecovery> | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const source = `/api/qtone/radio/stations/${encodeURIComponent(slug)}/stream`;
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    setStatus(null);
    audio.src = source;
    const recovery = attachLiveRadioRecovery(audio, source, setStatus);
    recoveryRef.current = recovery;
    return () => {
      recovery.dispose();
      recoveryRef.current = null;
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    };
  }, [source]);
  return <>
    <audio ref={audioRef} controls autoPlay preload="none" aria-label={`Listen to ${name}`} src={source} onPlay={event => {
      document.querySelectorAll('audio').forEach(audio => { if (audio !== event.currentTarget) audio.pause(); });
    }} />
    {status && <span className="creator-radio-recovery" role="status">{status} <button type="button" className="text-button" onClick={() => recoveryRef.current?.stop()}>Stop</button></span>}
  </>;
}
