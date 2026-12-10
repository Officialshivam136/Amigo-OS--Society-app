import { NeighbourDetailView } from '@/components/neighbour-detail';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <NeighbourDetailView id={(await params).id} />;
}
