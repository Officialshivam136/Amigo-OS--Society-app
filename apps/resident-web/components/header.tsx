import Link from 'next/link';
import { Icon } from '@amigo/ui';

/** Slim app bar. Sign-out lives on the profile screen. */
export function Header() {
  return (
    <header className="topbar">
      <div className="topbar-inner" style={{ maxWidth: 480 }}>
        <Link href="/" className="brand">
          Amigo
        </Link>
        <span className="grow" />
        <Link href="/help" className="help-link">
          <Icon name="help" size={20} />
          Help
        </Link>
        <Link href="/profile" className="avatar-link" aria-label="Profile">
          <Icon name="user" size={22} />
        </Link>
      </div>
    </header>
  );
}
