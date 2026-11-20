import type { QueryClient } from '@tanstack/react-query';
import { getGetQtoneCurrentUserQueryKey, type QtoneCurrentUser } from '@workspace/api-client-react';
import { toast } from '@/hooks/use-toast';

/** Keep active navigation observers attached, unlike clearing the entire QueryClient. */
export async function applyAuthenticatedSession(client: QueryClient, user: QtoneCurrentUser) {
  const key = getGetQtoneCurrentUserQueryKey();
  await client.cancelQueries();
  client.removeQueries({ predicate: query => query.queryKey[0] !== key[0] && query.getObserversCount() === 0 });
  client.setQueryData(key, user);
  void client.invalidateQueries({ predicate: query => query.queryKey[0] !== key[0] });
  window.dispatchEvent(new Event('qtone:access-updated'));
  toast({
    title: 'Signed in successfully',
    description: 'Your account is ready. You can continue.',
    duration: 7000,
  });
}
