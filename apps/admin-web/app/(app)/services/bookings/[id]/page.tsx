import { ServiceBookingView } from '@/components/service-booking';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <ServiceBookingView id={(await params).id} />;
}
