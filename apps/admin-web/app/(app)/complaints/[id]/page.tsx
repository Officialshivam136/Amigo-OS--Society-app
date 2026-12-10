import { ComplaintDetailView } from '@/components/complaint-detail';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <ComplaintDetailView id={(await params).id} />;
}
