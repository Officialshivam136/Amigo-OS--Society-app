import type { Metadata } from 'next';
import { LegalDocument } from '@amigo/web-core/legal';

export const metadata: Metadata = { title: 'Terms of Use' };

export default function Page() {
  return <LegalDocument doc="terms" />;
}
