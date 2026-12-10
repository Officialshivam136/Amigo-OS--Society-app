import { BookingDetailView } from '@/components/booking-detail';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <BookingDetailView id={(await params).id} />;
}
