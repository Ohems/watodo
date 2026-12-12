import { Box, Loader, MantineProvider } from '@mantine/core';

import { useEffect } from 'react';
import { Provider } from 'react-redux';
import { Route, Routes, useLocation } from 'react-router-dom';
import { useGetCurrentUserQuery } from './api/index.js';
import NavBar from './components/NavBar/NavBar.js';
import i18n from './i18n/index.js';
import AbsencesPage from './pages/Absences/AbsencesPage.js';
import AccountPage from './pages/Account/Account.js';
import ErrorPage from './pages/ErrorPage/ErrorPage.js';
import CalendarPage from './pages/Events/CalendarPage.js';
import EventConfigPage from './pages/Events/EventConfigPage.js';
import EventManagementPage from './pages/Events/EventManagementPage.js';
import EventNewPage from './pages/Events/EventNewPage.js';
import EventOccurrencePage from './pages/Events/EventOccurrencePage.js';
import StaffingPage from './pages/Events/StaffingPage.js';
import Home from './pages/Home/Home.js';
import LoginPage from './pages/Login/LoginPage.js';
import OrgGeneralPage from './pages/Organization/OrgGeneralPage.js';
import OrgRolesPage from './pages/Organization/OrgRolesPage.js';
import OrgSitesPage from './pages/Organization/OrgSitesPage.js';
import OrgUserProfilePage from './pages/Organization/OrgUserProfilePage.js';
import OrgUsersPage from './pages/Organization/OrgUsersPage.js';
import OrgWorkRolesPage from './pages/Organization/OrgWorkRolesPage.js';
import RoomConfigPage from './pages/Organization/RoomConfigPage.js';
import SiteConfigPage from './pages/Organization/SiteConfigPage.js';
import WorkRoleConfigPage from './pages/Organization/WorkRoleConfigPage.js';
import PrivacyPage from './pages/Privacy/PrivacyPage.js';
import ProfilePage from './pages/Profile/ProfilePage.js';
import TeamManagementPage from './pages/Teams/TeamManagementPage.js';
import TeamsPage from './pages/Teams/TeamsPage.js';
import UserList from './pages/UserList/UserList.js';
import UserProfile from './pages/UserProfile/UserProfile.js';
import { store } from './store/index.js';

function AppContent() {
  const { data: currentUser, isLoading, isError } = useGetCurrentUserQuery();
  const location = useLocation();
  // The privacy notice is public: it must render even without a session.
  const isPrivacyPage = location.pathname === '/privacy';

  // Apply the language saved on the user's account once it is loaded. The
  // initial language comes from localStorage (see i18n/index.ts).
  useEffect(() => {
    if (currentUser && currentUser.language !== i18n.language) {
      void i18n.changeLanguage(currentUser.language);
    }
  }, [currentUser]);

  if (isError) {
    // No valid session (the httpOnly auth cookie is missing or was rejected):
    // show the login page. A fresh OAuth login sets a new cookie. The privacy
    // notice stays reachable without a session.
    return isPrivacyPage ? <PrivacyPage /> : <LoginPage />;
  }

  if (isLoading || !currentUser) {
    return (
      <Box
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Loader />
      </Box>
    );
  }

  return (
    <>
      <NavBar />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/events/calendar" element={<CalendarPage />} />
        <Route path="/events/management" element={<EventManagementPage />} />
        <Route path="/events/staffing" element={<StaffingPage />} />
        <Route path="/events/occurrences/:occurrenceRef" element={<EventOccurrencePage />} />
        <Route path="/events/new" element={<EventNewPage />} />
        <Route path="/events/:eventId" element={<EventConfigPage />} />
        <Route path="/teams" element={<TeamsPage />} />
        <Route path="/teams/:teamId" element={<TeamManagementPage />} />
        <Route path="/organization/general" element={<OrgGeneralPage />} />
        <Route path="/organization/sites" element={<OrgSitesPage />} />
        <Route path="/organization/sites/:siteId" element={<SiteConfigPage />} />
        <Route path="/organization/sites/:siteId/rooms/:roomId" element={<RoomConfigPage />} />
        <Route path="/organization/work-roles" element={<OrgWorkRolesPage />} />
        <Route path="/organization/work-roles/:workRoleId" element={<WorkRoleConfigPage />} />
        <Route path="/organization/roles" element={<OrgRolesPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/absences" element={<AbsencesPage />} />
        <Route path="/organization/users" element={<OrgUsersPage />} />
        <Route path="/organization/users/:userId" element={<OrgUserProfilePage />} />
        <Route path="/users" element={<UserList />} />
        <Route path="/users/:userId" element={<UserProfile />} />
        <Route path="/account" element={<AccountPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/organization" element={<OrgGeneralPage />} />
        <Route path="*" element={<ErrorPage />} />
      </Routes>
    </>
  );
}

function App() {
  return (
    <Provider store={store}>
      <MantineProvider>
        <AppContent />
      </MantineProvider>
    </Provider>
  );
}

export default App;
