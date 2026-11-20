import { AlertCircle } from 'lucide-react';
import { Link } from 'wouter';

export default function NotFound() {
  return (
    <section className="form-panel" aria-label="Page not found" style={{ margin: '12px 0', color: '#fff' }}>
      <h1 style={{ fontSize: 20, display: 'flex', alignItems: 'center', gap: 8 }}><AlertCircle size={20}/>Page not found</h1>
      <Link href="/" className="button button-outline small-button" style={{ color: '#fff' }}>Back home</Link>
    </section>
  );
}
