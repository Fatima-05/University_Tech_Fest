import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiFetch } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useApiResource } from '../hooks/useApiResource.js';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';
import { ErrorPanel } from '../components/ErrorPanel.jsx';
import { PageLoader } from '../components/PageLoader.jsx';

const ROLE_OPTIONS = [
  { value: 'participant', label: 'Participant' },
  { value: 'organizer', label: 'Organizer' },
  { value: 'judge', label: 'Judge' },
  { value: 'admin', label: 'Administrator' },
];
const VALID_FILTER_ROLES = ['participant', 'organizer', 'judge', 'admin'];

function roleLabel(role) {
  return ROLE_OPTIONS.find((option) => option.value === role)?.label || role;
}

export function AdminUsersPage() {
  useDocumentTitle('Users');
  const { refresh } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const search = (searchParams.get('search') || '').trim();
  const rawRole = searchParams.get('role') || '';
  const role = VALID_FILTER_ROLES.includes(rawRole) ? rawRole : '';
  const [searchInput, setSearchInput] = useState(search);

  const [values, setValues] = useState({
    name: '',
    email: '',
    password: '',
    role: 'organizer',
  });
  const [createError, setCreateError] = useState('');
  const [createSuccess, setCreateSuccess] = useState('');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    setSearchInput((current) => (current.trim() === search ? current : search));
  }, [search]);

  useEffect(() => {
    const target = searchInput.trim();
    if (target === search) return undefined;
    const timer = window.setTimeout(() => {
      const next = new URLSearchParams(searchParams);
      if (target) next.set('search', target);
      else next.delete('search');
      setSearchParams(next, { replace: true });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchInput, search, searchParams, setSearchParams]);

  const query = new URLSearchParams();
  if (search) query.set('search', search);
  if (role) query.set('role', role);
  const queryString = query.toString();
  const { data, loading, error, reload } = useApiResource(
    queryString ? `/admin/users?${queryString}` : '/admin/users',
  );

  useEffect(() => {
    if (error?.status === 401) refresh();
  }, [error, refresh]);

  function updateRoleFilter(value) {
    const next = new URLSearchParams(searchParams);
    if (value) next.set('role', value);
    else next.delete('role');
    setSearchParams(next, { replace: true });
  }

  function clearFilters() {
    setSearchInput('');
    setSearchParams(new URLSearchParams(), { replace: true });
  }

  function updateUserField(field) {
    return (event) => {
      const { value } = event.target;
      setValues((current) => ({ ...current, [field]: value }));
      setCreateError('');
      setCreateSuccess('');
    };
  }

  async function handleCreateUser(event) {
    event.preventDefault();
    setCreateError('');
    setCreateSuccess('');

    if (!values.name.trim()) {
      setCreateError('Name is required.');
      return;
    }
    if (!values.email.trim()) {
      setCreateError('Email is required.');
      return;
    }
    if (!values.password) {
      setCreateError('Password is required.');
      return;
    }
    if (!['organizer', 'judge'].includes(values.role)) {
      setCreateError('Administrators can create organizer and judge accounts only.');
      return;
    }

    setCreating(true);
    try {
      const result = await apiFetch('/admin/users', {
        method: 'POST',
        body: {
          name: values.name.trim(),
          email: values.email.trim(),
          password: values.password,
          role: values.role,
        },
      });
      setCreateSuccess(
        result.message ||
          `${result.user?.name || 'Account'} created as ${roleLabel(result.user?.role)}.`,
      );
      setValues((current) => ({ ...current, name: '', email: '', password: '' }));
      reload();
    } catch (failure) {
      if (failure?.status === 401) {
        await refresh();
        return;
      }
      // Rejected user creation leaves existing accounts untouched and keeps
      // the form values for correction.
      setCreateError(failure?.message || 'Unable to create the user account.');
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="page-container">
      <Link to="/admin" className="back-link">
        <span aria-hidden="true">←</span> Back to Admin Dashboard
      </Link>

      <div className="page-heading">
        <p className="eyebrow">Festival administration</p>
        <h1 className="page-title">Users</h1>
        <p className="page-lead">
          Create organizer and judge accounts, then search all accounts by name or email and
          filter them by role.
        </p>
      </div>

      <section className="filters-card" aria-label="Search and filter users">
        <div className="filter-grid filter-grid-users">
          <div className="field filter-search">
            <label htmlFor="users-search">Search by name or email</label>
            <input
              id="users-search"
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Try a name or email address"
              autoComplete="off"
            />
          </div>

          <div className="field">
            <label htmlFor="users-role">Role</label>
            <select
              id="users-role"
              value={role}
              onChange={(event) => updateRoleFilter(event.target.value)}
            >
              <option value="">All roles</option>
              {ROLE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="filter-action">
            <button
              type="button"
              className="btn btn-outline"
              onClick={clearFilters}
              disabled={!search && !searchInput && !role}
            >
              Clear Filters
            </button>
          </div>
        </div>
      </section>

      <div className="users-layout">
        <section className="form-card" aria-labelledby="create-user-heading">
          <div className="panel-head">
            <div>
              <p className="eyebrow">New account</p>
              <h2 id="create-user-heading" className="panel-title">
                Create User
              </h2>
            </div>
          </div>

          {createSuccess ? (
            <div className="form-success" role="status">
              {createSuccess}
            </div>
          ) : null}
          {createError ? (
            <div className="form-error form-error-spaced" role="alert">
              {createError}
            </div>
          ) : null}

          <form className="form-stack" onSubmit={handleCreateUser} noValidate>
            <div className="field">
              <label htmlFor="create-user-name">Name</label>
              <input
                id="create-user-name"
                name="name"
                type="text"
                value={values.name}
                onChange={updateUserField('name')}
                autoComplete="off"
                placeholder="Full name"
                maxLength={100}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="create-user-email">Email</label>
              <input
                id="create-user-email"
                name="email"
                type="email"
                value={values.email}
                onChange={updateUserField('email')}
                autoComplete="off"
                placeholder="name@university.edu"
                required
              />
            </div>

            <div className="field">
              <label htmlFor="create-user-password">Password</label>
              <input
                id="create-user-password"
                name="password"
                type="password"
                value={values.password}
                onChange={updateUserField('password')}
                autoComplete="new-password"
                placeholder="At least 6 characters"
                required
              />
              <p className="field-hint">
                Use 6–128 characters. Passwords are stored as secure hashes and never shown
                again.
              </p>
            </div>

            <div className="field">
              <label htmlFor="create-user-role">Role</label>
              <select
                id="create-user-role"
                name="role"
                value={values.role}
                onChange={updateUserField('role')}
                required
              >
                <option value="organizer">Organizer</option>
                <option value="judge">Judge</option>
              </select>
              <p className="field-hint">
                Only organizer and judge accounts can be created here. Participants register
                publicly; administrator accounts are seeded.
              </p>
            </div>

            <div className="form-actions">
              <button type="submit" className="btn btn-primary btn-block" disabled={creating}>
                {creating ? 'Creating User…' : 'Create User'}
              </button>
            </div>
          </form>
        </section>

        <section aria-labelledby="users-list-heading">
          <div className="panel-head users-list-head">
            <div>
              <p className="eyebrow">Directory</p>
              <h2 id="users-list-heading" className="panel-title">
                Festival Accounts
              </h2>
            </div>
            {data ? (
              <span className="count-pill" role="status" aria-live="polite">
                Total matching users: {data.totalItems}
              </span>
            ) : null}
          </div>

          {data ? (
            <div className="count-pill-row users-totals" aria-label="Account totals by role">
              <span className="count-pill">Participants {data.accountTotals.participant}</span>
              <span className="count-pill">Organizers {data.accountTotals.organizer}</span>
              <span className="count-pill">Judges {data.accountTotals.judge}</span>
              <span className="count-pill">Administrators {data.accountTotals.admin}</span>
            </div>
          ) : null}

          {loading ? (
            <PageLoader label="Loading users…" />
          ) : error ? (
            <ErrorPanel title="Could not load users" message={error.message} onRetry={reload} />
          ) : data && data.users.length === 0 ? (
            <div className="state-panel">
              <span className="state-icon" aria-hidden="true">
                ⌕
              </span>
              <h3>No matching users</h3>
              <p>No account matches the current search and role filter.</p>
              <button type="button" className="btn btn-primary" onClick={clearFilters}>
                Clear Filters
              </button>
            </div>
          ) : data ? (
            <ul className="user-list">
              {data.users.map((user) => (
                <li className="user-card" key={user.id}>
                  <div className="user-card-main">
                    <div className="user-card-top">
                      <span className={`role-badge role-${user.role}`}>{roleLabel(user.role)}</span>
                    </div>
                    <p className="user-name">{user.name}</p>
                    <p className="user-email">{user.email}</p>
                    {user.role === 'participant' ? (
                      <p className="field-hint">
                        {user.university} · Division {user.academicDivision}
                      </p>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      </div>
    </div>
  );
}
