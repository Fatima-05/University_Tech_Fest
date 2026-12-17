import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';
import { PageLoader } from '../components/PageLoader.jsx';
import { isSafeInternalPath, roleHome, roleHomeLabel } from '../lib/format.js';

export function SignInPage() {
  useDocumentTitle('Sign In');
  const { user, initializing, login } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [email, setEmail] = useState(location.state?.email || '');
  const [password, setPassword] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const notice = location.state?.registered
    ? 'Your participant account has been created. Sign in to continue.'
    : location.state?.message || '';

  async function handleSubmit(event) {
    event.preventDefault();
    setFormError('');

    if (!email.trim() || !password) {
      setFormError('Enter your email and password.');
      return;
    }

    setSubmitting(true);
    try {
      const loggedInUser = await login(email, password);
      const requestedPath = isSafeInternalPath(location.state?.from)
        ? location.state.from
        : null;
      navigate(requestedPath || roleHome(loggedInUser.role), { replace: true });
    } catch (error) {
      setFormError(error?.message || 'Unable to sign in. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  const alreadySignedIn = !initializing && Boolean(user);
  const dashboardForRole = user ? roleHome(user.role) : '/';

  return (
    <div className="auth-page">
      <div className="auth-layout">
        <aside className="auth-aside" aria-hidden="true">
          <p className="auth-aside-label">Festival access</p>
          <p className="auth-aside-title">
            Your festival
            <br />
            starts here.
          </p>
          <p className="auth-aside-copy">
            Sign in with your participant, organizer, judge or administrator account. Your account
            role decides which festival tools are available.
          </p>
          <div className="auth-aside-shape auth-aside-shape-one" />
          <div className="auth-aside-shape auth-aside-shape-two" />
        </aside>

        <section className="auth-card" aria-labelledby="signin-heading">
          <p className="eyebrow">Welcome back</p>
          <h1 id="signin-heading" className="page-title">
            Sign In
          </h1>

          {initializing ? (
            <PageLoader label="Checking your session…" />
          ) : alreadySignedIn ? (
            <div className="auth-signed-in">
              <div className="form-notice" role="status">
                You are already signed in as <strong>{user.name}</strong> ({user.email}).
              </div>
              <p className="muted">
                Use <strong>Sign Out</strong> in the navigation menu if you want to switch
                accounts.
              </p>
              <Link to={dashboardForRole} className="btn btn-primary btn-block">
                {dashboardForRole === '/'
                  ? 'Back to Home'
                  : `Go to ${roleHomeLabel(user.role)}`}
              </Link>
            </div>
          ) : (
            <form className="form-stack" onSubmit={handleSubmit} noValidate>
              {notice ? (
                <div className="form-notice" role="status">
                  {notice}
                </div>
              ) : null}
              {formError ? (
                <div className="form-error" role="alert">
                  {formError}
                </div>
              ) : null}

              <div className="field">
                <label htmlFor="signin-email">Email</label>
                <input
                  id="signin-email"
                  name="email"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  autoComplete="email"
                  placeholder="you@university.edu"
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="signin-password">Password</label>
                <input
                  id="signin-password"
                  name="password"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  required
                />
              </div>

              <button type="submit" className="btn btn-primary btn-block btn-lg" disabled={submitting}>
                {submitting ? 'Signing In…' : 'Sign In'}
              </button>

              <p className="form-alt">
                New to the festival? <Link to="/register">Register</Link>
              </p>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
