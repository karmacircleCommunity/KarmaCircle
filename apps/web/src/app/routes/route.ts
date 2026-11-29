// One lazy import per routed page, so each page ships as its own chunk and is
// downloaded when somebody first opens it. `Home` is the exception: it is
// imported directly in routesConfig.tsx because it is the landing page.
// A static import of any of these files from code in the main bundle would
// silently pull that page back into it.
import { lazy } from "react";

// Authentication
export const Auth = lazy(() => import("@features/authentication/pages/Auth"));
export const ForgotPassword = lazy(
  () => import("@features/authentication/pages/ForgotPassword"),
);
export const ResetPassword = lazy(
  () => import("@features/authentication/pages/ResetPassword"),
);

// Organizations
export const Organizations = lazy(
  () => import("@features/organizations/pages/Organizations"),
);
export const OrganizationProfile = lazy(
  () => import("@features/organizations/pages/OrganizationProfile"),
);
export const OrganizationSetup = lazy(
  () => import("@features/organizations/pages/OrganizationSetup"),
);
export const Dashboard = lazy(
  () => import("@features/dashboard/pages/Dashboard"),
);

// Events
export const Events = lazy(() => import("@features/events/pages/Events"));
export const DetailedEvent = lazy(
  () => import("@features/events/pages/DetailedEvent"),
);
export const EditEvent = lazy(() => import("@features/events/pages/EditEvent"));
export const EventAttendees = lazy(
  () => import("@features/events/pages/EventAttendees"),
);
export const MyEvents = lazy(() => import("@features/events/pages/MyEvents"));
export const CreateEvents = lazy(
  () => import("@features/events/components/CreateEvents"),
);

// Individual accounts
export const ProfileSetup = lazy(
  () => import("@features/onboarding-profile/pages/ProfileSetup"),
);

// Not found page
export const Error404 = lazy(
  () => import("@features/error-handling/pages/Error404"),
);
