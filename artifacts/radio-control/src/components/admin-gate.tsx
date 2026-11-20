import type { ReactNode } from 'react';
import { Redirect, Link } from 'wouter';
import { useClerk, useUser } from '@clerk/react';
import { getGetRadioAccessQueryKey, useGetRadioAccess } from '@workspace/api-client-react';
import { CircleAlert, Headphones, LogOut, RefreshCw, ShieldAlert } from 'lucide-react';
import { Brand } from '@/components/brand';

const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');

export function useAdminAccess() {
  const { isLoaded, isSignedIn } = useUser();
  return useGetRadioAccess({ query: { enabled: isLoaded && !!isSignedIn, queryKey: getGetRadioAccessQueryKey() } });
}

function GateFrame({ children }: { children: ReactNode }) {
  return <div className="auth-screen"><div className="gate-card"><Brand />{children}</div></div>;
}

export function AdminGate({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn, user } = useUser();
  const { signOut } = useClerk();
  const access = useAdminAccess();
  if (!isLoaded) return <GateFrame><div className="skeleton skeleton-title" /><div className="skeleton skeleton-line" /></GateFrame>;
  if (!isSignedIn) return <Redirect to="/" />;
  if (access.isLoading) return <GateFrame><p className="gate-note" role="status">Checking administrator access</p><div className="skeleton skeleton-line" /><div className="skeleton skeleton-line short" /></GateFrame>;
  if (access.isError) return <GateFrame><div className="gate-icon gate-warn"><CircleAlert size={22} /></div><h1>We could not verify access</h1><p>The access check failed. Try again, or return to the public player.</p><div className="gate-actions"><button className="button button-primary" onClick={() => access.refetch()} data-testid="button-retry-access"><RefreshCw size={15} /> Retry</button><Link href="/listen" className="button button-secondary"><Headphones size={15} /> Listen</Link></div></GateFrame>;
  if (!access.data?.isAdmin) return <GateFrame><div className="gate-icon"><ShieldAlert size={22} /></div><h1 data-testid="text-access-denied">This workspace is for Monetix administrators</h1><p>{user?.primaryEmailAddress?.emailAddress ? <>You are signed in as <strong>{user.primaryEmailAddress.emailAddress}</strong>, which is not on the administrator list.</> : 'Your account is not on the administrator list.'} Listening never requires an account.</p><div className="gate-actions"><Link href="/listen" className="button button-primary"><Headphones size={15} /> Go to the player</Link><button className="button button-secondary" onClick={() => signOut({ redirectUrl: basePath || '/' })}><LogOut size={15} /> Use another account</button></div></GateFrame>;
  return <>{children}</>;
}
