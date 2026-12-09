import { useEffect, useState } from "react";
import { Dashboard } from "./pages/Dashboard";
import { SettingsPage } from "./pages/Settings";

export function App() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return hash === "#/settings" ? <SettingsPage /> : <Dashboard />;
}
