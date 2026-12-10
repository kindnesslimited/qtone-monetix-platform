import { useInfiniteQuery } from '@tanstack/react-query';
import {
  getListQtoneDiscoveryCreatorDirectoryQueryKey,
  listQtoneDiscoveryCreatorDirectory,
} from '@workspace/api-client-react';

const PAGE_SIZE = 50;

export function useCreatorDirectory({ enabled = true }: { enabled?: boolean } = {}) {
  const params = { limit: PAGE_SIZE };
  return useInfiniteQuery({
    queryKey: [...getListQtoneDiscoveryCreatorDirectoryQueryKey(params), 'all-pages'],
    queryFn: ({ pageParam, signal }) => listQtoneDiscoveryCreatorDirectory(
      { ...params, offset: pageParam },
      { signal },
    ),
    initialPageParam: 0,
    getNextPageParam: page => page.nextOffset ?? undefined,
    enabled,
    staleTime: 30_000,
  });
}
