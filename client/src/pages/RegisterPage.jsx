import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiFetch } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateRegistration(values) {
  const errors = {};

  if (!values.name.trim()) errors.name = 'Name is required.';
  if (!values.email.trim()) {
    errors.email = 'Email is required.';
  } else if (!EMAIL_RE.test(values.email.trim())) {
    errors.email = 'Enter a valid email address.';
  }
  if (!values.password) {
    errors.password = 'Password is required.';
  } else if (values.password.length < 6) {
    errors.password = 'Password must be at least 6 characters long.';
  }
  if (!values.university.trim()) errors.university = 'University is required.';
  if (!['A', 'B', 'C'].includes(values.academicDivision)) {
    errors.academicDivision = 'Select your academic division (A, B or C).';
  }

  return errors;
}

function FieldError({ id, message }) {
  if (!message) return null;
  return (
    <p className="field-error" id={id} role="alert">
      {message}
    </p>
  );
}

export function RegisterPage() {
  useDocumentTitle('Register');
  const { user } = useAuth();
  const navigate = useNavigate();

  const [values, setValues] = useState({
    name: '',
    email: '',
    password: '',
    university: '',
    academicDivision: '',
  });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  function updateField(field) {
    return (event) => {
      const { value } = event.target;
      setValues((current) => ({ ...current, [field]: value }));
      setErrors((current) => {
        if (!current[field]) return current;
        const next = { ...current };
        delete next[field];
        return next;
      });
    };
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setFormError('');

    const nextErrors = validateRegistration(values);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      const firstField = ['name', 'email', 'password', 'university', 'academicDivision'].find(
        (field) => nextErrors[field],
      );
      document.getElementById(`register-${firstField}`)?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const data = await apiFetch('/auth/register', {
        method: 'POST',
        body: {
          name: values.name.trim(),
          email: values.email.trim(),
          password: values.password,
          university: values.university.trim(),
          academicDivision: values.academicDivision,
        },
      });

      navigate('/signin', {
        replace: true,
        state: {
          registered: true,
          email: data?.user?.email || values.email.trim().toLowerCase(),
        },
      });
    } catch (error) {
      setFormError(error?.message || 'Unable to create your account. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-layout">
        <aside className="auth-aside auth-aside-register" aria-hidden="true">
          <p className="auth-aside-label">Join the festival</p>
          <p className="auth-aside-title">
            Learn.
            <br />
            Compete.
            <br />
            Belong.
          </p>
          <p className="auth-aside-copy">
            Create a participant account to explore open workshops and competitions across three
            days of technology on campus.
          </p>
          <div className="auth-aside-shape auth-aside-shape-one" />
          <div className="auth-aside-shape auth-aside-shape-two" />
        </aside>

        <section className="auth-card auth-card-wide" aria-labelledby="register-heading">
          <p className="eyebrow">Create your participant account</p>
          <h1 id="register-heading" className="page-title">
            Register
          </h1>
          <p className="auth-lead">
            Public registration is for participants. Organizer and judge accounts are created by
            the festival administrator.
          </p>

          {user ? (
            <div className="form-notice" role="status">
              You are signed in as {user.name}. Registering here creates a separate participant
              account and does not change your current session.
            </div>
          ) : null}

          {formError ? (
            <div className="form-error" role="alert">
              {formError}
            </div>
          ) : null}

          <form className="form-stack" onSubmit={handleSubmit} noValidate>
            <div className="field">
              <label htmlFor="register-name">Name</label>
              <input
                id="register-name"
                name="name"
                type="text"
                value={values.name}
                onChange={updateField('name')}
                autoComplete="name"
                placeholder="Your full name"
                aria-invalid={Boolean(errors.name)}
                aria-describedby={errors.name ? 'register-name-error' : undefined}
                required
              />
              <FieldError id="register-name-error" message={errors.name} />
            </div>

            <div className="field">
              <label htmlFor="register-email">Email</label>
              <input
                id="register-email"
                name="email"
                type="email"
                value={values.email}
                onChange={updateField('email')}
                autoComplete="email"
                placeholder="you@university.edu"
                aria-invalid={Boolean(errors.email)}
                aria-describedby={errors.email ? 'register-email-error' : undefined}
                required
              />
              <FieldError id="register-email-error" message={errors.email} />
            </div>

            <div className="field">
              <label htmlFor="register-password">Password</label>
              <input
                id="register-password"
                name="password"
                type="password"
                value={values.password}
                onChange={updateField('password')}
                autoComplete="new-password"
                placeholder="At least 6 characters"
                aria-invalid={Boolean(errors.password)}
                aria-describedby={
                  errors.password ? 'register-password-error' : 'register-password-hint'
                }
                required
              />
              {errors.password ? (
                <FieldError id="register-password-error" message={errors.password} />
              ) : (
                <p className="field-hint" id="register-password-hint">
                  Use at least 6 characters. Passwords are stored securely as hashes.
                </p>
              )}
            </div>

            <div className="field">
              <label htmlFor="register-university">University</label>
              <input
                id="register-university"
                name="university"
                type="text"
                value={values.university}
                onChange={updateField('university')}
                autoComplete="organization"
                placeholder="Name of your university"
                aria-invalid={Boolean(errors.university)}
                aria-describedby={errors.university ? 'register-university-error' : undefined}
                required
              />
              <FieldError id="register-university-error" message={errors.university} />
            </div>

            <div className="field">
              <label htmlFor="register-academicDivision">Academic Division</label>
              <select
                id="register-academicDivision"
                name="academicDivision"
                value={values.academicDivision}
                onChange={updateField('academicDivision')}
                aria-invalid={Boolean(errors.academicDivision)}
                aria-describedby={
                  errors.academicDivision ? 'register-academicDivision-error' : undefined
                }
                required
              >
                <option value="">Select division (A, B or C)</option>
                <option value="A">A</option>
                <option value="B">B</option>
                <option value="C">C</option>
              </select>
              <FieldError
                id="register-academicDivision-error"
                message={errors.academicDivision}
              />
            </div>

            <button type="submit" className="btn btn-primary btn-block btn-lg" disabled={submitting}>
              {submitting ? 'Creating Account…' : 'Register'}
            </button>

            <p className="form-alt">
              Already have an account? <Link to="/signin">Sign In</Link>
            </p>
          </form>
        </section>
      </div>
    </div>
  );
}
