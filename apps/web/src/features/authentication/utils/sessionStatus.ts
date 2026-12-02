import { createContext, useContext } from "react";

/** True while a remembered login is still being checked with the API. */
export const SessionCheckingContext = createContext(false);

export const useSessionChecking = () => useContext(SessionCheckingContext);
