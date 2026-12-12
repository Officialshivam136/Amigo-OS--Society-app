import type { Metadata } from 'next';
import { LegalDocument } from '@amigo/web-core/legal';

export const metadata: Metadata = { title: 'Privacy Policy' };

export default function Page() {
  return <LegalDocument doc="privacy" />;
}
