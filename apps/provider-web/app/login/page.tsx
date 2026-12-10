import { LoginForm } from '@amigo/web-core/client';
import { getDemoLogin } from '@amigo/web-core/server';

export default async function LoginPage() {
  const demo = await getDemoLogin('provider');
  return (
    <LoginForm
      title="Amigo Jobs"
      subtitle="See the jobs societies give you, send your price and mark work done."
      icon="/icon.svg"
      demo={demo}
      installHref="/install"
    />
  );
}
