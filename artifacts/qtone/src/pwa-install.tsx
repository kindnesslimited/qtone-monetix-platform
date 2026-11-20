import { useEffect, useId, useRef, useState } from 'react';
import { Download, Share2, X } from 'lucide-react';
import { brandName, isMonetixBrand } from './lib/platform-brand';
import { requestPwaInstall, subscribeInstallStatus, type InstallStatus } from './pwa';
import './pwa-install.css';

export function PwaInstallButton({ className = '', compact = false }: { className?: string; compact?: boolean }) {
  const [status, setStatus] = useState<InstallStatus>({ installed: false, available: false, ios: false });
  const [instructions, setInstructions] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  useEffect(() => subscribeInstallStatus(setStatus, isMonetixBrand ? 'monetix' : 'qtone'), []);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (instructions) {
      if (typeof element.showModal === 'function') element.showModal();
      else element.setAttribute('open', '');
    } else {
      if (typeof element.close === 'function') element.close();
      else element.removeAttribute('open');
    }
  }, [instructions]);
  if (status.installed) return null;
  return <>
    <button type="button" className={`pwa-install-button ${className}`} aria-label={`Install ${brandName} app`}
      onClick={() => status.available ? requestPwaInstall() : setInstructions(true)}>
      <Download size={18} aria-hidden="true"/><span>{compact ? 'Install' : 'Install app'}</span>
    </button>
    <dialog ref={dialog} className="pwa-install-dialog" onClose={() => setInstructions(false)}
      onClick={event => { if (event.target === event.currentTarget) setInstructions(false); }}
      aria-labelledby={headingId}>
      <button className="pwa-dialog-close" type="button" aria-label="Close installation instructions" onClick={() => setInstructions(false)}><X size={20}/></button>
      <div className="eyebrow">{brandName} · ON YOUR PHONE</div>
      <h2 id={headingId}>Your app. One tap away.</h2>
      <p>Add {brandName} to your home screen to open it directly, without looking for a browser tab.</p>
      {status.ios ? <ol><li>Open this site in Safari.</li><li>Tap <strong>Share</strong> <Share2 size={15} aria-hidden="true"/> in the browser toolbar.</li><li>Choose <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li></ol>
        : <ol><li>Open your browser’s menu.</li><li>Choose <strong>Install app</strong> or <strong>Add to Home screen</strong>, if available.</li><li>Confirm to add {brandName} to your device.</li></ol>}
      <p className="pwa-install-note">Installation options depend on your browser. An internet connection is required for content, messages and payments.</p>
      <button type="button" className="button button-gold" onClick={() => setInstructions(false)}>Got it</button>
    </dialog>
  </>;
}
