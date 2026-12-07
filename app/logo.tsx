import { useId } from "react";

/**
 * The Svakit mark: a small shelf of four cubbies, one holding your thing (files stay in your own space).
 * Kept in sync with scripts/brand-icons.mjs, which renders the favicon and app icons from the same shapes.
 */
export function LogoMark({ className }: { className?: string }) {
  const id = useId();
  return <svg viewBox="0 0 64 64" className={className} aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id={id + "body"} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#2a7559" /><stop offset="1" stopColor="#1a4e3d" /></linearGradient>
      <linearGradient id={id + "cell"} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#06190f" /><stop offset="1" stopColor="#123d2e" /></linearGradient>
    </defs>
    <rect x="4" y="5" width="56" height="54" rx="14" fill={`url(#${id}body)`} />
    {[[11, 12], [34, 12], [11, 34], [34, 34]].map(([x, y]) => <rect key={x + "-" + y} x={x} y={y} width="19" height="18" rx="4.5" fill={`url(#${id}cell)`} />)}
    <rect x="36" y="16.5" width="15" height="11.5" rx="3" fill="#c6ed85" />
    <rect x="36" y="16.5" width="15" height="3.5" rx="1.75" fill="#e4f8bf" />
  </svg>;
}
