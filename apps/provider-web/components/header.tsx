import { LogoutButton } from '@amigo/web-core/client';

export function Header() {
  return (
    <header className="topbar">
      <div className="topbar-inner" style={{ maxWidth: 560 }}>
        <span className="brand">Amigo Jobs</span>
        <span className="grow" />
        <LogoutButton />
      </div>
    </header>
  );
}
