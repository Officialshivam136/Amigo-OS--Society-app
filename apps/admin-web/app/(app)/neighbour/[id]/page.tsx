import { NeighbourCaseView } from '@/components/neighbour-case';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <NeighbourCaseView id={(await params).id} />;
}
