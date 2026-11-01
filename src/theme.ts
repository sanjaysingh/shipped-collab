import { useEffect, useState } from "react";

export type ThemeName = "dark" | "light";

const KEY = "shipped-theme";

export function readTheme(): ThemeName {
  try {
    return localStorage.getItem(KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

export function useTheme() {
  const [theme, setTheme] = useState<ThemeName>(() => {
    const next = readTheme();
    document.documentElement.dataset.theme = next;
    return next;
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      // The theme still applies for this visit if storage is blocked.
    }
  }, [theme]);

  return {
    theme,
    toggle: () => setTheme((current) => (current === "dark" ? "light" : "dark")),
  };
}
