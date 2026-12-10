import { ServiceProviderView } from '@/components/service-provider';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <ServiceProviderView id={(await params).id} />;
}
