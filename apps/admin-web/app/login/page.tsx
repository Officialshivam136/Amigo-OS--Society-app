import { LoginFeatures, LoginForm } from '@amigo/web-core/client';
import { getDemoLogin } from '@amigo/web-core/server';

export default async function LoginPage() {
  const demo = await getDemoLogin('admin');
  return (
    <LoginForm
      title="Amigo Society Office"
      subtitle="Sign in with the mobile number your society registered for you."
      icon="/icon.svg"
      demo={demo}
      installHref="/install"
      aside={
        <LoginFeatures
          title="Everything the office handles, in one place"
          items={[
            {
              icon: 'requests',
              title: 'Complaints and repairs',
              text: 'Assign work, keep residents posted and see what is overdue.',
            },
            {
              icon: 'car',
              title: 'Parking and neighbour disputes',
              text: 'Each case with its photos, notes and outcome.',
            },
            {
              icon: 'wrench',
              title: 'Home services',
              text: 'Approve providers and follow every booking.',
            },
            {
              icon: 'chart',
              title: 'Notices and reports',
              text: 'Post to every resident and see how the society is doing month by month.',
            },
          ]}
        />
      }
    />
  );
}
