import { useInfiniteQuery } from "@tanstack/react-query";
import {
  getGetQtoneDiscoveryQueryKey,
  getQtoneDiscovery,
  type GetQtoneDiscoveryParams,
} from "@workspace/api-client-react";

/** Paged creator discovery that keeps older public posts reachable while scrolling. */
export function useDiscoveryFeed(params: GetQtoneDiscoveryParams) {
  const query = useInfiniteQuery({
    queryKey: [...getGetQtoneDiscoveryQueryKey(params), "pages"] as const,
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      getQtoneDiscovery({ ...params, offset: pageParam }, { signal }),
    getNextPageParam: (lastPage, pages) => lastPage.hasMore
      ? pages.reduce((offset, page) => offset + page.content.length, 0)
      : undefined,
    staleTime: 20_000,
  });

  const pages = query.data?.pages;
  const seenContent = new Set<string>();
  const content = pages?.flatMap(page => page.content).filter(item => {
    if (seenContent.has(item.id)) return false;
    seenContent.add(item.id);
    return true;
  }) ?? [];

  return {
    ...query,
    data: pages?.length
      ? { ...pages[0], content, hasMore: pages.at(-1)!.hasMore }
      : undefined,
  };
}
