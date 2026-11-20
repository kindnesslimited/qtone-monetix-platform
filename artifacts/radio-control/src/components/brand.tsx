const base = import.meta.env.BASE_URL.replace(/\/$/, '');

export function assetUrl(path: string) {
  if (/^https?:/.test(path)) return path;
  if (base && path.startsWith(base + '/')) return path;
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

export function Brand({ light = false, size = 'md' }: { light?: boolean; size?: 'md' | 'lg' }) {
  return (
    <span className={`brand-logo-wrap brand-${size}`}>
      <img src={assetUrl(light ? '/monetix-logo-light.svg' : '/monetix-logo.svg')} alt="Monetix - Create. Connect. Earn." width={400} height={92} className="brand-logo" />
    </span>
  );
}
