import Link from 'next/link';
import { Icon } from '@amigo/ui';
import { getT } from '@amigo/web-core/i18n-server';

/** Slim app bar. Sign-out lives on the profile screen. */
export async function Header() {
  const t = await getT();
  return (
    <header className="topbar">
      <div className="topbar-inner" style={{ maxWidth: 480 }}>
        <Link href="/" className="brand">
          Amigo
        </Link>
        <span className="grow" />
        <Link href="/help" className="help-link">
          <Icon name="help" size={20} />
          {t('Help')}
        </Link>
        <Link href="/profile" className="avatar-link" aria-label={t('Profile')}>
          <Icon name="user" size={22} />
        </Link>
      </div>
    </header>
  );
}
