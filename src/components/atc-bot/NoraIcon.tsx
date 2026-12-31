import type { SVGProps } from "react";

/** Ícono de Nora: robotito con ojitos felices. Mismo uso que los íconos de lucide. */
export function NoraIcon({ className, strokeWidth = 2, ...rest }: SVGProps<SVGSVGElement> & { strokeWidth?: number | string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      {...rest}
    >
      <rect x="4" y="7" width="16" height="11" rx="5.5" />
      <path d="M8 7V5.5M16 7V5.5" />
      <path d="M8.5 12.2q1-1.2 2 0M13.5 12.2q1-1.2 2 0" />
    </svg>
  );
}
