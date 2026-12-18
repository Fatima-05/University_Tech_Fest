import { Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout.jsx';
import { RequireRole } from './components/RequireRole.jsx';
import { HomePage } from './pages/HomePage.jsx';
import { EventsPage } from './pages/EventsPage.jsx';
import { EventDetailsPage } from './pages/EventDetailsPage.jsx';
import { SignInPage } from './pages/SignInPage.jsx';
import { RegisterPage } from './pages/RegisterPage.jsx';
import { ParticipantDashboardPage } from './pages/ParticipantDashboardPage.jsx';
import { MyEntriesPage } from './pages/MyEntriesPage.jsx';
import { MyTeamsPage } from './pages/MyTeamsPage.jsx';
import { NoticesPage } from './pages/NoticesPage.jsx';
import { MyProfilePage } from './pages/MyProfilePage.jsx';
import { OrganizerDashboardPage } from './pages/OrganizerDashboardPage.jsx';
import { ManageEventsPage } from './pages/ManageEventsPage.jsx';
import { OrganizerEntriesPage } from './pages/OrganizerEntriesPage.jsx';
import { OrganizerEventFormPage } from './pages/OrganizerEventFormPage.jsx';
import { AdminDashboardPage } from './pages/AdminDashboardPage.jsx';
import { AdminUsersPage } from './pages/AdminUsersPage.jsx';
import { JudgePage } from './pages/JudgePage.jsx';
import { NotFoundPage } from './pages/NotFoundPage.jsx';

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="events" element={<EventsPage />} />
        <Route path="events/:code" element={<EventDetailsPage />} />
        <Route path="signin" element={<SignInPage />} />
        <Route path="register" element={<RegisterPage />} />

        <Route
          path="participant"
          element={
            <RequireRole roles={['participant']}>
              <ParticipantDashboardPage />
            </RequireRole>
          }
        />
        <Route
          path="entries"
          element={
            <RequireRole roles={['participant']}>
              <MyEntriesPage />
            </RequireRole>
          }
        />
        <Route
          path="teams"
          element={
            <RequireRole roles={['participant']}>
              <MyTeamsPage />
            </RequireRole>
          }
        />
        <Route
          path="notices"
          element={
            <RequireRole roles={['participant']}>
              <NoticesPage />
            </RequireRole>
          }
        />
        <Route
          path="profile"
          element={
            <RequireRole roles={['participant']}>
              <MyProfilePage />
            </RequireRole>
          }
        />

        <Route
          path="organizer"
          element={
            <RequireRole roles={['organizer']}>
              <OrganizerDashboardPage />
            </RequireRole>
          }
        />
        <Route
          path="organizer/events"
          element={
            <RequireRole roles={['organizer']}>
              <ManageEventsPage />
            </RequireRole>
          }
        />
        <Route
          path="organizer/events/new"
          element={
            <RequireRole roles={['organizer']}>
              <OrganizerEventFormPage />
            </RequireRole>
          }
        />
        <Route
          path="organizer/events/:code/entries"
          element={
            <RequireRole roles={['organizer']}>
              <OrganizerEntriesPage />
            </RequireRole>
          }
        />
        <Route
          path="organizer/events/:code/edit"
          element={
            <RequireRole roles={['organizer']}>
              <OrganizerEventFormPage />
            </RequireRole>
          }
        />

        <Route
          path="admin"
          element={
            <RequireRole roles={['admin']}>
              <AdminDashboardPage />
            </RequireRole>
          }
        />
        <Route
          path="admin/users"
          element={
            <RequireRole roles={['admin']}>
              <AdminUsersPage />
            </RequireRole>
          }
        />

        <Route
          path="judge"
          element={
            <RequireRole roles={['judge']}>
              <JudgePage />
            </RequireRole>
          }
        />

        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
