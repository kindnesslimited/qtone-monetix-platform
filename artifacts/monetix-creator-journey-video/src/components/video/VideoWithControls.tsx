import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, Pause, Play, Repeat, Volume2, VolumeX } from 'lucide-react';
import VideoTemplate, { SCENE_DURATIONS } from './VideoTemplate';
import { useSceneControls } from './useSceneControls';

const SCENE_DETAILS: Record<string, { title: string; filePath: string }> = {
  scene1: { title: 'Member sign-up', filePath: 'src/components/video/GuideScenes.tsx' },
  scene2: { title: 'Pay · 30-day access', filePath: 'src/components/video/GuideScenes.tsx' },
  scene3: { title: 'Discover · membership', filePath: 'src/components/video/GuideScenes.tsx' },
  scene4: { title: 'Creator setup', filePath: 'src/components/video/GuideScenes.tsx' },
  scene5: { title: 'Creator earnings', filePath: 'src/components/video/GuideScenes.tsx' },
  scene6: { title: 'Monthly review · end card', filePath: 'src/components/video/GuideScenes.tsx' },
};

function formatTime(value: number) {
  const totalSeconds = Math.max(0, Math.floor(value / 1000));
  return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, '0')}`;
}

function PlaybackStatus({
  sceneKeys, activeIndex, activeDuration, activeStartTime, totalDuration, tick, paused, onJumpTo,
}: {
  sceneKeys: string[];
  activeIndex: number;
  activeDuration: number;
  activeStartTime: number;
  totalDuration: number;
  tick: number;
  paused: boolean;
  onJumpTo: (index: number) => void;
}) {
  const [elapsed, setElapsed] = useState(0);
  const elapsedBaseRef = useRef(0);
  useEffect(() => {
    elapsedBaseRef.current = 0;
    setElapsed(0);
  }, [tick]);
  useEffect(() => {
    if (paused) return;
    const startedAt = performance.now();
    const id = window.setInterval(() => setElapsed(elapsedBaseRef.current + (performance.now() - startedAt)), 60);
    return () => {
      window.clearInterval(id);
      elapsedBaseRef.current += performance.now() - startedAt;
    };
  }, [tick, paused]);
  const progress = activeDuration > 0 ? Math.min(1, elapsed / activeDuration) : 0;
  const totalElapsed = Math.min(totalDuration, activeStartTime + Math.min(elapsed, activeDuration));
  return <>
    <div className="flex min-w-0 flex-1 items-center gap-[.6vmin]">
      {sceneKeys.map((key, index) => <button key={key} onClick={() => onJumpTo(index)} aria-label={`Jump to scene ${index + 1}`} aria-current={index === activeIndex ? 'true' : undefined} className="relative h-[.9vmin] min-h-[8px] flex-1 overflow-hidden rounded-full bg-white/20 hover:h-[1.2vmin]">
        {index < activeIndex && <span className="absolute inset-0 rounded-full bg-[#e2c27e]" />}
        {index === activeIndex && <span className="absolute inset-y-0 left-0 rounded-full bg-[#f0d391]" style={{ width: `${progress * 100}%` }} />}
      </button>)}
    </div>
    <span className="shrink-0 font-mono text-[1.6vmin] tabular-nums text-white/65">{activeIndex + 1}/{sceneKeys.length}</span>
    <span className="min-w-[8.7ch] shrink-0 text-right font-mono text-[1.6vmin] tabular-nums text-white/80" role="timer" aria-label={`Playback time ${formatTime(totalElapsed)} of ${formatTime(totalDuration)}`}>{formatTime(totalElapsed)} / {formatTime(totalDuration)}</span>
  </>;
}

function ToolButton({ label, pressed, onClick, children }: { label: string; pressed?: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" onClick={onClick} title={label} aria-label={label} aria-pressed={pressed} className={`flex h-[5.2vmin] w-[5.2vmin] shrink-0 items-center justify-center rounded-[.8vmin] transition-colors hover:bg-white/10 ${pressed ? 'text-[#f0d391]' : 'text-white/70 hover:text-white'}`}>{children}</button>;
}

export default function VideoWithControls() {
  const isIframed = typeof window !== 'undefined' && window.self !== window.top;
  const {
    sceneKeys, activeIndex, locked, paused, mountKey, tick, durations, activeDuration, activeStartTime,
    totalDuration, onSceneChange, jumpTo, toggleLock, togglePause,
  } = useSceneControls(SCENE_DURATIONS);
  const [muted, setMuted] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [hovering, setHovering] = useState(false);
  const [tapPinned, setTapPinned] = useState(false);
  const sensorRef = useRef<HTMLDivElement | null>(null);

  const handleJumpTo = useCallback((index: number) => {
    jumpTo(index);
    const key = sceneKeys[index];
    const details = SCENE_DETAILS[key];
    if (!details?.filePath) return;
    window.parent.postMessage({
      type: 'REPLIT_VIDEO_SCENE_SELECTED',
      payload: { sceneIndex: index, sceneCount: sceneKeys.length, sceneTitle: details.title || key, filePath: details.filePath, lineNumber: 1 },
    }, '*');
  }, [jumpTo, sceneKeys]);

  useEffect(() => {
    if (!paused) return;
    const animations = document.getAnimations().filter((animation) => animation.playState === 'running');
    animations.forEach((animation) => animation.pause());
    return () => animations.forEach((animation) => animation.play());
  }, [paused]);

  useEffect(() => {
    if (!(collapsed && tapPinned)) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === 'mouse') return;
      if (sensorRef.current && !sensorRef.current.contains(event.target as Node)) setTapPinned(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [collapsed, tapPinned]);

  const visible = !collapsed || hovering || tapPinned;
  if (!isIframed) return <VideoTemplate />;

  return <div className="relative h-screen w-full overflow-hidden">
    <VideoTemplate key={mountKey} durations={durations} loop paused={paused} muted={muted} onSceneChange={onSceneChange} />
    <div
      ref={sensorRef}
      className="film-control-sensor absolute bottom-0 left-0 right-0 z-50 flex flex-col justify-end"
      style={{ height: '25%' }}
      onPointerEnter={(event) => { if (event.pointerType === 'mouse') setHovering(true); }}
      onPointerLeave={(event) => { if (event.pointerType === 'mouse') setHovering(false); }}
      onPointerDown={(event) => { if (event.pointerType !== 'mouse' && collapsed) setTapPinned(true); }}
    >
      <div className="w-full flex-1" aria-hidden="true" />
      <div className={`flex items-center gap-[1vmin] border-t border-white/10 bg-[#21100f]/80 px-[1.5vmin] py-[.8vmin] backdrop-blur-xl transition-all duration-200 ${visible ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-full opacity-0'}`} aria-hidden={!visible}>
        <ToolButton label={paused ? 'Play' : 'Pause'} onClick={togglePause}>{paused ? <Play size="2.7vmin" /> : <Pause size="2.7vmin" />}</ToolButton>
        <ToolButton label={locked ? 'Loop current scene: on' : 'Loop current scene: off'} pressed={locked} onClick={toggleLock}><Repeat size="2.6vmin" /></ToolButton>
        <ToolButton label={muted ? 'Unmute audio' : 'Mute audio'} pressed={muted} onClick={() => setMuted((value) => !value)}>{muted ? <VolumeX size="2.6vmin" /> : <Volume2 size="2.6vmin" />}</ToolButton>
        <div className="h-[3.2vmin] w-px shrink-0 bg-white/20" />
        <PlaybackStatus sceneKeys={sceneKeys} activeIndex={activeIndex} activeDuration={activeDuration} activeStartTime={activeStartTime} totalDuration={totalDuration} tick={tick} paused={paused} onJumpTo={handleJumpTo} />
        <ToolButton label={collapsed ? 'Show controls' : 'Hide controls'} onClick={() => {
          setCollapsed((value) => {
            if (!value) { setHovering(false); setTapPinned(false); }
            return !value;
          });
        }}>{collapsed ? <ChevronUp size="3.2vmin" /> : <ChevronDown size="3.2vmin" />}</ToolButton>
      </div>
    </div>
  </div>;
}
