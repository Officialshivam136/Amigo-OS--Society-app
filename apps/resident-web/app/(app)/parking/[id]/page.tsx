import { ParkingReportDetailView } from '@/components/parking-report-detail';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <ParkingReportDetailView id={(await params).id} />;
}
