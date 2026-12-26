import { PurchaseViewScreen } from '@/features/purchases/components/PurchaseView';

export default async function PurchasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PurchaseViewScreen id={id} />;
}
