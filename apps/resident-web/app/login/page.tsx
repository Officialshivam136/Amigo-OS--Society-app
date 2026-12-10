import { LoginFeatures, LoginForm } from '@amigo/web-core/client';
import { getDemoLogin } from '@amigo/web-core/server';

export default async function LoginPage() {
  const demo = await getDemoLogin('resident');
  return (
    <LoginForm
      title="Amigo"
      subtitle="Your society, on your phone."
      icon="/icon.svg"
      demo={demo}
      installHref="/install"
      aside={
        <LoginFeatures
          title="What you can do with Amigo"
          items={[
            {
              icon: 'wrench',
              title: 'Report a problem',
              text: 'A leaking tap, a broken lift, a corridor light out. See who is on it and when it is fixed.',
            },
            {
              icon: 'car',
              title: 'Sort out parking',
              text: 'Someone in your spot? Report it with a photo and the office takes it from there.',
            },
            {
              icon: 'users',
              title: 'Book trusted help',
              text: 'Plumbers, electricians and cleaners your society has checked.',
            },
            {
              icon: 'megaphone',
              title: 'Read society notices',
              text: 'Water cuts, meetings and festivals, the moment the office posts them.',
            },
          ]}
        />
      }
    />
  );
}
