import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';

function navLinkClass({ isActive }) {
  return `nav-link${isActive ? ' is-active' : ''}`;
}

export function Header() {
  const { user, logout, setUser } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  const [pendingSignOut, setPendingSignOut] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  // Clear the client identity only once the Public Home page is showing, so a
  // protected route's guard does not redirect the sign-out to Sign In.
  useEffect(() => {
    if (!pendingSignOut || location.pathname !== '/') return;
    setPendingSignOut(false);
    setUser(null);
  }, [pendingSignOut, location.pathname, setUser]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [menuOpen]);

  const links = [
    { to: '/', label: 'Home', end: true },
    { to: '/events', label: 'Events' },
  ];

  if (user?.role === 'participant') {
    links.push(
      { to: '/participant', label: 'Participant Dashboard', end: true },
      { to: '/entries', label: 'My Entries', end: true },
      { to: '/teams', label: 'My Teams', end: true },
      { to: '/notices', label: 'Notices', end: true },
      { to: '/profile', label: 'My Profile', end: true },
    );
  }

  if (user?.role === 'organizer') {
    links.push(
      { to: '/organizer', label: 'Organizer Dashboard', end: true },
      { to: '/organizer/events', label: 'Manage Events' },
    );
  }

  if (user?.role === 'admin') {
    links.push(
      { to: '/admin', label: 'Admin Dashboard', end: true },
      { to: '/admin/users', label: 'Users', end: true },
    );
  }

  if (user?.role === 'judge') {
    links.push({ to: '/judge', label: 'Judge', end: true });
  }

  if (!user) {
    links.push(
      { to: '/register', label: 'Register', variant: 'nav-link-cta' },
      { to: '/signin', label: 'Sign In', variant: 'nav-link-outline' },
    );
  }

  async function handleSignOut() {
    setSignOutError('');
    setSigningOut(true);
    try {
      await logout();
      setMenuOpen(false);
      setPendingSignOut(true);
      navigate('/', { replace: true });
    } catch (error) {
      setSignOutError(error?.message || 'Unable to sign out. Please try again.');
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <header className="site-header">
      <div className="header-inner">
        <Link
          to="/"
          className="brand"
          aria-label="University Technology Festival — Home"
          onClick={() => setMenuOpen(false)}
        >
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 32 32" width="22" height="22" fill="none">
              <path d="M7 23V9h4.7l4.3 6.8L20.3 9H25v14h-3.8v-8.3L17 21.4h-2L10.8 14.7V23z" fill="currentColor" />
            </svg>
          </span>
          <span className="brand-text">
            <span className="brand-title">University Technology Festival</span>
            <span className="brand-subtitle">Discover · Compete · Build</span>
          </span>
        </Link>

        <button
          type="button"
          className="menu-toggle"
          aria-expanded={menuOpen}
          aria-controls="primary-navigation"
          aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? (
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
              <path
                d="M6 6l12 12M18 6L6 18"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
              <path
                d="M4 7h16M4 12h16M4 17h16"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          )}
        </button>

        <nav
          id="primary-navigation"
          className={`site-nav${menuOpen ? ' is-open' : ''}`}
          aria-label="Primary navigation"
        >
          <div className="nav-links">
            {links.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                end={link.end}
                className={(state) =>
                  `${navLinkClass(state)}${link.variant ? ` ${link.variant}` : ''}`
                }
                onClick={() => setMenuOpen(false)}
              >
                {link.label}
              </NavLink>
            ))}

            {user ? (
              <button
                type="button"
                className="nav-link nav-signout"
                onClick={handleSignOut}
                disabled={signingOut}
              >
                {signingOut ? 'Signing Out…' : 'Sign Out'}
              </button>
            ) : null}
          </div>
          {signOutError ? (
            <p className="nav-error" role="alert">
              {signOutError}
            </p>
          ) : null}
        </nav>
      </div>
    </header>
  );
}
