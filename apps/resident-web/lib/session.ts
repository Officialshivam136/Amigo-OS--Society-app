import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { cookieNames } from '@amigo/web-core/server';
import { APP_NAME } from './auth';

/** Cheap gate for server layouts: no session cookie means go to login. The API still validates every request. */
export async function requireSession() {
  const jar = await cookies();
  const names = cookieNames(APP_NAME);
  if (!jar.get(names.refresh) && !jar.get(names.access)) redirect('/login');
}
