import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { useUser } from '@clerk/react';
import { ArrowRight, FileText, Menu, Radio, Tv, X } from 'lucide-react';
import { Brand } from '@/components/brand';
import { useAdminAccess } from '@/components/admin-gate';
import { VisitorSupportChat } from '@/pages/monetix-features';
import { getGetPublicSiteContentQueryKey, useGetPublicSiteContent } from '@workspace/api-client-react';

export function usePublicCopy(search: RegExp, fallback: string) {
  const query = useGetPublicSiteContent({ query: { queryKey: getGetPublicSiteContentQueryKey() } });
  return query.data?.find(item => search.test(`${item.key} ${item.label}`))?.value ?? fallback;
}

const ownerMail = 'mailto:bepayapp@gmail.com?subject=Monetix%20for%20my%20station';

export function PublicNavigation() {
  const [open, setOpen] = useState(false);
  const [location] = useLocation();
  const { isSignedIn } = useUser();
  const adminAccess = useAdminAccess();
  const workspaceHref = isSignedIn ? '/dashboard' : '/sign-in';
  const navLinks = [
    { href: '/radio', label: 'Radio', icon: Radio },
    { href: '/tv', label: 'TV', icon: Tv },
    { href: '/what-is-monetix', label: 'What is Monetix', icon: FileText },
    { href: '/for-stations', label: 'For broadcasters' },
  ];
  return <header className="monetix-nav">
    <Link href="/" className="monetix-nav-brand" aria-label="Monetix home" onClick={() => setOpen(false)}><Brand /></Link>
    <button type="button" className="monetix-menu-toggle" onClick={() => setOpen(value => !value)} aria-label={open ? 'Close navigation' : 'Open navigation'} aria-expanded={open}>
      {open ? <X size={21} /> : <Menu size={21} />}
    </button>
    <nav className={`monetix-nav-links ${open ? 'monetix-nav-open' : ''}`} aria-label="Main navigation">
      <a href="/" className="monetix-nav-link" onClick={() => setOpen(false)}>Creators &amp; Live</a>
      {navLinks.map(({ href, label, icon: Icon }) => <Link key={href} href={href} className={`monetix-nav-link ${location === href ? 'is-current' : ''}`} onClick={() => setOpen(false)}>{Icon && <Icon size={15} />}{label}</Link>)}
      <Link href={workspaceHref} className="monetix-workspace-link" onClick={() => setOpen(false)} data-testid="link-public-workspace">{isSignedIn && adminAccess.data?.isAdmin ? 'Admin workspace' : isSignedIn && adminAccess.data?.isOwner ? 'Owner report' : 'Workspace'} <ArrowRight size={14} /></Link>
    </nav>
  </header>;
}

export function PublicFooter() {
  const tagline = usePublicCopy(/global\.footerTagline/i, 'Broadcasts, closer to the people who listen.');
  return <footer className="monetix-footer">
    <Link href="/" aria-label="Monetix home"><Brand /></Link>
    <p data-testid="text-footer-tagline">{tagline}</p>
    <div className="monetix-footer-links"><Link href="/radio">Radio directory</Link><Link href="/tv">TV stations</Link><Link href="/what-is-monetix">What is Monetix</Link><Link href="/for-stations">Apply as a broadcaster</Link><a href="/">Creator workspace</a></div>
    <small>© Monetix · Create. Connect. Earn.</small>
  </footer>;
}

export function PublicLayout({ children }: { children: ReactNode }) {
  const announcement = usePublicCopy(/global\.announcement/i, '');
  return <div className="monetix-public">
    <PublicNavigation />
    {announcement.trim() && <aside className="public-announcement" data-testid="text-site-announcement">{announcement}</aside>}
    {children}<PublicFooter /><VisitorSupportChat />
  </div>;
}

export { ownerMail };
