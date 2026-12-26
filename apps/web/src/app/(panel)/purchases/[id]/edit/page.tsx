import { PurchaseFormScreen } from '@/features/purchases/components/PurchaseForm';

export default async function EditPurchasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PurchaseFormScreen id={id} />;
}
