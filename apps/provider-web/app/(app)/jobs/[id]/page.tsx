import { JobDetailView } from '@/components/job-detail';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <JobDetailView id={(await params).id} />;
}
