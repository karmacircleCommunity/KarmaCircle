import { useEffect } from "react";
import type { JSX } from "react";
import { Navigate } from "react-router-dom";
import Home from "@features/landing-home/pages/Home";
import {
  Auth,
  ForgotPassword,
  ResetPassword,
  DetailedEvent,
  Organizations,
  OrganizationProfile,
  OrganizationSetup,
  Dashboard,
  Error404,
  Events,
  CreateEvents,
  EditEvent,
  EventAttendees,
  ProfileSetup,
  MyEvents,
} from "./route";
import DonotRenderWhenLoggedIn from "@features/authentication/components/DonotRenderWhenLoggedIn";
import RequireSignIn from "@features/authentication/components/RequireSignIn";
import { hostingPath } from "@features/events/utils/myEvents";

// One unified email-first flow (features/authentication/pages/Auth.tsx)
// backs both routes below — which of "sign in"/"sign up" the visitor sees
// is decided at runtime by a live duplicate-email check, not by which of
// these two paths they arrived on. Both are kept (rather than collapsing
// to one canonical route) so existing links/bookmarks to either still
// work.
const ProtectedAuth = DonotRenderWhenLoggedIn(Auth);
const ProtectedForgotPassword = DonotRenderWhenLoggedIn(ForgotPassword);
const ProtectedResetPassword = DonotRenderWhenLoggedIn(ResetPassword);

export interface RouteConfigEntry {
  path: string;
  element: JSX.Element;
  /** The tab title, for a page that does not set its own. */
  title?: string;
}

// The design system used to live here as an in-app page
// (features/brand-kit, deleted September 2026). It's now the standalone
// karmacircleCommunity/karmacircle-brand repo at brand.karmacircle.org -
// see docs/specs/ui-kit.md. This keeps any existing /brand link working
// as a redirect instead of a dead 404.
const BrandRedirect = () => {
  useEffect(() => {
    window.location.replace("https://brand.karmacircle.org");
  }, []);
  return null;
};

const routesConfig: RouteConfigEntry[] = [
  { path: "/", element: <Home /> },
  { path: "/brand", element: <BrandRedirect /> },
  {
    path: "/auth/signup",
    element: <ProtectedAuth />,
  },
  {
    path: "/auth/signin",
    element: <ProtectedAuth />,
  },
  {
    path: "/auth/forgot-password",
    element: <ProtectedForgotPassword />,
  },
  // :token is the raw, single-use reset token from the emailed link —
  // see features/authentication/pages/ResetPassword.tsx.
  {
    path: "/auth/reset-password/:token",
    element: <ProtectedResetPassword />,
  },
  // Individual accounts edit directly; the old /user/:userName page is removed.
  {
    path: "/user/setup",
    element: (
      <RequireSignIn>
        <ProfileSetup />
      </RequireSignIn>
    ),
  },
  { path: "/organizations", element: <Organizations /> },
  // Organization account setup stays separate from public directory profiles.
  { path: "/organization/setup", element: <OrganizationSetup /> },
  // The old "Your events" address. An organization's own events are now the
  // Hosting view of My Events; saved links keep working.
  {
    path: "/organization/events",
    element: <Navigate to={hostingPath()} replace />,
  },
  {
    path: "/organization/events/new",
    title: "Create event",
    element: (
      <RequireSignIn>
        <CreateEvents />
      </RequireSignIn>
    ),
  },
  {
    path: "/organization/events/:eventId/edit",
    title: "Edit event",
    element: (
      <RequireSignIn>
        <EditEvent />
      </RequireSignIn>
    ),
  },
  {
    path: "/organization/events/:eventId/attendees",
    title: "Attendees",
    element: (
      <RequireSignIn>
        <EventAttendees />
      </RequireSignIn>
    ),
  },
  {
    path: "/events/mine",
    title: "My events",
    element: (
      <RequireSignIn>
        <MyEvents />
      </RequireSignIn>
    ),
  },
  {
    path: "/organization/:userName",
    title: "Organization",
    element: <OrganizationProfile />,
  },
  { path: "/dashboard", title: "Dashboard", element: <Dashboard /> },
  { path: "/events", element: <Events /> },
  // The event a visitor opens from a directory card. `:eventId` is a real
  // event's `uid` - see features/events/pages/DetailedEvent.tsx.
  { path: "/events/:eventId", element: <DetailedEvent /> },
  { path: "*", element: <Error404 /> },
];

export default routesConfig;
