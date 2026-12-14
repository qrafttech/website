import clsx from "clsx";

import type { CaseTheme } from "@/lib/i18n/types";

/**
 * The offers a case is filed under, named as the Offres section names them.
 * Bordered paper rather than colour: the tags sit on screenshots of every
 * palette, and the page's one colour is already spoken for.
 */
export default function ThemeTags({
  themes,
  labels,
  className,
}: {
  themes?: readonly CaseTheme[];
  labels: Record<CaseTheme, string>;
  className?: string;
}) {
  if (!themes || themes.length === 0) return null;

  return (
    <ul className={clsx("flex flex-wrap gap-1.5", className)}>
      {themes.map((theme) => (
        <li
          key={theme}
          className="border border-line bg-canvas px-2 py-1.5 font-mono text-[0.6875rem] uppercase leading-none tracking-[0.08em] text-ink2"
        >
          {labels[theme]}
        </li>
      ))}
    </ul>
  );
}
