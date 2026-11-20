import { brandText } from '@/lib/platform-brand';
import { useState, type ReactNode } from 'react';
import { AlertCircle, Check, Copy } from 'lucide-react';

export function errorStatus(error: unknown): number | null {
  if (error && typeof error === 'object' && 'status' in error) {
    const s = (error as { status?: unknown }).status;
    if (typeof s === 'number') return s;
  }
  return null;
}

function errorTextRaw(error: unknown, fallback: string): string {
  if (error && typeof error === 'object' && 'data' in error) {
    const data = (error as { data?: unknown }).data;
    if (data && typeof data === 'object' && 'error' in data) {
      const m = (data as { error?: unknown }).error;
      if (typeof m === 'string' && m.trim()) return m;
    }
  }
  return fallback;
}

const EXPONENT: Record<string, number> = { RWF: 0 };
export function formatMoney(amountMinor: number, currency: string): string {
  const exp = EXPONENT[currency] ?? 2;
  const value = amountMinor / 10 ** exp;
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency, minimumFractionDigits: exp, maximumFractionDigits: exp }).format(value);
  } catch {
    return `${value.toFixed(exp)} ${currency}`;
  }
}

export function formatDate(iso: string | null | undefined, withTime = true): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, withTime
    ? { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }
    : { year: 'numeric', month: 'short', day: 'numeric' });
}

/** Client-side CSV with spreadsheet formula-injection prevention. */
export function downloadCsv(filename: string, header: string[], rows: Array<Array<string | number | boolean | null | undefined>>) {
  const cell = (v: string | number | boolean | null | undefined) => {
    let s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csv = [header, ...rows].map(r => r.map(cell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Only Stripe-hosted billing pages; escape a same-origin hosting frame. */
export function redirectToStripe(url: string | null | undefined): boolean {
  if (!url) return false;
  let parsed: URL;
  try { parsed = new URL(url); } catch { return false; }
  if (parsed.protocol !== 'https:' || !['checkout.stripe.com', 'billing.stripe.com'].includes(parsed.hostname)) return false;
  let target: Window = window;
  try {
    if (window.top && window.top !== window && window.top.location.origin === window.location.origin) target = window.top;
  } catch { target = window; }
  target.location.assign(parsed.toString());
  return true;
}

export function CopyButton({ value, label = 'Copy', testId }: { value: string; label?: string; testId: string }) {
  const [done, setDone] = useState(false);
  return <button type="button" className="ca-copy" data-testid={testId} aria-label={label}
    onClick={async () => {
      try { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1600); } catch { /* clipboard blocked */ }
    }}>{done ? <Check size={14}/> : <Copy size={14}/>}<span>{done ? 'Copied' : label}</span></button>;
}

export function CodeBlock({ code, testId }: { code: string; testId: string }) {
  return <div className="ca-code"><CopyButton value={code} testId={`button-copy-${testId}`}/><pre data-testid={`code-${testId}`}><code>{code}</code></pre></div>;
}

export function Pill({ tone, children, testId }: { tone: 'ok' | 'warn' | 'bad' | 'muted' | 'brand'; children: ReactNode; testId?: string }) {
  return <span className={`ca-pill ca-pill-${tone}`} data-testid={testId}>{children}</span>;
}

export function statusTone(s: string): 'ok' | 'warn' | 'bad' | 'muted' {
  if (['succeeded', 'delivered', 'enabled', 'active', 'sent'].includes(s)) return 'ok';
  if (['failed', 'suspended', 'revoked', 'error'].includes(s)) return 'bad';
  if (['pending', 'queued', 'retrying'].includes(s)) return 'warn';
  return 'muted';
}

export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return <div className="ca-skeleton" data-testid="status-loading" aria-busy="true" aria-label="Loading">
    {Array.from({ length: rows }, (_, i) => <div key={i} className="ca-skel-row" style={{ animationDelay: `${i * 90}ms` }}/>)}
  </div>;
}

export function ErrorState({ message, retry }: { message: string; retry: () => void }) {
  return <div className="ca-state ca-state-error" role="alert" data-testid="status-error">
    <AlertCircle size={20}/><div><strong>{message}</strong><span>Your data is safe. Check your connection and try again.</span></div>
    <button className="button button-outline" onClick={retry} data-testid="button-retry">Try again</button>
  </div>;
}

export function EmptyState({ title, body, children }: { title: string; body: string; children?: ReactNode }) {
  return <div className="ca-empty" data-testid="state-empty"><span className="ca-empty-mark" aria-hidden="true">{'{ }'}</span><strong>{title}</strong><p>{body}</p>{children}</div>;
}

export const errorText = (...args: Parameters<typeof errorTextRaw>): string => brandText(errorTextRaw(...args));
