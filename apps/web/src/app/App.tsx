import { Suspense } from "react";
import {
  Route,
  BrowserRouter as Router,
  Routes,
  useLocation,
} from "react-router-dom";
import { ToastContainer } from "react-toastify";
import { ScrollProgress, SmoothScroll } from "@components";
import AppLoading from "@components/AppLoading";
import SkipLink from "@components/SkipLink";
import RouteErrorBoundary from "@features/error-handling/components/RouteErrorBoundary";
import "@styles/App.css";
import routesConfig from "@app/routes/routesConfig";

const AppRoutes = () => {
  const { pathname } = useLocation();

  return (
    <RouteErrorBoundary resetKey={pathname}>
      <Suspense fallback={<AppLoading />}>
        <Routes>
          {routesConfig.map((route, index) => (
            <Route
              key={index}
              path={route.path}
              element={
                <>
                  {route.title && (
                    <title>{`KarmaCircle | ${route.title}`}</title>
                  )}
                  {route.element}
                </>
              }
            />
          ))}
        </Routes>
      </Suspense>
    </RouteErrorBoundary>
  );
};

const App = () => (
  <SmoothScroll>
    <div className="app">
      <SkipLink />
      <ScrollProgress />
      <ToastContainer />
      <Router>
        <AppRoutes />
      </Router>
    </div>
  </SmoothScroll>
);

export default App;
