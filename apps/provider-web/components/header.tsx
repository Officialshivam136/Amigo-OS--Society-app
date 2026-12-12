import Link from 'next/link';
import { Icon } from '@amigo/ui';

/** Dark app bar. Sign-out lives on the profile screen, as in the resident app. */
export function Header() {
  return (
    <header className="topbar">
      <div className="topbar-inner" style={{ maxWidth: 480 }}>
        <Link href="/" className="brand">
          <span className="brand-mark" aria-hidden="true">
            <Icon name="wrench" size={18} />
          </span>
          Amigo Jobs
        </Link>
        <span className="grow" />
        <Link href="/profile" className="avatar-link" aria-label="Profile">
          <Icon name="user" size={22} />
        </Link>
      </div>
    </header>
  );
}
