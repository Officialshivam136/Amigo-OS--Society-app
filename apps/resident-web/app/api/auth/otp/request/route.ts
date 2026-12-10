import type { NextRequest } from 'next/server';
import { routes } from '@/lib/auth';

export const POST = (req: NextRequest) => routes.otpRequest(req);
