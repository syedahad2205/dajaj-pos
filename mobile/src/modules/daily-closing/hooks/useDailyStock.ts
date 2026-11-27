/**
 * Stock & Shawarmas data for one day.
 *   GET   /api/mobile/v1/finance/closing/{date}/stock
 *   PATCH /api/mobile/v1/finance/closing/{date}/stock   (whole table each time)
 *
 * Saving: online → PATCH now; offline → enqueue 'updateStock' (replayed by
 * QueueProcessor, which caches the returned view under ['dailyStock', date]).
 * Because every save carries the full table, an older queued save can never
 * overwrite a newer one with partial data.
 */
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { apiCall } from '@/core/api/apiClient';
import { enqueue } from '@/core/offline/mutationQueue';
import { useConnectivityStore } from '@/core/connectivity/useConnectivityStore';
import { getFirebaseAuth } from '@/core/firebase/firebaseClient';
import { getDeviceId, APP_VERSION } from '@/core/diagnostics/deviceInfo';
import type { DailyClosingStockView, StockPayload } from '@/modules/daily-closing/stock';

async function idToken(): Promise<string> {
  const auth = getFirebaseAuth();
  let user = auth.currentUser;
  if (!user) {
    user = await new Promise((resolve) => {
      const unsub = auth.onAuthStateChanged((u) => {
        unsub();
        resolve(u);
      });
    });
  }
  const token = await user?.getIdToken();
  if (!token) throw new Error('Not authenticated.');
  return token;
}

type StockResponse = { success: true; view: DailyClosingStockView } | { success: false; message: string };

export function useDailyStock(date: string) {
  return useQuery({
    queryKey: ['dailyStock', date],
    queryFn: async () => {
      const result = (await apiCall({ method: 'GET', path: `/finance/closing/${date}/stock`, idToken: await idToken() })) as unknown as StockResponse;
      if (!result.success) throw new Error(result.message);
      return result.view;
    },
    enabled: Boolean(date),
    staleTime: 30_000,
  });
}

export function useSaveStock(date: string) {
  const queryClient = useQueryClient();
  const { isOnline } = useConnectivityStore();
  return useMutation({
    mutationFn: async (payload: StockPayload): Promise<'saved' | 'queued'> => {
      if (!isOnline) {
        enqueue('updateStock', date, payload, { deviceId: getDeviceId(), clientVersion: APP_VERSION, isOffline: true });
        useConnectivityStore.getState().recomputeSyncStatus(true, false);
        return 'queued';
      }
      const result = (await apiCall({ method: 'PATCH', path: `/finance/closing/${date}/stock`, body: payload, idToken: await idToken() })) as unknown as StockResponse;
      if (!result.success) throw new Error(result.message);
      queryClient.setQueryData(['dailyStock', date], result.view);
      return 'saved';
    },
  });
}
