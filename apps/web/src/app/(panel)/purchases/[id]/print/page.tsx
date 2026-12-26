import { PurchasePrintScreen } from '@/features/purchases/components/PurchasePrint';

export default async function PurchasePrintPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PurchasePrintScreen id={id} />;
}
