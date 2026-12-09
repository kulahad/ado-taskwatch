import { useEffect, useState } from "react";

export type Theme = "light" | "dark" | "system";
const KEY = "theme";
const query = "(prefers-color-scheme: dark)";

const apply = (t: Theme) => document.documentElement.classList.toggle("dark", t === "dark" || (t === "system" && matchMedia(query).matches));

// index.html applies the saved theme before first paint; this hook changes it and follows the OS while on "system"
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem(KEY) as Theme | null) ?? "system");
  useEffect(() => {
    localStorage.setItem(KEY, theme);
    apply(theme);
    if (theme !== "system") return;
    const mq = matchMedia(query);
    const on = () => apply("system");
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [theme]);
  return [theme, setTheme] as const;
}
