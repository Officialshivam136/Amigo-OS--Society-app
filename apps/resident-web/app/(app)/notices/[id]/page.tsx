import { NoticeDetail } from '@/components/notices';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <NoticeDetail id={(await params).id} />;
}
