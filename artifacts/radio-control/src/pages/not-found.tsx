import { Link } from 'wouter';
import { Headphones } from 'lucide-react';
import { Brand } from '@/components/brand';

export default function NotFound() {
  return <div className="auth-screen"><div className="gate-card"><Brand /><h1>This page does not exist</h1><p>The address may be mistyped or the page has moved. The live station is always one tap away.</p><div className="gate-actions"><Link href="/listen" className="button button-primary"><Headphones size={15} /> Listen live</Link></div></div></div>;
}
