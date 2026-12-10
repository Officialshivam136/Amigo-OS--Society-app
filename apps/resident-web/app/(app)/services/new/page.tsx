import { ServiceForm } from '@/components/service-form';

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  return <ServiceForm initialCategory={(await searchParams).category ?? ''} />;
}
