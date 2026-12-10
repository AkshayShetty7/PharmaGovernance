import { Fragment, useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { Loader2, RotateCw, WifiOff } from "lucide-react";
import Sidebar from "./Sidebar";
import { OFFLINE_EVENT, backendReachable } from "../utils/offline";

export default function Layout() {
  const { pathname } = useLocation();
  const [offline, setOffline] = useState(false);
  const [checking, setChecking] = useState(false);
  const [stillDown, setStillDown] = useState(false);
  const [remountKey, setRemountKey] = useState(0);

  useEffect(() => {
    const onOffline = () => setOffline(true);
    window.addEventListener(OFFLINE_EVENT, onOffline);
    return () => window.removeEventListener(OFFLINE_EVENT, onOffline);
  }, []);

  // Opening another page tries again (it reports offline again if the server is still down).
  useEffect(() => {
    setOffline(false);
    setStillDown(false);
  }, [pathname]);

  const retry = async () => {
    setChecking(true);
    setStillDown(false);
    const ok = await backendReachable();
    setChecking(false);
    if (ok) {
      setOffline(false);
      setRemountKey((k) => k + 1); // reload the page's data
    } else {
      setStillDown(true);
    }
  };

  return (
    <div className="app-shell">
      <Sidebar />
      <div className="main-col">
        <main className="content">
          {offline ? (
            <div role="alert" className="load-error offline-screen">
              <span className="load-error-icon offline">
                <WifiOff size={26} />
              </span>
              <div className="load-error-title">Can't reach the server</div>
              <p className="load-error-text">
                The app couldn't connect to the backend. Check that it's running and that you're online, then try again.
              </p>
              <button type="button" className="btn btn-primary" onClick={retry} disabled={checking}>
                {checking ? <Loader2 className="spin" /> : <RotateCw />} {checking ? "Checking…" : "Try again"}
              </button>
              {stillDown && <p className="load-error-text" style={{ marginTop: 4 }}>Still can't connect.</p>}
              <style>{"@keyframes spin{to{transform:rotate(360deg)}} .spin{animation:spin 1s linear infinite}"}</style>
            </div>
          ) : (
            <Fragment key={remountKey}>
              <Outlet />
            </Fragment>
          )}
        </main>
      </div>
    </div>
  );
}
