import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useSelector } from "react-redux";
import { selectIsLoggedIn } from "@app/store/slices/userSlice";
import { restoreSession } from "../utils/restoreSession";
import { SessionCheckingContext } from "../utils/sessionStatus";

/**
 * Check a remembered login in the background.
 * Public pages render at once from the remembered state; only the route
 * guards (`RequireSignIn`, `DonotRenderWhenLoggedIn`) wait for the check,
 * because they are the only places that act on a stale login.
 */
const SessionBootstrap = ({ children }: { children: ReactNode }) => {
  const isLoggedIn = useSelector(selectIsLoggedIn);
  const [checking, setChecking] = useState(isLoggedIn);

  useEffect(() => {
    let active = true;
    void restoreSession().finally(() => {
      if (active) setChecking(false);
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <SessionCheckingContext.Provider value={checking}>
      {children}
    </SessionCheckingContext.Provider>
  );
};

export default SessionBootstrap;
