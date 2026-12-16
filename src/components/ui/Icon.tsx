import { MELD_ICONS, type IconName } from "./iconData";
import { cx } from "./cx";

export type { IconName };

/** Meld stroke weight by size: 1.75 up to 16px, 1.5 for 20-24px, 1.25 from 32px. */
const strokeFor = (size: number) => (size <= 16 ? 1.75 : size >= 32 ? 1.25 : 1.5);

/**
 * A Meld outline icon. Sized in px (Meld steps: 12, 16, 20, 24, 32, 48), coloured
 * with the surrounding text colour, so set it with text-* classes.
 */
export function Icon({ name, size = 20, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeFor(size)}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={cx("shrink-0", className)}
      // Static, vendored path data from iconData.ts, never user input.
      dangerouslySetInnerHTML={{ __html: MELD_ICONS[name] }}
    />
  );
}
