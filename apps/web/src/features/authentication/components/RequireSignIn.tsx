import type { ReactNode } from "react";
import { useSelector } from "react-redux";
import { Navigate } from "react-router-dom";
import { selectIsLoggedIn } from "@app/store/slices/userSlice";
import AppLoading from "@components/AppLoading";
import { useSessionChecking } from "../utils/sessionStatus";

const RequireSignIn = ({ children }: { children: ReactNode }) => {
  const isLoggedIn = useSelector(selectIsLoggedIn);
  if (useSessionChecking()) return <AppLoading />;
  return isLoggedIn ? children : <Navigate to="/auth/signin" replace />;
};

export default RequireSignIn;
