import { useInfiniteQuery } from '@tanstack/react-query';
import { getQtoneCreator } from '@workspace/api-client-react';

/** Keep creator browsing inside QTONE without limiting a channel to its first 48 posts. */
export function useCreatorCatalog(handle: string, canOpen = true) {
  const query = useInfiniteQuery({
    queryKey: ['/api/qtone/creators', handle, 'catalog'],
    enabled: Boolean(handle) && canOpen,
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => getQtoneCreator(handle, { offset: pageParam }, { signal }),
    getNextPageParam: (lastPage, pages) => lastPage.hasMore
      ? pages.reduce((count, page) => count + page.content.length, 0)
      : undefined,
    staleTime: 20_000,
  });
  const pages = query.data?.pages;
  const seen = new Set<string>();
  const content = pages?.flatMap(page => page.content).filter(item => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  }) ?? [];
  return {
    ...query,
    data: pages?.length ? {
      creator: pages[0].creator,
      content,
      connectionStates: pages[0].connectionStates,
      instagramConnectionState: pages[0].instagramConnectionState,
    } : undefined,
  };
}
