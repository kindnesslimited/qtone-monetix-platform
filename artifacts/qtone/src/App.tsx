import { brandName, brandText, isMonetixBrand } from '@/lib/platform-brand';
import { createContext, type FormEvent, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { MutationCache, QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { ClerkProvider, SignIn, SignUp, useAuth, useClerk } from '@clerk/react';
import { publishableKeyFromHost } from '@clerk/react/internal';
import { ErrorBoundary } from '@/components/error-boundary';
import { Coins, Info, Link2, Play, Trophy } from 'lucide-react';
import { Toaster } from '@/components/ui/toaster';
import { toast } from '@/hooks/use-toast';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/not-found';
import { UtilitiesPage } from './utilities';
import { QtoneMembershipPage } from './membership';
import { FootballPage } from './football/FootballPage';
import { RadioStudioPanel } from './components/RadioStudioPanel';
import { BroadcastChannels, BroadcastIconButton, InlineRadioPlayer, InlineTvPlayer, InlineTvUnavailable, useCreatorBroadcast, useRadioOnAir } from './components/BroadcastChannels';
import { AdminCommunications } from './admin-communications';
import { AdminAyrshareDashboard, AdminContentViews, AdminUtilityPayments, AdminMonetixUtilityChannels } from './admin-reports';
import { AdminMonetixEjoheza } from './monetix-ejoheza';
import { AdminRraPanel } from './rra-admin';
import { AdminMonetixCashback } from './monetix-cashback';
import { AdminMonetixChatCopy } from './monetix-chat-copy';
import { adminSectionIssue, adminSectionSources, initialAdminSection, type AdminSection } from './lib/admin-section-state';
import { AdminQtoneCashouts, CreatorCashoutPanel } from './qtone-cashouts';
import CreatorEarningsOverview from './components/CreatorEarningsOverview';
import { CompanyFinancePanel } from './company-finance';
import { FundExchangePanel } from './fund-exchange';
import { CreatorApiPortalPage } from './creator-api/CreatorApiPortalPage';
import { AdminCreatorApiPage } from './creator-api/AdminCreatorApiPage';
import { BrochurePage } from './brochure-page';
import { AdminMonetixMonthlyRevenue, CreatorMonetixMonthlyRevenue, MonetixMonthlyGuide } from './monetix-monthly-revenue';
import { MonetixWhatsAppAdminPage } from './monetix-whatsapp/MonetixWhatsAppAdminPage';
import { MonetixWhatsAppCreatorPage } from './monetix-whatsapp/MonetixWhatsAppCreatorPage';
import MemberDashboardPage from './member-dashboard';
import { DataDeletionPage, PrivacyPage, TermsPage } from './legal-pages';
import {
  useGetQtoneDiscovery, useGetQtoneCreator, useGetQtoneContent, useGetQtoneCurrentUser,
  useGetQtoneCreatorBrowserLinks,
  useGetQtoneMyCreatorProfile, useSaveQtoneMyCreatorProfile, useListQtoneMyContent,
  useCreateQtoneContent, useUpdateQtoneContent, useDeleteQtoneContent,
  useGetQtoneCreatorDashboard, useRequestQtoneUploadUrl, useCompleteQtoneUpload,
  useGetQtoneAdminDashboard, useListQtoneAdminCreators, useUpdateQtoneCreatorStatus,
  useListQtoneAdminContent, useReviewQtoneContent, useListQtoneMarketRules,
  useSaveQtoneMarketRules, getGetQtoneDiscoveryQueryKey, getGetQtoneCurrentUserQueryKey,
  getListQtoneMyContentQueryKey,
  getGetQtoneMyCreatorProfileQueryKey, getGetQtoneCreatorDashboardQueryKey,
  getGetQtoneAdminDashboardQueryKey, getListQtoneAdminCreatorsQueryKey,
  getListQtoneAdminContentQueryKey, getListQtoneMarketRulesQueryKey,
  useLogoutQtoneCreator, useGetQtoneMyConnections, useStartQtoneConnection, useDisconnectQtoneChannel,
  useListQtoneAuthAccounts, useSwitchQtoneAuthAccount, getListQtoneAuthAccountsQueryKey,
  useImportQtoneChannelPosts, useListQtoneImportedPosts, useAddQtoneImportedPost,
  getGetQtoneMyConnectionsQueryKey, getListQtoneImportedPostsQueryKey,
  useRecordQtoneView, useUpdateQtoneMemberCountry, useListQtoneEvents,
  useJoinQtoneEvent, useLeaveQtoneEvent, useListQtoneAdminEvents,
  useCreateQtoneAdminEvent, useUpdateQtoneAdminEvent,
  getListQtoneEventsQueryKey, getListQtoneAdminEventsQueryKey,
  useGetQtoneLiveGameStatus, useCreateQtoneLiveGame, getGetQtoneLiveGameStatusQueryKey,
  useListQtoneLiveStreams, useGetQtoneMyLiveStream, useStartQtoneMyLiveStream,
  useEndQtoneMyLiveStream, getListQtoneLiveStreamsQueryKey,
  getGetQtoneMyLiveStreamQueryKey,
  useGetQtoneEvent, useListQtoneMyEvents, useCreateQtoneMyEvent, useUpdateQtoneMyEvent,
  getGetQtoneEventQueryKey, getListQtoneMyEventsQueryKey,
  useStartQtonePreview,
  useGetQtonePlatformRules, useUpdateQtonePlatformRules,
  useListQtoneRewardRules, useSaveQtoneRewardRules,
  useListQtoneEligibleSales, useCreateQtoneEligibleSale, useUpdateQtoneEligibleSale,
  useListQtoneRewardPeriods, useCalculateQtoneRewardPeriod, useUpdateQtoneCreatorReward,
  useCloseQtoneRewardPeriod, useGetQtoneRewardPeriodReport,
  useListQtoneAdminAudit, useStartQtonePlayback, useHeartbeatQtonePlayback,
  getListQtoneAdminAuditQueryKey,
  getGetQtoneDirectoryQueryKey,
  useVisitQtoneDirectory,
  useRecordQtoneCreatorPresence,
} from '@workspace/api-client-react';
import type {
  QtoneCreatorProfileInput, QtoneManagedContent, QtoneContentInput, QtoneMarketRuleInput,
  QtoneUploadInputMediaKind, QtoneMarketRule, QtoneSocialProvider,
  QtoneProviderConnectionStatus,
  QtoneEvent, QtoneEventInput, QtoneCreatorEventInput, QtonePreviewStatus,
  QtoneLiveGameCreateResult,
  QtonePlatformRulesInput, QtoneRewardRuleInput, QtoneEligibleSaleInput,
  QtoneRewardPeriodCalculation, QtoneCreatorPeriodReward,
  QtoneCreatorStatusInputProfile,
} from '@workspace/api-client-react';
import { ImportControls } from '@/import-controls';
import { AyrsharePanel } from '@/components/AyrsharePanel';
import { PwaInstallButton } from './pwa-install';
import { FacebookPagePicker } from '@/components/FacebookPagePicker';
import { type SocialBrowserPlatform } from '@/components/SocialBrowser';
import { useCreatorCatalog } from '@/use-creator-catalog';
import { useCreatorDirectory } from '@/use-creator-directory';
import { useDiscoveryFeed } from '@/use-discovery-feed';
import CreatorVideoFeed, { type CreatorVideoContentRow } from '@/components/CreatorVideoFeed';
import { creatorsWithoutPublishedPosts } from '@/lib/creator-profile-fallback';
import { CreatorCameraCapture } from '@/components/CreatorCameraCapture';
import FullscreenChannel from '@/components/FullscreenChannel';
import { WorkspaceShell, useWorkspace, scrollWorkspaceTop } from '@/workspace/Workspace';
import { MonetixCardAccessPage } from '@/card-access';
import { EngagementBar, CommentsSection, FollowButton, MessagesPage, CreatorCommunicationsPage } from '@/social';
import { CreatorLogin, PayoutPanel, AdminCreatorTools } from '@/creator-auth';
import { MemberProfileSettings, PhoneRequiredGate } from './phone-account';
import { CompactUtilityReceipt, SharedUtilityReceiptEntry } from './utility-receipt-pdf';
import { AdminAccounts } from './admin-accounts';
import { AdminDiscovery } from '@/workspace/AdminDiscovery';
import { announceCreatorPickerOpen, creatorNavigationLabel } from '@/workspace/creator-navigation';
import { flagForCountry, QTONE_COUNTRIES } from '@/lib/country-options';
import { getQtoneSocialEmbedUrl } from '@/lib/social-embed';
import { resolveCreatorSocialContent } from '@/lib/social-link-resolver';
import { resolveCreatorBrowserLink, resolveCreatorWebsiteEmbedUrl } from '@/lib/social-browser';
import { prioritizeCreatorChannelPosts } from '@/lib/creator-channel-feed';
import { creatorFirstFeed } from '@/lib/creator-feed-order';
import OfficialSocialPost from '@/components/OfficialSocialPost';
import { SocialBrowser } from '@/components/SocialBrowser';
import { CreatorWebsiteEmbed } from '@/components/CreatorWebsiteEmbed';
import { CreatorDirectoryReview } from '@/components/CreatorDirectoryReview';
import { CreatorPlatformIcon } from '@/components/CreatorPlatformIcon';
import { CreatorActivityReport } from '@/components/CreatorActivityReport';
import { MusicAccessInfo } from '@/components/MusicAccessInfo';
import { AdminMainLiveGame, MainLiveGamePage } from './main-live-game';
import { OriginalReleaseFields, emptyOriginalRelease } from '@/components/OriginalReleaseFields';
import { useNativeMediaObservation } from '@/lib/use-native-media-observation';
import '@/components/official-social-post.css';
import { useShareQtoneAdminExternalPost } from '@workspace/api-client-react';
import {
  Route, Switch, Link, useLocation, Router as WouterRouter,
} from 'wouter';
import { useBrowserLocation } from 'wouter/use-browser-location';
import {
  Search, Menu, X, ArrowUpRight, ArrowLeft, LockKeyhole, Sparkles, Globe2,
  CircleUserRound, Upload, Plus, Trash2, Pencil, Check, AlertCircle,
  ChevronRight, ShieldCheck, Users, FileVideo2, Clock3,
  CircleDollarSign, Eye, UserRound, LogIn, Instagram, Youtube, Music2,
  RefreshCw, ExternalLink, Copy, Compass, CalendarDays, MapPin,
  TicketCheck, Bookmark, Mail, MessageCircle, PenSquare, FileText,
  Settings2, Calculator, Banknote, ShieldAlert, LayoutDashboard,
  Radio, Ellipsis, Share2,
  ChartNoAxesCombined, ReceiptText,
} from 'lucide-react';

const backgroundMutations = new Set([
  'recordQtoneView',
  'startQtonePreview',
  'startQtoneEmailLogin',
  'verifyQtoneLoginCode',
  'logoutQtoneCreator',
  'requestQtoneUploadUrl',
  'completeQtoneUpload',
  'requestQtoneMemberProfilePhotoUpload',
  'completeQtoneMemberProfilePhotoUpload',
]);
const mutationSuccessMessages: Record<string, string> = {
  saveQtoneMyCreatorProfile: 'Creator profile saved successfully.',
  updateQtoneCreatorStatus: 'Creator information updated successfully.',
  updateQtoneMemberProfile: 'Your profile was updated successfully.',
  createQtoneContent: 'Your post was saved successfully.',
  updateQtoneContent: 'Your post was updated successfully.',
  deleteQtoneContent: 'Your post was deleted successfully.',
};
const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 20_000, retry: 1 } },
  mutationCache: new MutationCache({
    onSuccess: (_data, _variables, _context, mutation) => {
      const key = String(mutation.options.mutationKey?.[0] ?? '');
      if (!key || backgroundMutations.has(key)) return;
      toast({
        title: 'Success',
        description: mutationSuccessMessages[key] ?? 'Your action completed successfully. Check this page for any pending status.',
        duration: 7000,
      });
    },
  }),
});
const key = publishableKeyFromHost(window.location.hostname, import.meta.env.VITE_CLERK_PUBLISHABLE_KEY);
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;
const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
const platformHost = window.location.hostname.toLowerCase();
// The preview flag changes presentation only. Server market/authorization
// decisions always use the request's trusted host, never this query parameter.
const previewMonetix = (platformHost.endsWith('.replit.dev') || ['localhost', '127.0.0.1'].includes(platformHost))
  && new URLSearchParams(window.location.search).get('platform') === 'monetix';
const monetixMarket = previewMonetix || (!['qtone.info', 'www.qtone.info', 'localhost', '127.0.0.1'].includes(platformHost) && !platformHost.endsWith('.replit.dev'));
const platformName = monetixMarket ? 'MONETIX' : 'QTONE';
const platformLogo = monetixMarket ? '/monetix-logo.svg' : `${import.meta.env.BASE_URL}qtone-mark.jpeg`;
const platformLogoOnDark = monetixMarket ? '/monetix-logo-light.svg' : platformLogo;
const platformCountries = QTONE_COUNTRIES.filter(country => monetixMarket ? country.code !== 'RW' : country.code === 'RW');
// Retire old public Monetix /qtone links without changing the internal service
// mount. Provider authentication callbacks still need their registered path.
if (monetixMarket && !previewMonetix && window.parent === window
  && window.location.pathname.startsWith('/qtone/')
  && !window.location.pathname.startsWith('/qtone/admin/google-')) {
  const params = new URLSearchParams(window.location.search);
  params.delete('platform');
  window.location.replace(`${window.location.pathname.slice('/qtone'.length)}${params.size ? `?${params}` : ''}${window.location.hash}`);
}
function stripBase(path: string): string {
  return basePath && path.startsWith(basePath) ? path.slice(basePath.length) || '/' : path;
}
function stableViewId(type: string, target: string, memberId: string): string {
  const k = `qtone-view:${memberId}:${type}:${target}`;
  try {
    let v = window.sessionStorage.getItem(k);
    if (!v) { v = crypto.randomUUID(); window.sessionStorage.setItem(k, v); }
    return v;
  } catch { return crypto.randomUUID(); }
}

function apiErrorTextRaw(error: unknown, fallback: string): string {
  if (error && typeof error === 'object' && 'data' in error) {
    const data = (error as { data?: unknown }).data;
    if (data && typeof data === 'object' && 'error' in data) {
      const message = (data as { error?: unknown }).error;
      if (typeof message === 'string' && message.trim()) return message;
    }
  }
  return fallback;
}

function LogoutButton({ clerkSignOut }: { clerkSignOut: (() => Promise<unknown>) | null }) {
  const qc = useQueryClient();
  const logout = useLogoutQtoneCreator();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      if (clerkSignOut) {
        try { await logout.mutateAsync(undefined); } catch { /* Clerk sign-out still revokes the active login. */ }
        await clerkSignOut();
      } else {
        await logout.mutateAsync(undefined);
      }
      qc.clear();
      toast({
        title: 'Signed out successfully',
        description: 'You have been signed out. You can continue browsing.',
        duration: 7000,
      });
    } catch {
      toast({
        title: 'Sign-out did not complete',
        description: 'Please try signing out again.',
        variant: 'destructive',
        duration: 7000,
      });
    } finally {
      setBusy(false);
    }
  };
  return <button className="button button-quiet header-cta" disabled={busy} onClick={run} data-testid="button-logout">Log out</button>;
}
function ClerkAwareLogout() {
  const { isSignedIn } = useAuth();
  const clerk = useClerk();
  return <LogoutButton clerkSignOut={isSignedIn ? () => clerk.signOut() : null}/>;
}

function ClerkSessionCacheSync() {
  const { addListener } = useClerk();
  const { isSignedIn } = useAuth();
  const [path] = useLocation();
  const qc = useQueryClient();
  const previous = useRef<string | null | undefined>(undefined);
  useEffect(() => addListener(({ user }) => {
    const id = user?.id ?? null;
    if (previous.current !== undefined && previous.current !== id) qc.clear();
    previous.current = id;
    if (id) {
      try {
        const pending = window.sessionStorage.getItem('qtone-auth-feedback');
        if (pending === 'signin' || pending === 'signup') {
          window.sessionStorage.removeItem('qtone-auth-feedback');
          toast({
            title: pending === 'signup' ? 'Account created successfully' : 'Signed in successfully',
            description: 'Your account is ready. You can continue.',
            duration: 7000,
          });
        }
      } catch { /* Authentication still succeeds when session storage is unavailable. */ }
    }
  }), [addListener, qc]);
  useEffect(() => {
    const mode = /\/(?:sign-in|admin\/google-sign-in)(?:\/|$)/.test(path)
      ? 'signin'
      : /\/(?:sign-up|admin\/google-sign-up)(?:\/|$)/.test(path) ? 'signup' : null;
    if (!mode || isSignedIn) return;
    try { window.sessionStorage.setItem('qtone-auth-feedback', mode); } catch { /* Sign-in works without this optional success message. */ }
  }, [isSignedIn, path]);
  return null;
}

type PreviewSessionValue = {
  state: QtonePreviewStatus['state'] | 'unavailable' | null;
  remainingSeconds: number | null;
  canPlay: boolean;
};

const PreviewSessionContext = createContext<PreviewSessionValue>({
  state: null,
  remainingSeconds: null,
  canPlay: false,
});

function usePreviewSession() {
  return useContext(PreviewSessionContext);
}

type MemberPageAccess = {
  signedIn: boolean;
  role: string;
  accessExpiresAt: string | null;
} | undefined;

function canOpenCreatorPages(user: MemberPageAccess, previewAllowed = false): boolean {
  if (previewAllowed) return true;
  if (user?.signedIn && user.role === 'admin') return true;
  return Boolean(user?.signedIn && user.accessExpiresAt && Date.parse(user.accessExpiresAt) > Date.now());
}

function CreatorPageAccessPrompt({ user, compact = false, handle }: { user: MemberPageAccess; compact?: boolean; handle?: string }) {
  const browserLinks = useGetQtoneCreatorBrowserLinks(handle ?? '', {
    query: { enabled: !!handle, queryKey: ['qtone', 'creator-browser-links', handle] },
  });
  const accessHref = '/access';
  const accessOptions = <>
    <div className="eyebrow">{platformName} MEMBER ACCESS</div>
    <h2>{monetixMarket ? 'Paid access required' : 'Get 30-day access'}</h2>
    <p>{monetixMarket
      ? 'Published creator posts and Studio visit reports require paid access.'
      : 'Pay RWF1500 once for 30 days, or buy any delivered QTONE utility to view QTONE posts.'}</p>
    {!monetixMarket && <Link href="/utilities" className="button button-outline" data-testid="button-creator-access-utilities">Buy utilities</Link>}
    {!user?.signedIn && <Link href="/sign-in" className="button button-outline">Sign in</Link>}
    <Link href={accessHref} className="button button-gold">{monetixMarket ? 'Get 30-day access' : 'RWF1500 · 30 days'}</Link>
  </>;
  return <section className={`form-panel creator-page-access${compact ? ' creator-page-access-compact' : ''}`} data-testid="creator-page-access-required">
    {handle && browserLinks.data ? <PublicCreatorSocialLinks
      links={browserLinks.data.socialLinks}
      handle={browserLinks.data.handle}
      displayName={browserLinks.data.displayName}
    /> : handle && browserLinks.isLoading
      ? <p className="creator-public-social-browser__loading" role="status">Loading public social channels…</p>
      : handle && browserLinks.isError
        ? <div className="creator-public-social-browser__error" role="alert">Social links could not load. <button type="button" className="button button-outline small-button" onClick={() => browserLinks.refetch()} data-testid="button-retry-public-social-links">Retry</button></div>
      : null}
    {handle ? <details className="creator-more-details">
      <summary data-testid="summary-creator-post-access">{platformName} posts access</summary>
      <div className="creator-more-details__body">{accessOptions}</div>
    </details> : accessOptions}
  </section>;
}

function PublicCreatorSocialLinks({ links, handle, displayName }: {
  links: QtoneCreatorProfileInput['socialLinks'];
  handle: string;
  displayName: string;
}) {
  return <div className="creator-public-social-browser">
    <div className="creator-public-social-browser__heading"><h3>{displayName}</h3><small>@{handle}</small></div>
    <CreatorOfficialLinks links={links} handle={handle} displayName={displayName}/>
  </div>;
}

function AccessPaymentOptions() {
  return monetixMarket ? <>
    <Link href="/access" className="button button-gold" data-testid="button-monetix-mobile-option">Pay by mobile money</Link>
  </> : <>
    <Link href="/access" className="button button-gold" data-testid="button-access-membership">RWF1500 · 30 days</Link>
    <Link href="/utilities" className="button button-outline" data-testid="button-access-utilities">Buy utilities</Link>
  </>;
}

function FootballRoute() {
  const preview = usePreviewSession();
  return <PageFrame><FootballPage
    canPlay={preview.canPlay}
    accessPrompt={preview.state === null
      ? <span>Checking playback access…</span>
      : <AccessPaymentOptions/>}
  /></PageFrame>;
}

function CardAccessRoute() {
  const preview = usePreviewSession();
  const user = useGetQtoneCurrentUser();
  if (!monetixMarket && (preview.state === 'admin' || (user.data?.signedIn && user.data.role === 'admin'))) return <PageFrame>
    <section className="form-panel creator-page-access" data-testid="qtone-admin-free-access">
      <div className="eyebrow">QTONE ADMIN</div>
      <h2>Full content access</h2>
      <p>Administrator access is free. No membership payment is required.</p>
      <Link href="/" className="button button-gold">Open QTONE</Link>
    </section>
  </PageFrame>;
  return <PageFrame>{monetixMarket
    ? <MonetixCardAccessPage accessActive={preview.state === 'paid' || preview.state === 'trial'} trialDays={preview.state === 'trial' ? Math.max(1, Math.ceil((preview.remainingSeconds ?? 0) / 86400)) : undefined} accessChecking={preview.state === null || preview.state === 'unavailable'}/>
    : <QtoneMembershipPage accessActive={preview.state === 'paid'}/>}</PageFrame>;
}

function PreviewSessionProvider({ children }: { children: ReactNode }) {
  const startPreview = useStartQtonePreview();
  const user = useGetQtoneCurrentUser();
  const [status, setStatus] = useState<QtonePreviewStatus | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [checking, setChecking] = useState(true);
  const [previewPath] = useLocation();
  const accessPage = /\/(?:utilities|access|sign-in|sign-up|creator-login|account|dashboard|studio|brochure|browser|creator|admin|privacy|terms|data-deletion)(?:\/|$)/.test(previewPath);

  useEffect(() => {
    let active = true;
    let inFlight = false;
    const refresh = () => startPreview.mutate(undefined, {
      onSuccess: next => {
        if (!active) return;
        setUnavailable(false);
        setStatus(next);
        setRemainingSeconds(next.state === 'paid' || next.state === 'admin' ? null : next.remainingSeconds);
      },
      onError: () => { if (active) setUnavailable(true); },
      onSettled: () => { inFlight = false; if (active) setChecking(false); },
    });
    const check = () => {
      if (inFlight) return;
      inFlight = true;
      setChecking(true);
      void user.refetch();
      refresh();
    };
    const visible = () => { if (document.visibilityState === 'visible') check(); };
    check();
    const timer = window.setInterval(visible, 60_000);
    window.addEventListener('qtone:access-updated', check);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', visible);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('qtone:access-updated', check);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [previewPath, user.data, user.refetch]);

  useEffect(() => {
    if (!status || !['active', 'paid', 'trial'].includes(status.state) || !status.expiresAt) return;
    const expiresAt = Date.parse(status.expiresAt);
    const tick = () => {
      const left = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
      setRemainingSeconds(status.state === 'paid' ? null : left);
      if (left === 0) {
        setDismissed(false);
        setStatus(current => current
          ? { ...current, state: 'expired', remainingSeconds: 0, canPlay: false }
          : current);
      }
    };
    tick();
    const timer = window.setInterval(tick, status.state === 'paid' ? 30_000 : 500);
    return () => window.clearInterval(timer);
  }, [status?.state, status?.expiresAt]);

  const state: PreviewSessionValue['state'] = unavailable && status?.state !== 'paid' && status?.state !== 'trial' && status?.state !== 'admin'
    ? 'unavailable' : status?.state ?? (unavailable ? 'unavailable' : null);
  const canPlay = !!status?.canPlay && (
    status.state === 'paid' || status.state === 'admin' || (['active', 'trial'].includes(status.state) && (remainingSeconds ?? 0) > 0)
  );
  const value = { state, remainingSeconds, canPlay };

  return <PreviewSessionContext.Provider value={value}>
    {children}
    {state === 'expired' && !checking && !dismissed && !accessPage && <FullscreenChannel label={`${platformName} access`} title="30-day access" onClose={() => setDismissed(true)}><div className="preview-modal-backdrop">
      <section className="preview-modal" role="dialog" aria-modal="false" aria-labelledby="preview-expired-title" data-testid="dialog-preview-expired">
        <div className="preview-modal-icon"><Clock3 size={22}/></div>
        <div className="eyebrow">30-DAY ACCESS</div>
        <h2 id="preview-expired-title">Continue with <em>{platformName}.</em></h2>
        <p>{monetixMarket ? 'Choose your payment method.' : 'Pay RWF1500 once or buy utilities to get 30 days.'}</p>
        <AccessPaymentOptions/>
        <button className="text-button" disabled={checking} onClick={() => window.dispatchEvent(new Event('qtone:access-updated'))} data-testid="button-check-access">{checking ? 'Checking…' : 'I paid · Check access'}</button>
        {!monetixMarket && <Link href="/sign-in" className="text-button" data-testid="link-expired-sign-in">Already paid? Sign in</Link>}
        <button className="button button-outline preview-browse-button" onClick={() => setDismissed(true)} data-testid="button-continue-browsing">Continue browsing</button>
      </section>
    </div></FullscreenChannel>}
  </PreviewSessionContext.Provider>;
}

const creatorSocialPlatforms: Array<{
  platform: QtoneCreatorProfileInput['socialLinks'][number]['platform'];
  label: string;
  placeholder: string;
}> = [
  { platform: 'youtube', label: 'YouTube', placeholder: 'https://youtube.com/@yourchannel' },
  { platform: 'instagram', label: 'Instagram', placeholder: 'https://instagram.com/yourprofile' },
  { platform: 'tiktok', label: 'TikTok', placeholder: 'https://tiktok.com/@yourprofile' },
  { platform: 'facebook', label: 'Facebook', placeholder: 'https://facebook.com/yourpage' },
  { platform: 'x', label: 'X', placeholder: 'https://x.com/yourprofile' },
  { platform: 'snapchat', label: 'Snapchat', placeholder: 'https://www.snapchat.com/add/yourusername' },
  { platform: 'vimeo', label: 'Vimeo', placeholder: 'https://vimeo.com/yourname' },
  { platform: 'dailymotion', label: 'Dailymotion', placeholder: 'https://dailymotion.com/yourname' },
  { platform: 'spotify', label: 'Spotify', placeholder: 'https://open.spotify.com/artist/…' },
  { platform: 'apple_music', label: 'Apple Music', placeholder: 'https://music.apple.com/artist/…' },
  { platform: 'youtube_music', label: 'YouTube Music', placeholder: 'https://music.youtube.com/channel/…' },
  { platform: 'amazon_music', label: 'Amazon Music', placeholder: 'https://music.amazon.com/artists/…' },
  { platform: 'deezer', label: 'Deezer', placeholder: 'https://www.deezer.com/artist/…' },
  { platform: 'soundcloud', label: 'SoundCloud', placeholder: 'https://soundcloud.com/yourname' },
  { platform: 'tidal', label: 'TIDAL', placeholder: 'https://tidal.com/artist/…' },
  { platform: 'pandora', label: 'Pandora', placeholder: 'https://www.pandora.com/artist/…' },
  { platform: 'audiomack', label: 'Audiomack', placeholder: 'https://audiomack.com/yourname' },
  { platform: 'website', label: 'Website', placeholder: 'https://yourwebsite.com' },
  { platform: 'other', label: 'Other channel / live website', placeholder: 'https://yourwebsite.com/live' },
];

function CreatorSocialLinkFields({
  links,
  onChange,
}: {
  links: QtoneCreatorProfileInput['socialLinks'];
  onChange: (links: QtoneCreatorProfileInput['socialLinks']) => void;
}) {
  return <details className="field full-field social-links-editor" id="creator-social-links">
    <summary>Social and music links · {links.length}</summary>
    <p>Links appear on your profile after admin approval. Publish your original work here in QTONE too.</p>
    <div className="social-links-grid">
      {creatorSocialPlatforms.map(({ platform, label, placeholder }) => <label key={platform}>
        <span>{label}</span>
        <input
          type="url"
          value={links.find(link => link.platform === platform)?.url ?? ''}
          placeholder={placeholder}
          onChange={event => {
            const url = event.target.value;
            const otherLinks = links.filter(link => link.platform !== platform);
            onChange(url.trim() ? [...otherLinks, { platform, url }] : otherLinks);
          }}
          data-testid={`input-social-${platform}`}
        />
      </label>)}
    </div>
  </details>;
}

function CreatorOfficialLinks({ links, handle, displayName, liveStream, onSelectSocialChannel }: {
  links: QtoneCreatorProfileInput['socialLinks'];
  handle: string;
  displayName: string;
  liveStream?: LiveStreamSummary;
  onSelectSocialChannel?: (platform: string) => void;
}) {
  const preview = usePreviewSession();
  const queryClient = useQueryClient();
  const directoryVisit = useVisitQtoneDirectory();
  const [visitError, setVisitError] = useState('');
  const [inAppLink, setInAppLink] = useState<{ url: string; platform: SocialBrowserPlatform; embedded: boolean } | null>(null);
  const { station, onAir, tvPlayer, tvConfigured } = useCreatorBroadcast({ handle, displayName });
  const [media, setMedia] = useState<'radio' | 'tv' | 'live' | null>(null);
  useEffect(() => setMedia(null), [handle]);
  const selectSocial = (link: QtoneCreatorProfileInput['socialLinks'][number]) => {
    const externalSocialPlatforms = new Set(['youtube', 'instagram', 'facebook', 'tiktok', 'x', 'snapchat']);
    const opensExternally = externalSocialPlatforms.has(link.platform);
    const popup = opensExternally ? window.open('about:blank', '_blank') : null;
    if (opensExternally && !popup) { setVisitError('Allow this social link to open in a new tab, then retry.'); return; }
    if (popup) {
      popup.opener = null;
      popup.document.body.textContent = `Opening ${socialProviderName(link.platform)}…`;
      popup.document.body.style.cssText = 'background:#321b12;color:#fff7ed;font:16px sans-serif;padding:24px';
    }
    setVisitError('');
    directoryVisit.mutate({ handle, data: { platform: link.platform, url: link.url, eventId: crypto.randomUUID() } }, {
      onSuccess: async result => {
        if (popup) popup.location.replace(result.url);
        else {
          const target = resolveCreatorBrowserLink(link.platform, result.url);
          if (!target) {
            setVisitError('This approved link is not a valid secure destination.');
            await queryClient.invalidateQueries({ queryKey: getGetQtoneDirectoryQueryKey(handle) });
            return;
          }
          const embedded = link.platform === 'website';
          const url = embedded ? resolveCreatorWebsiteEmbedUrl(target.url) : target.url;
          if (!url) {
            setVisitError('This website must use a public HTTPS address to open inside QTONE.');
            await queryClient.invalidateQueries({ queryKey: getGetQtoneDirectoryQueryKey(handle) });
            return;
          }
          setInAppLink({ ...target, url, embedded });
        }
        await queryClient.invalidateQueries({ queryKey: getGetQtoneDirectoryQueryKey(handle) });
      },
      onError: () => { popup?.close(); setVisitError('Could not record or open this approved link. Refresh and retry.'); },
    });
  };
  if (!links.length && !station && !liveStream) return null;
  const gated = media === 'radio' || media === 'live' || (media === 'tv' && !!tvPlayer);
  return <nav className="creator-official-links" aria-label={`Approved links for @${handle}`}>
    <div className="creator-channel-row">
      {liveStream && <a className="creator-channel-icon on-air" href={liveStream.embedUrl ?? liveStream.sourceUrl} target="_blank" rel="noreferrer" aria-label={`Open live ${socialProviderName(liveStream.platform)} stream`}>LIVE</a>}
      {station && <BroadcastIconButton kind="radio" label={station.stationName} active={media === 'radio'} onAir={onAir} onClick={() => setMedia(current => current === 'radio' ? null : 'radio')}/>}
      {station && tvConfigured && <BroadcastIconButton kind="tv" label={station.stationName} active={media === 'tv'} onClick={() => setMedia(current => current === 'tv' ? null : 'tv')}/>}
      {links.map(link => {
        const socialProfile = ['youtube', 'instagram', 'facebook', 'tiktok', 'x', 'snapchat'].includes(link.platform);
        return <span className="creator-channel-item" key={`${link.platform}-${link.url}`}>
          <button
            type="button"
            className="creator-channel-pill creator-channel-link"
            onClick={() => socialProfile && onSelectSocialChannel
              ? onSelectSocialChannel(link.platform)
              : selectSocial(link)}
            aria-label={`Open @${handle}'s ${socialProviderName(link.platform)} link`}
            title={socialProviderName(link.platform)}
            data-testid={`creator-social-link-${link.platform}`}
          ><CreatorPlatformIcon platform={link.platform} size={18}/></button>
        </span>;
      })}
    </div>
    {visitError && <p role="alert" className="creator-directory-error">{visitError}</p>}
    {gated && !preview.canPlay && <div className="creator-inline-access">{preview.state === null ? <span>Checking access…</span> : <AccessPaymentOptions/>}</div>}
    {media === 'radio' && station && preview.canPlay && <InlineRadioPlayer key={station.slug} slug={station.slug} name={station.stationName} onClose={() => setMedia(null)}/>}
    {media === 'tv' && station && tvPlayer && preview.canPlay && <InlineTvPlayer src={tvPlayer} name={station.stationName} onClose={() => setMedia(null)}/>}
    {media === 'tv' && station && !tvPlayer && <InlineTvUnavailable name={station.stationName} onClose={() => setMedia(null)}/>}
    {media === 'live' && liveStream && preview.canPlay && <div className="qtone-live-player creator-inline-live" aria-label={`${displayName} live stream`}>
      {liveStream.embedUrl
        ? <iframe src={liveStream.embedUrl} title={`${displayName}: ${liveStream.title}`} loading="lazy" sandbox="allow-scripts allow-same-origin allow-presentation" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"/>
        : <p role="status">This stream can’t be embedded here.</p>}
    </div>}
    {inAppLink && <FullscreenChannel
      label={`${displayName} ${socialProviderName(inAppLink.platform)}`}
      title={`${displayName} · ${socialProviderName(inAppLink.platform)}`}
      onClose={() => setInAppLink(null)}
      actions={inAppLink.embedded && <a className="qtone-fullchannel__ext" href={inAppLink.url} target="_blank" rel="noopener noreferrer" aria-label="Open creator website in a new tab"><span>Open site</span><ExternalLink size={15}/></a>}
    >
      {inAppLink.embedded
        ? <CreatorWebsiteEmbed url={inAppLink.url} creatorName={displayName}/>
        : <SocialBrowser
            platform={inAppLink.platform}
            initialUrl={inAppLink.url}
            creatorLabel={displayName}
            showHeader={false}
            onClose={() => setInAppLink(null)}
          />}
    </FullscreenChannel>}
  </nav>;
}

function CreatorChannelJoinButton({
  handle,
  link,
}: {
  handle: string;
  link: QtoneCreatorProfileInput['socialLinks'][number] | undefined;
}) {
  const queryClient = useQueryClient();
  const directoryVisit = useVisitQtoneDirectory();
  const [error, setError] = useState('');
  if (!link || !['youtube', 'instagram', 'facebook', 'tiktok', 'x', 'snapchat'].includes(link.platform)) return null;
  const label = socialProviderName(link.platform);
  const openVerifiedLink = () => {
    const popup = window.open('about:blank', '_blank');
    if (!popup) {
      setError('Allow this link to open in a new tab, then retry.');
      return;
    }
    popup.opener = null;
    setError('');
    directoryVisit.mutate({
      handle,
      data: { platform: link.platform, url: link.url, eventId: crypto.randomUUID() },
    }, {
      onSuccess: async result => {
        popup.location.replace(result.url);
        await queryClient.invalidateQueries({ queryKey: getGetQtoneDirectoryQueryKey(handle) });
      },
      onError: () => {
        popup.close();
      setError('The creator link could not be opened. Retry.');
      },
    });
  };
  return <div className="creator-channel-join">
    <button type="button" className="creator-channel-join__button" onClick={openVerifiedLink}
      disabled={directoryVisit.isPending} aria-label={`Open @${handle}'s ${label} profile`}
      data-testid={`button-join-creator-${link.platform}`}>
      {directoryVisit.isPending ? 'Opening…' : `Join us on ${label}`} <ArrowUpRight size={14}/>
    </button>
    {error && <span role="alert" data-testid="status-creator-channel-link">{error}</span>}
  </div>;
}

function OnAirBadge({ live }: { live: boolean }) {
  return live ? <span className="creator-on-air-badge" role="img" aria-label="Live now" title="Live now">LIVE</span> : null;
}

function Shell({ children }: { children: ReactNode }) {
  const [path] = useLocation();
  const [open, setOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const { data: user } = useGetQtoneCurrentUser();
  const accounts = useListQtoneAuthAccounts({
    query: {
      enabled: Boolean(user?.signedIn && user.supportsAccountSwitching),
      queryKey: getListQtoneAuthAccountsQueryKey(),
    },
  });
  const switchAccount = useSwitchQtoneAuthAccount();
  const queryClient = useQueryClient();
  const preview = usePreviewSession();
  const studio = path.startsWith('/studio');
  const admin = path.startsWith('/admin');
  const authRoute = /^\/(?:sign-in|sign-up|creator-login|admin-login)(?:\/|$)/.test(path);
  useEffect(() => {
    document.documentElement.dataset.platform = monetixMarket ? 'monetix' : 'qtone';
    if (monetixMarket) {
      document.title = 'Monetix — Create. Connect. Earn.';
      document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.setAttribute('href', '/favicon.svg');
      document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]')?.setAttribute('href', '/apple-touch-icon.png');
    }
  }, []);
  useEffect(() => {
    if (!accountMenuOpen) return;
    const closeOnOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !accountMenuRef.current?.contains(event.target)) {
        setAccountMenuOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAccountMenuOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [accountMenuOpen]);
  useEffect(() => {
    document.documentElement.classList.add('dark');
    document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute('content', monetixMarket ? '#0b3526' : '#3b2318');
  }, []);
  const links = [
    { href: '/utilities', label: 'Utilities' },
    { href: '/', label: creatorNavigationLabel(brandName) },
    { href: '/events', label: 'Events' },
    { href: '/football', label: 'Football' },
    { href: '/brochure', label: 'Brochure' },
    ...(user?.signedIn && (user.role !== 'admin' || !!user.creatorProfile) ? [{ href: '/studio', label: 'Create post' }] : []),
    ...(user?.signedIn && user.creatorProfile?.status === 'active' ? [{ href: '/communications', label: 'Communication' }] : []),
    ...(user?.signedIn && user.creatorProfile?.status === 'active' ? [{ href: '/payment-api', label: 'Creator API' }] : []),
    ...(user?.signedIn && user.role !== 'admin' ? [{ href: '/account', label: 'My profile' }] : []),
    ...(user?.signedIn ? [{ href: '/messages', label: 'Messages' }] : []),
    ...(user?.signedIn && user.role === 'admin' ? [{ href: '/admin', label: 'Administration' }, { href: '/admin/payment-api', label: 'API oversight' }] : []),
  ];
  const discoverWorkspace = path === '/' || path === '' || stripBase(path) === '/';
  return <div className="min-h-[100dvh] bg-background grain discover-workspace">
    <header className="site-header">
      <div className="header-inner">
        <button className="mobile-menu icon-button" aria-label={open ? "Close navigation" : "Open navigation"} aria-expanded={open} data-testid="button-menu" onClick={() => setOpen(!open)}>{open ? <X /> : <Menu />}</button>
        <div className="brand-stack">
          <Link href="/" className="brand" data-testid="link-home" aria-label={monetixMarket ? 'Monetix home' : undefined}><img src={platformLogoOnDark} alt="" /><span>{platformName}</span></Link>
          <Link href="/live-game" className={`brand-live-game-link${path === '/live-game' ? ' active' : ''}`} data-testid="link-main-live-game" aria-label={`${platformName} main Live Game`}>
            <span className="brand-live-game-dot" aria-hidden="true"/><span>LIVE GAME</span>
          </Link>
        </div>
        <HeaderSearch/>
        <nav className={`main-nav ${open ? 'is-open' : ''}`} aria-label="Main navigation">
          {links.map((item) => <Link key={item.href} href={item.href} onClick={() => setOpen(false)} aria-current={path === item.href || (item.href !== '/' && path.startsWith(item.href)) ? 'page' : undefined} className={`${path === item.href || (item.href !== '/' && path.startsWith(item.href)) ? 'nav-link active' : 'nav-link'}`} data-testid={`link-nav-${item.label.toLowerCase().replaceAll(' ', '-')}`}>{item.label}</Link>)}
          <div className="main-nav-account">
            {user?.signedIn && <span className="main-nav-role" data-testid="text-menu-role"><CircleUserRound size={15}/>Signed in as {user.role}</span>}
            <PwaInstallButton compact className="nav-link main-nav-install"/>
            {user?.signedIn && (key ? <ClerkAwareLogout/> : <LogoutButton clerkSignOut={null}/>)}
          </div>
        </nav>
        <div className="header-actions">
          <Link href="/football" className="header-football-shortcut icon-button" aria-label="Football highlights" title="Football highlights" aria-current={path === '/football' ? 'page' : undefined} data-testid="link-football-shortcut"><Trophy size={19} aria-hidden="true"/></Link>
          {!authRoute && preview.state === 'active' && preview.remainingSeconds !== null && <span className="preview-time" aria-label={`Media preview: ${preview.remainingSeconds} seconds remaining`} data-testid="text-preview-time"><Clock3 size={14}/>{`${Math.floor(preview.remainingSeconds / 60)}:${String(preview.remainingSeconds % 60).padStart(2, '0')}`}</span>}
          {!authRoute && preview.state === 'expired' && <span className="preview-time preview-time-ended" data-testid="text-preview-ended">Preview ended</span>}
          {!authRoute && preview.state === 'paid' && <span className="preview-time" data-testid="text-access-active">Access active</span>}
          {!authRoute && preview.state === 'trial' && <span className="preview-time" data-testid="text-free-trial">{Math.max(1, Math.ceil((preview.remainingSeconds ?? 0) / 86400))} days free</span>}
          <PwaInstallButton compact className="header-install"/>
          {user?.signedIn ? <>
            <span className="role-pill" data-testid="text-viewer-role"><CircleUserRound size={15} />{user.role}</span>
            {user.supportsAccountSwitching && <div className="account-switcher" ref={accountMenuRef}>
              <button
                type="button"
                className="button button-quiet header-cta account-switch-trigger"
                aria-expanded={accountMenuOpen}
                aria-haspopup="dialog"
                aria-label={`Switch ${platformName} account`}
                onClick={() => setAccountMenuOpen(openNow => !openNow)}
                data-testid="button-switch-account"
              ><Users size={15}/><span>Switch account</span></button>
              {accountMenuOpen && <section className="account-switch-menu" role="dialog" aria-label={`Switch ${platformName} account`}>
                <div className="account-switch-heading"><strong>Your accounts</strong><span>Accounts verified on this device</span></div>
                {accounts.isLoading && <div className="account-switch-state">Loading accounts…</div>}
                {accounts.isError && <div className="account-switch-error" role="alert">Could not load accounts. Close and retry.</div>}
                {accounts.data?.accounts.map(account => <button
                  type="button"
                  key={account.userId}
                  className={`account-switch-option${account.isCurrent ? ' is-current' : ''}`}
                  disabled={account.isCurrent || switchAccount.isPending}
                  aria-current={account.isCurrent ? 'true' : undefined}
                  onClick={() => switchAccount.mutate({ data: { userId: account.userId } }, {
                    onSuccess: nextUser => {
                      queryClient.clear();
                      queryClient.setQueryData(getGetQtoneCurrentUserQueryKey(), nextUser);
                      setAccountMenuOpen(false);
                    },
                  })}
                  data-testid="button-account-option"
                >
                  <span className="account-switch-avatar">{account.role === 'creator' ? account.label.slice(0, 1).toUpperCase() : platformName.slice(0, 1)}</span>
                  <span className="account-switch-copy"><strong>{account.label}</strong>{account.emailHint && <small>{account.emailHint}</small>}</span>
                  {account.isCurrent && <Check size={16} aria-label="Current account"/>}
                </button>)}
                {switchAccount.isError && <div className="account-switch-error" role="alert">{apiErrorText(switchAccount.error, 'Could not switch accounts. Please retry.')}</div>}
                <Link href="/sign-in" className="account-add-button" onClick={() => setAccountMenuOpen(false)} data-testid="link-add-account"><Plus size={15}/> Add another account</Link>
                <p className="account-switch-note">Each account must be verified once on this device. Switching later does not ask for another code.</p>
              </section>}
            </div>}
            {key ? <ClerkAwareLogout/> : <LogoutButton clerkSignOut={null}/>}
            {user.role !== 'admin' ? <Link className="button button-quiet header-cta" href="/dashboard" data-testid="link-member-dashboard">Dashboard <ArrowUpRight size={15}/></Link> : null}
          </> : <Link className="button header-cta header-signin" href="/sign-in" data-testid="link-creator-login"><LogIn size={15}/> Sign in</Link>}
        </div>
      </div>
    </header>
    <main><WorkspaceShell platformName={platformName} logo={platformLogoOnDark} navigationLinks={links} feed={<Discovery/>}>
      {(studio || admin) && <div className="subnav"><span>{studio ? 'CREATOR WORKSPACE' : 'PLATFORM ADMIN'}</span><span className="subnav-dot"/><span>{studio ? 'Your work, in one place' : 'Configuration & review'}</span></div>}
      {children}
    </WorkspaceShell></main>
    {!authRoute && <nav className="app-tabbar" aria-label="Primary">
      <Link href="/" className={discoverWorkspace ? 'active' : ''} aria-current={discoverWorkspace ? 'page' : undefined} onClick={() => announceCreatorPickerOpen(event => window.dispatchEvent(event))} data-testid="tab-discover"><Compass size={20}/><span>{creatorNavigationLabel(brandName)}</span></Link>
      <Link href="/events" className={path.startsWith('/events') ? 'active' : ''} data-testid="tab-events"><CalendarDays size={20}/><span>Events</span></Link>
      <Link href={user?.signedIn ? '/studio' : '/sign-up'} className={studio ? 'active' : ''} data-testid="tab-create"><PenSquare size={20}/><span>Create</span></Link>
      {user?.signedIn
        ? <Link href="/messages" className={path.startsWith('/messages') ? 'active' : ''} data-testid="tab-messages"><Mail size={20}/><span>Messages</span></Link>
        : <Link href="/sign-in" data-testid="tab-sign-in"><LogIn size={20}/><span>Sign in</span></Link>}
      <button type="button" className={open ? 'active' : ''} aria-expanded={open} onClick={() => setOpen(o => !o)} data-testid="tab-menu"><Menu size={20}/><span>More</span></button>
    </nav>}
    <footer className="footer">
      <Link href="/" className="brand footer-brand" data-testid="link-footer-home">{monetixMarket ? <><img className="monetix-logo-on-light" src={platformLogo} alt="Monetix - Create. Connect. Earn." /><img className="monetix-logo-on-dark" src={platformLogoOnDark} alt="Monetix - Create. Connect. Earn." /></> : <img src={platformLogo} alt={platformName} />}<span>{platformName}</span></Link>
      <span>Original voices. Wider worlds.</span>
      <nav className="footer-legal" aria-label="Legal and contact">
        <Link href="/brochure" data-testid="link-footer-brochure">Brochure</Link>
        <Link href="/terms">Terms of Service</Link>
        <Link href="/privacy">Privacy Policy</Link>
        <Link href="/data-deletion">Data deletion</Link>
        <a href="mailto:kindnesslimited@gmail.com">Contact</a>
      </nav>
    </footer>
  </div>;
}

function PageFrame({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`page-frame page-enter ${className}`}>{children}</div>;
}
function Loading({ label = 'Loading platform data' }: { label?: string }) {
  return <div className="state-panel" data-testid="status-loading"><div className="skeleton-line wide"/><div className="skeleton-line"/><span>{label}</span></div>;
}
function Failure({ retry, label = 'We could not load this information.' }: { retry: () => void; label?: string }) {
  return <div className="state-panel error-state" data-testid="status-error"><AlertCircle size={22}/><strong>{label}</strong><button className="button button-outline" onClick={retry} data-testid="button-retry">Try again</button></div>;
}
function Empty({ title, body, compact = false }: { title: string; body: string; compact?: boolean }) {
  return <div className={`empty-panel${compact ? ' public-empty-panel' : ''}`} data-testid="state-empty">
    {!compact && <span className="empty-mark">{platformName.slice(0, 1)}</span>}
    <h3>{title}</h3>
    {body && (compact ? <details className="public-page-details"><summary>Details</summary><p>{body}</p></details> : <p>{body}</p>)}
  </div>;
}
function SignInPrompt() {
  return <div className="signin-callout" data-testid="status-sign-in-required"><UserRound/><div><strong>Sign in to continue</strong><span>Your account and creator tools will appear here.</span></div><Link href="/sign-in" className="button button-gold" data-testid="link-sign-in-required">Sign in or create account <ArrowUpRight size={15}/></Link></div>;
}

function socialSourcePlatform(item: { sourcePlatform?: string | null; sourceUrl?: string | null }): string | null {
  if (item.sourcePlatform) return item.sourcePlatform;
  if (!item.sourceUrl) return null;
  try {
    const host = new URL(item.sourceUrl).hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'youtube.com' || host === 'youtu.be') return 'youtube';
    if (host === 'instagram.com') return 'instagram';
    if (host === 'tiktok.com') return 'tiktok';
    if (host === 'facebook.com' || host === 'fb.watch') return 'facebook';
    if (host === 'x.com' || host === 'twitter.com') return 'x';
    if (host === 'snapchat.com') return 'snapchat';
    return null;
  } catch {
    return null;
  }
}

type LiveStreamSummary = {
  id: string;
  creatorHandle: string;
  creatorName: string;
  avatarUrl: string | null;
  title: string;
  platform: 'youtube' | 'instagram' | 'tiktok' | 'facebook';
  sourceUrl: string;
  embedUrl: string | null;
  status: 'monitoring' | 'live';
  startedAt: string | null;
  createdAt: string;
};

function LiveNowSection({
  streams,
  selectedId,
  onSelect,
  isLoading,
  isError,
}: {
  streams: LiveStreamSummary[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  isLoading: boolean;
  isError: boolean;
}) {
  const selected = streams.find(stream => stream.id === selectedId);
  const providerName = (platform: LiveStreamSummary['platform']) =>
    platform === 'youtube' ? 'YouTube' : platform === 'tiktok' ? 'TikTok' : platform === 'facebook' ? 'Facebook' : 'Instagram';
  return <section className="qtone-live-now" aria-label="Creators live now">
    <div className="qtone-live-now-heading">
      <div><div className="eyebrow"><span className="qtone-live-pulse"/>LIVE NOW</div><h2>Creators on air <em>on {platformName}.</em></h2></div>
      <span className="qtone-live-count">{streams.length} {streams.length === 1 ? 'live creator' : 'live creators'}</span>
    </div>
    {isError ? <div className="qtone-live-empty" role="status">Live status is temporarily unavailable. Please refresh shortly.</div>
      : isLoading && !streams.length ? <div className="qtone-live-empty" role="status">Checking which creators are live…</div>
        : streams.length ? <div className="qtone-live-rail">
          {streams.map(stream => <button type="button" className={`qtone-live-card${selectedId === stream.id ? ' active' : ''}`} key={stream.id} onClick={() => onSelect(stream.id)}>
            <span className="qtone-live-avatar">{stream.avatarUrl ? <img src={stream.avatarUrl} alt=""/> : stream.creatorName.slice(0, 1).toUpperCase()}<span>LIVE</span></span>
            <span className="qtone-live-card-copy"><strong>{stream.creatorName}</strong><small>{stream.title}</small><em>{providerName(stream.platform)}</em></span>
          </button>)}
        </div>
        : <div className="qtone-live-empty">No creators are live right now. {platformName} will show their streams here as soon as they go live.</div>}
    {selected && <article className="qtone-live-player" aria-label={`${selected.creatorName} live stream`}>
      <div className="qtone-live-player-heading"><div><span className="qtone-live-badge">LIVE</span><strong>{selected.creatorName}</strong><span>{selected.title}</span></div><button type="button" className="text-button" onClick={() => onSelect(selected.id)} aria-label="Close live stream">Close</button></div>
      {selected.embedUrl
        ? <iframe src={selected.embedUrl} title={`${selected.creatorName}: ${selected.title}`} loading="lazy" sandbox="allow-scripts allow-same-origin allow-presentation" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"/>
        : <div className="qtone-live-fallback" role="status"><Radio size={22}/><p>This {providerName(selected.platform)} broadcast can’t be embedded here, so {platformName} is keeping you on this page. Ask the creator to add an official embeddable stream to play it inside {platformName}.</p></div>}
    </article>}
  </section>;
}

/** Scrolls only the Discover center scrollport; never moves the page or rails. */
function scrollWithinDiscoverFeed(target: HTMLElement | null) {
  if (!target) return;
  const port = target.closest<HTMLElement>('[data-workspace-outlet]');
  if (!port || port.scrollHeight <= port.clientHeight) {
    if (!port) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  const top = target.getBoundingClientRect().top - port.getBoundingClientRect().top + port.scrollTop - 8;
  port.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
}

function ImportedChannelReader({ platform, close, creator, query }: {
  platform: string;
  close: () => void;
  creator: { displayName: string; handle: string };
  query: ReturnType<typeof useCreatorCatalog>;
}) {
  const [, navigate] = useLocation();
  const qc = useQueryClient();
  const currentUser = useGetQtoneCurrentUser();
  const owner = Boolean(currentUser.data?.signedIn && currentUser.data.creatorProfile?.handle === creator.handle);
  const provider = platform as QtoneSocialProvider;
  const connectionState = query.data?.connectionStates?.[provider] ?? 'not_connected';
  const startConnection = useStartQtoneConnection();
  const importPosts = useImportQtoneChannelPosts();
  const [activationMessage, setActivationMessage] = useState('');
  const handledCallback = useRef('');
  const posts = (query.data?.content ?? []).filter(item => socialSourcePlatform(item) === platform);
  useEffect(() => {
    if (currentUser.isLoading) return;
    const params = new URLSearchParams(window.location.search);
    const result = params.get('connection');
    const callbackProvider = params.get('provider');
    if (!result || callbackProvider !== platform) return;
    const connectionId = params.get('connectionId');
    window.history.replaceState(null, '', window.location.pathname);
    if (result === 'page_selection' && platform === 'facebook') {
      setActivationMessage('Facebook is authorized. Choose the Page you manage in Channel connections in Studio.');
      return;
    }
    if (result !== 'connected' || !connectionId) {
      setActivationMessage(result === 'cancelled'
        ? `${socialProviderName(platform)} sign-in was cancelled. No posts were imported.`
        : `${socialProviderName(platform)} could not be connected. Check the app setup and try again.`);
      return;
    }
    if (!owner) {
      setActivationMessage(`${socialProviderName(platform)} connected to an account. Sign in as this creator to manage its imports.`);
      return;
    }
    if (platform === 'x') {
      setActivationMessage('X is connected. Review your API spending limit, then import posts manually in Studio.');
      return;
    }
    if (handledCallback.current === connectionId) return;
    handledCallback.current = connectionId;
    setActivationMessage(`${socialProviderName(platform)} connected. Public content is being synchronised.`);
    importPosts.mutate({ connectionId }, {
      onSuccess: resultPosts => {
        void qc.invalidateQueries({ queryKey: ['/api/qtone/creators', creator.handle] });
        void qc.invalidateQueries({ queryKey: getGetQtoneDiscoveryQueryKey() });
        setActivationMessage(resultPosts.length
          ? `${resultPosts.length} public ${socialProviderName(platform)} posts were imported and published on ${platformName}.`
          : `${socialProviderName(platform)} is connected, but no eligible public posts were returned. Review the provider access limits and try Import posts in Studio.`);
      },
      onError: () => {
        void qc.invalidateQueries({ queryKey: ['/api/qtone/creators', creator.handle] });
        setActivationMessage(`${socialProviderName(platform)} connected, but synchronisation failed. Open Studio to retry the import.`);
      },
    });
  }, [creator.handle, currentUser.isLoading, importPosts.mutate, owner, platform, qc]);

  const startOwnerLogin = () => {
    if (!owner || startConnection.isPending) return;
    startConnection.mutate({ provider }, {
      onSuccess: response => {
        try {
          const destination = new URL(response.authorizationUrl);
          const allowedHosts: Record<QtoneSocialProvider, string[]> = {
            youtube: ['accounts.google.com'],
            instagram: ['instagram.com', 'www.instagram.com'],
            tiktok: ['tiktok.com', 'www.tiktok.com'],
            facebook: ['facebook.com', 'www.facebook.com'],
            x: ['x.com'],
            snapchat: ['accounts.snapchat.com'],
          };
          if (destination.protocol !== 'https:' || !allowedHosts[provider].includes(destination.hostname.toLowerCase())) {
            throw new Error(`Unexpected ${socialProviderName(platform)} authorization destination.`);
          }
          if (window.top && window.top !== window) window.top.location.assign(destination.toString());
          else window.location.assign(destination.toString());
        } catch {
          setActivationMessage(`${socialProviderName(platform)} authorization could not open. Open Studio and retry.`);
        }
      },
      onError: () => setActivationMessage(`${socialProviderName(platform)} authorization could not start. Ask the platform administrator to check the app setup.`),
    });
  };

  if (!posts.length) {
    const unconnected = connectionState === 'not_connected';
    const reconnect = connectionState === 'reconnect_required';
    const selectPage = connectionState === 'select_page';
    const connectedNotSynced = connectionState === 'connected_not_synced';
    return <div className="qtone-fullchannel__empty provider-channel-empty" role="status" data-testid={`status-channel-${platform}`}>
      <strong>{query.hasNextPage ? `No ${socialProviderName(platform)} posts in this page.` : `No public ${socialProviderName(platform)} posts yet.`}</strong>
      <details className="approved-channel-details"><summary>Details</summary>
        <p>{unconnected ? `The creator needs to connect ${socialProviderName(platform)}.`
          : reconnect ? 'The creator needs to reconnect this account.'
          : selectPage ? 'The creator needs to select a managed Facebook Page in Studio.'
          : connectedNotSynced ? 'The creator can import eligible posts from Studio.'
          : providerEmptyLimit(platform)}</p>
        <p>Only public content permitted by the platform appears here. X imports require a separate spending review.</p>
      </details>
      {activationMessage && <span>{activationMessage}</span>}
      {(unconnected || reconnect) && owner && <button type="button" className="button button-gold small-button" onClick={startOwnerLogin} disabled={startConnection.isPending} data-testid={`button-${platform}-owner-login`}>
        {startConnection.isPending ? `Opening ${socialProviderName(platform)}…` : reconnect ? `Reconnect ${socialProviderName(platform)}` : `Connect ${socialProviderName(platform)}`}
      </button>}
      {(owner && (connectionState === 'active' || connectedNotSynced || selectPage)) && <button type="button" className="button button-outline small-button" onClick={() => navigate('/studio')} data-testid={`button-${platform}-owner-studio`}>{selectPage ? 'Choose Page in Studio' : platform === 'x' ? 'Review import in Studio' : 'Import posts in Studio'}</button>}
      {query.hasNextPage && <button type="button" className="button button-outline small-button" onClick={() => void query.fetchNextPage()} disabled={query.isFetchingNextPage} data-testid={`button-${platform}-load-more`}>{query.isFetchingNextPage ? 'Loading more posts…' : `Check more ${socialProviderName(platform)} posts`}</button>}
      {query.isFetchNextPageError && <span role="alert" data-testid={`status-${platform}-load-error`}>More channel posts could not load. Try again.</span>}
      <button type="button" className="button button-outline small-button" onClick={close} data-testid={`button-${platform}-channel-back`}>Back</button>
    </div>;
  }
  return <CreatorVideoFeed fill includeAll
    content={posts.map(item => ({ id: item.id, creatorName: creator.displayName, creatorHandle: creator.handle, title: item.title, description: item.description ?? '', category: item.category, contentType: item.contentType, thumbnailUrl: item.thumbnailUrl ?? null, sourcePlatform: item.sourcePlatform ?? null, sourceUrl: item.sourceUrl ?? null }))}
    renderActive={row => <ContentPage key={row.id} id={row.id} reel/>}
    hasMore={!!query.hasNextPage}
    loadingMore={query.isFetchingNextPage}
    onEndReached={() => { if (!query.isFetchingNextPage) void query.fetchNextPage(); }}
  />;
}

function CreatorSocialContent({ platform, initialUrl, close, creator }: {
  platform: SocialBrowserPlatform;
  initialUrl: string;
  close: () => void;
  creator: { displayName: string; handle: string };
}) {
  const destination = resolveCreatorSocialContent(platform, initialUrl);
  const preview = usePreviewSession();
  const member = useGetQtoneCurrentUser();
  const allowed = canOpenCreatorPages(member.data, preview.canPlay);
  useCreatorPagePresence(creator.handle, allowed && destination.kind === 'profile');
  const query = useCreatorCatalog(creator.handle, allowed && destination.kind === 'profile');
  if (destination.kind === 'invalid' || destination.kind === 'unavailable') return <div className="creator-social-browser-stack approved-creator-channel">
    <p role="status" data-testid="creator-link-unavailable">This link has no supported in-app feed.</p>
    <details className="approved-channel-details"><summary>Details</summary><p>{destination.reason}</p></details>
    <button className="button button-outline small-button" type="button" onClick={close}>Back</button>
  </div>;
  if (!allowed) return <div className="creator-social-browser-stack" data-testid="creator-channel-access">
    <p>{member.isLoading || preview.state === null ? 'Checking access…' : 'Get access to continue.'}</p>
    {!member.data?.signedIn && <Link href="/sign-in" className="button button-outline">Sign in</Link>}
    <Link href="/access" className="button button-outline">Access</Link>
    <button className="button button-outline small-button" type="button" onClick={close}>Back</button>
  </div>;
  if (destination.kind === 'post') return <div className="creator-social-browser-stack approved-creator-channel" data-testid="approved-creator-channel">
    <OfficialSocialPost embedUrl={destination.embedUrl} title={`${creator.displayName} · ${socialProviderName(destination.platform)}`} platform={destination.platform} onBack={close}/>
  </div>;
  if (query.isLoading) return <Loading label="Loading posts"/>;
  if (query.isError && !query.data) return <Failure retry={() => query.refetch()} label="Posts could not load."/>;
  return <div className="creator-social-browser-stack approved-creator-channel" data-testid="approved-creator-channel">
    <ImportedChannelReader platform={destination.platform} creator={creator} query={query} close={close}/>
  </div>;
}

function CreatorDiscoveryPanel({
  handle,
  onClose,
  onOpenContent,
  onOpenCreator,
  liveStreams,
  mixedContent,
  mixedHasMore,
  mixedLoading,
  onLoadMoreMixed,
}: {
  handle: string;
  onClose: () => void;
  onOpenContent: (contentId: string, creatorHandle: string) => void;
  onOpenCreator: (creatorHandle: string) => void;
  liveStreams: LiveStreamSummary[];
  mixedContent: CreatorVideoContentRow[];
  mixedHasMore: boolean;
  mixedLoading: boolean;
  onLoadMoreMixed: () => void;
}) {
  const userQuery = useGetQtoneCurrentUser();
  const user = userQuery.data;
  const preview = usePreviewSession();
  const canOpen = canOpenCreatorPages(user, preview.canPlay);
  useCreatorPagePresence(handle, canOpen);
  const query = useCreatorCatalog(handle, canOpen);
  const queryClient = useQueryClient();
  const { mutate: recordChannelView } = useRecordQtoneView();
  const [activeChannel, setActiveChannel] = useState<string>('all');
  const loadMorePostsRef = useRef<HTMLButtonElement>(null);
  const radioOnAir = useRadioOnAir();
  useCreatorProfileView(handle, query.data?.creator);

  const recordCreatorChannelVisit = (platform: string) => {
    if (user?.signedIn && user.memberId && user.role !== 'admin' && user.creatorProfile?.handle !== handle) {
      recordChannelView({ data: { viewId: crypto.randomUUID(), targetType: 'channel', targetId: `${handle}:${platform}` } }, {
        onSuccess: () => { void queryClient.invalidateQueries({ queryKey: getGetQtoneCreatorDashboardQueryKey() }); },
      });
    }
  };

  useEffect(() => setActiveChannel('all'), [handle]);
  useEffect(() => {
    const target = loadMorePostsRef.current;
    if (!target || !query.hasNextPage || query.isFetchingNextPage || typeof IntersectionObserver === 'undefined') return;
    const root = document.querySelector<HTMLElement>('[data-workspace-outlet]');
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting) && !query.isFetchingNextPage) {
        void query.fetchNextPage();
      }
    }, { root, rootMargin: '260px' });
    observer.observe(target);
    return () => observer.disconnect();
  }, [query.hasNextPage, query.isFetchingNextPage, query.fetchNextPage]);

  if (userQuery.isLoading) return <section className="discover-inline-profile" data-testid="discover-inline-profile"><Loading label="Checking member access"/></section>;
  if (userQuery.isError) return <section className="discover-inline-profile" data-testid="discover-inline-profile"><Failure retry={() => userQuery.refetch()} label="Member access could not be verified."/></section>;
  if (!canOpen && preview.state === null) return <section className="discover-inline-profile" role="status">Checking access…</section>;
  if (!canOpen) return <section className="discover-inline-profile" data-testid="discover-inline-profile"><CreatorPageAccessPrompt user={user} compact handle={handle}/></section>;
  if (query.isLoading) return <section className="discover-inline-profile" data-testid="discover-inline-profile"><Loading label="Opening creator in Discover"/></section>;
  if (!query.data) return <section className="discover-inline-profile" data-testid="discover-inline-profile"><Failure retry={() => query.refetch()} label="This creator could not be opened in Discover."/></section>;

  const { creator, content } = query.data;
  const contentChannels = Array.from(new Set([
    ...creator.socialLinks.map(link => link.platform).filter(platform => ['youtube', 'instagram', 'facebook', 'tiktok', 'x', 'snapchat'].includes(platform)),
    ...content.map(item => socialSourcePlatform(item)).filter((platform): platform is string => Boolean(platform)),
  ]));
  const liveStream = liveStreams.find(stream => stream.creatorHandle === creator.handle && stream.status === 'live');
  const channelContent = prioritizeCreatorChannelPosts(content, activeChannel);
  const ownContentIds = new Set(channelContent.map(item => item.id));
  const otherCreatorContent = mixedContent.filter(item =>
    item.creatorHandle !== creator.handle && !ownContentIds.has(item.id),
  );
  const selectedSocialLink = activeChannel === 'all' ? undefined : creator.socialLinks.find(link => link.platform === activeChannel);
  const showChannelIntro = channelContent.length === 0;
  const selectChannel = (platform: string) => {
    setActiveChannel(platform);
    recordCreatorChannelVisit(platform);
  };
  return <section className="discover-inline-profile" data-testid="discover-inline-profile" aria-label={`${creator.displayName} on ${platformName}`}>
    <div className="discover-inline-heading">
      <div className="discover-inline-person">
        <span className={`social-post-avatar creator-avatar-wrap${liveStream || radioOnAir(creator) ? ' is-on-air' : ''}`}>{creator.avatarUrl ? <img src={creator.avatarUrl} alt=""/> : creator.displayName.slice(0, 1).toUpperCase()}<OnAirBadge live={!!liveStream || radioOnAir(creator)}/></span>
        <div><div className="eyebrow">CREATOR ON {platformName} · @{creator.handle}</div><h2>{creator.displayName} {creator.isVerified && <span className="qtone-verified" aria-label={`Verified ${platformName} creator`}>✓</span>} <OnAirBadge live={!!liveStream || radioOnAir(creator)}/></h2></div>
      </div>
      <button className="button button-outline small-button" onClick={onClose} data-testid="button-close-inline-creator">Close creator</button>
    </div>
    <CreatorOfficialLinks links={creator.socialLinks} handle={creator.handle} displayName={creator.displayName} liveStream={liveStream}
      onSelectSocialChannel={selectChannel}/>
    {activeChannel !== 'all' && <CreatorChannelJoinButton handle={creator.handle} link={selectedSocialLink}/>}
    <CreatorDirectoryReview handle={creator.handle}/>
    <details className="creator-more-details">
      <summary data-testid="summary-inline-creator-details">Details</summary>
      <div className="creator-more-details__body">
        {creator.bio && <p className="discover-inline-bio">{creator.bio}</p>}
        <div className="creator-view-note"><Eye size={15}/><span>{creator.profileViews.toLocaleString()} member profile views</span></div>
        <div className="discover-channel-tabs" role="tablist" aria-label={`${creator.displayName} channel posts`}>
          <button role="tab" aria-selected={activeChannel === 'all'} className={activeChannel === 'all' ? 'active' : ''} onClick={() => setActiveChannel('all')}>{platformName}</button>
          {contentChannels.map((platform) => <button
            key={platform}
            role="tab"
            aria-selected={activeChannel === platform}
            className={activeChannel === platform ? 'active' : ''}
            onClick={() => selectChannel(platform)}
            data-testid={`button-inline-channel-${platform}`}
          >{socialProviderName(platform)}</button>)}
        </div>
      </div>
    </details>
    <div className="discover-inline-content" id="discover-channel-content">
      {showChannelIntro && <div className="discover-inline-intro" data-testid="creator-channel-intro">
        {creator.avatarUrl ? <img src={creator.avatarUrl} alt={`${creator.displayName} profile photo`} loading="lazy"/> : <span>{creator.displayName.slice(0, 1).toUpperCase()}</span>}
        <strong>{creator.displayName}</strong>
      </div>}
      {channelContent.length ? <div className="discover-inline-grid">{channelContent.map((item) => <button
        key={item.id}
        type="button"
        className="discover-inline-post"
        onClick={() => onOpenContent(item.id, creator.handle)}
        data-testid={`button-inline-content-${item.id}`}
      >
        <span className="discover-inline-cover">
          {item.thumbnailUrl || (item.contentType === 'image' && item.mediaAssetId) ? <img src={item.thumbnailUrl ?? `/api/qtone/media/${item.mediaAssetId}`} alt="" loading="lazy"/> : <span className="discover-inline-cover-mark">{platformName.slice(0, 1)}</span>}
        <span className="discover-inline-open"><ChevronRight size={16}/></span>
        </span>
        <span className="discover-inline-post-copy"><small>{item.contentType.replace('_', ' ')} · {socialSourcePlatform(item) ? `from ${socialSourcePlatform(item)}` : platformName}</small><strong>{item.title}</strong><span>{item.description || `Open this post in ${platformName}.`}</span></span>
      </button>)}</div> : activeChannel === 'all' ? <Empty compact title="No posts yet." body=''/> : null}
    </div>
    {query.hasNextPage && <button ref={loadMorePostsRef} type="button" className="button button-outline" disabled={query.isFetchingNextPage} onClick={() => query.fetchNextPage()} data-testid="button-more-inline-creator">{query.isFetchingNextPage ? 'Loading more posts…' : 'Load more creator posts'}</button>}
    {query.isFetchNextPageError && <p role="alert">The next page could not load. Use Load more to retry.</p>}
    {!query.hasNextPage && (otherCreatorContent.length > 0 || mixedHasMore) && <CreatorVideoFeed
      content={otherCreatorContent}
      stateKey={`discover-channel:${creator.handle}:${activeChannel}`}
      includeImages
      hasMore={mixedHasMore}
      loadingMore={mixedLoading}
      onEndReached={onLoadMoreMixed}
      onOpenCreator={onOpenCreator}
      renderActive={item => <ContentPage key={item.id} id={item.id} inDiscovery reel onOpenCreator={onOpenCreator}/>}
    />}
  </section>;
}

const DISCOVERY_SEARCH_EVENT = 'qtone:discovery-search';
function HeaderSearch() {
  const [path, navigate] = useLocation();
  const [value, setValue] = useState(() => new URLSearchParams(window.location.search).get('q') ?? '');
  useEffect(() => {
    const sync = (e: Event) => setValue(String((e as CustomEvent).detail ?? ''));
    window.addEventListener(DISCOVERY_SEARCH_EVENT, sync);
    return () => window.removeEventListener(DISCOVERY_SEARCH_EVENT, sync);
  }, []);
  const onDiscover = stripBase(path) === '/' || path === '';
  const publish = (next: string) => {
    const url = new URL(window.location.href);
    if (next.trim()) url.searchParams.set('q', next.trim()); else url.searchParams.delete('q');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    window.dispatchEvent(new CustomEvent(DISCOVERY_SEARCH_EVENT, { detail: next.trim() }));
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const term = value.trim();
    if (onDiscover) { publish(term); return; }
    navigate(term ? `/?q=${encodeURIComponent(term)}` : '/');
  };
  return <form role="search" className="header-search" onSubmit={submit} data-testid="form-header-search">
    <Search size={15} aria-hidden="true"/>
    <input type="search" value={value} enterKeyHint="search" placeholder="Search creators, posts" aria-label="Search creators and posts"
      onChange={e => { setValue(e.target.value); if (onDiscover) publish(e.target.value); }} data-testid="input-header-search"/>
  </form>;
}

function Discovery() {
  const qc = useQueryClient();
  const [feedRoute, navigateFeed] = useLocation();
  const [q, setQ] = useState(() => new URLSearchParams(window.location.search).get('q')?.trim() ?? '');
  useEffect(() => {
    const sync = (e: Event) => setQ(String((e as CustomEvent).detail ?? ''));
    window.addEventListener(DISCOVERY_SEARCH_EVENT, sync);
    return () => window.removeEventListener(DISCOVERY_SEARCH_EVENT, sync);
  }, []);
  const { category, selectedCreatorHandle, setSelectedCreatorHandle, setStripOverride, registerCreatorOpener } = useWorkspace();
  const [selectedContent, setSelectedContent] = useState<{ id: string; creatorHandle: string } | null>(null);
  const discoveryDetailRef = useRef<HTMLElement | null>(null);
  const queuedCreatorView = useRef<string | null>(null);
  const params = useMemo(() => ({
    feed: 'all' as const,
    ...(q.trim() ? { q: q.trim() } : {}),
    ...(category ? { category } : {}),
  }), [q, category]);
  const query = useDiscoveryFeed(params);
  const directoryEnabled = !isMonetixBrand
    && (feedRoute === '/' || feedRoute === '')
    && !selectedCreatorHandle
    && !q.trim()
    && !category
    && !!query.data;
  const directoryQuery = useCreatorDirectory({ enabled: directoryEnabled });
  const liveQuery = useListQtoneLiveStreams({ query: { queryKey: getListQtoneLiveStreamsQueryKey(), refetchInterval: 30_000, refetchOnWindowFocus: true } });
  const data = query.data;
  const liveStreams = liveQuery.data ?? [];
  const currentUser = useGetQtoneCurrentUser();
  const recordView = useRecordQtoneView();
  const content = (data?.content ?? []).map(item => ({
    id: item.id,
    creatorName: item.creatorName,
    creatorHandle: item.creatorHandle,
    title: item.title,
    description: item.description ?? '',
    category: item.category,
    contentType: item.contentType,
    thumbnailUrl: item.thumbnailUrl ?? (item.contentType === 'image' && item.mediaAssetId ? `/api/qtone/media/${item.mediaAssetId}` : null),
    sourcePlatform: item.sourcePlatform ?? null,
    sourceUrl: item.sourceUrl ?? null,
  }));
  const directoryCreators = directoryQuery.data?.pages.flatMap(page => page.creators) ?? [];
  const profileRows = directoryEnabled && !query.hasNextPage
    ? creatorsWithoutPublishedPosts(directoryCreators)
    : [];
  const feedContent = [...content, ...profileRows];
  const directoryLoading = directoryEnabled && !query.hasNextPage && directoryQuery.isLoading;
  const directoryHasMore = directoryEnabled && !query.hasNextPage && !directoryQuery.isError && (directoryLoading || !!directoryQuery.hasNextPage);
  const feedHasMore = !!query.hasNextPage || directoryHasMore;
  const feedLoadingMore = query.isFetchingNextPage || (directoryEnabled && (directoryLoading || directoryQuery.isFetchingNextPage));
  const loadMoreFeed = () => {
    if (query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage();
    else if (directoryEnabled && !query.hasNextPage && directoryQuery.hasNextPage && !directoryQuery.isFetchingNextPage) void directoryQuery.fetchNextPage();
  };
  const refreshCompletedFeed = () => {
    void Promise.all([query.refetch(), directoryQuery.refetch()]);
  };
  const mixedContent = content.filter(item => item.creatorHandle !== selectedCreatorHandle);
  const selectedCreatorName = selectedCreatorHandle
    ? data?.creators.find(creator => creator.handle === selectedCreatorHandle)?.displayName ?? selectedCreatorHandle
    : null;
  const recordCreatorView = (handle: string) => {
    const user = currentUser.data;
    if (!user && currentUser.isLoading) {
      queuedCreatorView.current = handle;
      return;
    }
    if (!user?.signedIn || !canOpenCreatorPages(user) || user.role === 'admin' || user.creatorProfile?.handle === handle) return;
    recordView.mutate({
      data: {
        viewId: crypto.randomUUID(),
        targetType: 'creator',
        targetId: handle,
      },
    }, {
      onSuccess: () => {
        void qc.invalidateQueries({ queryKey: ['/api/qtone/creators', handle] });
        void qc.invalidateQueries({ queryKey: getGetQtoneAdminDashboardQueryKey() });
      },
    });
  };
  useEffect(() => {
    if (currentUser.isLoading || !currentUser.data || !queuedCreatorView.current) return;
    const handle = queuedCreatorView.current;
    queuedCreatorView.current = null;
    recordCreatorView(handle);
  }, [currentUser.data, currentUser.isLoading]);
  const openCreator = (handle: string) => {
    setSelectedCreatorHandle(null);
    setSelectedContent(null);
    recordCreatorView(handle);
    navigateFeed(`/creator/${encodeURIComponent(handle)}`);
  };
  const openContent = (id: string, creatorHandle: string) => {
    setSelectedCreatorHandle(creatorHandle);
    setSelectedContent({ id, creatorHandle });
  };
  const openCreatorRef = useRef(openCreator);
  openCreatorRef.current = openCreator;
  useEffect(() => {
    registerCreatorOpener(handle => openCreatorRef.current(handle));
    return () => registerCreatorOpener(null);
  }, [registerCreatorOpener]);
  useEffect(() => {
    if (data?.creators) setStripOverride({ creators: data.creators, count: data.creatorCount ?? data.creators.length });
  }, [data?.creators, data?.creatorCount, setStripOverride]);
  useEffect(() => () => setStripOverride(null), [setStripOverride]);
  useEffect(() => {
    if (!selectedCreatorHandle) return;
    const timer = window.setTimeout(() => scrollWithinDiscoverFeed(discoveryDetailRef.current), 80);
    return () => window.clearTimeout(timer);
  }, [selectedCreatorHandle, selectedContent]);
  return <div className="discover-outlet" data-testid="discover-outlet">
        {q && <div className="social-search-row">
          {q && <button type="button" className="creator-channel-pill header-search-chip" onClick={() => { setQ(''); window.dispatchEvent(new CustomEvent('qtone:discovery-search', { detail: '' })); }} data-testid="button-clear-discovery-search">"{q}" <X size={13}/></button>}
        </div>}
        {selectedCreatorHandle && <section ref={discoveryDetailRef} className="discover-detail-region" data-testid="discover-detail-region">
          <button type="button" className="back-link discover-return-feed" onClick={() => { setSelectedCreatorHandle(null); setSelectedContent(null); }} data-testid="button-return-to-feed"><ArrowLeft size={15}/> Back to feed</button>
          {selectedContent
            ? <ContentPage
                key={selectedContent.id}
                id={selectedContent.id}
                inDiscovery
                onClose={() => setSelectedContent(null)}
                onOpenCreator={openCreator}
              />
            : <CreatorDiscoveryPanel
                handle={selectedCreatorHandle}
                onClose={() => { setSelectedCreatorHandle(null); setSelectedContent(null); }}
                onOpenContent={openContent}
                onOpenCreator={openCreator}
                liveStreams={liveStreams}
                mixedContent={mixedContent}
                mixedHasMore={!!query.hasNextPage}
                mixedLoading={query.isFetchingNextPage}
                onLoadMoreMixed={() => { if (!query.isFetchingNextPage) void query.fetchNextPage(); }}
              />}
        </section>}
        <div hidden={!!selectedCreatorHandle}>
        {query.isLoading ? <Loading label="Loading feed"/> : query.isError && !data ? <Failure retry={() => query.refetch()}/> : <>
          {<CreatorVideoFeed
            paused={!!selectedCreatorHandle || (feedRoute !== '/' && feedRoute !== '')}
            onActivate={() => navigateFeed('/')}
            stateKey={`discovery:${q}:${category}`}
            content={feedContent}
            renderActive={row => row.isCreatorProfile
              ? <CreatorProfileFeedCard row={row} onOpenCreator={openCreator}/>
              : <ContentPage key={row.id} id={row.id} reel/>}
            onOpenCreator={openCreator}
            selectedCreatorName={selectedCreatorName}
            hasMore={feedHasMore}
            loadingMore={feedLoadingMore}
            onEndReached={loadMoreFeed}
            includeAll
            endMessage={directoryEnabled && directoryQuery.isError
              ? <>Creator profiles could not load. <button type="button" onClick={() => void (directoryQuery.isFetchNextPageError ? directoryQuery.fetchNextPage() : directoryQuery.refetch())}>Retry</button></>
              : directoryEnabled && !feedHasMore
                ? <>You’re all caught up. <button type="button" onClick={refreshCompletedFeed} data-testid="button-refresh-post-feed">Check for new posts</button></>
                : undefined}
          />}
          {query.isFetchNextPageError && <p role="alert">Couldn’t load more. Try again.</p>}
          {directoryEnabled && directoryQuery.isError && feedContent.length === 0 && <p role="alert">Creator profiles could not load. <button type="button" className="text-button" onClick={() => void (directoryQuery.isFetchNextPageError ? directoryQuery.fetchNextPage() : directoryQuery.refetch())}>Retry</button></p>}
        </>}
        </div>
  </div>;
}

function CreatorProfileFeedCard({ row, onOpenCreator }: {
  row: CreatorVideoContentRow;
  onOpenCreator: (handle: string) => void;
}) {
  return <section className="qtone-profile-feed-card" aria-label={`${row.creatorName} creator profile`}>
    {row.thumbnailUrl
      ? <img src={row.thumbnailUrl} alt="" loading="lazy"/>
      : <span className="qtone-profile-feed-card__initial" aria-hidden="true">{row.creatorName.slice(0, 1).toUpperCase()}</span>}
    <div className="qtone-profile-feed-card__overlay">
      <small>CREATOR PROFILE · {row.category}</small>
      <strong>{row.creatorName}</strong>
      <button type="button" onClick={() => onOpenCreator(row.creatorHandle)} data-testid={`button-profile-feed-${row.creatorHandle}`}>View creator</button>
    </div>
  </section>;
}

function useCreatorProfileView(handle: string, creator?: { id: string; handle: string }) {
  const { data: user } = useGetQtoneCurrentUser();
  const qc = useQueryClient();
  const { mutate } = useRecordQtoneView();
  const recorded = useRef('');
  useEffect(() => {
    if (!creator || !user?.signedIn || !canOpenCreatorPages(user) || !user.memberId || user.role === 'admin' || user.creatorProfile?.handle === creator.handle) return;
    const key = `${user.memberId}:${creator.id}`;
    if (recorded.current === key) return;
    recorded.current = key;
    mutate({ data: { viewId: crypto.randomUUID(), targetType: 'creator', targetId: creator.handle } }, {
      onSuccess: async () => {
        await qc.invalidateQueries({ queryKey: ['/api/qtone/creators', handle] });
        await qc.invalidateQueries({ queryKey: getGetQtoneCreatorDashboardQueryKey() });
      },
      onError: () => { recorded.current = ''; },
    });
  }, [creator?.id, creator?.handle, handle, user?.memberId, user?.signedIn, user?.role, user?.accessExpiresAt, user?.creatorProfile?.handle, mutate, qc]);
}

function useCreatorPagePresence(handle: string, active: boolean) {
  const { data: user } = useGetQtoneCurrentUser();
  const { mutate } = useRecordQtoneCreatorPresence();
  useEffect(() => {
    if (!active || !user?.signedIn || !user.memberId || user.role === 'admin' || user.creatorProfile?.handle === handle) return;
    const heartbeat = () => mutate({ handle }, { onError: () => undefined });
    heartbeat();
    const interval = window.setInterval(heartbeat, 20_000);
    return () => window.clearInterval(interval);
  }, [active, handle, mutate, user?.memberId, user?.role, user?.signedIn, user?.creatorProfile?.handle]);
}

function CreatorPage({ handle }: { handle: string }) {
  const [, navigate] = useLocation();
  const userQuery = useGetQtoneCurrentUser();
  const user = userQuery.data;
  const preview = usePreviewSession();
  const canOpen = canOpenCreatorPages(user, preview.canPlay);
  useCreatorPagePresence(handle, canOpen);
  const query = useCreatorCatalog(handle, canOpen);
  const discoveryQuery = useDiscoveryFeed({ feed: 'all' });
  const liveQuery = useListQtoneLiveStreams({ query: { queryKey: getListQtoneLiveStreamsQueryKey(), refetchInterval: 30_000, refetchOnWindowFocus: true } });
  const radioOnAir = useRadioOnAir();
  const eventsQuery = useListQtoneEvents({}, { query: { queryKey: getListQtoneEventsQueryKey({}) } });
  const [activeChannel, setActiveChannel] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('provider') === 'instagram' && params.get('connection') ? 'instagram' : 'all';
  });
  useCreatorProfileView(handle, query.data?.creator);
  if (userQuery.isLoading) return <PageFrame><Loading label="Checking member access"/></PageFrame>;
  if (userQuery.isError) return <PageFrame><Failure retry={() => userQuery.refetch()} label="Member access could not be verified."/></PageFrame>;
  if (!canOpen && preview.state === null) return <PageFrame><Loading label="Checking access"/></PageFrame>;
  if (!canOpen) return <PageFrame><CreatorPageAccessPrompt user={user} handle={handle}/></PageFrame>;
  if (query.isLoading) return <PageFrame><Loading label="Loading creator profile"/></PageFrame>;
  if (!query.data) return <PageFrame><Failure retry={() => query.refetch()} label="This creator profile is unavailable."/></PageFrame>;
  const { creator, content } = query.data;
  const liveStream = liveQuery.data?.find(stream => stream.creatorHandle === creator.handle);
  const creatorEvents = (eventsQuery.data ?? []).filter(event => event.organizerHandle === creator.handle);
  const row = (item: (typeof content)[number]) => ({
    id: item.id, creatorName: item.creatorName, creatorHandle: item.creatorHandle,
    title: item.title, description: item.description ?? '', category: item.category,
    contentType: item.contentType, thumbnailUrl: item.thumbnailUrl ?? (item.contentType === 'image' && item.mediaAssetId ? `/api/qtone/media/${item.mediaAssetId}` : null),
    sourcePlatform: item.sourcePlatform ?? null, sourceUrl: item.sourceUrl ?? null,
  });
  const ownRows = prioritizeCreatorChannelPosts(content, activeChannel).map(row);
  const showChannelIntro = activeChannel !== 'all' && !content.some(item => !item.sourcePlatform);
  const ownIds = new Set(ownRows.map(item => item.id));
  const otherRows = (discoveryQuery.data?.content ?? [])
    .filter(item => item.creatorHandle !== creator.handle && (item.contentType === 'video' || item.contentType === 'short_video' || item.contentType === 'image') && !ownIds.has(item.id))
    .map(row);
  // Keep the selected creator's posts first; do not hide the shared feed when this channel has no posts.
  const mixedRows = creatorFirstFeed(ownRows, otherRows, !!query.hasNextPage);
  const selectedSocialLink = activeChannel === 'all' ? undefined : creator.socialLinks.find(link => link.platform === activeChannel);
  const loadMore = () => {
    if (query.hasNextPage) void query.fetchNextPage();
    else if (discoveryQuery.hasNextPage) void discoveryQuery.fetchNextPage();
  };
  const hasMore = !!query.hasNextPage || !!discoveryQuery.hasNextPage;
  return <PageFrame><section className="creator-hero creator-hero--compact" aria-label={`${creator.displayName} profile`}>
      <div className="creator-profile-head">
        <div className={`profile-avatar creator-avatar-wrap${liveStream || radioOnAir(creator) ? ' is-on-air' : ''}`}>{creator.avatarUrl ? <img src={creator.avatarUrl} alt=""/> : creator.displayName.slice(0,1)}<OnAirBadge live={!!liveStream || radioOnAir(creator)}/></div>
         <div><h1>{creator.displayName} {creator.isVerified && <span className="qtone-verified" aria-label={`Verified ${platformName} creator`} title={`Verified ${platformName} creator`}>✓</span>} <OnAirBadge live={!!liveStream || radioOnAir(creator)}/></h1><small>@{creator.handle}</small></div>
        <details className="creator-profile-actions">
          <summary aria-label="Creator actions" title="Creator actions"><Ellipsis size={19}/></summary>
          <div className="creator-profile-actions__menu">
            <FollowButton handle={creator.handle} compact/>
            <Link href={user?.signedIn ? `/messages?peer=${encodeURIComponent(creator.handle)}` : '/sign-in'} className="reel-action-button" aria-label="Message creator" title="Message creator"><Mail size={18}/></Link>
            {user?.role === 'admin'
              ? <Link href={`/admin?creator=${encodeURIComponent(creator.handle)}`} className="reel-action-button" aria-label="Manage creator" title="Manage creator"><Settings2 size={18}/></Link>
              : user?.creatorProfile?.handle === creator.handle && <Link href="/studio" className="reel-action-button" aria-label="Manage your posts" title="Manage your posts"><Settings2 size={18}/></Link>}
          </div>
        </details>
      </div>
      <CreatorOfficialLinks links={creator.socialLinks} handle={creator.handle} displayName={creator.displayName} liveStream={liveStream}
        onSelectSocialChannel={setActiveChannel}/>
      {activeChannel !== 'all' && <CreatorChannelJoinButton handle={creator.handle} link={selectedSocialLink}/>}
      <CreatorDirectoryReview handle={creator.handle}/>
    </section>
    {showChannelIntro && <div className="creator-channel-intro" data-testid="creator-channel-intro">
      {creator.avatarUrl ? <img src={creator.avatarUrl} alt={`${creator.displayName} profile photo`} loading="lazy"/> : <span>{creator.displayName.slice(0, 1).toUpperCase()}</span>}
      <strong>{creator.displayName}</strong>
    </div>}
    <section className="creator-feed-section creator-feed-section--scrolling" id="creator-channel-content" aria-label={`${creator.displayName} posts and videos`}>
      <CreatorVideoFeed
        stateKey={`creator:${creator.handle}:${activeChannel}`}
        content={mixedRows}
        renderActive={item => <ContentPage key={item.id} id={item.id} reel/>}
        onOpenCreator={otherHandle => navigate(`/creator/${encodeURIComponent(otherHandle)}`)}
        selectedCreatorName={creator.displayName}
        hasMore={hasMore}
        loadingMore={query.isFetchingNextPage || discoveryQuery.isFetchingNextPage}
        onEndReached={loadMore}
        includeAll
      />
      {(query.isFetchNextPageError || discoveryQuery.isFetchNextPageError) && <p role="alert">Couldn’t load more videos. Scroll again to retry.</p>}
    </section>
    {creatorEvents.length > 0 && <section className="discovery-section compact creator-upcoming-events"><div className="section-heading"><div><div className="eyebrow">MEET THIS CREATOR</div><h2>Active <em>events.</em></h2></div><Link href="/events">All events <ArrowUpRight size={14}/></Link></div><div className="event-discovery-list">{creatorEvents.map(event => { const live = getQtoneLiveGameEmbedUrl(event.eventUrl); return <article className="event-discovery-card" key={event.id}><Link href={`/event/${event.id}`} className="event-date event-date-link"><span>{new Date(event.startsAt).toLocaleDateString(undefined, { month: 'short' })}</span><strong>{new Date(event.startsAt).toLocaleDateString(undefined, { day: '2-digit' })}</strong><small>{new Date(event.startsAt).toLocaleDateString(undefined, { weekday: 'short' })}</small></Link><div className="event-discovery-copy"><span className="event-location"><MapPin size={14}/>{event.city}, {event.countryName}</span><h3><Link href={`/event/${event.id}`}>{event.title}</Link></h3><p>{event.description}</p><div className="event-member-stats"><Eye size={13}/>{event.memberViews.toLocaleString()} member views <span>·</span><Users size={13}/>{event.attendeeCount.toLocaleString()} RSVPs</div></div><div className="event-discovery-actions"><Link href={`/event/${event.id}`} className="button button-outline">{live ? 'Watch live' : 'Details'} <ArrowUpRight size={14}/></Link>{event.eventUrl && !live && <a className="button button-gold" href={event.eventUrl} target="_blank" rel="noreferrer">Get tickets <ExternalLink size={13}/></a>}</div></article>; })}</div></section>}
    {query.hasNextPage && <button type="button" className="button button-outline" disabled={query.isFetchingNextPage} onClick={() => query.fetchNextPage()} data-testid="button-more-creator">{query.isFetchingNextPage ? 'Loading more posts…' : 'Load more creator posts'}</button>}
    {query.isFetchNextPageError && <p role="alert">The next page could not load. Use Load more to retry.</p>}
    <Link href="/" className="button button-outline creator-more-videos" data-testid="link-creator-more-videos">View more videos <ArrowUpRight size={15}/></Link>
  </PageFrame>;
}

function ContentPage({
  id,
  inDiscovery = false,
  onClose,
  onOpenCreator,
  reel = false,
}: {
  id: string;
  inDiscovery?: boolean;
  reel?: boolean;
  onClose?: () => void;
  onOpenCreator?: (handle: string) => void;
}) {
  useEffect(() => { if (!inDiscovery) scrollWorkspaceTop(); }, [id, inDiscovery]);
  const userQuery = useGetQtoneCurrentUser();
  const user = userQuery.data;
  const preview = usePreviewSession();
  const canOpen = canOpenCreatorPages(user, preview.canPlay);
  const query = useGetQtoneContent(id, { query: { enabled: !!id && canOpen, queryKey: ['/api/qtone/content', id] } });
  const qc = useQueryClient();
  const { mutate: recordContentView } = useRecordQtoneView();
  const startPlayback = useStartQtonePlayback();
  const sendPlaybackHeartbeat = useHeartbeatQtonePlayback();
  const recorded = useRef('');
  const playbackViewId = useRef<string | null>(null);
  const startingPlayback = useRef(false);
  const heartbeatTimer = useRef<number | null>(null);
  const playbackActive = useRef(false);
  const mediaElement = useRef<HTMLMediaElement | null>(null);
  useNativeMediaObservation({
    contentId: id, mediaRef: mediaElement, ready: !!query.data,
    enabled: !!user?.signedIn && canOpenCreatorPages(user) && user.role !== 'admin'
      && user.creatorProfile?.handle !== query.data?.creatorHandle,
  });
  const [playbackStatus, setPlaybackStatus] = useState('');
  const [reelCommentsOpen, setReelCommentsOpen] = useState(false);
  const stopPlaybackTimer = () => {
    if (heartbeatTimer.current !== null) window.clearInterval(heartbeatTimer.current);
    heartbeatTimer.current = null;
  };
  const sendHeartbeat = (viewId: string, isPlaying: boolean) => sendPlaybackHeartbeat.mutate({
    data: { viewId, isPlaying },
  }, {
    onSuccess: result => {
      if (result.qualificationStatus !== 'started') stopPlaybackTimer();
      setPlaybackStatus(result.qualified ? 'Visit recorded.' :
        result.qualificationStatus === 'rejected' ? 'This visit was not added to reports.' :
          'Visit is being checked.');
    },
  });
  const beginPlaybackMeasurement = () => {
    if (document.hidden || !user?.signedIn || !canOpenCreatorPages(user) || user.role === 'admin' || user.creatorProfile?.handle === item.creatorHandle) return;
    playbackActive.current = true;
    if (playbackViewId.current) {
      if (startingPlayback.current) return;
      sendHeartbeat(playbackViewId.current, true);
      if (heartbeatTimer.current === null) {
        heartbeatTimer.current = window.setInterval(() => {
          if (playbackViewId.current) sendHeartbeat(playbackViewId.current, true);
        }, 10_000);
      }
      return;
    }
    const viewId = crypto.randomUUID();
    playbackViewId.current = viewId;
    startingPlayback.current = true;
    startPlayback.mutate({ data: { viewId, contentId: id } }, {
      onSuccess: result => {
        startingPlayback.current = false;
        if (playbackViewId.current !== viewId) return;
        if (!playbackActive.current) { sendHeartbeat(viewId, false); return; }
        setPlaybackStatus(result.qualified ? 'Visit recorded.' :
          result.qualificationStatus === 'rejected' ? 'This visit was not added to reports.' :
            'Visit is being checked.');
        if (result.qualificationStatus === 'started' && heartbeatTimer.current === null) {
          heartbeatTimer.current = window.setInterval(() => {
            if (playbackViewId.current) sendHeartbeat(playbackViewId.current, true);
          }, 10_000);
        }
      },
      onError: () => {
        startingPlayback.current = false;
        playbackViewId.current = null;
        setPlaybackStatus('Sign in as a member to have eligible playback measured.');
      },
    });
  };
  const pausePlaybackMeasurement = () => {
    playbackActive.current = false;
    stopPlaybackTimer();
    if (playbackViewId.current && user?.signedIn && user.role !== 'admin') {
      sendHeartbeat(playbackViewId.current, false);
    }
  };
  const playbackHandlers = useRef({ begin: beginPlaybackMeasurement, pause: pausePlaybackMeasurement });
  playbackHandlers.current = { begin: beginPlaybackMeasurement, pause: pausePlaybackMeasurement };
  useEffect(() => {
    const onVisibility = () => {
      const media = mediaElement.current;
      if (document.hidden) playbackHandlers.current.pause();
      else if (media && !media.paused && !media.ended && !media.seeking && media.readyState >= 3) playbackHandlers.current.begin();
    };
    document.addEventListener('visibilitychange', onVisibility);
    onVisibility();
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      playbackHandlers.current.pause();
      const media = mediaElement.current;
      if (media) {
        media.pause();
        if (!media.isConnected) {
          media.removeAttribute('src');
          media.load();
        }
      }
      playbackActive.current = false;
      stopPlaybackTimer();
      playbackViewId.current = null;
      startingPlayback.current = false;
    };
  }, [id, user?.memberId]);
  useEffect(() => {
    if (!query.data || !user?.signedIn || !canOpenCreatorPages(user) || !user.memberId || user.role === 'admin' || user.creatorProfile?.handle === query.data.creatorHandle) return;
    const recordKey = `${user.memberId}:${id}`;
    if (recorded.current === recordKey) return;
    recorded.current = recordKey;
    recordContentView({ data: { viewId: crypto.randomUUID(), targetType: 'content', targetId: id } }, {
      onSuccess: async result => {
        if (result.counted) setPlaybackStatus('Eligible view recorded.');
        await qc.invalidateQueries({ queryKey: ['/api/qtone/content', id] });
        await qc.invalidateQueries({ queryKey: getGetQtoneAdminDashboardQueryKey() });
        await qc.invalidateQueries({ queryKey: getListQtoneAdminContentQueryKey() });
      },
      onError: () => { recorded.current = ''; },
    });
  }, [id, query.data, user?.signedIn, user?.memberId, user?.role, user?.accessExpiresAt, qc, recordContentView]);
  if (userQuery.isLoading) return reel ? <div className="reel-skeleton" aria-label="Checking member access"/> : <PageFrame><Loading label="Checking member access"/></PageFrame>;
  if (userQuery.isError) return reel
    ? <div className="reel-player"><div className="player-message"><AlertCircle size={22}/><strong>Member access could not be verified</strong><button type="button" className="button button-outline small-button" onClick={() => userQuery.refetch()}>Retry</button></div></div>
    : inDiscovery ? <div className="discover-inline-loading"><Failure retry={() => userQuery.refetch()} label="Member access could not be verified."/></div> : <PageFrame><Failure retry={() => userQuery.refetch()} label="Member access could not be verified."/></PageFrame>;
  if (!canOpen && preview.state === null) return <div className="reel-skeleton" aria-label="Checking access"/>;
  if (!canOpen) return reel
    ? <div className="reel-player"><div className="player-message"><LockKeyhole size={22}/><strong>{monetixMarket ? 'Paid access required' : '30-day access required'}</strong><Link href="/access" className="button button-gold" data-testid="button-player-access">{monetixMarket ? 'Get access' : 'RWF1500 · 30 days'}</Link>{!monetixMarket && <Link href="/utilities" className="button button-outline" data-testid="button-player-utilities">Buy utilities</Link>}</div></div>
    : inDiscovery ? <div className="discover-inline-loading"><CreatorPageAccessPrompt user={user} compact/></div> : <PageFrame><CreatorPageAccessPrompt user={user}/></PageFrame>;
  if (reel && query.isLoading) return <div className="reel-skeleton" aria-label="Loading video"/>;
  if (reel && (query.isError || !query.data)) return <div className="reel-player"><div className="player-message"><AlertCircle size={22}/><strong>Could not load</strong><button type="button" className="button button-outline small-button" onClick={() => query.refetch()}>Retry</button></div></div>;
  if (query.isLoading) return inDiscovery
    ? <div className="discover-inline-loading"><Loading label="Opening this work in Discover"/></div>
    : <PageFrame><Loading label="Loading this work"/></PageFrame>;
  if (query.isError || !query.data) return inDiscovery
    ? <div className="discover-inline-loading"><Failure retry={() => query.refetch()} label="This work could not be found."/></div>
    : <PageFrame><Failure retry={() => query.refetch()} label="This work could not be found."/></PageFrame>;
  const item = query.data;
  const mediaUrl = item.mediaAssetId ? `/api/qtone/media/${item.mediaAssetId}` : null;
  const socialEmbedUrl = getQtoneSocialEmbedUrl({
    provider: item.sourcePlatform,
    embedUrl: item.embedUrl,
    sourceUrl: item.sourceUrl,
    contentType: item.contentType,
  });
  const showPlayback = canOpen && (Boolean(mediaUrl) || Boolean(socialEmbedUrl));
  if (reel) return <div
    className={`reel-player${item.contentType === 'short_video' ? ' reel-player--portrait' : ' reel-player--landscape'}`}
    data-reel-format={item.contentType === 'short_video' ? 'portrait' : 'landscape'}
    data-testid={`reel-player-${item.id}`}
  >
    {item.thumbnailUrl && <img className="reel-player__backdrop" src={item.thumbnailUrl} alt="" aria-hidden="true"/>}
    {(item.contentType as string) === 'text'
      ? <article className="reel-text" dir="auto">{item.description || item.title}</article>
      : <div className="detail-player">
        {item.contentType === 'audio' && item.release && <div className="original-audio-caption">
          {item.thumbnailUrl && <img src={item.thumbnailUrl} alt={`${item.release.releaseTitle} artwork`}/>}
          <strong>{item.release.releaseTitle}</strong><span>{item.release.artist}</span>
          <small>{[item.release.albumTitle, item.release.releaseDate, item.release.explicit ? 'Explicit' : null].filter(Boolean).join(' · ')}</small>
        </div>}
        {showPlayback && mediaUrl && item.contentType === 'audio' && <audio ref={mediaElement} controls preload="none" src={mediaUrl} onPlaying={beginPlaybackMeasurement} onWaiting={pausePlaybackMeasurement} onSeeking={pausePlaybackMeasurement} onPause={pausePlaybackMeasurement} onEnded={pausePlaybackMeasurement} data-testid="player-audio"/>}
        {showPlayback && mediaUrl && (item.contentType === 'video' || item.contentType === 'short_video') && <video ref={node => { mediaElement.current = node; }} controls playsInline preload="metadata" poster={item.thumbnailUrl ?? undefined} src={mediaUrl} onPlaying={beginPlaybackMeasurement} onWaiting={pausePlaybackMeasurement} onSeeking={pausePlaybackMeasurement} onPause={pausePlaybackMeasurement} onEnded={pausePlaybackMeasurement} data-testid="player-video"/>}
        {showPlayback && mediaUrl && item.contentType === 'image' && <img src={mediaUrl} alt={item.title} data-testid="player-image"/>}
        {showPlayback && !mediaUrl && socialEmbedUrl && <iframe src={socialEmbedUrl} title={`${item.title} by ${item.creatorName}`} sandbox="allow-scripts allow-same-origin allow-presentation" referrerPolicy="strict-origin-when-cross-origin" allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share" allowFullScreen data-testid="player-social-embed"/>}
         {!mediaUrl && !socialEmbedUrl && <div className="player-message"><FileVideo2 size={22}/><strong>Not playable here</strong><span>{item.sourcePlatform ? `${socialProviderName(item.sourcePlatform)} has no embed for this post.` : 'No playable file.'}</span></div>}
      </div>}
     {playbackStatus && <div className="reel-status" role="status">{playbackStatus}</div>}
     <aside className="reel-action-rail" aria-label="Video actions">
       <EngagementBar contentId={item.id} compact onComments={() => setReelCommentsOpen(value => !value)}/>
       <FollowButton handle={item.creatorHandle} compact/>
       <Link href={user?.signedIn ? `/messages?peer=${encodeURIComponent(item.creatorHandle)}` : '/sign-in'} className="reel-action-button" aria-label="Message creator" title="Message creator" data-testid={`reel-message-${item.id}`}><Mail size={18}/></Link>
       {user?.role === 'admin'
         ? <Link href={`/admin?creator=${encodeURIComponent(item.creatorHandle)}`} className="reel-action-button" aria-label="Manage creator" title="Manage creator"><Settings2 size={18}/></Link>
         : user?.creatorProfile?.handle === item.creatorHandle && <Link href="/studio" className="reel-action-button" aria-label="Manage your posts" title="Manage your posts"><Settings2 size={18}/></Link>}
     </aside>
     {reelCommentsOpen && <section className="reel-comments-panel" aria-label="Video comments">
       <button type="button" className="reel-comments-close" onClick={() => setReelCommentsOpen(false)} aria-label="Close comments"><X size={16}/></button>
       <CommentsSection contentId={item.id}/>
     </section>}
  </div>;
  const detailBody = <section className={`detail-page ${inDiscovery ? 'detail-page-inline' : ''}`}>
    {inDiscovery
      ? <button type="button" className="back-link detail-inline-back" onClick={onClose} data-testid="button-back-inline-content"><ArrowLeft size={15}/> Back to creator</button>
      : <Link href="/" className="back-link" data-testid="link-back-discovery"><ArrowLeft size={15}/> Discover</Link>}
    <div className="detail-layout">
    <div className="detail-main">
      {(item.contentType as string) !== 'text' && <div className="detail-player" data-testid="content-player">
        {showPlayback && mediaUrl && item.contentType === 'audio' && <audio ref={mediaElement} controls preload="none" src={mediaUrl} onPlaying={beginPlaybackMeasurement} onWaiting={pausePlaybackMeasurement} onSeeking={pausePlaybackMeasurement} onPause={pausePlaybackMeasurement} onEnded={pausePlaybackMeasurement} data-testid="player-audio">Your browser does not support audio playback.</audio>}
        {showPlayback && mediaUrl && (item.contentType === 'video' || item.contentType === 'short_video') && <video ref={node => { mediaElement.current = node; }} controls playsInline preload="none" src={mediaUrl} onPlaying={beginPlaybackMeasurement} onWaiting={pausePlaybackMeasurement} onSeeking={pausePlaybackMeasurement} onPause={pausePlaybackMeasurement} onEnded={pausePlaybackMeasurement} data-testid="player-video">Your browser does not support video playback.</video>}
        {showPlayback && mediaUrl && item.contentType === 'image' && <img src={mediaUrl} alt={item.title} data-testid="player-image"/>}
        {showPlayback && !mediaUrl && socialEmbedUrl && <iframe
          src={socialEmbedUrl}
          title={`${item.title} by ${item.creatorName}`}
          loading="lazy"
          sandbox="allow-scripts allow-same-origin allow-presentation"
          referrerPolicy="strict-origin-when-cross-origin"
          allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share"
          allowFullScreen
          data-testid="player-social-embed"
        />}
        {showPlayback && !mediaUrl && socialEmbedUrl && <div className="embed-note">This official source-platform embed is shown inside {platformName}. External platform view counts are not measured here.</div>}
         {!mediaUrl && !socialEmbedUrl && <div className="player-message"><FileVideo2 size={24}/><strong>Media is not available inside {platformName}</strong><span>{item.sourcePlatform
           ? `${socialProviderName(item.sourcePlatform)} has not provided an eligible official embed for this post. The creator can add a permitted public post or upload media they are authorized to share.`
           : `This creator has not added a playable ${platformName} file or an embeddable public post.`}</span></div>}
      </div>}
      {playbackStatus && <div className="playback-qualification-note">{playbackStatus}</div>}
      <div className="detail-meta"><span className="eyebrow">BY {onOpenCreator
        ? <button type="button" className="detail-creator-button" onClick={() => onOpenCreator(item.creatorHandle)} data-testid="button-content-creator">{item.creatorName}</button>
        : <Link href={`/creator/${item.creatorHandle}`} data-testid="link-content-creator">{item.creatorName}</Link>}</span><span>{new Date(item.createdAt).toLocaleDateString()}</span></div>
      <h1>{item.title}</h1>{(item.contentType as string) === 'text' ? <article className="text-reader" data-testid="text-post-body">{item.description || 'This post has no text.'}</article> : <p>{item.description || 'The creator has not added a description.'}</p>}
      <EngagementBar contentId={item.id}/>
      {onOpenCreator
        ? <button type="button" onClick={() => onOpenCreator(item.creatorHandle)} className="button button-outline" data-testid="button-view-creator-inline">View creator in Discover <ArrowUpRight size={15}/></button>
        : <Link href={`/creator/${item.creatorHandle}`} className="button button-outline" data-testid="link-view-creator">View creator profile <ArrowUpRight size={15}/></Link>}
      <CommentsSection contentId={item.id}/>
    </div>
    <aside className="access-panel">
      <div className="lock-icon"><Clock3/></div>
      <div className="eyebrow">{platformName} ACCESS</div>
      <h2>Member access<br/><em>active.</em></h2>
      <p>Your 30-day {platformName} access is active.</p>
      <div className="access-status"><span className="status-dot"/><span>Member access</span></div>
      <div className="content-member-views"><Eye size={14}/>{item.views.toLocaleString()} member page visits</div>
      <small className="reward-playback-note">Studio reports in-app activity separately from views reported by external platforms.</small>
    </aside>
  </div></section>;
  return inDiscovery ? detailBody : <PageFrame>{detailBody}</PageFrame>;
}

const emptyEvent: QtoneEventInput = {
  title: '', description: '', countryCode: '', countryName: '', city: '', venue: '',
  eventUrl: null, organizerHandle: null, status: 'draft', startsAt: '', endsAt: null,
};

const emptyCreatorEvent: QtoneCreatorEventInput = {
  title: '', description: '', countryCode: '', countryName: '', city: '', venue: '',
  eventUrl: null, startsAt: '', endsAt: null,
};

function localDateTime(value: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}

function getQtoneLiveGameEmbedUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    const playerUrl = url.hostname === 'player.vimeo.com' && /^\/video\/\d+\/?$/.test(url.pathname);
    const eventUrl = url.hostname === 'vimeo.com' && /^\/event\/\d+\/embed(?:\/[A-Za-z0-9_-]{1,128})?\/?$/.test(url.pathname);
    return playerUrl || eventUrl ? url.toString() : null;
  } catch {
    return null;
  }
}

function CreatorEventManager() {
  const qc = useQueryClient();
  const events = useListQtoneMyEvents({ query: { queryKey: getListQtoneMyEventsQueryKey() } });
  const create = useCreateQtoneMyEvent();
  const update = useUpdateQtoneMyEvent();
  const [form, setForm] = useState<QtoneCreatorEventInput>(emptyCreatorEvent);
  const [editing, setEditing] = useState<QtoneEvent | null>(null);
  const [notice, setNotice] = useState('');
  const set = (patch: Partial<QtoneCreatorEventInput>) => setForm(current => ({ ...current, ...patch }));
  const reset = () => { setForm(emptyCreatorEvent); setEditing(null); };
  const refresh = async (message: string) => {
    setNotice(message);
    reset();
    await qc.invalidateQueries({ queryKey: getListQtoneMyEventsQueryKey() });
    await qc.invalidateQueries({ queryKey: getListQtoneEventsQueryKey() });
    await qc.invalidateQueries({ queryKey: getListQtoneAdminEventsQueryKey() });
  };
  const edit = (event: QtoneEvent) => {
    setEditing(event);
    setForm({
      title: event.title, description: event.description, countryCode: event.countryCode,
      countryName: event.countryName, city: event.city, venue: event.venue,
      eventUrl: event.eventUrl, startsAt: localDateTime(event.startsAt), endsAt: localDateTime(event.endsAt),
    });
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setNotice('');
    const payload = {
      ...form,
      title: form.title.trim(),
      description: form.description.trim(),
      countryCode: form.countryCode.trim().toUpperCase(),
      countryName: form.countryName.trim(),
      city: form.city.trim(),
      venue: form.venue.trim(),
      eventUrl: form.eventUrl?.trim() || null,
      startsAt: new Date(form.startsAt).toISOString(),
      endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : null,
    };
    const opts = {
      onSuccess: () => void refresh(`Event submitted as a draft. ${platformName} must review and publish it before it appears publicly.`),
      onError: () => setNotice('Event could not be saved. Check the dates and ticket link.'),
    };
    if (editing) update.mutate({ eventId: editing.id, data: payload }, opts);
    else create.mutate({ data: payload }, opts);
  };
  return <section className="form-panel creator-event-manager" id="creator-events" data-testid="section-creator-events">
    <div className="form-panel-heading"><div><div className="eyebrow">EVENT LISTINGS</div><h2>Share an upcoming event</h2></div></div>
    <p className="social-muted">Add the event details and your external ticket link. {platformName} does not collect ticket payments. A draft becomes public only after admin review.</p>
    {notice && <div className="notice" role="status">{notice}<button type="button" onClick={() => setNotice('')} aria-label="Dismiss">×</button></div>}
    <form className="form-grid" onSubmit={submit} data-testid="form-creator-event">
      <label className="field"><span>Event title</span><input required minLength={3} maxLength={160} value={form.title} onChange={e => set({ title: e.target.value })}/></label>
      <label className="field"><span>Country</span><select required value={form.countryCode} onChange={e => {
        const selected = QTONE_COUNTRIES.find(country => country.code === e.target.value);
        set({ countryCode: e.target.value, countryName: selected?.name ?? '' });
      }}><option value="">Choose a country</option>{QTONE_COUNTRIES.map(country => <option key={country.code} value={country.code}>{flagForCountry(country.code)} {country.name}</option>)}</select></label>
      <label className="field"><span>City</span><input required minLength={2} maxLength={120} value={form.city} onChange={e => set({ city: e.target.value })}/></label>
      <label className="field"><span>Venue</span><input required minLength={2} maxLength={240} value={form.venue} onChange={e => set({ venue: e.target.value })}/></label>
      <label className="field"><span>Starts at</span><input type="datetime-local" required value={form.startsAt} onChange={e => set({ startsAt: e.target.value })}/></label>
      <label className="field"><span>Ends at (optional)</span><input type="datetime-local" value={form.endsAt ?? ''} onChange={e => set({ endsAt: e.target.value || null })}/></label>
      <label className="field full-field"><span>What should guests expect?</span><textarea rows={3} maxLength={5000} value={form.description} onChange={e => set({ description: e.target.value })}/></label>
      <label className="field full-field"><span>Ticket sales link (optional; external checkout)</span><input type="url" maxLength={500} placeholder="https://tickets.example.com/event" value={form.eventUrl ?? ''} onChange={e => set({ eventUrl: e.target.value || null })}/></label>
      <div className="form-actions full-field"><button className="button button-gold" disabled={create.isPending || update.isPending} data-testid="button-submit-creator-event">{editing ? 'Save draft' : 'Submit for review'} <ArrowUpRight size={15}/></button>{editing && <button type="button" className="button button-outline" onClick={reset}>Cancel</button>}</div>
    </form>
    <div className="creator-event-list"><div className="social-section-label"><span>YOUR EVENT SUBMISSIONS</span><span>{events.data?.length ?? 0}</span></div>
      {events.isLoading ? <Loading label="Loading your event submissions"/> : events.isError ? <Failure retry={() => events.refetch()} label="Your events could not be loaded."/> : events.data?.length ? events.data.map(event => <div className="creator-event-row" key={event.id}>
        <div><strong>{event.title}</strong><small>{event.city}, {event.countryName} · {new Date(event.startsAt).toLocaleDateString()}</small><small>{event.memberViews.toLocaleString()} member views · {event.attendeeCount.toLocaleString()} RSVPs</small></div>
        <span className={`status-tag ${event.status}`}>{event.status.replace('_', ' ')}</span>
        {event.status === 'draft' && <button type="button" className="button button-outline small-button" onClick={() => edit(event)}><Pencil size={14}/> Edit draft</button>}
      </div>) : <p className="social-muted">Your event submissions will appear here.</p>}
    </div>
  </section>;
}

function EventsPage() {
  const qc = useQueryClient();
  const userQuery = useGetQtoneCurrentUser();
  const [country, setCountry] = useState('');
  const [otherCountry, setOtherCountry] = useState(false);
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState('');
  const updateCountry = useUpdateQtoneMemberCountry();
  const params = useMemo(() => country ? { countryCode: country } : {}, [country]);
  const events = useListQtoneEvents(params, { query: { queryKey: getListQtoneEventsQueryKey(params) } });
  const join = useJoinQtoneEvent();
  const leave = useLeaveQtoneEvent();
  useEffect(() => {
    if (userQuery.data?.countryCode) {
      setCountry(userQuery.data.countryCode);
      setOtherCountry(!QTONE_COUNTRIES.some((item) => item.code === userQuery.data?.countryCode));
    }
  }, [userQuery.data?.countryCode]);
  const saveCountry = () => {
    if (!userQuery.data?.signedIn || !/^[A-Z]{2}$/.test(country)) return;
    updateCountry.mutate({ data: { countryCode: country } }, {
      onSuccess: async () => {
        setNotice('Your country preference is saved.');
        await qc.invalidateQueries({ queryKey: getGetQtoneCurrentUserQueryKey() });
        await qc.invalidateQueries({ queryKey: getListQtoneEventsQueryKey() });
      },
      onError: () => setNotice('Country preference could not be saved. Try again.'),
    });
  };
  const toggleRsvp = (event: QtoneEvent) => {
    if (!userQuery.data?.signedIn) return;
    const mutation = event.attending ? leave : join;
    mutation.mutate({ eventId: event.id }, {
      onSuccess: async () => {
        await qc.invalidateQueries({ queryKey: getListQtoneEventsQueryKey() });
        setNotice(event.attending ? 'Your RSVP was removed.' : 'You are on the attendee list.');
      },
      onError: () => setNotice('Your RSVP could not be updated. Please retry.'),
    });
  };
  const filteredEvents = (events.data ?? []).filter((event) => {
    const needle = search.trim().toLowerCase();
    if (!needle) return true;
    return [event.title, event.description, event.city, event.countryName, event.organizerName, event.organizerCategory]
      .some(value => value?.toLowerCase().includes(needle));
  });
  return <PageFrame className="social-home-frame events-discovery-frame">
      <section className="social-center event-center" aria-label={`Upcoming ${platformName} events`}>
        <header className="public-page-heading">
          <h1 className="sr-only">Events</h1>
          <Link href="/studio#creator-events" className="button button-outline small-button">Submit event <Plus size={14}/></Link>
          <details className="public-page-details">
            <summary>Details</summary>
            <p>Browse published events and open the organizer’s official ticket link. Creators can submit events for {platformName} review.</p>
            <p>The organizer’s provider handles ticket checkout and delivery.</p>
            <p>Member event views are counted; view-based payouts are not enabled yet.</p>
          </details>
        </header>
        <div className="social-search-row event-search-row">
          <label className="social-search"><Search size={18}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search events, cities or creators" aria-label="Search events, cities or creators" data-testid="input-event-search"/></label>
          <label className="event-country-input"><Globe2 size={16}/><select aria-label="Choose your country" value={otherCountry ? '__other__' : country} onChange={e => {
            const value = e.target.value;
            if (value === '__other__') { setOtherCountry(true); setCountry(''); }
            else { setOtherCountry(false); setCountry(value); }
          }}>
            <option value="">All countries</option>
            {QTONE_COUNTRIES.map(item => <option key={item.code} value={item.code}>{flagForCountry(item.code)} {item.name}</option>)}
            <option value="__other__">Other country…</option>
          </select></label>
          {otherCountry && <input className="event-country-code" aria-label="Other country code" value={country} maxLength={2} placeholder="Code" onChange={e => setCountry(e.target.value.toUpperCase())}/>}
        </div>
        {userQuery.data?.signedIn && country && <button type="button" className="button button-quiet event-save-country" onClick={saveCountry} disabled={updateCountry.isPending || !/^[A-Z]{2}$/.test(country)}>{updateCountry.isPending ? 'Saving…' : 'Save my country'}</button>}
        {!userQuery.data?.signedIn && <div className="event-member-note"><Link href="/sign-in">Sign in</Link> to RSVP or save your country.</div>}
        {notice && <div className="notice event-notice" role="status">{notice}</div>}
        {events.isLoading ? <Loading label={`Loading active ${platformName} events`}/> : events.isError ? <Failure retry={() => events.refetch()} label="Events could not be loaded."/> : filteredEvents.length ? <div className="event-discovery-list">{filteredEvents.map(event => <article className="event-discovery-card" key={event.id} data-testid={`card-event-${event.id}`}>
          <Link href={`/event/${event.id}`} className="event-date event-date-link" aria-label={`Open ${event.title} event details`}><span>{new Date(event.startsAt).toLocaleDateString(undefined, { month: 'short' })}</span><strong>{new Date(event.startsAt).toLocaleDateString(undefined, { day: '2-digit' })}</strong><small>{new Date(event.startsAt).toLocaleDateString(undefined, { weekday: 'short' })}</small></Link>
          <div className="event-discovery-copy"><span className="event-location"><MapPin size={14}/>{event.city}, {event.countryName}</span><h3><Link href={`/event/${event.id}`}>{event.title}</Link></h3>{event.organizerHandle ? <Link href={`/creator/${event.organizerHandle}`} className="event-organizer-link">{event.organizerName} · {event.organizerCategory}</Link> : <span className="event-organizer-link">{platformName} event</span>}<p>{event.description || 'Event details will be shared by the organizer.'}</p><div className="event-venue">{event.venue} · {new Date(event.startsAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</div><div className="event-member-stats"><Eye size={13}/>{event.memberViews.toLocaleString()} member views <span>·</span><Users size={13}/>{event.attendeeCount.toLocaleString()} RSVPs</div></div>
          <div className="event-discovery-actions"><Link href={`/event/${event.id}`} className="button button-outline">{getQtoneLiveGameEmbedUrl(event.eventUrl) ? 'Watch live' : 'Event details'} <ArrowUpRight size={14}/></Link>{event.eventUrl && !getQtoneLiveGameEmbedUrl(event.eventUrl) && <a className="button button-gold" href={event.eventUrl} target="_blank" rel="noreferrer">Get tickets <ExternalLink size={13}/></a>}{userQuery.data?.signedIn ? <button className={event.attending ? 'button button-quiet' : 'button button-quiet'} onClick={() => toggleRsvp(event)} disabled={join.isPending || leave.isPending} data-testid={`button-rsvp-${event.id}`}><TicketCheck size={14}/>{event.attending ? 'Going · cancel' : 'RSVP'}</button> : null}</div>
        </article>)}</div> : <Empty compact title={search ? 'No matching events.' : 'No events yet.'} body={search ? 'Try another event, city, country or creator.' : ''}/>}
      </section>
  </PageFrame>;
}

function EventPromotion({ handle }: { handle: string }) {
  const creator = useGetQtoneCreator(handle, {}, { query: { enabled: !!handle, queryKey: ['/api/qtone/creators', handle] } });
  if (creator.isLoading) return <Loading label={`Loading event host's ${platformName} work`}/>;
  if (creator.isError || !creator.data) return <div className="notice">The event host's {platformName} profile could not be loaded.</div>;
  return <section className="event-promo-section"><div className="event-detail-section-heading"><div className="eyebrow">MORE FROM THE EVENT HOST</div><Link href={`/creator/${handle}`}>Visit profile <ArrowUpRight size={14}/></Link></div><div className="event-promo-grid">
    {creator.data.content.slice(0, 6).map(item => <Link className="event-promo-card" href={`/content/${item.id}`} key={item.id}>
      <span className="event-promo-thumb">{item.thumbnailUrl ? <img src={item.thumbnailUrl} alt="" loading="lazy"/> : <FileVideo2 size={24}/>}</span>
      <span><strong>{item.title}</strong><small>{item.contentType.replace('_', ' ')} · {item.category}</small></span><ArrowUpRight size={15}/>
    </Link>)}
    {!creator.data.content.length && <p className="social-muted">The event host has no published {platformName} videos or photos yet.</p>}
  </div></section>;
}

function EventDetailPage({ eventId }: { eventId: string }) {
  const qc = useQueryClient();
  const eventQuery = useGetQtoneEvent(eventId, { query: { enabled: !!eventId, queryKey: getGetQtoneEventQueryKey(eventId) } });
  const userQuery = useGetQtoneCurrentUser();
  const recordView = useRecordQtoneView();
  const join = useJoinQtoneEvent();
  const leave = useLeaveQtoneEvent();
  const recorded = useRef('');
  const event = eventQuery.data;
  useEffect(() => {
    const memberId = userQuery.data?.memberId;
    if (!event || !userQuery.data?.signedIn || !memberId || userQuery.data.role === 'admin') return;
    const recordKey = `${memberId}:${event.id}`;
    if (recorded.current === recordKey) return;
    recorded.current = recordKey;
    recordView.mutate({ data: { viewId: stableViewId('event', event.id, memberId), targetType: 'event', targetId: event.id } }, {
      onSuccess: async () => {
        await qc.invalidateQueries({ queryKey: getGetQtoneEventQueryKey(event.id) });
        await qc.invalidateQueries({ queryKey: getListQtoneEventsQueryKey() });
      },
    });
  }, [event?.id, userQuery.data?.signedIn, userQuery.data?.memberId, userQuery.data?.role, qc, recordView]);
  if (eventQuery.isLoading) return <PageFrame><Loading label="Loading event details"/></PageFrame>;
  if (eventQuery.isError || !event) return <PageFrame><Failure retry={() => eventQuery.refetch()} label="This event is not available."/></PageFrame>;
  const toggleRsvp = () => {
    if (!userQuery.data?.signedIn) return;
    const mutation = event.attending ? leave : join;
    mutation.mutate({ eventId: event.id }, { onSuccess: () => {
      void qc.invalidateQueries({ queryKey: getGetQtoneEventQueryKey(event.id) });
      void qc.invalidateQueries({ queryKey: getListQtoneEventsQueryKey() });
    } });
  };
  const liveEmbedUrl = getQtoneLiveGameEmbedUrl(event.eventUrl);
  return <PageFrame className="social-home-frame event-detail-frame"><div className="event-detail-layout">
    <div className="event-detail-main"><Link href="/events" className="back-link"><ArrowLeft size={15}/> All active events</Link>
      <div className="event-detail-cover"><div className="event-date"><span>{new Date(event.startsAt).toLocaleDateString(undefined, { month: 'short' })}</span><strong>{new Date(event.startsAt).toLocaleDateString(undefined, { day: '2-digit' })}</strong><small>{new Date(event.startsAt).toLocaleDateString(undefined, { weekday: 'short' })}</small></div><span className="event-live-pill"><span/> ACTIVE EVENT</span></div>
      <div className="event-detail-location"><MapPin size={15}/>{event.city}, {event.countryName} · {event.venue}</div>
      <h1>{event.title}</h1><p className="event-detail-description">{event.description || 'The organizer has not added a description yet.'}</p>
      {liveEmbedUrl && <section className="qtone-live-player" aria-label={`${platformName} Live Game`}>
        <div className="eyebrow">{platformName} LIVE GAME</div>
        <iframe
          id="qtone-live-game-player"
          src={liveEmbedUrl}
          title={`${event.title} — ${platformName} Live Game`}
          loading="lazy"
          sandbox="allow-scripts allow-same-origin allow-presentation"
          referrerPolicy="strict-origin-when-cross-origin"
          allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
          allowFullScreen
          data-testid="qtone-live-game-player"
        />
        <p>Live broadcast availability and controls are managed by the event organizer.</p>
      </section>}
      <div className="event-detail-facts"><span><CalendarDays size={16}/>{new Date(event.startsAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span><span><Users size={16}/>{event.attendeeCount.toLocaleString()} RSVPs</span><span><Eye size={16}/>{event.memberViews.toLocaleString()} member views</span></div>
      {event.organizerHandle && <div className="event-host-card"><div className="eyebrow">HOSTED BY</div><Link href={`/creator/${event.organizerHandle}`}><strong>{event.organizerName}</strong><span>@{event.organizerHandle} · {event.organizerCategory}</span><ArrowUpRight size={15}/></Link></div>}
      {event.organizerHandle && <EventPromotion handle={event.organizerHandle}/>}
       <div className="event-detail-disclosure">Studio reports in-app activity; they do not represent views reported by external social platforms. Earnings estimates may change. Only confirmed available balances can be requested, and payment approval and settlement are separate steps.</div>
    </div>
    <aside className="event-detail-actions"><div className="eyebrow">{liveEmbedUrl ? `${platformName} LIVE GAME` : 'JOIN THE EVENT'}</div><h2>{liveEmbedUrl ? <>Watch<br/><em>live.</em></> : <>Save your<br/><em>place.</em></>}</h2><p>{liveEmbedUrl ? `Watch the game here without leaving ${platformName}.` : "RSVP to follow this event, or open the organizer's ticket page to buy a ticket."}</p>{userQuery.data?.signedIn ? <button className={event.attending ? 'button button-outline' : 'button button-gold'} onClick={toggleRsvp}><TicketCheck size={15}/>{event.attending ? 'Going · cancel RSVP' : 'RSVP to this event'}</button> : <Link href="/sign-in" className="button button-outline">Sign in to RSVP</Link>}{event.eventUrl && !liveEmbedUrl ? <a className="button button-gold" href={event.eventUrl} target="_blank" rel="noreferrer">Get tickets <ExternalLink size={14}/></a> : !liveEmbedUrl ? <div className="event-no-tickets">The organizer has not added a ticket link.</div> : null}{liveEmbedUrl && <a className="button button-outline" href="#qtone-live-game-player">Open live player <ArrowUpRight size={14}/></a>}{!liveEmbedUrl && <small>Ticket checkout and delivery are handled on the organizer's website.</small>}</aside>
  </div></PageFrame>;
}

function AdminEvents() {
  const qc = useQueryClient();
  const events = useListQtoneAdminEvents({ query: { queryKey: getListQtoneAdminEventsQueryKey() } });
  const create = useCreateQtoneAdminEvent();
  const update = useUpdateQtoneAdminEvent();
  const liveGameStatus = useGetQtoneLiveGameStatus({
    query: { queryKey: getGetQtoneLiveGameStatusQueryKey() },
  });
  const createLiveGame = useCreateQtoneLiveGame();
  const [form, setForm] = useState<QtoneEventInput>(emptyEvent);
  const [editing, setEditing] = useState<QtoneEvent | null>(null);
  const [message, setMessage] = useState('');
  const [liveGame, setLiveGame] = useState<QtoneLiveGameCreateResult | null>(null);
  const [liveGameError, setLiveGameError] = useState('');
  const [showStreamKey, setShowStreamKey] = useState(false);
  const setField = (patch: Partial<QtoneEventInput>) => setForm(previous => ({ ...previous, ...patch }));
  const generateLiveGame = () => {
    const title = form.title.trim();
    if (title.length < 3) {
      setLiveGameError('Enter an event title before creating its live stream.');
      return;
    }
    setLiveGameError('');
    createLiveGame.mutate({ data: { title, streamTitle: title } }, {
      onSuccess: result => {
        setLiveGame(result);
        setField({ eventUrl: result.embedUrl });
        setMessage(`Live stream created. Save this event in ${platformName} after copying the private stream details.`);
      },
      onError: error => {
        setLiveGameError(error instanceof Error
          ? brandText(error.message)
          : 'The live stream could not be created. Check the connection and try again.');
      },
    });
  };
  const copyLiveGameValue = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setMessage(`${label} copied. Keep it private.`);
    } catch {
      setMessage(`Could not copy ${label}. Select and copy it manually.`);
    }
  };
  const editEvent = (event: QtoneEvent) => {
    setEditing(event);
    setForm({
      title: event.title, description: event.description, countryCode: event.countryCode,
      countryName: event.countryName, city: event.city, venue: event.venue,
      eventUrl: event.eventUrl, organizerHandle: event.organizerHandle, status: event.status,
      startsAt: event.startsAt.slice(0, 16), endsAt: event.endsAt?.slice(0, 16) ?? null,
    });
    document.getElementById('admin-events-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  const refresh = async (text: string) => {
    setMessage(text);
    setForm(emptyEvent);
    setEditing(null);
    await qc.invalidateQueries({ queryKey: getListQtoneAdminEventsQueryKey() });
    await qc.invalidateQueries({ queryKey: getListQtoneEventsQueryKey() });
  };
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setMessage('');
    const payload: QtoneEventInput = {
      ...form, countryCode: form.countryCode.trim().toUpperCase(),
      eventUrl: form.eventUrl?.trim() || null,
      startsAt: new Date(form.startsAt).toISOString(),
      endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : null,
    };
    if (editing) update.mutate({ eventId: editing.id, data: payload }, {
      onSuccess: () => void refresh('Event updated.'),
      onError: () => setMessage('Event could not be updated. Check the fields and retry.'),
    });
    else create.mutate({ data: payload }, {
      onSuccess: () => void refresh('Event created.'),
      onError: () => setMessage('Event could not be created. Check the fields and retry.'),
    });
  };
  return <section className="admin-section admin-events-section" id="admin-events">
    <AdminMainLiveGame/>
    <div className="admin-section-heading"><div><div className="eyebrow">COMMUNITY CALENDAR</div><h2>Event management</h2><p>Draft, publish or cancel real gatherings. RSVP totals come from event records.</p></div></div>
    {message && <div className="notice" role="status">{message}<button type="button" onClick={() => setMessage('')} aria-label="Dismiss">×</button></div>}
    <div className="admin-live-game-panel">
      <div className="eyebrow">{platformName} LIVE GAME</div>
      <h3>Prepare a live broadcast</h3>
      <p>Create a secure stream source for the event title above. Stream details are returned only to an administrator and are not saved in {platformName}.</p>
      {liveGameStatus.isLoading
        ? <p className="live-game-status">Checking server connection…</p>
        : liveGameStatus.data?.connected
          ? <p className="live-game-status" role="status"><ShieldCheck size={15}/> Access token accepted for {liveGameStatus.data.accountName || 'the live-stream account'}. Live Events API permission is confirmed when a stream is created.</p>
          : <p className="live-game-status live-game-status-error" role="status">{brandText(liveGameStatus.data?.message || '') || 'The server could not verify the live-stream access token.'}</p>}
      <div className="live-game-actions">
        <button type="button" className="button button-outline" onClick={() => void liveGameStatus.refetch()} disabled={liveGameStatus.isFetching}>Check connection</button>
        <button type="button" className="button button-gold" onClick={generateLiveGame} disabled={createLiveGame.isPending || form.title.trim().length < 3}>
          {createLiveGame.isPending ? 'Creating secure stream…' : 'Create live stream'} <Plus size={14}/>
        </button>
      </div>
      {liveGameError && <p className="live-game-status live-game-status-error" role="alert">{liveGameError}</p>}
      {liveGame && <div className="live-game-credentials">
        <p className="live-game-warning"><ShieldAlert size={15}/> Copy the stream key into your encoder. Do not share it publicly. It is not stored by {platformName} and will disappear when this page is closed.</p>
        <label className="field"><span>Secure stream server</span><div className="live-game-copy-row"><input readOnly value={liveGame.rtmpUrl}/><button type="button" className="button button-outline small-button" onClick={() => void copyLiveGameValue(liveGame.rtmpUrl, 'Stream server')} aria-label="Copy stream server"><Copy size={14}/></button></div></label>
        <label className="field"><span>Private stream key</span><div className="live-game-copy-row"><input type={showStreamKey ? 'text' : 'password'} autoComplete="off" readOnly value={liveGame.streamKey}/><button type="button" className="button button-outline small-button" onClick={() => setShowStreamKey(value => !value)}>{showStreamKey ? 'Hide' : 'Show'}</button><button type="button" className="button button-outline small-button" onClick={() => void copyLiveGameValue(liveGame.streamKey, 'Stream key')} aria-label="Copy stream key"><Copy size={14}/></button></div></label>
        <label className="field"><span>Player embed link</span><div className="live-game-copy-row"><input readOnly value={liveGame.embedUrl}/><button type="button" className="button button-outline small-button" onClick={() => void copyLiveGameValue(liveGame.embedUrl, 'Player link')} aria-label="Copy player link"><Copy size={14}/></button></div><small>This link has been added to the event form below. Save the event to publish its {platformName} Live Game player.</small></label>
      </div>}
    </div>
    <form id="admin-events-form" className="form-grid admin-event-form" onSubmit={submit}>
      <label className="field"><span>Event title</span><input required minLength={3} maxLength={160} value={form.title} onChange={e => setField({ title: e.target.value })}/></label>
      <label className="field"><span>Status</span><select value={form.status} onChange={e => setField({ status: e.target.value as QtoneEventInput['status'] })}><option value="draft">Draft</option><option value="published">Published</option><option value="cancelled">Cancelled</option></select></label>
      <label className="field"><span>Country code</span><input required minLength={2} maxLength={2} value={form.countryCode} onChange={e => setField({ countryCode: e.target.value.toUpperCase() })}/></label>
      <label className="field"><span>Country name</span><input required minLength={2} maxLength={100} value={form.countryName} onChange={e => setField({ countryName: e.target.value })}/></label>
      <label className="field"><span>City</span><input required minLength={2} maxLength={120} value={form.city} onChange={e => setField({ city: e.target.value })}/></label>
      <label className="field"><span>Venue</span><input required minLength={2} maxLength={240} value={form.venue} onChange={e => setField({ venue: e.target.value })}/></label>
      <label className="field"><span>Organizer {platformName} handle (optional)</span><input value={form.organizerHandle ?? ''} onChange={e => setField({ organizerHandle: e.target.value || null })} placeholder="@creator_handle"/></label>
      <label className="field"><span>Starts at</span><input type="datetime-local" required value={form.startsAt} onChange={e => setField({ startsAt: e.target.value })}/></label>
      <label className="field"><span>Ends at</span><input type="datetime-local" value={form.endsAt ?? ''} onChange={e => setField({ endsAt: e.target.value || null })}/></label>
      <label className="field full-field"><span>{platformName} Live Game stream embed URL or ticket link (optional)</span><input type="url" value={form.eventUrl ?? ''} placeholder="Paste the approved live-stream embed URL" onChange={e => setField({ eventUrl: e.target.value || null })}/><small>To show a live game inside {platformName}, paste only the iframe src URL from the live provider’s embed settings. The provider must allow playback on qtone.info. Other URLs remain ticket links.</small></label>
      <p className="full-field social-muted">Customers buy tickets on the organizer’s linked site. {platformName} does not handle ticket payments.</p>
      <label className="field full-field"><span>Description</span><textarea rows={3} maxLength={5000} value={form.description} onChange={e => setField({ description: e.target.value })}/></label>
      <div className="form-actions full-field"><button className="button button-gold" disabled={create.isPending || update.isPending}>{create.isPending || update.isPending ? 'Saving…' : editing ? 'Save event' : 'Create event'} <Check size={14}/></button>{editing && <button type="button" className="button button-outline" onClick={() => { setEditing(null); setForm(emptyEvent); }}>Cancel edit</button>}</div>
    </form>
    {events.isLoading ? <Loading label="Loading managed events"/> : events.isError ? <Failure retry={() => events.refetch()} label="Managed events could not be loaded."/> : events.data?.length ? <div className="admin-event-list">{events.data.map(event => <div className="admin-list-row" key={event.id} data-testid={`admin-event-${event.id}`}><div><strong>{event.title}</strong><small>{event.city}, {event.countryName} · {new Date(event.startsAt).toLocaleString()}</small><small>{event.organizerName ? `Host: ${event.organizerName} (@${event.organizerHandle}) · ` : ''}{event.memberViews} member views</small></div><span className={`status-tag status-${event.status}`}>{event.status}</span><span className="admin-rsvp-count"><Users size={14}/>{event.attendeeCount} RSVP</span><button className="button button-outline small-button" onClick={() => editEvent(event)}>Edit</button></div>)}</div> : <Empty title="No events have been created." body="Create the first event above. Draft events stay out of the public calendar."/>}
  </section>;
}

function AuthPage({ mode }: { mode: 'sign-in' | 'sign-up' }) {
  // QTONE's root-domain host embeds /qtone/. Google redirect sign-in must
  // run as a top-level page, never inside that same-origin host frame.
  const [isHostFrame] = useState(() => {
    try {
      return window.parent !== window && window.parent.location.origin === window.location.origin;
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (isHostFrame) window.parent.location.replace(window.location.href);
  }, [isHostFrame]);

  const signInPath = `${basePath}/admin/google-sign-in`;
  const signUpPath = `${basePath}/admin/google-sign-up`;
  return <PageFrame className={monetixMarket ? 'monetix-auth-page' : undefined}>
    <div className="auth-layout">
      <div className="auth-story">
        <div className="eyebrow">A SPACE FOR WHAT'S NEXT</div>
        <h1>Make a little<br/><em>more room.</em></h1>
        <p>For members, creators, celebrities and influencers. Share your perspective and find your audience.</p>
        <img src={platformLogo} alt={platformName}/>
      </div>
      <div className="auth-card">
        <div className="eyebrow">{mode === 'sign-in' ? 'WELCOME BACK' : 'JOIN THE COMMUNITY'}</div>
        <h2>{mode === 'sign-in' ? `Sign in to ${platformName}` : 'Create your account'}</h2>
        {isHostFrame ? <p role="status">Opening secure {platformName} sign-in…</p>
          : key ? <div className="clerk-wrap">{mode === 'sign-in'
            ? <SignIn oauthFlow="redirect" routing="path" path={signInPath} signUpUrl={signUpPath} fallbackRedirectUrl={`${basePath}/admin`}/>
            : <SignUp oauthFlow="redirect" routing="path" path={signUpPath} signInUrl={signInPath} fallbackRedirectUrl={`${basePath}/admin`}/>
          }</div>
          : <div className="auth-unavailable" data-testid="status-auth-config">
            <AlertCircle/><strong>Sign-in configuration unavailable</strong><span>Secure account access is not configured.</span>
          </div>}
        <div className="auth-switch">{mode === 'sign-in'
          ? <>New to {platformName}? <Link href="/sign-up" data-testid="link-sign-up">Create an account</Link></>
          : <>Already have an account? <Link href="/sign-in" data-testid="link-sign-in">Sign in</Link></>}
        </div>
      </div>
    </div>
  </PageFrame>;
}

function AdminLogin() {
  return <CreatorLogin initialMode="signin" adminOnly/>;
}

const blankProfile: QtoneCreatorProfileInput = { handle: '', displayName: '', bio: '', countryCode: '', primaryCategory: '', socialLinks: [] };
type ContentKind = QtoneContentInput['contentType'] | 'text';
const mediaUploadRules: Record<QtoneContentInput['contentType'], { accept: string; maxBytes: number; label: string; mimeTypes: string[] }> = {
  video: { accept: '.mp4,.webm', maxBytes: 2 * 1024 * 1024 * 1024, label: 'MP4 or WebM · up to 2 GiB', mimeTypes: ['video/mp4', 'video/webm'] },
  short_video: { accept: '.mp4,.webm', maxBytes: 2 * 1024 * 1024 * 1024, label: 'MP4 or WebM · up to 2 GiB', mimeTypes: ['video/mp4', 'video/webm'] },
  image: { accept: '.jpg,.jpeg,.png,.webp,.avif', maxBytes: 25 * 1024 * 1024, label: 'JPG, PNG, WebP or AVIF · up to 25 MiB', mimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/avif'] },
  text: { accept: '', maxBytes: 0, label: 'No media needed', mimeTypes: [] },
  audio: { accept: '.mp3,.m4a,.ogg,.wav,.webm', maxBytes: 250 * 1024 * 1024, label: 'MP3, M4A, OGG, WAV or WebM · up to 250 MiB', mimeTypes: ['audio/mpeg', 'audio/mp4', 'audio/ogg', 'audio/wav', 'audio/webm'] },
};
function socialProviderName(provider: string | null | undefined): string {
  const labels: Record<string, string> = {
    youtube: 'YouTube', instagram: 'Instagram', tiktok: 'TikTok', facebook: 'Facebook',
    x: 'X', snapchat: 'Snapchat', website: 'Website', other: 'Other',
    vimeo: 'Vimeo', dailymotion: 'Dailymotion', spotify: 'Spotify',
    apple_music: 'Apple Music', youtube_music: 'YouTube Music',
    amazon_music: 'Amazon Music', deezer: 'Deezer', soundcloud: 'SoundCloud',
    tidal: 'TIDAL', pandora: 'Pandora', audiomack: 'Audiomack',
  };
  return labels[provider ?? ''] ?? 'channel';
}

function providerEmptyLimit(provider: string): string {
  const limits: Record<QtoneSocialProvider, string> = {
    youtube: 'Only public videos exposed through approved YouTube read access and eligible for its official player can appear; age, region or restriction settings may prevent playback.',
    instagram: 'Only eligible public content returned through Meta-approved permissions for professional Creator or Business accounts can appear; private posts and Stories are not imported.',
    tiktok: 'Only public videos returned through TikTok’s approved Display API and eligible for its official player can appear.',
    facebook: 'Only public posts from a Facebook Page selected by its authorized owner can appear; personal profiles are not imported.',
    x: 'Only public posts returned by an authorized X API request can appear; imports are manual because X API calls may incur pay-per-use charges.',
    snapchat: 'Only public LIVE Spotlights returned through Snapchat’s allowlisted Public Profile API can appear; Stories and private content are not imported.',
  };
  return limits[provider as QtoneSocialProvider] ?? 'Only provider-authorized public content with a supported official player can appear.';
}

function CreatorLiveStudio({
  youtubeChannelUrl,
  onEditProfile,
}: {
  youtubeChannelUrl: string | null;
  onEditProfile: () => void;
}) {
  const qc = useQueryClient();
  const currentQuery = useGetQtoneMyLiveStream({
    query: { queryKey: getGetQtoneMyLiveStreamQueryKey(), refetchInterval: 30_000 },
  });
  const startLive = useStartQtoneMyLiveStream();
  const endLive = useEndQtoneMyLiveStream();
  const [platform, setPlatform] = useState<'youtube' | 'instagram' | 'tiktok' | 'facebook'>('youtube');
  const [title, setTitle] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [notice, setNotice] = useState('');
  const current = currentQuery.data ?? null;

  const refreshLiveViews = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: getGetQtoneMyLiveStreamQueryKey() }),
      qc.invalidateQueries({ queryKey: getListQtoneLiveStreamsQueryKey() }),
    ]);
  };
  const start = (event: React.FormEvent) => {
    event.preventDefault();
    setNotice('');
    if (platform === 'youtube' && !sourceUrl.trim()) {
      setNotice(youtubeChannelUrl
        ? `${platformName} checks your public YouTube channel automatically. The live listing will appear after YouTube confirms a public, embeddable broadcast.`
        : 'Add your public YouTube channel link to your creator profile to enable automatic live detection.');
      void refreshLiveViews();
      return;
    }
    startLive.mutate({ data: { platform, title: title.trim(), sourceUrl: sourceUrl.trim() } }, {
      onSuccess: async stream => {
        setNotice(stream.status === 'monitoring'
          ? `YouTube is scheduled. ${platformName} will list it automatically after YouTube confirms it is live.`
          : `Your live listing is visible in ${platformName} Discover now.`);
        setTitle('');
        setSourceUrl('');
        await refreshLiveViews();
      },
      onError: error => setNotice(apiErrorText(error, 'Your live listing could not be started. Check the link and try again.')),
    });
  };
  const stop = () => endLive.mutate(undefined, {
    onSuccess: async () => {
      setNotice('Your live listing has ended and is no longer shown to visitors.');
      await refreshLiveViews();
    },
    onError: error => setNotice(apiErrorText(error, 'Your live listing could not be ended. Please retry.')),
  });

  return <section className="creator-live-manager" aria-labelledby="creator-live-title">
    <div className="creator-live-manager-heading"><div><div className="eyebrow"><Radio size={13}/> LIVE ON YOUR CHANNEL</div><h2 id="creator-live-title">Live broadcasts <em>on {platformName}.</em></h2><p>Connect a live broadcast from your social platform. {platformName} lists eligible streams here; direct camera-to-live streaming inside the app is not enabled yet.</p></div></div>
    {current && <div className={`creator-live-current ${current.status === 'live' ? 'is-live' : 'is-monitoring'}`} role="status">
      <span className="qtone-live-badge">{current.status === 'live' ? 'LIVE NOW' : 'WAITING'}</span>
      <div><strong>{current.title}</strong><small>{current.platform === 'youtube' ? 'YouTube status is checked automatically.' : `${current.platform} listing is controlled here; end it when your broadcast finishes.`}</small></div>
      <button type="button" className="button button-outline small-button" onClick={stop} disabled={endLive.isPending}>{endLive.isPending ? 'Ending…' : 'End live'}</button>
    </div>}
    {currentQuery.isError && <div className="upload-status" role="alert">{platformName} could not load your live status. Refresh this section to try again.</div>}
    <form className="creator-live-form" onSubmit={start}>
      <label className="field"><span>Live title {platform === 'youtube' && !sourceUrl.trim() ? '(optional)' : ''}</span><input value={title} onChange={event => setTitle(event.target.value)} minLength={platform === 'youtube' && !sourceUrl.trim() ? undefined : 2} maxLength={160} required={platform !== 'youtube' || Boolean(sourceUrl.trim())} placeholder="e.g. Live from Kigali tonight"/></label>
      <label className="field"><span>Platform</span><select value={platform} onChange={event => setPlatform(event.target.value as typeof platform)}><option value="youtube">YouTube — automatic from profile channel</option><option value="instagram">Instagram — manual start/end</option><option value="tiktok">TikTok — manual start/end</option><option value="facebook">Facebook — manual start/end</option></select></label>
      <label className="field full-field"><span>Specific live or scheduled video link {platform === 'youtube' ? '(optional)' : ''}</span><input type="url" value={sourceUrl} onChange={event => setSourceUrl(event.target.value)} required={platform !== 'youtube'} maxLength={2000} placeholder={platform === 'youtube' ? 'Optional: https://www.youtube.com/live/…' : `https://${platform}.com/…`} autoCapitalize="none" autoComplete="url"/></label>
      <div className="creator-live-help">{platform === 'youtube'
        ? youtubeChannelUrl
          ? <>Automatic detection is enabled for your public YouTube channel. {platformName} checks recent public broadcasts and keeps their status updated. You do not need to sign in to Google. <button type="button" className="text-button" onClick={onEditProfile}>Change channel link</button></>
          : <>Add a public YouTube channel link to your {platformName} profile to turn on automatic detection. No Google sign-in is needed. <button type="button" className="text-button" onClick={onEditProfile}>Add channel link</button></>
        : platform === 'instagram'
          ? 'Instagram’s configured webhook does not provide a reliable live-start or live-end signal. Start the listing when your broadcast begins, then end it here. Meta may require additional approved Live Comments access, which still reports comments rather than broadcast status.'
        : `For ${platform}, press “Start listing” when your broadcast begins, then use “End live” here when it finishes. Some social platforms do not allow ${platformName} to embed their live player; ${platformName} will still show the live listing and an official stream link.`}</div>
      {notice && <div className="upload-status creator-live-notice" role="status">{notice}</div>}
      {platform === 'youtube' && !sourceUrl.trim()
        ? <p className="creator-live-auto-indicator" role="status">{youtubeChannelUrl ? 'Automatic YouTube channel detection is active.' : 'Add a public YouTube channel link to enable automatic detection.'}</p>
        : <button className="button button-gold" type="submit" disabled={startLive.isPending || currentQuery.isLoading}>{startLive.isPending ? 'Checking stream…' : platform === 'youtube' ? 'Monitor this YouTube stream' : 'Start listing'}</button>}
    </form>
  </section>;
}

type StudioSectionId = 'income' | 'posts' | 'channels' | 'live' | 'profile';
const studioSectionTabs: { id: StudioSectionId; label: string; icon: typeof Coins }[] = [
  { id: 'income', label: 'Income & cash out', icon: Coins },
  { id: 'posts', label: 'Posts', icon: FileVideo2 },
  { id: 'channels', label: 'Channels', icon: Link2 },
  { id: 'live', label: 'Radio, live & events', icon: Radio },
  { id: 'profile', label: 'Profile', icon: CircleUserRound },
];

function Studio({ quickAction }: { quickAction?: string } = {}) {
  const qc = useQueryClient();
  const { data: user, isLoading: userLoading, isError: userError, refetch: refetchUser } = useGetQtoneCurrentUser();
  const [welcomeDismissed, setWelcomeDismissed] = useState(false);
  const showLoginWelcome = !welcomeDismissed && new URLSearchParams(window.location.search).get('welcome') === '1';
  const dismissLoginWelcome = () => {
    setWelcomeDismissed(true);
    window.history.replaceState({}, '', window.location.pathname);
  };
  const profileQuery = useGetQtoneMyCreatorProfile({ query: { enabled: !!user?.signedIn, queryKey: getGetQtoneMyCreatorProfileQueryKey() } });
  const canManageCreatorContent = !!user?.signedIn && (
    (user.role === 'creator' && user.creatorProfile?.status === 'active') || (user.role === 'admin' && !!user.creatorProfile)
  );
  const dashboard = useGetQtoneCreatorDashboard({ query: { enabled: canManageCreatorContent, queryKey: getGetQtoneCreatorDashboardQueryKey(), refetchInterval: 30_000, refetchOnWindowFocus: true } });
  const contentQuery = useListQtoneMyContent({ query: { enabled: canManageCreatorContent, queryKey: getListQtoneMyContentQueryKey(), refetchInterval: 30_000, refetchOnWindowFocus: true } });
  const saveProfile = useSaveQtoneMyCreatorProfile();
  const createContent = useCreateQtoneContent();
  const updateContent = useUpdateQtoneContent();
  const deleteContent = useDeleteQtoneContent();
  const requestUpload = useRequestQtoneUploadUrl();
  const completeUpload = useCompleteQtoneUpload();
  const [profileEdit, setProfileEdit] = useState(false);
  const [profile, setProfile] = useState<QtoneCreatorProfileInput>(blankProfile);
  const [profileImagePreview, setProfileImagePreview] = useState<string | null>(null);
  const [profileImageState, setProfileImageState] = useState('');
  const [profileImageBusy, setProfileImageBusy] = useState(false);
  const [editing, setEditing] = useState<QtoneManagedContent | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [contentType, setContentType] = useState<ContentKind>(() => quickAction === 'photo' ? 'image' : 'video');
  const [assetId, setAssetId] = useState<string | null>(null);
  const [artworkId, setArtworkId] = useState<string | null>(null);
  const [release, setRelease] = useState<QtoneContentInput['release']>(null);
  const [uploadState, setUploadState] = useState('');
  const [notice, setNotice] = useState('');
  const [studioSection, setStudioSection] = useState<StudioSectionId>(() => quickAction === 'live' ? 'live' : quickAction ? 'posts' : 'income');
  useEffect(() => {
    if (!quickAction) return;
    setStudioSection(quickAction === 'live' ? 'live' : 'posts');
    setContentType(quickAction === 'photo' ? 'image' : 'video');
  }, [quickAction]);
  useEffect(() => {
    if (!profileImagePreview) return;
    return () => URL.revokeObjectURL(profileImagePreview);
  }, [profileImagePreview]);
  if (userLoading) return <PageFrame><Loading label={`Checking your ${platformName} account`}/></PageFrame>;
  if (userError) return <PageFrame><Failure retry={() => refetchUser()} label="We could not check your account role."/></PageFrame>;
  if (!user?.signedIn) return <PageFrame><div className="access-denied"><div className="eyebrow">CREATOR SPACE</div><h1>Your work,<br/><em>on a wider stage.</em></h1><p>Sign in and set up your creator profile to publish original work on {platformName}.</p><SignInPrompt/><div className="fine-note">Creator access is confirmed by {platformName}, not by profile metadata.</div></div></PageFrame>;
  const existingProfile = profileQuery.data;
  if (existingProfile?.status === 'suspended') return <PageFrame><div className="access-denied"><div className="eyebrow">CREATOR SPACE</div><h1>Creator access<br/><em>is paused.</em></h1><p>Your profile is suspended. Contact {platformName} administration for review.</p></div></PageFrame>;
  const beginProfileEdit = () => {
    setProfile(existingProfile ? {
      handle: existingProfile.handle,
      displayName: existingProfile.displayName,
      bio: existingProfile.bio,
      countryCode: existingProfile.countryCode,
      primaryCategory: existingProfile.primaryCategory,
      avatarUrl: existingProfile.avatarUrl,
      socialLinks: existingProfile.socialLinks,
    } : blankProfile);
    setProfileImagePreview(null);
    setProfileImageState('');
    setProfileImageBusy(false);
    setProfileEdit(true);
    setStudioSection('profile');
  };
  const openSocialLinksEditor = () => {
    beginProfileEdit();
    requestAnimationFrame(() => requestAnimationFrame(() => {
      document.getElementById('creator-social-links')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }));
  };
  const saveProfileForm = (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      ...profile,
      handle: profile.handle.trim().replace(/^@/, '').toLowerCase(),
      countryCode: profile.countryCode.trim().toUpperCase(),
    };
    if (!/^[a-zA-Z0-9_]{2,50}$/.test(payload.handle)) {
      setNotice(`Choose a ${platformName} handle with 2–50 letters, numbers, or underscores. Put social URLs in the channel fields below.`);
      return;
    }
    if (!/^[A-Z]{2}$/.test(payload.countryCode)) {
      setNotice(`Choose your country from the list. ${platformName} uses a two-letter country code, not a phone dialing code.`);
      return;
    }
    saveProfile.mutate({ data: payload }, {
      onSuccess: () => {
        setProfileEdit(false);
        setProfileImagePreview(null);
        setProfileImageState('');
        if (!existingProfile && quickAction) setStudioSection(quickAction === 'live' ? 'live' : 'posts');
        qc.invalidateQueries({ queryKey: getGetQtoneMyCreatorProfileQueryKey() });
        qc.invalidateQueries({ queryKey: getGetQtoneCreatorDashboardQueryKey() });
        qc.invalidateQueries({ queryKey: getGetQtoneCurrentUserQueryKey() });
        qc.invalidateQueries({ queryKey: getGetQtoneDirectoryQueryKey(profile.handle) });
          setNotice(existingProfile ? `Your profile changes are live on ${platformName}.` : `Your profile is live on ${platformName}. You can add a profile photo and share your work.`);
      },
      onError: error => setNotice(apiErrorText(error, 'Profile could not be saved. Please retry.')),
    });
  };
  const sectionForAnchor: Record<string, StudioSectionId> = { 'creator-studio-post': 'posts', 'creator-studio-library': 'posts', 'creator-studio-earnings': 'income', 'creator-channels': 'channels', 'creator-studio-profile': 'profile' };
  const jumpToStudioSection = (id: string) => {
    const next = sectionForAnchor[id];
    if (next) setStudioSection(next);
    window.requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  };
  const studioTabs = studioSectionTabs.filter(tab => canManageCreatorContent || tab.id === 'channels' || tab.id === 'profile');
  const activeSection: StudioSectionId = studioTabs.some(tab => tab.id === studioSection) ? studioSection : (studioTabs[studioTabs.length - 1]?.id ?? 'profile');
  const onStudioTabKey = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let target = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') target = (index + 1) % studioTabs.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') target = (index - 1 + studioTabs.length) % studioTabs.length;
    else if (e.key === 'Home') target = 0;
    else if (e.key === 'End') target = studioTabs.length - 1;
    if (target < 0) return;
    e.preventDefault();
    setStudioSection(studioTabs[target].id);
    document.getElementById(`studio-tab-${studioTabs[target].id}`)?.focus();
  };
  const startNewContent = () => {
    setArtworkId(null); setRelease(null);
    setEditing(null); setTitle(''); setDescription(''); setCategory(''); setContentType('video'); setAssetId(null); setNotice('');
    jumpToStudioSection('creator-studio-post');
  };
  const editContent = (item: QtoneManagedContent) => {
    setArtworkId(item.thumbnailAssetId); setRelease(item.release ?? null);
    setEditing(item); setTitle(item.title); setDescription(item.description); setCategory(item.category); setContentType(item.contentType as ContentKind); setAssetId(item.mediaAssetId); setNotice('');
    jumpToStudioSection('creator-studio-post');
  };
  const handleUpload = async (file: File, requestedContentType: ContentKind = contentType) => {
    if (requestedContentType === 'text') return;
    const rule = mediaUploadRules[requestedContentType];
    const extension = file.name.toLowerCase().split('.').pop() ?? '';
    const byExtension: Record<string, string> = {
      wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg',
      mp4: 'video/mp4', webm: requestedContentType === 'audio' ? 'audio/webm' : 'video/webm',
      jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif',
    };
    const reportedType = file.type.toLowerCase().split(';')[0].trim();
    const mimeType = (reportedType === 'audio/x-wav' ? 'audio/wav' : reportedType) || byExtension[extension] || '';
    if (!rule.mimeTypes.includes(mimeType) || file.size > rule.maxBytes) {
      setUploadState(`Choose a supported ${requestedContentType.replace('_', ' ')} file: ${rule.label}.`);
      return;
    }
    setUploadState('Preparing secure upload…');
    const kind: QtoneUploadInputMediaKind = requestedContentType as QtoneUploadInputMediaKind;
    const input: { data: { fileName: string; fileSize: number; contentType: string; mediaKind: QtoneUploadInputMediaKind } } = { data: { fileName: file.name, fileSize: file.size, contentType: mimeType, mediaKind: kind } };
    requestUpload.mutate(input, { onSuccess: async (signed) => {
      try {
        setUploadState('Uploading directly to secure storage…');
        const response = await fetch(signed.uploadUrl, { method: 'PUT', headers: { 'Content-Type': mimeType }, body: file });
        if (!response.ok) throw new Error('Upload failed');
        setUploadState('Confirming upload…');
        completeUpload.mutate({ assetId: signed.assetId }, { onSuccess: asset => { setAssetId(asset.id); setUploadState(`${asset.fileName} is ready`); }, onError: () => setUploadState('Upload confirmation failed. Please retry.') });
      } catch { setUploadState('Upload failed. Please choose the file again.'); }
    }, onError: () => setUploadState('Secure upload could not be prepared.') });
  };
  const handleProfileImageUpload = (file: File) => {
    const mimeType = file.type.toLowerCase().split(';')[0].trim();
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
    const maxBytes = 8 * 1024 * 1024;
    if (!allowedTypes.includes(mimeType) || file.size > maxBytes) {
      setProfileImageState('Choose a JPG, PNG, WebP or AVIF image up to 8 MiB.');
      return;
    }
    setProfileImageBusy(true);
    setProfileImageState('Preparing secure image upload…');
    setProfileImagePreview(URL.createObjectURL(file));
    requestUpload.mutate({
      data: {
        fileName: file.name,
        fileSize: file.size,
        contentType: mimeType,
        mediaKind: 'image',
      },
    }, {
      onSuccess: signed => {
        void (async () => {
          try {
            setProfileImageState('Uploading your profile photo…');
            const response = await fetch(signed.uploadUrl, {
              method: 'PUT',
              headers: { 'Content-Type': mimeType },
              body: file,
            });
            if (!response.ok) throw new Error('Upload failed');
            setProfileImageState('Verifying your image…');
            completeUpload.mutate({ assetId: signed.assetId }, {
              onSuccess: asset => {
                setProfile({ ...profile, avatarUrl: `/api/qtone/media/${asset.id}` });
                setProfileImageState('Profile photo uploaded. Save your profile to publish it.');
                setProfileImageBusy(false);
              },
              onError: () => {
                setProfileImagePreview(null);
                setProfileImageState('The image could not be verified. Please choose it again.');
                setProfileImageBusy(false);
              },
            });
          } catch {
            setProfileImagePreview(null);
            setProfileImageState('Upload failed. Please choose the image again.');
            setProfileImageBusy(false);
          }
        })();
      },
      onError: () => {
        setProfileImagePreview(null);
        setProfileImageState('Secure image upload could not be prepared.');
        setProfileImageBusy(false);
      },
    });
  };
  const saveContent = async (e: React.FormEvent, status: 'draft' | 'published') => {
    e.preventDefault();
    if (title.trim().length < 2 || category.trim().length < 2) { setNotice('Add a title and category before saving.'); return; }
    if (contentType === 'text' && description.trim().length < 10) { setNotice('Write your story in the description field before saving.'); return; }
    const audioRelease = contentType === 'audio' ? release ?? emptyOriginalRelease(existingProfile?.displayName ?? '', title.trim()) : null;
    if (status === 'published' && contentType === 'audio' && !editing?.sourcePlatform && !audioRelease?.ownershipConfirmed) {
      setNotice('Confirm your recording and artwork rights before publishing.'); return;
    }
    const payload: QtoneContentInput = { title: title.trim(), description: description.trim(), category: category.trim(), contentType: contentType as QtoneContentInput['contentType'], mediaAssetId: contentType === 'text' ? null : assetId, thumbnailAssetId: artworkId, release: audioRelease };
    try {
      const target = editing ?? await createContent.mutateAsync({ data: payload });
      // Keep the draft ID even if publishing fails, so Retry never creates another post.
      setEditing(target);
      const saved = editing || status === 'published'
        ? await updateContent.mutateAsync({ contentId: target.id, data: { ...payload, status } }) : target;
      setEditing(saved);
      qc.invalidateQueries({ queryKey: getListQtoneMyContentQueryKey() });
      qc.invalidateQueries({ queryKey: getGetQtoneCreatorDashboardQueryKey() });
      setNotice(saved.status === 'published' ? `Published and live on ${platformName}.` :
        status === 'published' ? 'Saved. Moderation must release this post before it can appear.' : 'Draft saved.');
    } catch (error) { setNotice(apiErrorText(error, 'Could not save this work. Your draft is kept for retry.')); }
  };
  const remove = (item: QtoneManagedContent) => { if (!window.confirm(`Delete “${item.title}”? This cannot be undone.`)) return; deleteContent.mutate({ contentId: item.id }, { onSuccess: () => { qc.invalidateQueries({ queryKey: getListQtoneMyContentQueryKey() }); qc.invalidateQueries({ queryKey: getGetQtoneCreatorDashboardQueryKey() }); }, onError: () => setNotice('This work could not be deleted.') }); };
  return <PageFrame className="studio-frame"><div className="studio-title-row"><div><div className="eyebrow">CREATOR STUDIO</div><h1>Studio</h1></div><div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}><Link href="/dashboard" className="button button-outline" data-testid="link-studio-member-dashboard"><UserRound size={15}/> Member dashboard</Link>{monetixMarket && user?.creatorProfile?.status === 'active' && <Link href="/studio/whatsapp" className="button button-outline" data-testid="link-studio-whatsapp-business">WhatsApp Business</Link>}{user?.creatorProfile?.status === 'active' && <Link href="/payment-api" className="button button-outline" data-testid="link-studio-creator-api">Creator API</Link>}{canManageCreatorContent && <button className="button button-gold" onClick={startNewContent} data-testid="button-new-content"><Plus size={16}/> New post</button>}</div></div>
      {existingProfile && !profileQuery.isLoading && !dashboard.isLoading && !contentQuery.isLoading && !profileQuery.isError && !dashboard.isError && !contentQuery.isError && <div className="studio-shortcuts studio-tabs" role="tablist" aria-label="Creator studio sections" data-testid="studio-shortcuts">
        {studioTabs.map((tab, index) => { const Icon = tab.icon; const selected = activeSection === tab.id; return <button key={tab.id} id={`studio-tab-${tab.id}`} type="button" role="tab" aria-selected={selected} aria-controls={`studio-panel-${tab.id}`} tabIndex={selected ? 0 : -1} className={selected ? 'is-selected' : ''} onClick={() => setStudioSection(tab.id)} onKeyDown={e => onStudioTabKey(e, index)} data-testid={`tab-studio-${tab.id}`}><Icon size={15}/> {tab.label}</button>; })}
      </div>}
     {showLoginWelcome && <section className="creator-welcome" role="status" data-testid="welcome-after-otp"><div><div className="eyebrow">WELCOME TO {platformName}</div><h2>{existingProfile ? 'Your creator account is ready.' : 'Your email is verified.'}</h2><p>{existingProfile ? `Your profile is live. Connect a channel you own or are authorized to manage; public posts you import can be published on your ${platformName} page.` : 'Complete your creator profile to make it live. Then connect a channel you own or are authorized to manage.'}</p><div className="welcome-actions">{existingProfile ? <><button className="button button-gold small-button" onClick={beginProfileEdit}>Add channel links</button><button type="button" className="button button-outline small-button" onClick={() => jumpToStudioSection('creator-channels')}>Connect a channel</button></> : <button className="button button-gold small-button" onClick={beginProfileEdit}>Complete profile <ChevronRight size={15}/></button>}</div></div><button className="text-button welcome-dismiss" onClick={dismissLoginWelcome} aria-label="Dismiss welcome message">×</button></section>}
     {notice && <div className="notice" data-testid="status-studio-notice"><Check size={16}/>{notice}<button onClick={() => setNotice('')} aria-label="Dismiss">×</button></div>}
     {existingProfile && <CreatorDirectoryReview handle={existingProfile.handle}/>}
     {existingProfile && <CreatorActivityReport handle={existingProfile.handle}/>}
     {existingProfile && <MusicAccessInfo/>}
     {existingProfile && !profileEdit && !existingProfile.socialLinks.some(link => link.platform !== 'website') && <aside className="social-link-reminder" data-testid="notice-add-social-links"><div><div className="eyebrow">HELP MEMBERS FIND YOU</div><p>Add your YouTube, Instagram, TikTok, Facebook, X or Snapchat link to your {platformName} profile. You can update it anytime.</p></div><button type="button" className="button button-outline small-button" onClick={openSocialLinksEditor} data-testid="button-add-social-links">Add channel links <ChevronRight size={14}/></button></aside>}
    {!profileQuery.isLoading && !profileQuery.isError && !existingProfile && !profileEdit && <section className="setup-banner"><div className="setup-icon"><Sparkles/></div><div><div className="eyebrow">FIRST, INTRODUCE YOURSELF</div><h2>Set up your creator profile</h2><p>A profile makes your work discoverable around the world.</p></div><button className="button button-gold" onClick={beginProfileEdit} data-testid="button-create-profile">Create profile <ChevronRight size={16}/></button></section>}
    {profileQuery.isLoading || dashboard.isLoading || contentQuery.isLoading ? <Loading label="Loading your studio"/> : profileQuery.isError || dashboard.isError || contentQuery.isError ? <Failure retry={() => { profileQuery.refetch(); dashboard.refetch(); contentQuery.refetch(); }} label="Your studio data could not be loaded."/> : <>
        <div id="studio-panel-income" role="tabpanel" aria-labelledby="studio-tab-income" hidden={activeSection !== 'income'} className="studio-panel" data-testid="panel-studio-income">{monetixMarket && <CreatorMonetixMonthlyRevenue/>}{dashboard.data && !monetixMarket && <div id="creator-studio-earnings" className="studio-anchor"><CreatorEarningsOverview dashboard={dashboard.data} content={contentQuery.data ?? []}
          refreshing={dashboard.isFetching || contentQuery.isFetching}
          onRefresh={() => {
            dashboard.refetch(); contentQuery.refetch();
            qc.invalidateQueries({ queryKey: ['/api/qtone/me/cashouts'] });
          }}
          payoutControls={monetixMarket ? <MonetixMonthlyGuide/> : existingProfile?.countryCode === 'RW'
            ? <><FundExchangePanel admin={false}/><CreatorCashoutPanel/><details id="creator-payout-settings"><summary>Manage verified payout number</summary><PayoutPanel/></details></>
            : <><FundExchangePanel admin={false}/><p role="status">Automatic reward cash-outs currently support verified Rwanda RWF balances only. Your other currency earnings remain recorded; an enabled country-specific payout route is required before they can be withdrawn. A request is never proof of payment.</p><details><summary>Payout number settings</summary><PayoutPanel/></details></>}
        /></div>}</div>
        <div id="studio-panel-profile" role="tabpanel" aria-labelledby="studio-tab-profile" hidden={activeSection !== 'profile'} className="studio-panel" data-testid="panel-studio-profile">
        <section id="creator-studio-profile" className="studio-anchor">
        {profileEdit && <form className="form-panel" onSubmit={saveProfileForm} data-testid="form-profile"><div className="form-panel-heading"><div><div className="eyebrow">YOUR {platformName} PROFILE</div><h2>{existingProfile ? 'Edit your profile' : 'Tell your story'}</h2></div><button type="button" className="text-button" disabled={profileImageBusy} onClick={() => setProfileEdit(false)}>Close</button></div>
          <p className="profile-live-note">Your verified profile updates immediately. Admin review applies only to safety concerns.</p>
          <fieldset className="profile-edit-fields" disabled={profileImageBusy}>
           <div className="profile-image-editor">
             <div className="profile-image-preview">
               {profileImagePreview || profile.avatarUrl
                 ? <img src={profileImagePreview || profile.avatarUrl || undefined} alt="Creator profile preview"/>
                 : <span>{profile.displayName.trim().slice(0, 1).toUpperCase() || <CircleUserRound size={28}/>}</span>}
             </div>
             <div className="profile-image-copy">
               <strong>Profile photo</strong>
               <span>Use a clear square image so members can recognize you.</span>
               <label className="button button-outline profile-image-button">
                 <Upload size={14}/>{profileImageBusy ? 'Uploading…' : profile.avatarUrl ? 'Change photo' : 'Add profile photo'}
                 <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" disabled={profileImageBusy} onChange={e => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (file) handleProfileImageUpload(file); }} data-testid="input-profile-image"/>
               </label>
               {profile.avatarUrl && <button type="button" className="text-button profile-image-remove" disabled={profileImageBusy} onClick={() => { setProfile({ ...profile, avatarUrl: null }); setProfileImagePreview(null); setProfileImageState('Profile photo will be removed when you save.'); }} data-testid="button-remove-profile-image">Remove photo</button>}
             </div>
           </div>
           {profileImageState && <div className="upload-status profile-image-status" role="status" data-testid="status-profile-image">{profileImageState}</div>}
            <CreatorSocialLinkFields links={profile.socialLinks} onChange={socialLinks => setProfile(current => ({ ...current, socialLinks }))}/>
           <div className="form-grid">
          <Field label="Display name" value={profile.displayName} onChange={v => setProfile({ ...profile, displayName: v })} required testId="input-profile-name"/>
             <label className="field"><span>{platformName} handle</span><div className="input-prefix"><i>@</i><input value={profile.handle} onChange={e => setProfile({ ...profile, handle: e.target.value.replace(/^@/, '') })} required minLength={2} maxLength={50} pattern={'[a-zA-Z0-9_\\-]{2,50}'} title="Use 2–50 letters, numbers, underscores or hyphens; do not paste a social URL." placeholder="ibyanzu" autoCapitalize="none" autoComplete="off" data-testid="input-profile-handle"/></div><small>Use a short username, not a social-media link. Your channel links are featured above.</small></label>
           <label className="field"><span>Country</span><select value={profile.countryCode} onChange={e => setProfile({ ...profile, countryCode: e.target.value })} required data-testid="input-profile-country"><option value="">Choose your country</option>{platformCountries.map(country => <option key={country.code} value={country.code}>{flagForCountry(country.code)} {country.name}</option>)}</select><small>{monetixMarket ? 'Monetix serves countries outside Rwanda.' : `${platformName} serves Rwanda.`}</small></label>
          <label className="field"><span>Primary category</span><input list="creator-categories" value={profile.primaryCategory} onChange={event => setProfile({ ...profile, primaryCategory: event.target.value })} required data-testid="input-profile-category"/><datalist id="creator-categories"><option value="Radio"/><option value="TV"/><option value="Radio & TV"/><option value="Music"/><option value="Entertainment"/></datalist></label>
          <label className="field full-field"><span>Biography</span><textarea value={profile.bio} onChange={e => setProfile({ ...profile, bio: e.target.value })} maxLength={1600} rows={4} data-testid="input-profile-bio"/></label>
           </div>
         </fieldset>
          <button className="button button-gold" disabled={profileImageBusy || saveProfile.isPending} data-testid="button-save-profile">{profileImageBusy || saveProfile.isPending ? 'Please wait…' : existingProfile ? 'Save profile' : 'Create profile'} <Check size={15}/></button>
      </form>}
       {existingProfile && <div className="profile-summary"><div className="summary-avatar">{existingProfile.avatarUrl ? <img src={existingProfile.avatarUrl} alt=""/> : existingProfile.displayName[0]}</div><div className="summary-copy"><div className="eyebrow">CREATOR PROFILE</div><h2>{existingProfile.displayName} {existingProfile.isVerified && <span className="qtone-verified" aria-label={`Verified ${platformName} creator`} title={`Verified ${platformName} creator`}>✓</span>} <span>@{existingProfile.handle}</span></h2><p>{existingProfile.primaryCategory} · {existingProfile.countryCode}</p></div><Link className="text-button" href={`/creator/${existingProfile.handle}`} data-testid="link-preview-profile">View profile <ArrowUpRight size={14}/></Link><button className="button button-outline" onClick={beginProfileEdit} data-testid="button-edit-profile"><Pencil size={14}/> Edit profile</button></div>}
        </section></div>
       <div id="studio-panel-live" role="tabpanel" aria-labelledby="studio-tab-live" hidden={activeSection !== 'live'} className="studio-panel" data-testid="panel-studio-live">
       {existingProfile?.status === 'active' && <section className="form-panel"><h2><Radio size={22}/> Your radio channel</h2><p>Manage your stations from your creator account. Existing stations are linked only through your verified contact email.</p><Link href="/studio/radio" className="button button-gold">Manage radio <ChevronRight size={15}/></Link></section>}
      {existingProfile?.status === 'active' && <CreatorLiveStudio
        youtubeChannelUrl={existingProfile.socialLinks.find(link => link.platform === 'youtube')?.url ?? null}
        onEditProfile={beginProfileEdit}
      />}
      {existingProfile?.status === 'active' && <CreatorEventManager/>}
      </div>
      <div id="studio-panel-channels" role="tabpanel" aria-labelledby="studio-tab-channels" hidden={activeSection !== 'channels'} className="studio-panel" data-testid="panel-studio-channels">
      {existingProfile && <div id="creator-channels"><ChannelConnectionsPanel onNotice={setNotice} onEditProfile={() => { beginProfileEdit(); setStudioSection('profile'); scrollWorkspaceTop(true); }}/></div>}
      </div>
      <div id="studio-panel-posts" role="tabpanel" aria-labelledby="studio-tab-posts" hidden={activeSection !== 'posts'} className="studio-panel" data-testid="panel-studio-posts">
        {canManageCreatorContent && <section className="studio-content-layout"><div className="content-form-column"><form id="creator-studio-post" className="form-panel content-editor studio-anchor" onSubmit={e => saveContent(e, 'draft')} data-testid="form-content"><div className="form-panel-heading"><div><div className="eyebrow">{editing ? 'EDIT POST' : 'NEW POST'}</div><h2>{editing ? 'Edit post' : 'Create a post'}</h2></div>{editing && <button type="button" className="text-button" onClick={startNewContent} data-testid="button-cancel-edit">Cancel edit</button>}</div>
        {editing?.sourcePlatform && editing.sourceUrl && <div className="imported-source-note"><ShieldCheck size={16}/><span>This post was imported from {socialProviderName(editing.sourcePlatform)}. {platformName} stores its post details, not a copy of the original media. Preview eligible posts inside {platformName} from Channel connections.</span></div>}
        <Field label="Title" value={title} onChange={setTitle} required maxLength={180} testId="input-content-title"/>
          <label className="field"><span>Description</span><textarea value={description} onChange={e => setDescription(e.target.value)} rows={3} maxLength={5000} data-testid="input-content-description"/></label>
          <div className="form-grid"><Field label="Category" value={category} onChange={setCategory} required maxLength={80} testId="input-content-category"/><label className="field"><span>Media type</span><select value={contentType} onChange={e => { const next = e.target.value as ContentKind; if (next !== contentType && assetId) { setAssetId(null); setUploadState('Media type changed. Upload a matching file again.'); } setContentType(next); }} data-testid="select-content-type"><option value="video">Video</option><option value="short_video">Short video</option><option value="image">Image</option><option value="audio">Audio</option><option value="text">Text story</option></select></label></div>
           {contentType === 'text' ? <div className="upload-status">Write your story in the description.</div> : <label className="upload-field"><Upload size={18}/><span>{assetId ? 'Media attached' : 'Add media'}</span><small>{mediaUploadRules[contentType].label}</small><input type="file" accept={mediaUploadRules[contentType].accept} onChange={e => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (file) void handleUpload(file); }} data-testid="input-media-upload"/></label>}
           {(contentType === 'image' || contentType === 'video' || contentType === 'short_video') && <CreatorCameraCapture
             accept={contentType === 'image' ? 'photo' : 'video'}
             disabled={requestUpload.isPending || completeUpload.isPending}
             onCapture={(file, capturedKind) => {
               const targetType: ContentKind = capturedKind === 'image' ? 'image' : contentType === 'short_video' ? 'short_video' : 'video';
               setContentType(targetType);
               void handleUpload(file, targetType);
             }}
           />}
          {contentType === 'audio' && <>
            {assetId && <audio controls preload="none" src={`/api/qtone/media/${assetId}`} aria-label="Preview your recording" style={{ width: '100%' }}/>}
            <OriginalReleaseFields value={release ?? emptyOriginalRelease(existingProfile?.displayName ?? '', title)} onChange={setRelease}/>
            <label className="upload-field"><Upload size={18}/><span>{artworkId ? 'Change artwork' : 'Add artwork'}</span>
              <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={async e => {
                const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (!file) return;
                if (file.size > 8 * 1024 * 1024) { setUploadState('Choose artwork up to 8 MiB.'); return; }
                try {
                  setUploadState('Uploading artwork…');
                  const signed = await requestUpload.mutateAsync({ data: { fileName: file.name, fileSize: file.size, contentType: file.type, mediaKind: 'thumbnail' } });
                  const uploaded = await fetch(signed.uploadUrl, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file });
                  if (!uploaded.ok) throw new Error('Upload failed');
                  const ready = await completeUpload.mutateAsync({ assetId: signed.assetId });
                  setArtworkId(ready.id); setUploadState('Artwork ready.');
                } catch { setUploadState('Artwork upload failed. Retry.'); }
              }}/>
            </label>
          </>}
          {uploadState && <div className="upload-status" data-testid="status-upload">{uploadState}</div>}
           <div className="form-actions"><button className="button button-outline" type="submit" disabled={createContent.isPending || updateContent.isPending} data-testid="button-save-draft">Save draft</button><button className="button button-gold" type="button" onClick={e => saveContent(e as unknown as React.FormEvent, 'published')} disabled={createContent.isPending || updateContent.isPending} data-testid="button-submit-review">Publish now <ArrowUpRight size={15}/></button></div>
        </form></div>
         <div id="creator-studio-library" className="content-list-column studio-anchor"><div className="list-heading"><div><div className="eyebrow">YOUR POSTS</div><h2>My posts</h2></div><button type="button" className="button button-outline small-button" onClick={() => { setStudioSection('channels'); scrollWorkspaceTop(true); }} data-testid="button-posts-social-publishing">Publish to social</button><span>{contentQuery.data?.length ?? 0}</span></div>
           {contentQuery.data?.length ? contentQuery.data.map(item => <div className="managed-item" key={item.id} data-testid={`row-content-${item.id}`}><div className="managed-type"><FileVideo2/></div><div className="managed-copy"><strong>{item.title}</strong><span>{item.category} · {item.status.replace('_',' ')}</span><small>{item.sourcePlatform ? `Imported from ${socialProviderName(item.sourcePlatform)} · ` : ''}{item.views.toLocaleString()} total views · {item.qualifiedViews.toLocaleString()} eligible views</small></div><div className={`status-tag status-${item.status}`}>{item.status.replace('_',' ')}</div><button className="icon-button" onClick={() => editContent(item)} aria-label={`Edit ${item.title}`} data-testid={`button-edit-content-${item.id}`}><Pencil size={15}/></button><button className="icon-button danger-icon" onClick={() => remove(item)} aria-label={`Delete ${item.title}`} data-testid={`button-delete-content-${item.id}`}><Trash2 size={15}/></button></div>) : <Empty title="Your library starts here." body={`Create a post, upload a photo or video, and publish it to your ${platformName} profile.`}/>}
        </div></section>}
       {canManageCreatorContent && <div className="proposal-note" data-testid="notice-revenue-proposal"><AlertCircle size={16}/><span>Your Studio shows activity reports, estimates and payout status. Only amounts marked Available can be requested.</span></div>}
      </div>
    </>}
  </PageFrame>;
}

function ChannelConnectionsPanel({ onNotice, onEditProfile }: { onNotice: (message: string) => void; onEditProfile: () => void }) {
  const qc = useQueryClient();
  const connections = useGetQtoneMyConnections({
    query: { queryKey: getGetQtoneMyConnectionsQueryKey() },
  });
  const importedPosts = useListQtoneImportedPosts({
    query: { queryKey: getListQtoneImportedPostsQueryKey() },
  });
  const start = useStartQtoneConnection();
  const disconnect = useDisconnectQtoneChannel();
  const importPosts = useImportQtoneChannelPosts();
  const addPost = useAddQtoneImportedPost();
  const [copiedProvider, setCopiedProvider] = useState<QtoneSocialProvider | ''>('');
  const [previewImportedPost, setPreviewImportedPost] = useState<string | null>(null);
  const autoImportStarted = useRef(new Set<string>());
  const autoImportAccount = useCallback((connectionId: string, providerLabel: string) => {
    if (autoImportStarted.current.has(connectionId)) return;
    autoImportStarted.current.add(connectionId);
    importPosts.mutate({ connectionId }, {
      onSuccess: posts => {
        qc.invalidateQueries({ queryKey: getGetQtoneMyConnectionsQueryKey() });
        qc.invalidateQueries({ queryKey: getListQtoneImportedPostsQueryKey() });
        qc.invalidateQueries({ queryKey: getListQtoneMyContentQueryKey() });
        qc.invalidateQueries({ queryKey: getGetQtoneCreatorDashboardQueryKey() });
        qc.invalidateQueries({ queryKey: getGetQtoneDiscoveryQueryKey() });
        onNotice(posts.length
          ? `${posts.length} public posts were imported and published on ${platformName}.`
          : `${providerLabel} connected, but no public posts were returned. Confirm it is a public professional account, then try Import posts in Studio.`);
      },
      onError: () => {
        qc.invalidateQueries({ queryKey: getGetQtoneMyConnectionsQueryKey() });
        onNotice(`${providerLabel} connected, but automatic import failed. Check its connection status and choose Import posts to retry.`);
      },
    });
  }, [importPosts.mutate, onNotice, qc]);

  useEffect(() => {
    if (!connections.data) return;
    for (const provider of connections.data.providers) {
      // X timeline reads are pay-per-use; require the creator to press Import posts.
      if (provider.provider === 'x') continue;
      const providerLabel = socialProviderName(provider.provider);
      for (const account of provider.accounts) {
        if (account.status === 'active' && !account.lastImportedAt) {
          autoImportAccount(account.id, providerLabel);
        }
      }
    }
  }, [autoImportAccount, connections.data]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get('connection');
    const provider = params.get('provider');
    const connectionId = params.get('connectionId');
    if (!result) return;
    const providerLabel = socialProviderName(provider);
    const message = result === 'connected'
      ? provider === 'x'
        ? `${providerLabel} connected. Import posts manually after reviewing your X API spending limit.`
        : `${providerLabel} connected. ${platformName} will import its public posts automatically.`
      : result === 'page_selection'
        ? 'Facebook authorized. Choose your Page below to connect it and import its public posts.'
      : result === 'cancelled'
        ? `${providerLabel} connection was cancelled.`
        : `${providerLabel} could not be connected. Check the app setup and try again.`;
    window.history.replaceState(null, '', window.location.pathname);
    qc.invalidateQueries({ queryKey: getGetQtoneMyConnectionsQueryKey() });
    if (result !== 'connected' || !connectionId || provider === 'x' || autoImportStarted.current.has(connectionId)) {
      onNotice(message);
      return;
    }

    onNotice(`${providerLabel} connected. ${platformName} is checking for public posts to publish automatically.`);
    void connections.refetch().then(({ data }) => {
      const account = data?.providers.flatMap(item => item.accounts).find(item => item.id === connectionId);
      if (!account) {
        onNotice(`${providerLabel} connected, but ${platformName} could not find that account. Open Studio and use Import posts to retry.`);
        return;
      }
      const lastImportedAt = account.lastImportedAt ? new Date(String(account.lastImportedAt)).getTime() : 0;
      if (Number.isFinite(lastImportedAt) && lastImportedAt > Date.now() - 60_000) {
        onNotice(`${providerLabel} connected. Its posts were imported recently and are already in ${platformName}.`);
        return;
      }
      autoImportAccount(connectionId, providerLabel);
    }).catch(() => onNotice(`${providerLabel} connected, but ${platformName} could not check its posts. Open Studio and choose Import posts to retry.`));
  }, [autoImportAccount, connections.refetch, onNotice, qc]);

  const connectionBusy = start.isPending || disconnect.isPending || importPosts.isPending;
  const startConnect = (provider: QtoneSocialProvider, changingAccount = false) => {
    start.mutate({ provider }, {
      onSuccess: response => {
        try {
          const authorizationUrl = new URL(response.authorizationUrl);
          const allowedHosts: Record<QtoneSocialProvider, string[]> = {
            youtube: ['accounts.google.com'],
            instagram: ['instagram.com', 'www.instagram.com'],
            tiktok: ['tiktok.com', 'www.tiktok.com'],
            facebook: ['facebook.com', 'www.facebook.com'],
            x: ['x.com'],
            snapchat: ['accounts.snapchat.com'],
          };
          if (authorizationUrl.protocol !== 'https:' || !allowedHosts[provider].includes(authorizationUrl.hostname.toLowerCase())) {
            throw new Error('Unexpected authorization destination.');
          }
          if (window.top && window.top !== window) {
            window.top.location.assign(authorizationUrl.toString());
          } else {
            window.location.assign(authorizationUrl.toString());
          }
        } catch {
          onNotice('Social sign-in must open in a full browser tab. Open qtone.info directly in your browser and retry Connect.');
        }
      },
      onError: () => onNotice(changingAccount
        ? 'The previous channel is disconnected, but the account selection could not open. Choose Connect again to select the correct account.'
        : 'Could not start the connection. Check that the provider app is configured and approved.'),
    });
  };
  const refreshConnections = () => {
    qc.invalidateQueries({ queryKey: getGetQtoneMyConnectionsQueryKey() });
    qc.invalidateQueries({ queryKey: getListQtoneImportedPostsQueryKey() });
  };
  const changeAccount = (provider: QtoneSocialProvider, account: QtoneProviderConnectionStatus['accounts'][number]) => {
    if (!window.confirm(`Change the account linked as ${account.displayName}? This disconnects it from ${platformName} before opening account selection. Published posts stay. If you cancel authorization, this account will remain disconnected.`)) return;
    disconnect.mutate({ connectionId: account.id }, {
      onSuccess: () => {
        refreshConnections();
        onNotice('Previous channel disconnected. Select and authorize the correct account in the provider window.');
        startConnect(provider, true);
      },
      onError: () => onNotice('The existing account could not be disconnected, so account switching was not started. Please retry.'),
    });
  };
  const disconnectAccount = (account: QtoneProviderConnectionStatus['accounts'][number]) => {
    if (!window.confirm(`Disconnect ${account.displayName}? Existing ${platformName} posts will stay in your library.`)) return;
    disconnect.mutate({ connectionId: account.id }, {
      onSuccess: () => {
        refreshConnections();
        onNotice(`Channel disconnected from ${platformName}. Published posts were kept; remove unwanted posts from Your work.`);
      },
      onError: () => onNotice('This channel could not be disconnected. Please retry.'),
    });
  };
  const syncAccount = (connectionId: string) => {
    importPosts.mutate({ connectionId }, {
      onSuccess: posts => {
        qc.invalidateQueries({ queryKey: getListQtoneImportedPostsQueryKey() });
        qc.invalidateQueries({ queryKey: getGetQtoneMyConnectionsQueryKey() });
        qc.invalidateQueries({ queryKey: getListQtoneMyContentQueryKey() });
        qc.invalidateQueries({ queryKey: getGetQtoneCreatorDashboardQueryKey() });
        qc.invalidateQueries({ queryKey: getGetQtoneDiscoveryQueryKey() });
        onNotice(`${posts.length} public posts imported and published on ${platformName}.`);
      },
      onError: () => {
        qc.invalidateQueries({ queryKey: getGetQtoneMyConnectionsQueryKey() });
        onNotice('Posts could not be imported. Reconnect the account if access expired, or wait before trying again.');
      },
    });
  };
  const addImportedPost = (postId: string) => {
    addPost.mutate({ postId }, {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: getListQtoneImportedPostsQueryKey() });
        qc.invalidateQueries({ queryKey: getListQtoneMyContentQueryKey() });
        qc.invalidateQueries({ queryKey: getGetQtoneCreatorDashboardQueryKey() });
        onNotice(`Published on your ${platformName} page.`);
      },
      onError: () => onNotice(`This post could not be added. It may already be in your ${platformName} library.`),
    });
  };
  const copyRedirect = async (provider: QtoneSocialProvider, redirectUri: string) => {
    try {
      await navigator.clipboard.writeText(redirectUri);
      setCopiedProvider(provider);
      window.setTimeout(() => setCopiedProvider(''), 1800);
    } catch {
      onNotice('Copy was not available in this browser. Select and copy the redirect URL.');
    }
  };

  const providerInfo: Record<QtoneSocialProvider, { label: string; scopes: string; secrets: string; guide: string }> = {
    youtube: {
      label: 'YouTube',
      scopes: 'youtube.readonly',
      secrets: 'YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET',
      guide: 'In Google Cloud, enable YouTube Data API v3 and create a Web application OAuth client. Add the redirect URL below and use read-only YouTube access. Google may require consent-screen verification before public creator accounts can connect.',
    },
    instagram: {
      label: 'Instagram',
      scopes: 'instagram_business_basic',
      secrets: 'INSTAGRAM_APP_ID and INSTAGRAM_APP_SECRET',
      guide: 'In Meta for Developers, open Instagram → API setup with Instagram Login. Use the Instagram App ID and Instagram App Secret shown there—not the parent Meta/Facebook App ID. Register the exact redirect URL below in Instagram business login settings. Only professional Creator or Business accounts are supported; external accounts may need Advanced Access and App Review. Successful webhook verification does not authorize account imports.',
    },
    tiktok: {
      label: 'TikTok',
      scopes: 'user.info.basic, video.list',
      secrets: 'TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET',
      guide: `In TikTok for Developers, open the intended ${platformName} app and copy its Client Key and Client Secret from the same environment. Enable Login Kit for Web and Display API, request the read-only scopes below, and register the exact redirect URL. For sandbox testing, add the connecting account as a target user; public creators require approved production products and scopes. A client_key error means TikTok rejected the app key or its app setup, before ${platformName} receives a callback.`,
    },
    facebook: {
      label: 'Facebook Pages',
      scopes: 'pages_show_list, pages_read_engagement',
      secrets: 'FACEBOOK_APP_ID and FACEBOOK_APP_SECRET, or existing META_APP_ID and META_APP_SECRET for a Facebook-enabled app',
      guide: `In Meta for Developers, enable Facebook Login for your business app and register this redirect URL. Request pages_show_list and pages_read_engagement with Advanced Access/App Review for external creators. Authorize using a Facebook account that manages your Page, grant Page access, then choose the Page in ${platformName}. Only public Page posts are imported; ${platformName} never posts to Facebook. An Instagram-only App ID cannot substitute for a Facebook app.`,
    },
    x: {
      label: 'X',
      scopes: 'tweet.read, users.read, offline.access',
      secrets: 'X_CLIENT_ID and X_CLIENT_SECRET',
      guide: `In the X Developer Portal, create a Project/App and enable OAuth 2.0 Authorization Code with PKCE. Register the exact redirect URL below and request only the read scopes shown. Set a strict pay-per-use spending limit in the X Developer Portal before connecting. QTONE does not auto-import X posts; each import starts only when you press Import posts.`,
    },
    snapchat: {
      label: 'Snapchat',
      scopes: 'snapchat-profile-api',
      secrets: 'SNAPCHAT_CLIENT_ID and SNAPCHAT_CLIENT_SECRET',
      guide: 'Create a Snap Business Account and OAuth app in Ads Manager → Business Dashboard → Business Details (Snap says not to use the Developer Portal for this API). Request Public Profile API allowlisting from your Snap contact using the OAuth Client ID only—never send the client secret. Add the exact redirect URL below. Creators must add their public Snapchat profile link to QTONE and authorize it. QTONE imports public LIVE Spotlights using Snapchat embeds; it does not copy CDN media.',
    },
  };
  const providerIcon = (provider: QtoneSocialProvider) => provider === 'youtube'
    ? <Youtube size={19}/>
    : provider === 'instagram'
      ? <Instagram size={19}/>
      : provider === 'facebook' || provider === 'x' || provider === 'snapchat' ? <Link2 size={19}/> : <Music2 size={19}/>;

  return <section className="channel-manager" data-testid="section-channel-manager">
    <AyrsharePanel/>
    <div className="channel-manager-heading"><div><div className="eyebrow">SHARE YOUR PUBLIC CHANNELS</div><h2>Bring your posts to <em>{platformName}.</em></h2><p>Start with a public YouTube channel or an individual public post link you own or are authorized to share. External social-media login is not required for these public imports. Original players stay inside {platformName}; video files are not copied.</p></div><span className="channel-readonly-badge"><ShieldCheck size={15}/> Public-link import</span></div>
    <ImportControls onEditProfile={onEditProfile}/>
    <div className="channel-import-note" data-testid="notice-instagram-connection"><Instagram size={16}/><span>An Instagram profile link alone does not import posts. For automatic imports, connect your professional Creator or Business account below and approve read access. You can also share individual public post or reel links above without connecting an account.</span></div>
    <details className="channel-optional-connections" open>
       <summary>Connect social accounts for post imports</summary>
    {connections.isLoading ? <Loading label="Checking channel connections"/> : connections.isError ? <Failure retry={() => connections.refetch()} label="Channel setup status could not be loaded."/> : <>
      <div className="channel-provider-grid">
        {connections.data?.providers.map(provider => {
          const info = providerInfo[provider.provider];
          return <article className="channel-provider-card" key={provider.provider} data-testid={`card-channel-provider-${provider.provider}`}>
            <div className="channel-provider-top"><span className={`channel-provider-icon provider-${provider.provider}`}>{providerIcon(provider.provider)}</span><div><h3>{info.label}</h3><span className={provider.configured ? 'channel-config-state ready' : 'channel-config-state'}>{provider.configured ? 'App keys configured' : 'Developer app setup needed'}</span></div></div>
            <p>{provider.approvalNote}</p>
             {provider.provider === 'instagram' && provider.accounts.length === 0 && <p role="status" data-testid="status-instagram-not-connected"><strong>No Instagram account connected.</strong> A saved profile link or signing in to {platformName} does not authorize Instagram media access. Choose Connect Instagram below. Eligible public posts will import when you return.</p>}
            {provider.accounts.length > 0 && <div className="channel-account-list">{provider.accounts.map(account => <div className="channel-account" key={account.id}>
               <div className="channel-account-name">{account.avatarUrl ? <img src={account.avatarUrl} alt=""/> : <span>{account.displayName.slice(0, 1)}</span>}<span><strong>{account.displayName}</strong><small>{provider.provider === 'tiktok' ? 'Authorized TikTok account' : `@${account.username}`}</small></span><span className="channel-account-in-app">{platformName} import</span></div>
               <span className={`channel-account-state ${account.status}`}>{account.status === 'active' ? 'Connected' : account.status === 'select_page' ? 'Choose a Page' : 'Reconnect required'}</span>
               {provider.provider === 'facebook' && account.status === 'select_page' && <FacebookPagePicker connectionId={account.id} onSelected={id => { refreshConnections(); autoImportAccount(id, 'Facebook'); }}/>}
              <div className="channel-account-actions">
                {account.status === 'reconnect_required' && <button className="button button-gold small-button" onClick={() => startConnect(provider.provider, false)} disabled={connectionBusy}>Reconnect {info.label}</button>}
                <button className="button button-outline small-button" onClick={() => syncAccount(account.id)} disabled={connectionBusy || account.status !== 'active'}><RefreshCw size={14}/>{importPosts.isPending ? 'Importing…' : 'Import posts'}</button>
                <button type="button" className="button button-outline small-button" onClick={() => changeAccount(provider.provider, account)} disabled={connectionBusy || !provider.configured} data-testid={`button-change-channel-${account.id}`}><RefreshCw size={14}/> {provider.provider === 'facebook' ? 'Change Page / account' : 'Change account'}</button>
                <button type="button" className="text-button" onClick={() => disconnectAccount(account)} disabled={connectionBusy} data-testid={`button-disconnect-channel-${account.id}`}>Disconnect</button>
              </div>
            </div>)}</div>}
            <div className="channel-provider-actions">
              {provider.configured && <button className="button button-gold" onClick={() => startConnect(provider.provider)} disabled={connectionBusy}>{start.isPending ? 'Opening…' : provider.accounts.length ? `Connect another ${info.label} account` : `Connect ${info.label}`} <ArrowUpRight size={14}/></button>}
              <details className="channel-setup-details"><summary>{provider.configured ? 'Setup and permission details' : 'How to set up'}</summary><p>{info.guide}</p><div className="channel-scope-row"><span>Requested permission</span><code>{info.scopes}</code></div><div className="channel-redirect-label">Authorized redirect URL</div><div className="channel-redirect-row"><code>{provider.redirectUri}</code><button type="button" className="icon-button" onClick={() => void copyRedirect(provider.provider, provider.redirectUri)} aria-label={`Copy ${info.label} redirect URL`} title="Copy redirect URL"><Copy size={14}/></button></div><p className="channel-secret-note">An administrator configures these provider values securely on the server: <strong>{info.secrets}</strong>.</p></details>
            </div>
          </article>;
        })}
      </div>
      <div className="channel-import-note"><RefreshCw size={16}/><span>Wrong account? Choose <strong>Change account</strong> to disconnect that link and select another account, or <strong>Disconnect</strong> to remove the link only. You stay signed in to {platformName}. This does not log you out of the social network itself; if its login screen still selects the wrong account, switch or sign out there before continuing. Published {platformName} posts are kept.</span></div>
       <div className="channel-import-note"><LockKeyhole size={16}/><span>Connected accounts import public posts only. X imports start only when you press Import posts because X charges for API usage. Other supported imports use official embeds; {platformName} does not download or copy channel videos.</span></div>
              <div className="channel-import-note" data-testid="channel-support-status"><Info size={16}/><span><strong>Import limits:</strong> X imports require an approved developer app and a spending limit. Snapchat imports public LIVE Spotlights after Public Profile API allowlisting; Stories without an official post embed are not copied. Website links are supported on profiles; site content needs an authorized RSS/API integration. {platformName} cannot bypass provider access rules or measure third-party embed plays for rewards.</span></div>
    </>}
    <div className="import-library">
      <div className="import-library-heading"><div><div className="eyebrow">OPTIONAL ACCOUNT IMPORTS</div><h3>Posts from authorized accounts</h3></div><span>{importedPosts.data?.length ?? 0} items</span></div>
      {importedPosts.isLoading ? <Loading label="Loading imported posts"/> : importedPosts.isError ? <Failure retry={() => importedPosts.refetch()} label="Imported posts could not be loaded."/> : importedPosts.data?.length ? <div className="imported-post-grid">{importedPosts.data.slice(0, 30).map(post => {
        const embedUrl = getQtoneSocialEmbedUrl({ provider: post.provider, sourceUrl: post.sourceUrl, contentType: post.contentType });
        return <article className="imported-post-card" key={post.id} data-testid={`card-imported-post-${post.id}`}>
          {post.thumbnailUrl ? <img className="imported-post-image" src={post.thumbnailUrl} alt="" loading="lazy"/> : <div className="imported-post-image imported-post-no-image">{providerIcon(post.provider)}</div>}
          <div className="imported-post-copy"><span className="imported-post-source">{providerInfo[post.provider].label} · {post.contentType.replace('_', ' ')}</span><h4>{post.title}</h4>{post.description && <p>{post.description}</p>}
            {embedUrl ? <button type="button" className="imported-post-link" onClick={() => setPreviewImportedPost(current => current === post.id ? null : post.id)}>{previewImportedPost === post.id ? `Close ${platformName} preview` : `Preview inside ${platformName}`} <ChevronRight size={13}/></button> : <small className="imported-post-limitation">This post has no permitted in-app player. {platformName} will not redirect you to the social app.</small>}
          </div>
          {embedUrl && previewImportedPost === post.id && <iframe className="imported-post-preview" src={embedUrl} title={`${post.title} on ${providerInfo[post.provider].label}`} loading="lazy" sandbox="allow-scripts allow-same-origin allow-presentation" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"/>}
          <button className={post.state === 'added' ? 'button button-outline small-button imported-added' : 'button button-gold small-button'} onClick={() => addImportedPost(post.id)} disabled={post.state === 'added' || addPost.isPending}>{post.state === 'added' ? `Published on ${platformName}` : `Publish on ${platformName}`}</button>
        </article>;
      })}</div> : <Empty title="No authorized-account imports." body={`This optional library is for provider-authorized imports. Public YouTube and individual post-link imports appear in Your work and on your public ${platformName} page without social-media login.`}/>}
    </div>
    </details>
  </section>;
}

function Field({ label, value, onChange, required, maxLength, testId, prefix }: { label: string; value: string; onChange: (v: string) => void; required?: boolean; maxLength?: number; testId: string; prefix?: string }) {
  return <label className="field"><span>{label}</span><div className={prefix ? 'input-prefix' : ''}>{prefix && <i>{prefix}</i>}<input value={value} onChange={e => onChange(e.target.value)} required={required} maxLength={maxLength} data-testid={testId}/></div></label>;
}
function Stat({ label, value, icon }: { label: string; value: string | number; icon: ReactNode }) {
  return <div className="stat-card" data-testid={`stat-${label.toLowerCase().replaceAll(' ','-')}`}><div className="stat-label">{icon}{label}</div><strong>{value}</strong><span>From your {platformName} account</span></div>;
}

function AdminFinance() {
  const qc = useQueryClient();
  const [financeSection, setFinanceSection] = useState<'payouts' | 'sales' | 'rules' | 'policy' | 'audit' | 'company'>(() => new URLSearchParams(window.location.search).get('finance') === 'company' ? 'company' : 'payouts');
  const platform = useGetQtonePlatformRules();
  const updatePlatform = useUpdateQtonePlatformRules();
  const rules = useListQtoneRewardRules();
  const saveRules = useSaveQtoneRewardRules();
  const sales = useListQtoneEligibleSales();
  const createSale = useCreateQtoneEligibleSale();
  const updateSale = useUpdateQtoneEligibleSale();
  const periods = useListQtoneRewardPeriods();
  const [selectedPeriodId, setSelectedPeriodId] = useState<string | null>(null);
  const periodReport = useGetQtoneRewardPeriodReport(selectedPeriodId ?? '', {
    query: {
      enabled: Boolean(selectedPeriodId),
      queryKey: ['/api/qtone/admin/reward-periods', selectedPeriodId, 'report'],
    },
  });
  const calculate = useCalculateQtoneRewardPeriod();
  const closePeriod = useCloseQtoneRewardPeriod();
  const updateReward = useUpdateQtoneCreatorReward();
  const audit = useListQtoneAdminAudit({ entityType: 'reward_period' });
  const [platformDraft, setPlatformDraft] = useState<QtonePlatformRulesInput>({
    minimumWatchSeconds: 0, repeatViewLimit: 1, repeatWindowDays: 30,
    excludeKnownBots: true, undistributedPolicy: 'hold_for_review',
  });
  const [ruleDraft, setRuleDraft] = useState<QtoneRewardRuleInput>({
    countryCode: 'RW', currencyCode: 'RWF', currencyExponent: 0,
    supplierCode: '', productCode: '', productLabel: '',
    allocationBasis: 'confirmed_commission', supplierCommissionBps: 0,
    customerCashbackBps: 0, creatorPoolBps: 200, qtoneRevenueBps: 0,
    enabled: false,
  });
  const [saleDraft, setSaleDraft] = useState<QtoneEligibleSaleInput>({
    countryCode: 'RW', currencyCode: 'RWF', supplierCode: '', productCode: '',
    providerTransactionId: '', saleAmountMinor: 0, commissionAmountMinor: 0,
    occurredAt: new Date().toISOString(), sourceReference: null, adminNote: null,
  });
  const [periodCountry, setPeriodCountry] = useState('RW');
  const now = new Date();
  const [periodStart, setPeriodStart] = useState(`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-01T00:00`);
  const [periodEnd, setPeriodEnd] = useState(new Date().toISOString().slice(0,16));
  const [calculation, setCalculation] = useState<QtoneRewardPeriodCalculation | null>(null);
  const [proofReferences, setProofReferences] = useState<Record<string,string>>({});
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (platform.data) setPlatformDraft({
      minimumWatchSeconds: platform.data.minimumWatchSeconds,
      repeatViewLimit: platform.data.repeatViewLimit,
      repeatWindowDays: platform.data.repeatWindowDays,
      excludeKnownBots: platform.data.excludeKnownBots,
      undistributedPolicy: platform.data.undistributedPolicy,
    });
  }, [platform.data]);
  const refresh = () => { void qc.invalidateQueries(); };
  const savePlatform = () => updatePlatform.mutate({ data: platformDraft }, {
    onSuccess: () => { setNotice('Playback and reward rules saved and recorded in the audit log.'); refresh(); },
    onError: () => setNotice('Platform rules could not be saved.'),
  });
  const saveRule = () => {
    if (ruleDraft.customerCashbackBps + ruleDraft.creatorPoolBps + ruleDraft.qtoneRevenueBps > 10_000) {
      setNotice(`The cashback, creator pool, and ${platformName} allocation cannot exceed 100%.`); return;
    }
    const current: QtoneRewardRuleInput[] = (rules.data ?? []).map(({ id, updatedAt, ...rule }) => rule);
    const keyFor = (r: QtoneRewardRuleInput) => `${r.countryCode.toUpperCase()}:${r.supplierCode.toLowerCase()}:${r.productCode.toLowerCase()}`;
    const key = keyFor(ruleDraft);
    const existingIndex = current.findIndex(r => keyFor(r) === key);
    if (existingIndex >= 0) current[existingIndex] = ruleDraft;
    else current.push(ruleDraft);
    saveRules.mutate({ data: { rules: current } }, {
      onSuccess: () => { setNotice('Supplier/product rule saved. It is not a payment integration.'); refresh(); },
      onError: () => setNotice('Reward rule could not be saved.'),
    });
  };
  const recordSale = () => createSale.mutate({ data: {
    ...saleDraft,
    countryCode: saleDraft.countryCode.toUpperCase(),
    currencyCode: saleDraft.currencyCode.toUpperCase(),
    occurredAt: new Date(saleDraft.occurredAt).toISOString(),
    sourceReference: saleDraft.sourceReference?.trim() || null,
    adminNote: saleDraft.adminNote?.trim() || null,
  } }, {
    onSuccess: () => { setNotice('Sale recorded as pending. It is not verified until you reconcile it against a supplier statement.'); refresh(); },
    onError: () => setNotice('Sale record was not saved. The transaction reference may already exist.'),
  });
  const reconcileSale = (sale: NonNullable<typeof sales.data>[number], saleStatus: 'pending'|'eligible'|'reversed'|'refunded', commissionStatus: 'pending'|'confirmed'|'reversed'|'refunded') => {
    const sourceReference = proofReferences[sale.id] ?? sale.sourceReference ?? '';
    updateSale.mutate({ saleId: sale.id, data: {
      saleStatus, commissionStatus, commissionAmountMinor: sale.commissionAmountMinor,
      sourceReference: sourceReference.trim() || null,
      adminNote: commissionStatus === 'confirmed' ? 'Commission confirmed by administrator against source statement.' : 'Reconciled by administrator.',
    } }, {
      onSuccess: () => { setNotice('Reconciliation updated and logged.'); refresh(); },
      onError: () => setNotice('Reconciliation was not saved. Confirmed commission requires an eligible sale and statement reference.'),
    });
  };
  const runCalculation = () => calculate.mutate({ data: {
    countryCode: periodCountry.toUpperCase(),
    periodStart: new Date(periodStart).toISOString(),
    periodEnd: new Date(periodEnd).toISOString(),
  } }, {
    onSuccess: result => { setCalculation(result); setSelectedPeriodId(result.period.id); setNotice('Reward period preview calculated. No money was transferred.'); refresh(); },
    onError: () => setNotice('Could not calculate. Check that an active rule and reconciled sale records exist.'),
  });
  const freezePeriod = () => {
    if (!calculation || calculation.period.status !== 'preview') return;
    const note = window.prompt('Why are you closing this preview period for payout review?', '');
    if (!note || note.trim().length < 4) return;
    closePeriod.mutate({ periodId: calculation.period.id, data: { note: note.trim() } }, {
      onSuccess: period => {
        setCalculation(current => current ? { ...current, period } : current);
        setNotice('Reward period frozen. Any undistributed amount follows the saved hold/carry-forward rule.');
        refresh();
      },
      onError: () => setNotice('Reward period could not be closed.'),
    });
  };
  const money = (amount: number, currency: string, exponent: number) => `${currency} ${(amount / (10 ** exponent)).toLocaleString(undefined, { minimumFractionDigits: exponent, maximumFractionDigits: exponent })}`;
  const advanceReward = (reward: QtoneCreatorPeriodReward) => {
    const next: Record<string, 'confirmed'|'available'|'paid'> = { estimated: 'confirmed', pending: 'confirmed', confirmed: 'available', available: 'paid' };
    const status = next[reward.status];
    if (!status) return;
    const note = status === 'paid'
      ? window.prompt('Confirm the real payout was sent. Add the external transfer reference:', '')
      : window.prompt(`Add a reason to mark this reward ${status}:`, '');
    if (!note || note.trim().length < 4) return;
    updateReward.mutate({ rewardId: reward.id, data: { status, note: note.trim() } }, {
      onSuccess: updated => {
        setCalculation(current => current ? { ...current, creatorRewards: current.creatorRewards.map(item => item.id === updated.id ? updated : item) } : current);
        setNotice(status === 'paid' ? `Payout marked paid based on your confirmation; ${platformName} did not send the money.` : `Reward marked ${status}.`);
        refresh();
      },
      onError: () => setNotice('Reward status could not be updated.'),
    });
  };
  const loading = platform.isLoading || rules.isLoading || sales.isLoading || periods.isLoading || audit.isLoading;
  const failed = platform.isError || rules.isError || sales.isError || periods.isError || audit.isError;
  if (loading) return <section className="admin-section"><Loading label="Loading rewards and reconciliation tools"/></section>;
  if (failed) return <section className="admin-section"><Failure retry={refresh} label="Reward administration data could not be loaded."/></section>;
  return <section className="admin-section admin-finance">
     <div className="admin-section-heading"><div><div className="eyebrow">REWARD & COMMISSION CONTROL</div><h2>Rules, reconciliations & earnings</h2><p>{monetixMarket ? 'Review creator reward calculations, eligible sales and reconciliation records for the selected reporting period.' : 'Delivered Rwanda eFashe utility purchases are recorded for reward calculations. Review confirmed sales and creator rewards for the selected reporting period.'}</p></div></div>
     <div className="event-detail-disclosure">Rewards use signed-in profile, channel and content visits, once per member and target every 30 days. These measure activity in our app, not views reported by social platforms. Any whole-RWF pool can be allocated, including 1 RWF. Only confirmed available earnings can be withdrawn; payment approval and settlement remain separate.</div>
    {notice && <div className="notice"><Check size={16}/>{notice}<button onClick={() => setNotice('')}>×</button></div>}
     <nav className="admin-workspace-nav finance-tabs" aria-label="Earnings and rules sections">
       {([
         ['payouts', 'Payouts & periods', CircleDollarSign],
         ['company', 'Payment & commission settings', Settings2],
         ['sales', 'Sales reconciliation', ReceiptText],
         ['rules', 'Reward rules', Settings2],
         ['policy', 'View policy', Eye],
         ['audit', 'Audit log', ShieldAlert],
       ] as const).map(([id, label, Icon]) => <button type="button" aria-current={financeSection === id ? 'page' : undefined} className={financeSection === id ? 'active' : ''} onClick={() => setFinanceSection(id)} key={id} data-testid={`tab-finance-${id}`}><Icon size={15}/>{label}</button>)}
     </nav>
     {financeSection === 'company' && <CompanyFinancePanel/>}
     {financeSection === 'policy' && <div className="finance-card" id="finance-panel-policy">
      <h3><Settings2 size={17}/> Playback qualification rules</h3>
      <div className="finance-form-grid">
        <label className="field"><span>Eligible clicks qualify immediately</span><input type="number" value={0} readOnly aria-label="No minimum watch time"/></label>
        <label className="field"><span>Eligible views per member / item</span><input type="number" value={1} readOnly/></label>
        <label className="field"><span>Repeat window (days)</span><input type="number" value={30} readOnly/></label>
        <label className="field"><span>Unallocated pool</span><select value={platformDraft.undistributedPolicy} onChange={e => setPlatformDraft({ ...platformDraft, undistributedPolicy: e.target.value as QtonePlatformRulesInput['undistributedPolicy'] })}><option value="hold_for_review">Hold for review</option><option value="carry_forward">Carry forward</option></select></label>
        <label className="switch-label"><input type="checkbox" checked={platformDraft.excludeKnownBots} onChange={e => setPlatformDraft({ ...platformDraft, excludeKnownBots: e.target.checked })}/><span>Exclude known crawler/bot user agents</span></label>
        <button className="button button-gold" onClick={savePlatform} disabled={updatePlatform.isPending}>Save qualification rules</button>
      </div>
     </div>}
     {financeSection === 'rules' && <div className="finance-card" id="finance-panel-rules">
      <h3><CircleDollarSign size={17}/> Per-market supplier & product allocation</h3>
      <div className="event-detail-disclosure" data-testid="text-rules-readonly">These legacy reward rules are read-only. Changes now require OTP-approved Payment &amp; commission settings. <button type="button" className="text-button" onClick={() => setFinanceSection('company')} data-testid="button-open-company-settings">Open Payment &amp; commission settings</button></div>
      <fieldset disabled style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }} aria-label="Legacy reward rule (read-only)"><div className="finance-form-grid">
        {([
          ['Country code', 'countryCode'], ['Currency', 'currencyCode'], ['Currency decimals', 'currencyExponent'],
          ['Supplier code', 'supplierCode'], ['Product code', 'productCode'], ['Product name', 'productLabel'],
        ] as const).map(([label, field]) => <label className="field" key={field}><span>{label}</span><input value={String(ruleDraft[field])} onChange={e => setRuleDraft({ ...ruleDraft, [field]: field === 'currencyExponent' ? Number(e.target.value) : e.target.value } as QtoneRewardRuleInput)}/></label>)}
        <label className="field"><span>Funding basis</span><select value={ruleDraft.allocationBasis} onChange={e => setRuleDraft({ ...ruleDraft, allocationBasis: e.target.value as QtoneRewardRuleInput['allocationBasis'] })}><option value="confirmed_commission">Confirmed commission received</option><option value="eligible_sales">Eligible sales value</option></select></label>
        <label className="field"><span>Supplier commission rate (bps)</span><input type="number" min={0} max={10000} value={ruleDraft.supplierCommissionBps} onChange={e => setRuleDraft({ ...ruleDraft, supplierCommissionBps: Number(e.target.value) })}/></label>
        <label className="field"><span>Customer cashback (bps)</span><input type="number" min={0} max={10000} value={ruleDraft.customerCashbackBps} onChange={e => setRuleDraft({ ...ruleDraft, customerCashbackBps: Number(e.target.value) })}/></label>
        <label className="field"><span>Creator pool (bps)</span><input type="number" min={0} max={10000} value={ruleDraft.creatorPoolBps} onChange={e => setRuleDraft({ ...ruleDraft, creatorPoolBps: Number(e.target.value) })}/></label>
        <label className="field"><span>{platformName} retained (bps)</span><input type="number" min={0} max={10000} value={ruleDraft.qtoneRevenueBps} onChange={e => setRuleDraft({ ...ruleDraft, qtoneRevenueBps: Number(e.target.value) })}/></label>
        <label className="switch-label"><input type="checkbox" checked={ruleDraft.enabled} onChange={e => setRuleDraft({ ...ruleDraft, enabled: e.target.checked })}/><span>Enable this allocation rule</span></label>
        <button className="button button-gold" onClick={saveRule} disabled={saveRules.isPending}>Save or update rule</button>
      </div></fieldset>
      <div className="finance-list">{rules.data?.map(rule => <div className="finance-row" key={rule.id}><div><strong>{rule.productLabel}</strong><span>{rule.countryCode} · {rule.currencyCode} · {rule.supplierCode}/{rule.productCode} · {rule.allocationBasis.replace('_',' ')}</span></div><span>{(rule.customerCashbackBps/100).toFixed(2)}% cashback · {(rule.creatorPoolBps/100).toFixed(2)}% creators · {(rule.qtoneRevenueBps/100).toFixed(2)}% {platformName}</span><span className={rule.enabled ? 'status-tag status-active' : 'status-tag status-suspended'}>{rule.enabled ? 'enabled' : 'disabled'}</span><button className="button button-outline small-button" onClick={() => setRuleDraft({ countryCode: rule.countryCode, currencyCode: rule.currencyCode, currencyExponent: rule.currencyExponent, supplierCode: rule.supplierCode, productCode: rule.productCode, productLabel: rule.productLabel, allocationBasis: rule.allocationBasis, supplierCommissionBps: rule.supplierCommissionBps, customerCashbackBps: rule.customerCashbackBps, creatorPoolBps: rule.creatorPoolBps, qtoneRevenueBps: rule.qtoneRevenueBps, enabled: rule.enabled })}>Edit</button></div>)}</div>
     </div>}
     {financeSection === 'sales' && <div className="finance-card" id="finance-panel-sales">
      <h3><Banknote size={17}/> Sales and commission reconciliation</h3>
       <div className="event-detail-disclosure">Rwanda eFashe utility orders are recorded automatically after successful delivery. Other provider sales and commissions must be entered and confirmed by an administrator against supplier settlement references. No payout is sent by {platformName}.</div>
      <div className="finance-form-grid">
        {([
          ['Country', 'countryCode'], ['Currency', 'currencyCode'], ['Supplier code', 'supplierCode'],
          ['Product code', 'productCode'], ['Provider transaction reference', 'providerTransactionId'],
        ] as const).map(([label, field]) => <label className="field" key={field}><span>{label}</span><input value={saleDraft[field]} onChange={e => setSaleDraft({ ...saleDraft, [field]: e.target.value } as QtoneEligibleSaleInput)}/></label>)}
        <label className="field"><span>Sale amount (currency minor units)</span><input type="number" min={0} value={saleDraft.saleAmountMinor} onChange={e => setSaleDraft({ ...saleDraft, saleAmountMinor: Number(e.target.value) })}/></label>
        <label className="field"><span>Commission amount (currency minor units)</span><input type="number" min={0} value={saleDraft.commissionAmountMinor} onChange={e => setSaleDraft({ ...saleDraft, commissionAmountMinor: Number(e.target.value) })}/></label>
        <label className="field"><span>Sale date</span><input type="datetime-local" value={saleDraft.occurredAt.slice(0,16)} onChange={e => setSaleDraft({ ...saleDraft, occurredAt: new Date(e.target.value).toISOString() })}/></label>
        <button className="button button-outline" onClick={recordSale} disabled={createSale.isPending}>Record pending sale</button>
      </div>
      <div className="finance-list">{sales.data?.slice(0,30).map(sale => <div className="finance-row" key={sale.id}>
        <div><strong>{sale.countryCode} · {sale.supplierCode}/{sale.productCode} · {sale.providerTransactionId}</strong>
          <span>{sale.currencyCode === 'USD' ? money(sale.saleAmountMinor, 'USD', 2) : `${sale.currencyCode} ${sale.saleAmountMinor.toLocaleString()}`} sale · {sale.currencyCode === 'USD' ? money(sale.commissionAmountMinor, 'USD', 2) : `${sale.currencyCode} ${sale.commissionAmountMinor.toLocaleString()}`} net/commission · {new Date(sale.occurredAt).toLocaleDateString()}</span>
          {sale.creatorFundAmountMinor !== undefined && <span><strong>Creator Fund: {money(sale.creatorFundAmountMinor, 'USD', 2)}</strong> · held separately until conversion; not available for RWF cash-out.</span>}
          {sale.creatorFundAmountMinor !== undefined && <small>{sale.adminNote}</small>}
        </div><span>{sale.saleStatus} / commission {sale.commissionStatus}</span>
        {sale.creatorFundAmountMinor === undefined && <><input aria-label="Supplier settlement reference" placeholder="Settlement statement ref" value={proofReferences[sale.id] ?? sale.sourceReference ?? ''} onChange={e => setProofReferences({ ...proofReferences, [sale.id]: e.target.value })}/><div className="finance-actions"><button className="button button-outline small-button" onClick={() => reconcileSale(sale,'eligible','pending')}>Mark eligible</button><button className="button button-gold small-button" onClick={() => reconcileSale(sale,'eligible','confirmed')}>Confirm commission</button><button className="button button-outline small-button" onClick={() => reconcileSale(sale,'reversed','reversed')}>Reverse</button></div></>}
      </div>)}</div>
     </div>}
     {financeSection === 'payouts' && <div className="finance-card" id="finance-panel-payouts">
       <AdminQtoneCashouts/>
      <h3><Calculator size={17}/> Calculate and review a reward period</h3>
      <div className="finance-form-grid">
        <label className="field"><span>Country code</span><input value={periodCountry} maxLength={2} onChange={e => setPeriodCountry(e.target.value.toUpperCase())}/></label>
        <label className="field"><span>From</span><input type="datetime-local" value={periodStart} onChange={e => setPeriodStart(e.target.value)}/></label>
        <label className="field"><span>Until (exclusive)</span><input type="datetime-local" value={periodEnd} onChange={e => setPeriodEnd(e.target.value)}/></label>
        <button className="button button-gold" onClick={runCalculation} disabled={calculate.isPending}>Calculate preview</button>
      </div>
      {calculation && <div className="event-detail-disclosure"><strong>{calculation.period.status === 'preview' ? 'Preview' : 'Closed'} · {calculation.period.countryCode} · {calculation.period.currencyCode}</strong><br/>Matched sales: {calculation.period.eligibleSalesCount} · eligible sales {money(calculation.period.eligibleSalesMinor, calculation.period.currencyCode, calculation.period.currencyExponent)} · estimated commission {money(calculation.period.estimatedCommissionMinor, calculation.period.currencyCode, calculation.period.currencyExponent)} · confirmed commissions {money(calculation.period.confirmedCommissionMinor, calculation.period.currencyCode, calculation.period.currencyExponent)}<br/>Cashback {money(calculation.period.cashbackMinor, calculation.period.currencyCode, calculation.period.currencyExponent)} · creator pool {money(calculation.period.creatorPoolMinor, calculation.period.currencyCode, calculation.period.currencyExponent)} · {platformName} retained {money(calculation.period.qtoneRetainedMinor, calculation.period.currencyCode, calculation.period.currencyExponent)} · unallocated {money(calculation.period.unallocatedMinor, calculation.period.currencyCode, calculation.period.currencyExponent)} · carried in {money(calculation.period.carryForwardInMinor, calculation.period.currencyCode, calculation.period.currencyExponent)} · undistributed {money(calculation.period.undistributedMinor, calculation.period.currencyCode, calculation.period.currencyExponent)}<br/>{calculation.period.calculationNote}<br/>{calculation.period.status === 'preview' && <button className="button button-outline small-button" onClick={freezePeriod} disabled={closePeriod.isPending}>Close and freeze this period</button>}</div>}
       {calculation?.creatorRewards.map(reward => <div className="finance-row" key={reward.id}><div><strong>{reward.creatorName} (@{reward.creatorHandle})</strong><span>{reward.qualifiedViews.toLocaleString()} qualified views · {(reward.shareBps/100).toFixed(2)}% share · {reward.status}</span></div><strong>{money(reward.amountMinor, calculation.period.currencyCode, calculation.period.currencyExponent)}</strong><button className="button button-outline small-button" onClick={() => advanceReward(reward)} disabled={updateReward.isPending || !['estimated','pending','confirmed'].includes(reward.status)}>{reward.status === 'available' ? 'Use cash-outs below' : 'Advance status'}</button></div>)}
       <p className="muted-label">Available rewards are paid only through the zero-fee BeSoft cash-out flow above. Manual “paid” updates are disabled to prevent duplicate payments.</p>
      <h4>Recent period summaries</h4>
      <div className="finance-list">{periods.data?.slice(0,10).map(period => <div className="finance-row" key={period.id}><div><strong>{period.countryCode} · {period.currencyCode} · {period.status}</strong><span>{new Date(period.periodStart).toLocaleDateString()} – {new Date(period.periodEnd).toLocaleDateString()}</span></div><span>Pool {money(period.creatorPoolMinor, period.currencyCode, period.currencyExponent)} · undistributed {money(period.undistributedMinor, period.currencyCode, period.currencyExponent)}</span><button className="button button-outline small-button" onClick={() => setSelectedPeriodId(period.id)}>Open report</button></div>)}</div>
      {selectedPeriodId && <div className="finance-period-report">
        <h4>Creator payout report</h4>
        {periodReport.isLoading ? <Loading label="Loading creator rewards"/> : periodReport.isError || !periodReport.data ? <Failure retry={() => periodReport.refetch()} label="Period report could not be loaded."/> : <>
          <p>{periodReport.data.period.countryCode} · {periodReport.data.period.currencyCode} · {periodReport.data.period.status} · {new Date(periodReport.data.period.periodStart).toLocaleDateString()}–{new Date(periodReport.data.period.periodEnd).toLocaleDateString()}</p>
           {periodReport.data.creatorRewards.length ? periodReport.data.creatorRewards.map(reward => <div className="finance-row" key={reward.id}><div><strong>{reward.creatorName} (@{reward.creatorHandle})</strong><span>{reward.qualifiedViews.toLocaleString()} qualified plays · {(reward.shareBps/100).toFixed(2)}% · {reward.status}</span></div><strong>{money(reward.amountMinor, periodReport.data.period.currencyCode, periodReport.data.period.currencyExponent)}</strong><button className="button button-outline small-button" onClick={() => advanceReward(reward)} disabled={updateReward.isPending || !['estimated','pending','confirmed'].includes(reward.status)}>{reward.status === 'available' ? 'Use cash-outs below' : 'Advance status'}</button></div>) : <p className="muted-label">No creator payouts: the pool is held undistributed until eligible qualified plays exist.</p>}
        </>}
      </div>}
     </div>}
     {financeSection === 'audit' && <div className="finance-card" id="finance-panel-audit">
      <h3><ShieldAlert size={17}/> Reward calculation audit</h3>
      <div className="finance-list">{audit.data?.slice(0,15).map(entry => <div className="finance-row" key={entry.id}><div><strong>{entry.action}</strong><span>{entry.entityId} · {new Date(entry.createdAt).toLocaleString()}</span></div><span>{entry.note}</span></div>)}</div>
     </div>}
  </section>;
}

function Admin() {
  const qc = useQueryClient();
  const userQuery = useGetQtoneCurrentUser();
  const [adminSection, setAdminSection] = useState<AdminSection>(() => initialAdminSection(window.location.search));
  const required = adminSectionSources(adminSection, monetixMarket);
  const enabled = (source: typeof required[number]) => userQuery.data?.role === 'admin' && required.includes(source);
  const dashboard = useGetQtoneAdminDashboard({ query: { enabled: enabled('dashboard'), queryKey: getGetQtoneAdminDashboardQueryKey() } });
  const creators = useListQtoneAdminCreators({}, { query: { enabled: enabled('creators'), queryKey: getListQtoneAdminCreatorsQueryKey({}) } });
  const creatorAudit = useListQtoneAdminAudit({ entityType: 'creator' }, { query: { enabled: enabled('audit'), queryKey: getListQtoneAdminAuditQueryKey({ entityType: 'creator' }) } });
  const queue = useListQtoneAdminContent({ status: 'pending_review' }, { query: { enabled: enabled('queue'), queryKey: getListQtoneAdminContentQueryKey({ status: 'pending_review' }) } });
  const rules = useListQtoneMarketRules({ query: { enabled: enabled('rules'), queryKey: getListQtoneMarketRulesQueryKey() } });
  const updateCreator = useUpdateQtoneCreatorStatus();
  const review = useReviewQtoneContent();
  const saveRules = useSaveQtoneMarketRules();
  const [marketDrafts, setMarketDrafts] = useState<Record<string, QtoneMarketRuleInput>>({});
  const [newMarket, setNewMarket] = useState<QtoneMarketRuleInput>({
    countryCode: '',
    countryName: '',
    currencyCode: '',
    paymentProvider: 'not_configured',
    paymentsEnabled: false,
    customerSavingsBps: 0,
    creatorPoolBps: 200,
    qtoneRevenueBps: 0,
  });
  const [reviewNote, setReviewNote] = useState<Record<string, string>>({});
  const [creatorReason, setCreatorReason] = useState<Record<string, string>>({});
  const [creatorSearch, setCreatorSearch] = useState(() => new URLSearchParams(window.location.search).get('creator') ?? '');
  const [profileCreatorId, setProfileCreatorId] = useState<string | null>(null);
  const [creatorAccessEmail, setCreatorAccessEmail] = useState('');
  const [adminPublicPost, setAdminPublicPost] = useState({ url: '', title: '', contentType: 'video' as 'video' | 'image' });
  const shareAdminPost = useShareQtoneAdminExternalPost();
  const [profileDraft, setProfileDraft] = useState<QtoneCreatorStatusInputProfile | null>(null);
  const [profileEditNote, setProfileEditNote] = useState('');
  const [adminNotice, setAdminNotice] = useState('');
  const authorized = userQuery.data?.signedIn && userQuery.data.role === 'admin';
  if (userQuery.isLoading) return <PageFrame><Loading label="Verifying administrator access"/></PageFrame>;
  if (userQuery.isError) return <PageFrame><Failure retry={() => userQuery.refetch()} label="Administrator access could not be verified."/></PageFrame>;
  if (!authorized) return <PageFrame><section className="central-operator" aria-label="Administrator sign-in"><header className="central-operator__heading"><h2>Administrator sign-in</h2></header><Link href="/admin/login" className="button button-outline small-button" data-testid="link-private-admin-login">Open admin sign-in <ShieldCheck size={16}/></Link><details className="central-operator__details"><summary>Details</summary><p>Only approved administrator emails can sign in. Confirm the email code to continue.</p></details></section></PageFrame>;
  const moderateCreator = (id: string, currentStatus: 'pending_approval' | 'active' | 'suspended' | 'permanently_blocked', action: 'warning' | 'suspend' | 'permanently_block' | 'restore') => {
    const note = creatorReason[id]?.trim() ?? '';
    if (note.length < 4) { setAdminNotice('Add a clear moderation reason before taking action.'); return; }
    if (action === 'permanently_block' && !window.confirm('Permanently block this creator? Their public profile and content will be hidden.')) return;
    const status = action === 'warning' ? currentStatus : action === 'suspend' ? 'suspended' : action === 'permanently_block' ? 'permanently_blocked' : 'active';
    updateCreator.mutate({ creatorId: id, data: { status, note, moderationAction: action } }, {
      onSuccess: () => {
        setCreatorReason({ ...creatorReason, [id]: '' });
        setAdminNotice(action === 'warning' ? 'Warning recorded.' : 'Creator moderation action saved.');
        qc.invalidateQueries({ queryKey: getListQtoneAdminCreatorsQueryKey() });
        qc.invalidateQueries({ queryKey: getGetQtoneAdminDashboardQueryKey() });
        qc.invalidateQueries({ queryKey: ['/api/qtone/admin/audit'] });
      },
      onError: () => setAdminNotice('Creator moderation action could not be saved.'),
    });
  };
  const openCreatorProfile = (creator: NonNullable<typeof creators.data>[number]) => {
    setCreatorAccessEmail('');
    setAdminPublicPost({ url: '', title: '', contentType: 'video' });
    setProfileCreatorId(creator.id);
    setProfileDraft({
      handle: creator.handle,
      displayName: creator.displayName,
      bio: creator.bio,
      countryCode: creator.countryCode,
      primaryCategory: creator.primaryCategory,
      avatarUrl: creator.avatarUrl,
      socialLinks: creator.socialLinks,
    });
    setProfileEditNote('');
  };
  const saveCreatorProfile = (event: FormEvent) => {
    event.preventDefault();
    const creator = creators.data?.find(item => item.id === profileCreatorId);
    if (!creator || !profileDraft) return;
    if (profileEditNote.trim().length < 4) {
      setAdminNotice('Add a clear reason for this profile change.');
      return;
    }
    updateCreator.mutate({
      creatorId: creator.id,
      data: { status: creator.status, note: profileEditNote.trim(), profile: profileDraft },
    }, {
      onSuccess: () => {
        setAdminNotice(`@${profileDraft.handle} profile updated and recorded in the admin audit log.`);
        setProfileCreatorId(null);
        setProfileDraft(null);
        setProfileEditNote('');
        qc.invalidateQueries({ queryKey: getListQtoneAdminCreatorsQueryKey() });
        qc.invalidateQueries({ queryKey: ['/api/qtone/creators'] });
      },
      onError: (error) => {
        const failure = error as { data?: { error?: string } };
        setAdminNotice(failure.data?.error ?? 'Creator profile could not be updated.');
      },
    });
  };
  const updateCreatorSocialLink = (index: number, patch: Partial<NonNullable<typeof profileDraft>['socialLinks'][number]>) => {
    setProfileDraft(current => current ? {
      ...current,
      socialLinks: current.socialLinks.map((link, linkIndex) => linkIndex === index ? { ...link, ...patch } : link),
    } : current);
  };
  const addCreatorSocialLink = () => setProfileDraft(current => current && current.socialLinks.length < 10
    ? { ...current, socialLinks: [...current.socialLinks, { platform: 'youtube', url: '' }] }
    : current);
  const toggleCreatorVerification = (creator: NonNullable<typeof creators.data>[number]) => {
    const note = window.prompt(
      creator.isVerified ? 'Reason for removing this verification badge:' : 'Reason for verifying this creator:',
    )?.trim() ?? '';
    if (note.length < 4) {
      setAdminNotice('Enter a verification reason of at least four characters.');
      return;
    }
    updateCreator.mutate({
      creatorId: creator.id,
      data: { status: 'active', isVerified: !creator.isVerified, note },
    }, {
      onSuccess: () => {
        setAdminNotice(creator.isVerified ? 'Verification badge removed.' : 'Creator verified with a blue badge.');
        qc.invalidateQueries({ queryKey: getListQtoneAdminCreatorsQueryKey() });
        qc.invalidateQueries({ queryKey: ['/api/qtone/creators'] });
        qc.invalidateQueries({ queryKey: getListQtoneAdminAuditQueryKey({ entityType: 'creator' }) });
      },
      onError: () => setAdminNotice('Verification status could not be changed.'),
    });
  };
  const setReview = (contentId: string, status: 'published' | 'rejected' | 'suspended') => review.mutate({ contentId, data: { status, note: reviewNote[contentId] || '' } }, { onSuccess: () => { qc.invalidateQueries({ queryKey: getListQtoneAdminContentQueryKey() }); qc.invalidateQueries({ queryKey: getGetQtoneAdminDashboardQueryKey() }); setAdminNotice('Moderation decision saved.'); }, onError: () => setAdminNotice('Moderation decision could not be saved.') });
  const setRule = (rule: QtoneMarketRule, patch: Partial<QtoneMarketRuleInput>) => {
    const base: QtoneMarketRuleInput = { countryCode: rule.countryCode, countryName: rule.countryName, currencyCode: rule.currencyCode, paymentProvider: rule.paymentProvider, paymentsEnabled: rule.paymentsEnabled, customerSavingsBps: rule.customerSavingsBps, creatorPoolBps: rule.creatorPoolBps, qtoneRevenueBps: rule.qtoneRevenueBps };
    setMarketDrafts(previous => ({ ...previous, [rule.countryCode]: { ...base, ...previous[rule.countryCode], ...patch } }));
  };
  const marketInput = (rule: QtoneMarketRule): QtoneMarketRuleInput => marketDrafts[rule.countryCode] ?? ({
    countryCode: rule.countryCode,
    countryName: rule.countryName,
    currencyCode: rule.currencyCode,
    paymentProvider: rule.paymentProvider,
    paymentsEnabled: false,
    customerSavingsBps: rule.customerSavingsBps,
    creatorPoolBps: rule.creatorPoolBps,
    qtoneRevenueBps: rule.qtoneRevenueBps,
  });
  const refreshMarketRules = (message: string) => {
    setMarketDrafts({});
    setAdminNotice(message);
    qc.invalidateQueries({ queryKey: getListQtoneMarketRulesQueryKey() });
    qc.invalidateQueries({ queryKey: getGetQtoneAdminDashboardQueryKey() });
  };
  const saveMarketRules = () => {
    const markets = (rules.data ?? []).map(marketInput);
    saveRules.mutate({ data: { markets } }, {
      onSuccess: () => refreshMarketRules('Market rules saved.'),
      onError: () => setAdminNotice('Market rules were not saved. Check the inputs and retry.'),
    });
  };
  const addMarket = () => {
    const countryCode = newMarket.countryCode.trim().toUpperCase();
    const countryName = newMarket.countryName.trim();
    const currencyCode = newMarket.currencyCode.trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(countryCode) || countryName.length < 2 || !/^[A-Z]{3}$/.test(currencyCode)) {
      setAdminNotice('Enter a two-letter country code, country name, and three-letter currency code.');
      return;
    }
    if ((rules.data ?? []).some(rule => rule.countryCode === countryCode)) {
      setAdminNotice(`${countryCode} is already configured.`);
      return;
    }
    const markets = [...(rules.data ?? []).map(marketInput), {
      ...newMarket,
      countryCode,
      countryName,
      currencyCode,
      paymentsEnabled: false,
    }];
    saveRules.mutate({ data: { markets } }, {
      onSuccess: () => {
        setNewMarket({ countryCode: '', countryName: '', currencyCode: '', paymentProvider: 'not_configured', paymentsEnabled: false, customerSavingsBps: 0, creatorPoolBps: 200, qtoneRevenueBps: 0 });
        refreshMarketRules(`${countryName} market added.`);
      },
      onError: () => setAdminNotice('Market was not added. Check the country and currency codes.'),
    });
  };
  const issue = adminSectionIssue(adminSection, monetixMarket, { dashboard, creators, queue, audit: creatorAudit, rules });
  const d = dashboard.isError ? undefined : dashboard.data;
  const creatorList = creators.data ?? [];
  const searchText = creatorSearch.trim().toLowerCase();
  const filteredCreators = creatorList.filter(creator => !searchText ||
    [creator.displayName, creator.handle, creator.countryCode, creator.primaryCategory, creator.status]
      .some(value => value.toLowerCase().includes(searchText)));
  const sections = [
    ['overview', 'Overview', LayoutDashboard],
    ['content', 'Content views', Eye],
    ['social', 'Social posts', Share2],
    ['payments', 'Payments', CircleDollarSign],
    ['creators', 'Creators', Users],
    ['events', 'Events', CalendarDays],
    ['earnings', 'Earnings & rules', ChartNoAxesCombined],
    ['markets', 'Markets', Globe2],
    ['communications', 'Messages', MessageCircle],
    ['accounts', 'Members', UserRound],
  ] as const;
  const metrics = d ? [
    ['Creators', d.creatorCount, Users, 'creators'],
    ['Viewers', d.viewerCount, UserRound, 'overview'],
    ['Content', d.contentCount, FileVideo2, 'content'],
    ['Content views', Math.max(0, d.totalViews - d.profileViews).toLocaleString(), Eye, 'content'],
    ['Profile views', d.profileViews.toLocaleString(), CircleUserRound, 'creators'],
    ['Qualified playback views', d.qualifiedViews.toLocaleString(), Eye, 'content'],
    ['Configured markets', d.configuredMarkets, Globe2, 'markets'],
    ['Payment-ready markets', d.activePaymentMarkets, ShieldCheck, 'markets'],
  ] as const : [];
  const renderCreatorAccount = (creator: NonNullable<typeof creators.data>[number]) => {
    const editingThisCreator = profileCreatorId === creator.id && profileDraft;
    return <article className="admin-creator-account" key={creator.id} data-testid={`row-admin-creator-${creator.id}`}>
      <div className="admin-creator-account-head">
        {creator.avatarUrl ? <img className="admin-creator-avatar" src={creator.avatarUrl} alt=""/> : <div className="mini-avatar">{creator.displayName.slice(0, 1).toUpperCase()}</div>}
        <div className="admin-creator-account-main">
          <strong>{creator.displayName} {creator.isVerified && <span className="qtone-verified" aria-label="Verified creator">✓</span>}</strong>
          <span>@{creator.handle} · {creator.countryCode} · {creator.primaryCategory} · {creator.profileViews.toLocaleString()} profile views</span>
          <span className={`status-tag status-${creator.status}`}>{creator.status.replaceAll('_', ' ')}</span>
          <div className="admin-social-links">
            {creator.socialLinks.map(link => <span key={`${link.platform}-${link.url}`}>{socialProviderName(link.platform)} · saved on profile</span>)}
          </div>
        </div>
        <div className="admin-creator-account-buttons">
          {creator.status === 'active' && <Link className="button button-outline small-button" href={`/creator/${creator.handle}`}>Open public profile <ArrowUpRight size={13}/></Link>}
          <button className="button button-gold small-button" type="button" aria-expanded={profileCreatorId === creator.id} onClick={() => editingThisCreator ? (setProfileCreatorId(null), setProfileDraft(null)) : openCreatorProfile(creator)} data-testid={`button-manage-creator-${creator.id}`}><Pencil size={13}/>{editingThisCreator ? 'Close account' : 'Manage account'}</button>
        </div>
      </div>
      {creator.status === 'active' ? <div className="admin-creator-moderation">
        <button className="button button-outline small-button" onClick={() => toggleCreatorVerification(creator)} disabled={updateCreator.isPending}>{creator.isVerified ? 'Remove blue badge' : 'Give blue badge'}</button>
        <input aria-label={`Moderation reason for ${creator.displayName}`} placeholder="Reason for warning or restriction (required)" value={creatorReason[creator.id] ?? ''} onChange={event => setCreatorReason({ ...creatorReason, [creator.id]: event.target.value })}/>
        <button className="button button-outline small-button" onClick={() => moderateCreator(creator.id, 'active', 'warning')}>Warn</button>
        <button className="button button-outline small-button" onClick={() => moderateCreator(creator.id, 'active', 'suspend')} data-testid={`button-suspend-${creator.id}`}>Suspend</button>
        <button className="button button-outline small-button" onClick={() => moderateCreator(creator.id, 'active', 'permanently_block')}>Block</button>
         <button type="button" className="button button-outline small-button" onClick={() => { const u = new URL(window.location.href); u.searchParams.set('account', creator.handle); u.searchParams.set('accountType', 'creators'); window.history.replaceState(null, '', u); setAdminSection('accounts'); }} data-testid={`button-delete-entry-${creator.id}`}><Trash2 size={13}/> Delete account…</button>
      </div> : <div className="admin-creator-moderation">
        <input aria-label={`Restoration reason for ${creator.displayName}`} placeholder="Reason for restoring this account (required)" value={creatorReason[creator.id] ?? ''} onChange={event => setCreatorReason({ ...creatorReason, [creator.id]: event.target.value })}/>
        <button className="button button-outline small-button" onClick={() => moderateCreator(creator.id, creator.status, 'restore')}>{creator.status === 'pending_approval' ? 'Activate account' : 'Restore account'}</button>
      </div>}
      {editingThisCreator && <form className="admin-creator-profile-editor" onSubmit={saveCreatorProfile} data-testid={`form-manage-creator-${creator.id}`}>
        <div className="admin-creator-editor-heading"><div><div className="eyebrow">ADMIN ACCOUNT MANAGEMENT</div><h3>Edit @{creator.handle}</h3></div><span>Profile edits are recorded for accountability.</span></div>
        <div className="form-grid">
          <label className="field"><span>Public handle</span><input required minLength={2} maxLength={50} pattern={'[a-zA-Z0-9_\\-]+'} value={profileDraft.handle} onChange={event => setProfileDraft({ ...profileDraft, handle: event.target.value })}/></label>
          <label className="field"><span>Display name</span><input required minLength={2} maxLength={120} value={profileDraft.displayName} onChange={event => setProfileDraft({ ...profileDraft, displayName: event.target.value })}/></label>
          <label className="field"><span>Country code</span><input required minLength={2} maxLength={2} pattern="[A-Za-z]{2}" value={profileDraft.countryCode} onChange={event => setProfileDraft({ ...profileDraft, countryCode: event.target.value.toUpperCase() })}/></label>
          <label className="field"><span>Primary category</span><input required minLength={2} maxLength={80} value={profileDraft.primaryCategory} onChange={event => setProfileDraft({ ...profileDraft, primaryCategory: event.target.value })}/></label>
          <label className="field full-field"><span>Profile photo URL</span><input maxLength={500} value={profileDraft.avatarUrl ?? ''} onChange={event => setProfileDraft({ ...profileDraft, avatarUrl: event.target.value.trim() || null })}/></label>
          <label className="field full-field"><span>Biography</span><textarea rows={3} maxLength={1600} value={profileDraft.bio} onChange={event => setProfileDraft({ ...profileDraft, bio: event.target.value })}/></label>
          <div className="field full-field admin-creator-social-editor"><span>Official social and website links</span>
            {profileDraft.socialLinks.map((link, index) => <div className="admin-creator-social-row" key={`${index}-${link.platform}`}>
              <select aria-label={`Channel type ${index + 1}`} value={link.platform} onChange={event => updateCreatorSocialLink(index, { platform: event.target.value as typeof link.platform })}>
                {['youtube', 'instagram', 'tiktok', 'facebook', 'x', 'snapchat', 'vimeo', 'dailymotion', 'spotify', 'apple_music', 'youtube_music', 'amazon_music', 'deezer', 'soundcloud', 'tidal', 'pandora', 'audiomack', 'website', 'other'].map(platform => <option value={platform} key={platform}>{socialProviderName(platform)}</option>)}
              </select>
              <input required type="url" maxLength={500} aria-label={`Channel URL ${index + 1}`} value={link.url} onChange={event => updateCreatorSocialLink(index, { url: event.target.value })} placeholder="https://…"/>
              <button type="button" className="button button-outline small-button" aria-label={`Remove channel link ${index + 1}`} onClick={() => setProfileDraft({ ...profileDraft, socialLinks: profileDraft.socialLinks.filter((_, linkIndex) => linkIndex !== index) })}><Trash2 size={13}/></button>
            </div>)}
            <button type="button" className="button button-outline small-button" onClick={addCreatorSocialLink} disabled={profileDraft.socialLinks.length >= 20}><Plus size={13}/> Add channel link</button>
            <button type="button" className="button button-outline small-button" disabled={updateCreator.isPending || !creator.socialLinks.some(link => link.platform === 'youtube')} onClick={() => {
              updateCreator.mutate({ creatorId: creator.id, data: { status: creator.status, note: 'Administrator refreshed public YouTube channel content', refreshYoutube: true } }, {
                onSuccess: () => {
                  setAdminNotice('Public YouTube import completed. Available videos now appear on this creator’s profile.');
                  qc.invalidateQueries({ queryKey: ['/api/qtone/creators'] });
                  qc.invalidateQueries({ queryKey: getListQtoneAdminContentQueryKey() });
                },
                onError: error => setAdminNotice((error as { data?: { error?: string } }).data?.error ?? 'YouTube import could not be completed.'),
              });
            }}>Import saved YouTube channel</button>
          </div>
          <CreatorDirectoryReview handle={creator.handle}/>
          <CreatorActivityReport handle={creator.handle}/>
          <label className="field full-field"><span>Reason for admin profile change</span><input required minLength={4} maxLength={1000} value={profileEditNote} onChange={event => setProfileEditNote(event.target.value)} placeholder="Briefly explain the requested correction"/></label>
          <div className="field full-field admin-creator-social-editor"><span>Add a public post for this creator</span><small>Use an individual public YouTube, Instagram, TikTok, Facebook or X post, not the profile homepage. The official player stays inside the app where permitted.</small>
            <input type="url" aria-label="Public post URL" value={adminPublicPost.url} onChange={event => setAdminPublicPost({ ...adminPublicPost, url: event.target.value })} placeholder="https://…"/>
            <input aria-label="Public post title" value={adminPublicPost.title} maxLength={180} onChange={event => setAdminPublicPost({ ...adminPublicPost, title: event.target.value })} placeholder="Post title"/>
            <select aria-label="Public post type" value={adminPublicPost.contentType} onChange={event => setAdminPublicPost({ ...adminPublicPost, contentType: event.target.value as 'video' | 'image' })}><option value="video">Video</option><option value="image">Photo / post</option></select>
            <button type="button" className="button button-outline" disabled={shareAdminPost.isPending || adminPublicPost.title.trim().length < 2 || !adminPublicPost.url.trim()} onClick={() => shareAdminPost.mutate({ creatorId: creator.id, data: adminPublicPost }, {
              onSuccess: () => {
                setAdminNotice('Public post added to the selected creator. Eligible playback is attributed to that creator.');
                setAdminPublicPost({ url: '', title: '', contentType: 'video' });
                qc.invalidateQueries({ queryKey: ['/api/qtone/creators'] });
                qc.invalidateQueries({ queryKey: getListQtoneAdminContentQueryKey() });
              },
              onError: error => setAdminNotice((error as { data?: { error?: string } }).data?.error ?? 'Post could not be added. Use a supported individual public post URL.'),
            })}>{shareAdminPost.isPending ? 'Adding…' : 'Add post to creator'}</button>
          </div>
          <div className="field full-field"><label><span>Authorize creator sign-in email</span><input type="email" maxLength={254} value={creatorAccessEmail} onChange={event => setCreatorAccessEmail(event.target.value)} placeholder="Creator's email address"/></label><small>The email owner must verify a one-time code. This does not reveal passwords or bypass verification. Save profile changes separately.</small><button type="button" className="button button-outline" disabled={!creatorAccessEmail.trim() || updateCreator.isPending} onClick={() => {
            if (profileEditNote.trim().length < 4) { setAdminNotice('Add a reason before authorizing account access.'); return; }
            updateCreator.mutate({ creatorId: creator.id, data: { status: creator.status, note: profileEditNote.trim(), accessEmail: creatorAccessEmail.trim() } }, {
              onSuccess: () => { setAdminNotice('Email authorized. The creator can sign in with an email verification code.'); setCreatorAccessEmail(''); },
              onError: () => setAdminNotice('Email access could not be authorized. Check that it is not linked to another creator.'),
            });
          }}>Authorize email access</button></div>
          <div className="form-actions full-field"><button className="button button-gold" disabled={updateCreator.isPending}>{updateCreator.isPending ? 'Saving…' : 'Save creator account'} <Check size={14}/></button><button type="button" className="button button-outline" onClick={() => { setProfileCreatorId(null); setProfileDraft(null); }}>Cancel</button></div>
        </div>
      </form>}
    </article>;
  };
  return <PageFrame className="studio-frame"><div className="studio-title-row admin-title"><div><div className="eyebrow">{platformName} OPERATIONS</div><h1>Admin <em>console</em></h1><p>Verified role access · Market-level control</p></div><div className="verified-badge"><ShieldCheck size={17}/> API verified</div></div>
    {adminNotice && <div className="notice" data-testid="status-admin-notice"><Check size={16}/>{adminNotice}<button onClick={() => setAdminNotice('')}>×</button></div>}
     <nav className="admin-workspace-nav" aria-label="Admin dashboard sections">
       {sections.map(([id, label, Icon]) => <button type="button" aria-current={adminSection === id ? 'page' : undefined} className={adminSection === id ? 'active' : ''} onClick={() => setAdminSection(id)} key={id} data-testid={`tab-admin-${id}`}><Icon size={15}/>{label}</button>)}
     </nav>
     {metrics.length > 0 && <section className="admin-stats" data-testid="section-admin-metrics">
       {metrics.map(([label, value, Icon, destination]) => <button type="button" className="admin-metric admin-metric-button" key={label} onClick={() => setAdminSection(destination)} aria-label={`Open ${label} management`} data-testid={`metric-${label.toLowerCase().replaceAll(' ','-')}`}><Icon/><span>{label}</span><strong>{value}</strong><small>Open report <ArrowUpRight size={12}/></small></button>)}
     </section>}
     {issue?.kind === 'loading' ? <Loading label={issue.label}/> : issue?.kind === 'error' ? <Failure retry={issue.retry} label={issue.label}/> : <>
     {adminSection === 'overview' && <section className="admin-section" id="admin-panel-overview" aria-label="Admin overview"><div className="admin-section-heading"><div><div className="eyebrow">REVIEW REQUIRED</div><h2>Content moderation <span className="count-badge">{queue.data?.length ?? 0}</span></h2></div><span className="muted-label">Pending review</span></div>
      {queue.data?.length ? queue.data.map(item => {
        const sourceEmbed = item.sourcePlatform && item.sourceUrl
          ? getQtoneSocialEmbedUrl({ provider: item.sourcePlatform, sourceUrl: item.sourceUrl, contentType: item.contentType })
          : null;
        return <div className="moderation-row" key={item.id} data-testid={`row-moderation-${item.id}`}>
          <div className="moderation-info"><span className="status-tag status-pending_review">pending review</span><h3>{item.title}</h3><span>{item.category} · {item.contentType.replace('_',' ')}</span><p>{item.description || 'No description supplied.'}</p>
            {item.sourcePlatform && <div className="moderation-source-link">Imported from {socialProviderName(item.sourcePlatform)} · {sourceEmbed ? 'official player preview available below' : 'no permitted in-app preview is available'}</div>}
            {sourceEmbed && <details className="moderation-source-preview"><summary>Preview inside {platformName}</summary><iframe src={sourceEmbed} title={`${item.title} on ${socialProviderName(item.sourcePlatform)}`} loading="lazy" sandbox="allow-scripts allow-same-origin allow-presentation" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"/></details>}
          </div>
          <div className="moderation-controls"><input placeholder="Optional moderation note" value={reviewNote[item.id] ?? ''} onChange={e => setReviewNote({ ...reviewNote, [item.id]: e.target.value })} data-testid={`input-review-note-${item.id}`}/><div><button className="button button-gold" onClick={() => setReview(item.id, 'published')} data-testid={`button-approve-${item.id}`}>Approve</button><button className="button button-outline" onClick={() => setReview(item.id, 'rejected')} data-testid={`button-reject-${item.id}`}>Reject</button></div></div>
        </div>;
      }) : <Empty title="Nothing waiting for review." body="Submitted content will appear here for moderation."/>}
     </section>}
     {adminSection === 'content' && <div id="admin-panel-content" aria-label="Content views report"><AdminContentViews/></div>}
     {adminSection === 'social' && <div id="admin-panel-social" aria-label="Social publishing report"><AdminAyrshareDashboard/></div>}
     {adminSection === 'payments' && <div id="admin-panel-payments" aria-label="Utility payments report"><AdminUtilityPayments/><AdminRraPanel monetix={monetixMarket}/>{monetixMarket && <><AdminMonetixCashback/><AdminMonetixEjoheza/><AdminMonetixUtilityChannels/><AdminMonetixChatCopy/></>}</div>}
      {adminSection === 'communications' && <div id="admin-panel-communications"><AdminCommunications/></div>}
         {adminSection === 'accounts' && <div id="admin-panel-accounts"><AdminAccounts monetix={monetixMarket} selfId={userQuery.data?.memberId ?? null} initialQuery={new URLSearchParams(window.location.search).get('account') ?? ''} initialType={new URLSearchParams(window.location.search).get('accountType') === 'creators' ? 'creators' : 'members'}/></div>}
      {adminSection === 'creators' && <section className="admin-section" id="admin-panel-creators" aria-label="Creator management">
        <AdminDiscovery/>
        <div className="admin-section-heading"><div><div className="eyebrow">CREATOR ACCOUNTS</div><h2>Creator management</h2><p>View every creator profile, edit public details, and manage account safety. Sign-in credentials remain private.</p></div><span className="muted-label">{creatorList.length} total accounts · <button type="button" className="text-button" onClick={() => setAdminSection('accounts')} data-testid="button-open-admin-accounts">Delete an account in Accounts</button></span></div>
        <label className="admin-creator-search"><Search size={16}/><input type="search" value={creatorSearch} onChange={event => setCreatorSearch(event.target.value)} placeholder="Search name, @handle, country, category or status" aria-label="Search all creator accounts" data-testid="input-admin-creator-search"/></label>
        {filteredCreators.length ? <div className="admin-creators-list">{filteredCreators.map(renderCreatorAccount)}</div> : <Empty title={creatorList.length ? 'No creators match this search.' : 'No creator accounts yet.'} body={creatorList.length ? 'Try a name, handle, country, category or status.' : 'New creator profiles will appear here after signup.'}/>}
        <div className="finance-list"><h3 className="subsection-title">Recent creator admin actions</h3>{creatorAudit.isError && <div role="alert"><p>Audit history could not be loaded. Creator management remains available.</p><button className="text-button" onClick={() => creatorAudit.refetch()}>Retry audit history</button></div>}{creatorAudit.data?.slice(0,15).map(entry => <div className="finance-row" key={entry.id}><div><strong>{entry.action}</strong><span>Creator {entry.entityId} · {new Date(entry.createdAt).toLocaleString()}</span></div><span>{entry.note}</span></div>)}</div>
      </section>}
     {adminSection === 'events' && <div id="admin-panel-events" aria-label="Event management"><AdminEvents/></div>}
     {adminSection === 'earnings' && <div id="admin-panel-earnings" aria-label="Creator earnings and reward rules">{monetixMarket ? <AdminMonetixMonthlyRevenue/> : <AdminFinance/>}</div>}
      {adminSection === 'markets' && monetixMarket && <section className="admin-section form-panel" id="admin-panel-markets"><h2>Monetix payment management</h2><p>Monetix collections are managed separately from Rwanda utility markets.</p><div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '1rem' }}><Link href="/admin/monthly-revenue" className="button button-gold" data-testid="link-admin-monthly-revenue">Open monthly revenue</Link><Link href="/admin/whatsapp" className="button button-outline" data-testid="link-admin-whatsapp-requests">WhatsApp number requests</Link><Link href="/admin/payment-api" className="button button-outline">Open API oversight</Link><Link href="/access" className="text-button">View access payment options</Link></div></section>}
     {adminSection === 'markets' && !monetixMarket && rules.isLoading && <Loading label="Loading market settings"/>}
     {adminSection === 'markets' && !monetixMarket && rules.isError && <Failure retry={() => rules.refetch()} label="Market settings could not be loaded. Other admin sections remain available."/>}
     {adminSection === 'markets' && !monetixMarket && rules.isSuccess && <section className="admin-section market-section" id="admin-panel-markets" aria-label="Market and payment readiness"><div className="admin-section-heading"><div><div className="eyebrow">GLOBAL CONFIGURATION</div><h2>Markets & payment readiness</h2><p>Shares are configurable proposal defaults—not finalized or enabled terms.</p></div><button className="button button-gold" onClick={saveMarketRules} disabled={saveRules.isPending} data-testid="button-save-market-rules">{saveRules.isPending ? 'Saving…' : 'Save market rules'} <Check size={15}/></button></div>
       <div className="proposal-ribbon"><AlertCircle size={17}/><span>Member-access distributions follow the active admin-approved policy. Utility commissions and any creator contribution follow the OTP-approved payment policy. Historical earnings stay preserved. Admins can adjust market and product rules; estimates do not transfer funds.</span></div>
      <div className="market-add-form" data-testid="form-add-market">
        <div><div className="eyebrow">ADD A COUNTRY</div><strong>Set its currency and intended provider</strong></div>
        <label className="field"><span>Country name</span><input value={newMarket.countryName} maxLength={100} onChange={e => setNewMarket({ ...newMarket, countryName: e.target.value })} placeholder="e.g. Rwanda" data-testid="input-new-market-name"/></label>
        <label className="field"><span>Country code</span><input value={newMarket.countryCode} maxLength={2} onChange={e => setNewMarket({ ...newMarket, countryCode: e.target.value.toUpperCase() })} placeholder="RW" data-testid="input-new-market-code"/></label>
        <label className="field"><span>Currency code</span><input value={newMarket.currencyCode} maxLength={3} onChange={e => setNewMarket({ ...newMarket, currencyCode: e.target.value.toUpperCase() })} placeholder="RWF" data-testid="input-new-market-currency"/></label>
        <label className="field"><span>Planned provider</span><select value={newMarket.paymentProvider} onChange={e => setNewMarket({ ...newMarket, paymentProvider: e.target.value as QtoneMarketRuleInput['paymentProvider'] })} data-testid="select-new-market-provider"><option value="not_configured">Not configured</option><option value="besoft">BeSoft (not connected)</option><option value="stripe">Stripe (not connected)</option><option value="custom">Other provider</option></select></label>
        <button className="button button-outline" onClick={addMarket} disabled={saveRules.isPending} data-testid="button-add-market">{saveRules.isPending ? 'Saving…' : 'Add market'} <Plus size={15}/></button>
      </div>
      {rules.data?.length ? <div className="market-table-wrap"><table className="market-table"><thead><tr><th>Market</th><th>Currency</th><th>Provider readiness</th><th>Payments</th><th>Customer</th><th>Creator pool</th><th>{platformName}</th></tr></thead><tbody>{rules.data.map(rule => {
        const draft = marketDrafts[rule.countryCode];
        const values = draft ?? { customerSavingsBps: rule.customerSavingsBps, creatorPoolBps: rule.creatorPoolBps, qtoneRevenueBps: rule.qtoneRevenueBps };
        const provider = draft?.paymentProvider ?? rule.paymentProvider;
        return <tr key={rule.countryCode} data-testid={`row-market-${rule.countryCode}`}><td><strong>{draft?.countryName ?? rule.countryName}</strong><small>{rule.countryCode}</small></td><td><input value={draft?.currencyCode ?? rule.currencyCode} maxLength={3} onChange={e => setRule(rule, { currencyCode: e.target.value.toUpperCase() })} data-testid={`input-currency-${rule.countryCode}`}/></td><td><span className="provider-state" data-testid={`status-provider-${rule.countryCode}`}><span/>Awaiting provider verification</span><select value={provider} onChange={e => setRule(rule, { paymentProvider: e.target.value as QtoneMarketRuleInput['paymentProvider'] })} data-testid={`select-provider-${rule.countryCode}`}><option value="not_configured">Not configured</option><option value="besoft">BeSoft (not connected)</option><option value="stripe">Stripe (not connected)</option><option value="custom">Other provider</option></select></td><td><label className="switch-label"><input type="checkbox" checked={false} disabled title="Checkout remains off until a real provider is integrated and verified." data-testid={`toggle-payments-${rule.countryCode}`}/><span>Off</span></label></td>{(['customerSavingsBps','creatorPoolBps','qtoneRevenueBps'] as const).map(k => <td key={k}><div className="bps-field"><input type="number" min={0} max={10000} value={values[k]} onChange={e => setRule(rule, { [k]: Number(e.target.value) })} data-testid={`input-${k}-${rule.countryCode}`}/><span>bps</span></div><small>{(values[k] / 100).toFixed(2)}% proposal</small></td>)}</tr>;
      })}</tbody></table></div> : <Empty title="No market rules returned." body="Country and currency settings will appear when market rules are configured."/>}
      <div className="payment-disclaimer"><LockKeyhole size={17}/><div><strong>Payment providers are not activated by this screen.</strong><span>Provider credentials and country integrations are not configured here. Bundle checkout remains unavailable until the server confirms readiness and entitlement.</span></div></div>
     </section>}
     {adminSection === 'creators' && userQuery.data?.role === 'admin' && !monetixMarket && <AdminCreatorTools/>}
     {adminSection === 'creators' && monetixMarket && <p className="notice">Creator profiles can be managed above. Rwanda-only fee and invitation tools are not used for Monetix accounts.</p>}
     </>}
  </PageFrame>;
}

function PlatformLivePage() {
  const preview = usePreviewSession();
  const streams = useListQtoneLiveStreams({ query: { queryKey: getListQtoneLiveStreamsQueryKey(), refetchInterval: 30_000 } });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  return <PageFrame>
    <div className="eyebrow live-navigation">{platformName} LIVE</div>
    <h1>Live creators, radio &amp; TV</h1>
    <LiveNowSection streams={streams.data ?? []} selectedId={selectedId} onSelect={setSelectedId} isLoading={streams.isLoading} isError={streams.isError}/>
    {monetixMarket && <section className="form-panel"><h2><Radio size={22}/> Radio &amp; television</h2>
      <p>Radio is included with your membership. Enjoy a three-minute free preview.</p>
      <BroadcastChannels canPlay={preview.canPlay} accessOptions={preview.state === null ? <p>Checking access…</p> : <AccessPaymentOptions/>}/>
    </section>}
  </PageFrame>;
}

function BroadcasterPage({ slug }: { slug: string }) {
  const preview = usePreviewSession();
  if (!monetixMarket) return <NotFound/>;
  return <PageFrame><Link href="/live" className="back-link">← All live broadcasts</Link><h1>Broadcaster profile</h1>
    <BroadcastChannels stationSlug={slug} canPlay={preview.canPlay} accessOptions={preview.state === null ? <p>Checking access…</p> : <AccessPaymentOptions/>}/>
    <p>Manage your broadcaster profile, posts and social channels from your creator account.</p><Link href="/studio" className="button button-gold">Open Creator Studio</Link>
  </PageFrame>;
}

function AppRoutes() {
  const [location] = useLocation();
  useEffect(() => {
    if (window.parent === window) return;
    try {
      if (window.parent.location.origin === window.location.origin) {
        window.parent.postMessage({ type: 'qtone:route', path: location }, window.location.origin);
      }
    } catch {
      // Cross-origin parents are intentionally not notified.
    }
  }, [location]);
  return <Shell><ErrorBoundary resetKey={location}><PhoneRequiredGate disabled={monetixMarket}><Switch>
    <Route path="/brochure"><PageFrame><BrochurePage monetix={monetixMarket}/></PageFrame></Route>
    <Route path="/terms" component={TermsPage}/>
    <Route path="/privacy" component={PrivacyPage}/>
    <Route path="/data-deletion" component={DataDeletionPage}/>
    <Route path="/access" component={CardAccessRoute}/>
    <Route path="/">{null}</Route>
    <Route path="/creator/:handle">{params => <CreatorPage handle={params.handle}/>}</Route>
    <Route path="/content/:id">{params => <ContentPage key={params.id} id={params.id}/>}</Route>
    <Route path="/events" component={EventsPage}/>
    <Route path="/live-game" component={MainLiveGamePage}/>
    <Route path="/football" component={FootballRoute}/>
    <Route path="/live" component={PlatformLivePage}/>
    <Route path="/broadcaster/:slug">{params => <BroadcasterPage slug={params.slug}/>}</Route>
    <Route path="/r/:receiptId">{params => <CompactUtilityReceipt receiptId={params.receiptId}/>}</Route>
    <Route path="/utilities"><SharedUtilityReceiptEntry><PageFrame><UtilitiesPage/></PageFrame></SharedUtilityReceiptEntry></Route>
    <Route path="/event/:eventId">{params => <EventDetailPage eventId={params.eventId}/>}</Route>
    <Route path="/dashboard"><PageFrame><MemberDashboardPage/></PageFrame></Route>
    <Route path="/account"><MemberProfileSettings/></Route>
    <Route path="/creator-login"><CreatorLogin/></Route>
    <Route path="/sign-in/*?"><CreatorLogin/></Route>
    <Route path="/sign-up/*?"><CreatorLogin initialMode="create"/></Route>
    <Route path="/admin/google-sign-in/*?"><AuthPage mode="sign-in"/></Route>
    <Route path="/admin/google-sign-up/*?"><AuthPage mode="sign-up"/></Route>
    <Route path="/studio">{() => <Studio/>}</Route>
    {monetixMarket && <Route path="/studio/whatsapp"><PageFrame><Link href="/studio" className="text-button">← Creator Studio</Link><MonetixWhatsAppCreatorPage/></PageFrame></Route>}
    <Route path="/studio/radio"><PageFrame><Link href="/studio" className="text-button">← Creator Studio</Link><RadioStudioPanel/></PageFrame></Route>
    <Route path="/studio/:quickAction">{params => ['post', 'upload', 'photo', 'video', 'live'].includes(params.quickAction)
      ? <Studio quickAction={params.quickAction}/>
      : <NotFound/>}</Route>
    <Route path="/communications" component={CreatorCommunicationsPage}/>
    <Route path="/messages" component={MessagesPage}/>
    <Route path="/payment-api" component={CreatorApiPortalPage}/>
    <Route path="/admin/payment-api" component={AdminCreatorApiPage}/>
    {monetixMarket && <Route path="/admin/monthly-revenue"><PageFrame><Link href="/admin" className="text-button">Back to admin</Link><AdminMonetixMonthlyRevenue/></PageFrame></Route>}
    {monetixMarket && <Route path="/admin/whatsapp"><PageFrame><Link href="/admin" className="text-button">Back to admin</Link><MonetixWhatsAppAdminPage/></PageFrame></Route>}
    <Route path="/admin/login" component={AdminLogin}/>
    <Route path="/admin" component={Admin}/>
    <Route component={NotFound}/>
  </Switch></PhoneRequiredGate></ErrorBoundary></Shell>;
}

function ClerkRoutes() {
  const [, setLocation] = useLocation();
  const app = <QueryClientProvider client={queryClient}>{key && <ClerkSessionCacheSync/>}<TooltipProvider><PreviewSessionProvider><AppRoutes/><Toaster/></PreviewSessionProvider></TooltipProvider></QueryClientProvider>;
  return key ? <ClerkProvider
    publishableKey={key}
    proxyUrl={clerkProxyUrl}
    signInUrl={`${basePath}/admin/google-sign-in`}
    signUpUrl={`${basePath}/admin/google-sign-up`}
    routerPush={to => setLocation(stripBase(to))}
    routerReplace={to => setLocation(stripBase(to), { replace: true })}
    localization={{
      signIn: {
        start: { subtitle: `Continue to ${platformName}` },
        emailCode: { title: 'Check your email', subtitle: `Enter your verification code to continue to ${platformName}.` },
        password: { subtitle: `Enter your password to continue to ${platformName}.` },
        alternativeMethods: { subtitle: `Choose another way to sign in to ${platformName}.` },
      },
      signUp: {
        start: { subtitle: `Create your ${platformName} account` },
        emailCode: { subtitle: `Verify your email to join ${platformName}.` },
      },
    }}
    appearance={{
      variables: {
        colorPrimary: monetixMarket ? '#0f5a43' : '#6b2839',
        colorBackground: monetixMarket ? '#0c3c2d' : '#fbf7f0',
        ...(monetixMarket ? {
          colorForeground: '#ffffff',
          colorMutedForeground: '#ffffff',
          colorPrimaryForeground: '#ffffff',
          colorInput: '#082e23',
          colorInputForeground: '#ffffff',
          colorBorder: '#ffffff80',
          colorText: '#ffffff',
          colorTextSecondary: '#ffffff',
          colorTextOnPrimaryBackground: '#ffffff',
          colorInputText: '#ffffff',
          colorInputBackground: '#082e23',
        } : {}),
        borderRadius: '0.75rem',
      },
      options: { logoImageUrl: `${window.location.origin}${platformLogo}`, logoLinkUrl: basePath || '/' },
      elements: {
        headerTitle: 'qtone-auth-title-hidden',
        rootBox: { width: '100%', maxWidth: '100%', minWidth: 0 },
        cardBox: { width: '100%', maxWidth: '100%', minWidth: 0 },
        card: { width: '100%', maxWidth: '100%', minWidth: 0, boxSizing: 'border-box', padding: '20px 14px', boxShadow: 'none' },
      },
    }}
  >{app}</ClerkProvider> : app;
}

function usePlatformLocation(): ReturnType<typeof useBrowserLocation> {
  const [location, navigate] = useBrowserLocation();
  const navigateInPlatform = useCallback<typeof navigate>((to, options) => {
    if (previewMonetix) {
      const next = new URL(to, window.location.origin);
      next.searchParams.set('platform', 'monetix');
      navigate(`${next.pathname}${next.search}${next.hash}`, options);
    } else {
      navigate(to, options);
    }
  }, [navigate]);
  return [location, navigateInPlatform];
}

function App() {
  return <WouterRouter base={basePath} hook={usePlatformLocation}><ClerkRoutes/></WouterRouter>;
}

export default App;

const apiErrorText = (...args: Parameters<typeof apiErrorTextRaw>): string => brandText(apiErrorTextRaw(...args));
