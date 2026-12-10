import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { getSessionUser } from "../lib/session";

/** Every page except /login needs a signed-in (POC) user. Sends everyone else to the login page. */
export default function RequireLogin({ children }: { children: ReactNode }) {
  const location = useLocation();
  if (!getSessionUser()) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }
  return <>{children}</>;
}