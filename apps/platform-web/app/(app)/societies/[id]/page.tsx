import { SocietyView } from '@/components/society';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <SocietyView id={(await params).id} />;
}
