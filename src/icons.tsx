import type { ButtonHTMLAttributes } from "react";

export function Icon({ name, spin = false }: { name: string; spin?: boolean }) {
  return <span className={`codicon codicon-${name}${spin ? " codicon-modifier-spin" : ""}`} aria-hidden="true" />;
}

export function IconButton({
  name,
  label,
  spin = false,
  className,
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { name: string; label: string; spin?: boolean }) {
  return (
    <button type={type} className={["icon-btn", className].filter(Boolean).join(" ")} aria-label={label} title={label} {...props}>
      <Icon name={name} spin={spin} />
    </button>
  );
}

export function IconLink({ name, label, href }: { name: string; label: string; href: string }) {
  return (
    <a className="icon-btn" href={href} target="_blank" rel="noreferrer" aria-label={label} title={label}>
      <Icon name={name} />
    </a>
  );
}
