import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, Check, ImagePlus, LoaderCircle, RefreshCw, RotateCcw, SwitchCamera, Video, X } from 'lucide-react';
import './CreatorCameraCapture.css';

export type CreatorCameraAccept = 'photo' | 'video';
export type CreatorCameraKind = 'image' | 'video';

interface CreatorCameraCaptureProps {
  accept: CreatorCameraAccept;
  onCapture: (file: File, kind: CreatorCameraKind) => void;
  disabled?: boolean;
}

type CaptureView = 'idle' | 'starting' | 'ready' | 'recording' | 'review' | 'denied' | 'unsupported' | 'error';
const MAX_RECORDING_SECONDS = 120;
const MAX_RECORDING_BYTES = 250 * 1024 * 1024;

const makeFileName = (kind: CreatorCameraKind, mimeType: string) => {
  const extension = mimeType.includes('png') ? 'png' : mimeType.includes('jpeg') ? 'jpg' : mimeType.includes('mp4') ? 'mp4' : 'webm';
  return `creator-${kind}-${new Date().toISOString().replace(/[:.]/g, '-')}.${extension}`;
};

export function CreatorCameraCapture({ accept, onCapture, disabled = false }: CreatorCameraCaptureProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pickerRef = useRef<HTMLInputElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const recordingBytesRef = useRef(0);
  const previewUrlRef = useRef<string | null>(null);
  const [view, setView] = useState<CaptureView>('idle');
  const [facing, setFacing] = useState<'user' | 'environment'>('environment');
  const [previewUrl, setPreviewUrl] = useState('');
  const [capturedFile, setCapturedFile] = useState<File | null>(null);
  const [message, setMessage] = useState('');
  const [elapsed, setElapsed] = useState(0);

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const clearPreview = useCallback(() => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    previewUrlRef.current = null;
    setPreviewUrl('');
    setCapturedFile(null);
  }, []);

  const setPreview = useCallback((file: File) => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    const url = URL.createObjectURL(file);
    previewUrlRef.current = url;
    setPreviewUrl(url);
    setCapturedFile(file);
    setView('review');
    setMessage('');
  }, []);

  useEffect(() => () => {
    recorderRef.current?.stop();
    streamRef.current?.getTracks().forEach(track => track.stop());
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
  }, []);

  useEffect(() => {
    if (view !== 'recording') return;
    const timer = window.setInterval(() => setElapsed(seconds => {
      const next = Math.min(seconds + 1, MAX_RECORDING_SECONDS);
      if (next >= MAX_RECORDING_SECONDS) window.setTimeout(() => recorderRef.current?.stop(), 0);
      return next;
    }), 1000);
    return () => window.clearInterval(timer);
  }, [view]);

  useEffect(() => {
    if (!videoRef.current || !streamRef.current || view !== 'ready') return;
    videoRef.current.srcObject = streamRef.current;
    void videoRef.current.play().catch(() => undefined);
  }, [view]);

  const startCamera = useCallback(async (nextFacing = facing) => {
    if (disabled) return;
    stopStream();
    clearPreview();
    setMessage('');
    setView('starting');
    if (!navigator.mediaDevices?.getUserMedia) {
      setView('unsupported');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: accept === 'video',
        video: { facingMode: { ideal: nextFacing }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
      streamRef.current = stream;
      setFacing(nextFacing);
      setView('ready');
    } catch (error) {
      stopStream();
      const name = error instanceof DOMException ? error.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
        setView('denied');
        setMessage('Camera access is blocked. Allow camera access in your browser settings, or choose a file instead.');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setView('error');
        setMessage('No camera was found. Choose a file from your device instead.');
      } else {
        setView('error');
        setMessage('The camera could not start. Check your device and try again, or choose a file.');
      }
    }
  }, [accept, clearPreview, disabled, facing, stopStream]);

  const switchCamera = () => {
    const next = facing === 'environment' ? 'user' : 'environment';
    void startCamera(next);
  };

  const capturePhoto = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !video.videoWidth || !video.videoHeight) {
      setMessage('The camera is still preparing. Try again in a moment.');
      return;
    }
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context) {
      setMessage('This browser could not prepare the photo. Choose a file instead.');
      return;
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(blob => {
      if (!blob) {
        setMessage('The photo could not be created. Please try again.');
        return;
      }
      const file = new File([blob], makeFileName('image', blob.type || 'image/jpeg'), { type: blob.type || 'image/jpeg' });
      stopStream();
      setPreview(file);
    }, 'image/jpeg', 0.92);
  };

  const startRecording = () => {
    const stream = streamRef.current;
    if (!stream || typeof MediaRecorder === 'undefined') {
      setMessage('Video recording is not supported here. Choose a video file instead.');
      return;
    }
    try {
      const mimeType = ['video/mp4;codecs=h264,aac', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
        .find(type => MediaRecorder.isTypeSupported(type));
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];
      recordingBytesRef.current = 0;
      setElapsed(0);
      recorder.ondataavailable = event => {
        if (event.data.size > 0) {
          recordingBytesRef.current += event.data.size;
          if (recordingBytesRef.current > MAX_RECORDING_BYTES) {
            recorder.stop();
            return;
          }
          chunksRef.current.push(event.data);
        }
      };
      recorder.onerror = () => {
        stopStream();
        setView('error');
        setMessage('Recording stopped unexpectedly. Please try again.');
      };
      recorder.onstop = () => {
        if (recordingBytesRef.current > MAX_RECORDING_BYTES) {
          chunksRef.current = [];
          recordingBytesRef.current = 0;
          stopStream();
          setView('error');
          setMessage('Camera recording reached 250 MiB. Record a shorter clip.');
          return;
        }
        const type = recorder.mimeType || 'video/webm';
        const blob = new Blob(chunksRef.current, { type });
        chunksRef.current = [];
        if (blob.size > 0) {
          const file = new File([blob], makeFileName('video', type), { type });
          stopStream();
          setPreview(file);
        } else {
          stopStream();
          setView('error');
          setMessage('No video was recorded. Please try again.');
        }
      };
      recorder.start(250);
      setView('recording');
      setMessage('');
    } catch {
      setView('error');
      setMessage('Video recording could not start on this device.');
    }
  };

  const stopRecording = () => {
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
  };

  const chooseFile = () => pickerRef.current?.click();

  const onPickedFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    const valid = accept === 'photo' ? file.type.startsWith('image/') : file.type.startsWith('video/');
    if (!valid) {
      setMessage(accept === 'photo' ? 'Choose an image file.' : 'Choose a video file.');
      return;
    }
    stopStream();
    setPreview(file);
  };

  const retake = () => {
    clearPreview();
    void startCamera(facing);
  };

  const confirmCapture = () => {
    if (!capturedFile || disabled) return;
    onCapture(capturedFile, accept === 'photo' ? 'image' : 'video');
    clearPreview();
    setView('idle');
  };

  const formatTime = (seconds: number) => `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`;
  const isVideo = accept === 'video';
  const hasCamera = view === 'ready' || view === 'recording';
  const statusText = view === 'starting' ? 'Starting camera…'
    : view === 'recording' ? `Recording ${formatTime(elapsed)} / 02:00`
      : view === 'ready' ? `${isVideo ? 'Video' : 'Photo'} camera ready`
        : view === 'review' ? 'Review your capture'
          : view === 'denied' ? 'Camera permission denied'
            : view === 'unsupported' ? 'Camera unavailable in this browser'
              : view === 'error' ? 'Camera needs attention'
                : 'Camera ready when you are';

  return (
    <section className="creator-camera" data-testid="creator-camera-capture" aria-label={isVideo ? 'Video capture' : 'Photo capture'}>
      <div className="creator-camera__heading">
        <span className="creator-camera__mark" aria-hidden="true">{isVideo ? <Video size={15} /> : <Camera size={15} />}</span>
        <span className="creator-camera__title">{isVideo ? 'Record video' : 'Take a photo'}</span>
        {isVideo && <small className="creator-camera__limit">2 min · 250 MiB max</small>}
        <span className={`creator-camera__status creator-camera__status--${view}`} role="status" aria-live="polite" data-testid="status-camera-state">
          {view === 'starting' && <LoaderCircle size={12} className="creator-camera__spin" />}
          {view === 'recording' && <i aria-hidden="true" />}
          {statusText}
        </span>
      </div>

      <div className={`creator-camera__stage${hasCamera ? ' is-live' : ''}${view === 'review' ? ' is-review' : ''}`} data-testid="camera-preview-stage">
        {view === 'review' && previewUrl && capturedFile && (
          isVideo
            ? <video className="creator-camera__preview" src={previewUrl} controls playsInline aria-label="Video preview" data-testid="preview-captured-video" />
            : <img className="creator-camera__preview" src={previewUrl} alt="Captured photo preview" data-testid="preview-captured-image" />
        )}
        {hasCamera && <video ref={videoRef} className="creator-camera__feed" muted playsInline aria-label="Live camera preview" data-testid="video-live-preview" />}
        {!hasCamera && view !== 'review' && (
          <div className="creator-camera__empty" data-testid="camera-placeholder">
            <span className="creator-camera__empty-icon" aria-hidden="true">{view === 'denied' || view === 'unsupported' ? <CameraOff size={20} /> : isVideo ? <Video size={21} /> : <Camera size={21} />}</span>
            <span>{view === 'denied' || view === 'unsupported' || view === 'error' ? message || statusText : 'Capture on this device'}</span>
          </div>
        )}
        {view === 'recording' && <span className="creator-camera__recording-time" data-testid="status-recording-time">{formatTime(elapsed)}</span>}
        <canvas ref={canvasRef} className="creator-camera__canvas" aria-hidden="true" />
      </div>

      {message && view !== 'denied' && view !== 'unsupported' && view !== 'error' && (
        <p className="creator-camera__message" role="status" data-testid="status-camera-message">{message}</p>
      )}
      {(view === 'denied' || view === 'unsupported' || view === 'error') && (
        <p className="creator-camera__message creator-camera__message--alert" role="status" data-testid={`status-camera-${view}`}>{message || statusText}</p>
      )}

      <div className="creator-camera__controls">
        {view === 'review' ? (
          <>
            <button type="button" className="creator-camera__button creator-camera__button--quiet" onClick={retake} disabled={disabled} data-testid="button-camera-retake">
              <RotateCcw size={15} /> Retake
            </button>
            <button type="button" className="creator-camera__button creator-camera__button--primary" onClick={confirmCapture} disabled={disabled || !capturedFile} data-testid="button-camera-use">
              <Check size={15} /> Use {isVideo ? 'video' : 'photo'}
            </button>
          </>
        ) : (
          <>
            {view === 'idle' || view === 'denied' || view === 'unsupported' || view === 'error' ? (
              <button type="button" className="creator-camera__button creator-camera__button--primary" onClick={() => void startCamera()} disabled={disabled} data-testid="button-camera-start">
                <Camera size={15} /> Open camera
              </button>
            ) : view === 'starting' ? (
              <button type="button" className="creator-camera__button creator-camera__button--primary" disabled data-testid="button-camera-starting">
                <LoaderCircle size={15} className="creator-camera__spin" /> Starting
              </button>
            ) : view === 'recording' ? (
              <button type="button" className="creator-camera__button creator-camera__button--record" onClick={stopRecording} disabled={disabled} data-testid="button-camera-stop-recording">
                <span aria-hidden="true" /> Stop recording
              </button>
            ) : (
              <button
                type="button"
                className={`creator-camera__button creator-camera__button--capture${isVideo ? ' creator-camera__button--record' : ''}`}
                onClick={isVideo ? startRecording : capturePhoto}
                disabled={disabled}
                data-testid={isVideo ? 'button-camera-record' : 'button-camera-shutter'}
              >
                {isVideo ? <><span aria-hidden="true" /> Record</> : <><Camera size={16} /> Capture</>}
              </button>
            )}
            {hasCamera && view !== 'recording' && (
              <button type="button" className="creator-camera__icon-button" onClick={switchCamera} disabled={disabled} aria-label="Switch camera" title="Switch camera" data-testid="button-camera-switch">
                <SwitchCamera size={17} />
              </button>
            )}
            {hasCamera && view !== 'recording' && (
              <button type="button" className="creator-camera__button creator-camera__button--quiet creator-camera__close" onClick={() => { stopStream(); setView('idle'); }} disabled={disabled} data-testid="button-camera-close">
                <X size={15} /> Close
              </button>
            )}
          </>
        )}
        {view !== 'review' && (
          <>
            <input ref={pickerRef} className="creator-camera__file-input" type="file" accept={isVideo ? 'video/*' : 'image/*'} onChange={onPickedFile} disabled={disabled} data-testid="input-camera-file" aria-label={isVideo ? 'Choose a video file' : 'Choose an image file'} />
            <button type="button" className="creator-camera__button creator-camera__button--quiet creator-camera__picker" onClick={chooseFile} disabled={disabled} data-testid="button-camera-choose-file">
              <ImagePlus size={15} /> Choose file
            </button>
          </>
        )}
      </div>
      <span className="creator-camera__sr-only" data-testid="status-camera-upload-handoff">
        {capturedFile ? `${capturedFile.name}, ready for review` : ''}
      </span>
    </section>
  );
}

export default CreatorCameraCapture;
