import type { ReactNode } from "react";
import { IconButton } from "./icons";

export function Gate({
  themeLabel,
  onToggleTheme,
  trailing,
  children,
}: {
  themeLabel?: string;
  onToggleTheme?: () => void;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  const themeAction = themeLabel === "Dark" ? "Switch to light theme" : "Switch to dark theme";
  return (
    <div className="gate">
      <header className="gate-bar">
        <span className="gate-brand">
          <span className="gate-mark" aria-hidden="true" />
          Shipped
        </span>
        <span className="gate-bar-actions">
          {trailing}
          {themeLabel && onToggleTheme ? <IconButton name="color-mode" label={themeAction} onClick={onToggleTheme} /> : null}
        </span>
      </header>
      <main className="gate-main">{children}</main>
    </div>
  );
}
