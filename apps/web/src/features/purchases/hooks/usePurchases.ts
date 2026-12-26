'use client';

import type { PurchaseDto, PurchaseInput, SupplierDto, SupplierInput } from '@edhas/contracts';
import { useQuery } from '@tanstack/react-query';
import { fetchAllPages, MAX_PAGE_SIZE } from '@/lib/api/allPages';
import { productsApi } from '@/lib/api/endpoints/fieldMasterData';
import { purchasesApi, type PurchasesQuery } from '@/lib/api/endpoints/finance';
import { authedQueryOptions } from '@/lib/query/factory';
import { keys, staleTime } from '@/lib/query/keys';
import { useApiMutation } from '@/lib/query/mutation';

export const useSuppliers = () => useQuery(authedQueryOptions({ queryKey: keys.purchases.suppliers(), fetch: purchasesApi.suppliers, staleTime: staleTime.live }));
export const usePurchaseDefaults = () => useQuery(authedQueryOptions({ queryKey: keys.purchases.defaults(), fetch: purchasesApi.defaults, staleTime: staleTime.live }));
export const usePurchases = (query: PurchasesQuery) =>
  useQuery(authedQueryOptions({ queryKey: keys.purchases.list(query), fetch: (token, signal) => purchasesApi.list(token, query, signal), staleTime: staleTime.live }));
export const usePurchase = (id: string) =>
  useQuery(authedQueryOptions({ queryKey: keys.purchases.detail(id), fetch: (token, signal) => purchasesApi.get(token, id, signal), staleTime: staleTime.live }));

/** The whole catalogue, for the product pickers. */
export const useAllProducts = () =>
  useQuery(
    authedQueryOptions({
      queryKey: keys.products.list({ page: 0 }),
      fetch: (token, signal) => fetchAllPages((page) => productsApi.list(token, { page, pageSize: MAX_PAGE_SIZE }, signal)),
      staleTime: staleTime.configuration,
    }),
  );

export function useSaveSupplier(onDone: (supplier: SupplierDto) => void) {
  return useApiMutation<{ id: string | null; body: SupplierInput & { status: SupplierDto['status'] } }, SupplierDto>({
    call: (token, { id, body }) => (id ? purchasesApi.saveSupplier(token, id, body) : purchasesApi.addSupplier(token, body)),
    invalidates: [keys.purchases.all()],
    successMessage: 'Supplier saved.',
    onSuccess: onDone,
  });
}

/** Saves the invoice, then its file if one was chosen. A failed file leaves the invoice saved and says why. */
export function useSavePurchase(onDone: (purchase: PurchaseDto) => void) {
  return useApiMutation<{ id: string | null; body: PurchaseInput; file: File | null }, PurchaseDto>({
    call: async (token, { id, body, file }) => {
      const saved = id ? await purchasesApi.update(token, id, body) : await purchasesApi.create(token, body);
      if (!file) return saved;
      const form = new FormData();
      form.append('file', file);
      try {
        return await purchasesApi.attach(token, saved.id, form);
      } catch (err) {
        const { toast } = await import('@/components/ui/toast');
        toast.error(`The invoice is saved, but the file was not attached: ${(err as Error).message}`);
        return saved;
      }
    },
    invalidates: [keys.purchases.all()],
    successMessage: 'Purchase invoice saved.',
    onSuccess: onDone,
  });
}

export function useDeletePurchase(onDone: () => void) {
  return useApiMutation<string, null>({ call: purchasesApi.remove, invalidates: [keys.purchases.all()], successMessage: 'Purchase invoice deleted.', onSuccess: onDone });
}
