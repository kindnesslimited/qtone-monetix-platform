type Brand = 'monetix' | 'qtone';
export type InstallStatus = { installed: boolean; available: boolean; ios: boolean };
type InstallEvent = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> };
const statusEvent = 'brand-pwa-status';
let promptEvent: InstallEvent | null = null;
let initialized = false;
let hostBrand: Brand;

function initialStatus(): InstallStatus {
  return {
    installed: window.matchMedia('(display-mode: standalone)').matches
      || Boolean((navigator as Navigator & { standalone?: boolean }).standalone),
    available: false,
    ios: /iPad|iPhone|iPod/.test(navigator.userAgent)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1),
  };
}
let status: InstallStatus = initialStatus();

function announce() {
  window.dispatchEvent(new CustomEvent(statusEvent, { detail: status }));
  document.querySelector<HTMLIFrameElement>('.qtone-domain-frame')?.contentWindow?.postMessage(
    { type: statusEvent, brand: hostBrand, ...status }, window.location.origin,
  );
}

async function install() {
  if (!promptEvent) return;
  const current = promptEvent;
  promptEvent = null;
  status = { ...status, available: false };
  try {
    await current.prompt();
    const choice = await current.userChoice;
    if (choice.outcome === 'accepted') status = { ...status, installed: true };
  } catch {
    // The install control still offers the browser's manual installation instructions.
  }
  announce();
}

/** Only the top-level window owns installation; the shared UI may be in a same-origin frame. */
export function initializePwa(brand: Brand, options: { rootShell: boolean; basePath?: string }) {
  if (window.parent !== window || initialized) return;
  initialized = true;
  hostBrand = brand;
  const base = options.rootShell ? '/' : (options.basePath || '/qtone/');
  const manifestPath = brand === 'monetix' ? '/manifest.webmanifest'
    : options.rootShell ? '/qtone/manifest-root.webmanifest' : `${base}manifest.webmanifest`;
  let manifest = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (!manifest) { manifest = document.createElement('link'); manifest.rel = 'manifest'; document.head.append(manifest); }
  manifest.href = manifestPath;
  document.documentElement.dataset.pwaBrand = brand;
  document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', brand.toUpperCase());
  document.querySelector('link[rel="apple-touch-icon"]')?.setAttribute('href',
    brand === 'monetix' ? '/pwa-icon-192.png' : '/qtone/pwa-icon-192.png');

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    promptEvent = event as InstallEvent;
    status = { ...status, available: true };
    announce();
  });
  window.addEventListener('appinstalled', () => {
    promptEvent = null;
    status = { ...status, installed: true, available: false };
    announce();
  });
  window.addEventListener('message', event => {
    const frame = document.querySelector<HTMLIFrameElement>('.qtone-domain-frame');
    if (event.origin !== window.location.origin || !frame || event.source !== frame.contentWindow) return;
    if (event.data?.type === 'brand-pwa-request-status') announce();
    if (event.data?.type === 'brand-pwa-install') void install();
  });
  const standalone = window.matchMedia('(display-mode: standalone)');
  standalone.addEventListener?.('change', () => {
    status = { ...status, installed: initialStatus().installed };
    announce();
  });
  if ('serviceWorker' in navigator && window.isSecureContext) {
    const register = () => navigator.serviceWorker.register(`${base}sw.js?brand=${brand}`, {
      scope: base, updateViaCache: 'none',
    }).catch(() => {
      console.warn('App offline support is unavailable in this browser.');
    });
    if (document.readyState === 'complete') void register();
    else window.addEventListener('load', register, { once: true });
  }
}

export function subscribeInstallStatus(callback: (value: InstallStatus) => void, brand: Brand) {
  const onStatus = (event: Event) => callback((event as CustomEvent<InstallStatus>).detail);
  const onMessage = (event: MessageEvent) => {
    if (event.origin !== window.location.origin || event.source !== window.parent
      || event.data?.type !== statusEvent || event.data.brand !== brand) return;
    callback({ installed: Boolean(event.data.installed), available: Boolean(event.data.available), ios: Boolean(event.data.ios) });
  };
  window.addEventListener(statusEvent, onStatus);
  window.addEventListener('message', onMessage);
  callback(status);
  if (window.parent !== window) window.parent.postMessage({ type: 'brand-pwa-request-status' }, window.location.origin);
  return () => {
    window.removeEventListener(statusEvent, onStatus);
    window.removeEventListener('message', onMessage);
  };
}

export function requestPwaInstall() {
  if (window.parent !== window) window.parent.postMessage({ type: 'brand-pwa-install' }, window.location.origin);
  else void install();
}
