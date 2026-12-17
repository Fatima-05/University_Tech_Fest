import { useEffect, useState } from 'react';
import { apiFetch } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';

export function MyProfilePage() {
  useDocumentTitle('My Profile');
  const { user, setUser, refresh } = useAuth();

  const [name, setName] = useState(user?.name || '');
  const [university, setUniversity] = useState(user?.university || '');
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Load the latest values from the session identity when the profile changes.
  useEffect(() => {
    setName(user?.name || '');
    setUniversity(user?.university || '');
  }, [user?.id]);

  async function handleSubmit(event) {
    event.preventDefault();
    setFormError('');
    setSuccess('');

    const errors = {};
    if (!name.trim()) errors.name = 'Name is required.';
    if (!university.trim()) errors.university = 'University is required.';
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    try {
      const data = await apiFetch('/profile', {
        method: 'PATCH',
        body: { name: name.trim(), university: university.trim() },
      });
      setUser(data.user);
      setName(data.user.name);
      setUniversity(data.user.university || '');
      setSuccess(data.message || 'Profile updated.');
    } catch (error) {
      if (error?.status === 401) {
        await refresh();
        return;
      }
      setFormError(error?.message || 'Unable to update your profile. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  if (!user) return null;

  return (
    <div className="page-container narrow-page">
      <div className="page-heading">
        <p className="eyebrow">Account settings</p>
        <h1 className="page-title">My Profile</h1>
        <p className="page-lead">
          You can change your name and university. Your email and academic division are fixed for
          this account.
        </p>
      </div>

      <section className="form-card" aria-label="Profile details">
        {success ? (
          <div className="form-success" role="status">
            {success}
          </div>
        ) : null}
        {formError ? (
          <div className="form-error" role="alert">
            {formError}
          </div>
        ) : null}

        <form className="form-stack" onSubmit={handleSubmit} noValidate>
          <div className="field">
            <label htmlFor="profile-name">Name</label>
            <input
              id="profile-name"
              name="name"
              type="text"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setSuccess('');
                setFieldErrors((current) => ({ ...current, name: undefined }));
              }}
              autoComplete="name"
              maxLength={100}
              aria-invalid={Boolean(fieldErrors.name)}
              aria-describedby={fieldErrors.name ? 'profile-name-error' : undefined}
              required
            />
            {fieldErrors.name ? (
              <p className="field-error" id="profile-name-error" role="alert">
                {fieldErrors.name}
              </p>
            ) : null}
          </div>

          <div className="field">
            <label htmlFor="profile-email">Email</label>
            <input
              id="profile-email"
              name="email"
              type="email"
              value={user.email}
              readOnly
              aria-readonly="true"
              className="input-readonly"
              tabIndex={-1}
            />
            <p className="field-hint">Email cannot be changed.</p>
          </div>

          <div className="field">
            <label htmlFor="profile-university">University</label>
            <input
              id="profile-university"
              name="university"
              type="text"
              value={university}
              onChange={(event) => {
                setUniversity(event.target.value);
                setSuccess('');
                setFieldErrors((current) => ({ ...current, university: undefined }));
              }}
              autoComplete="organization"
              maxLength={150}
              aria-invalid={Boolean(fieldErrors.university)}
              aria-describedby={fieldErrors.university ? 'profile-university-error' : undefined}
              required
            />
            {fieldErrors.university ? (
              <p className="field-error" id="profile-university-error" role="alert">
                {fieldErrors.university}
              </p>
            ) : null}
          </div>

          <div className="field">
            <label htmlFor="profile-academicDivision">Academic Division</label>
            <input
              id="profile-academicDivision"
              name="academicDivision"
              type="text"
              value={user.academicDivision || ''}
              readOnly
              aria-readonly="true"
              className="input-readonly"
              tabIndex={-1}
            />
            <p className="field-hint">Academic division cannot be changed.</p>
          </div>

          <div className="form-actions">
            <button type="submit" className="btn btn-primary btn-lg" disabled={submitting}>
              {submitting ? 'Saving…' : 'Save'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
