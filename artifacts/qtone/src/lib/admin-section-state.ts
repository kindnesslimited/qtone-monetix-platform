export type AdminSection = 'overview' | 'content' | 'social' | 'payments' | 'creators' | 'events' | 'earnings' | 'markets' | 'communications' | 'accounts';
type Source = 'dashboard' | 'creators' | 'queue' | 'audit' | 'rules';
type QueryState = { isError: boolean; isLoading: boolean; error: unknown; refetch: () => unknown };

export function initialAdminSection(search: string): AdminSection {
  const params = new URLSearchParams(search);
  const section = params.get('section');
  if (section && ['overview', 'content', 'social', 'payments', 'creators', 'events', 'earnings', 'markets', 'communications', 'accounts'].includes(section)) {
    return section as AdminSection;
  }
  return params.has('creator') ? 'creators' : 'overview';
}

export function adminSectionSources(section: AdminSection, monetix: boolean): Source[] {
  if (section === 'overview') return ['dashboard', 'queue'];
  if (section === 'creators') return ['creators', 'audit'];
  if (section === 'markets' && !monetix) return ['rules'];
  return [];
}

const labels: Record<Source, string> = {
  dashboard: 'Administrator overview',
  creators: 'Creator accounts',
  queue: 'Content review queue',
  audit: 'Creator audit',
  rules: 'Market rules',
};

export function adminSectionIssue(section: AdminSection, monetix: boolean, queries: Record<Source, QueryState>) {
  const sources = adminSectionSources(section, monetix);
  const failed = sources.find(source => queries[source].isError);
  if (failed) {
    const error = queries[failed].error as { status?: unknown } | null;
    const status = typeof error?.status === 'number' ? ` (HTTP ${error.status})` : '';
    return { kind: 'error' as const, label: `${labels[failed]} could not be loaded${status}. Other administrator sections remain available.`,
      retry: () => { sources.forEach(source => { void queries[source].refetch(); }); } };
  }
  const loading = sources.find(source => queries[source].isLoading);
  return loading ? { kind: 'loading' as const, label: `Loading ${labels[loading].toLowerCase()}`, retry: () => {} } : null;
}
