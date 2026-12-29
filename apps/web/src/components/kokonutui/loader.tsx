import type { CSSProperties, HTMLAttributes } from "react";

export interface LoaderProps
  extends Omit<HTMLAttributes<HTMLDivElement>, "title" | "children"> {
  title?: string;
  /** Pass an empty string to show the title alone. */
  subtitle?: string;
  size?: "sm" | "md" | "lg";
}

const ringMask = (stops: string) =>
  `radial-gradient(circle at 50% 50%, ${stops})`;

// Rings are tinted with `currentColor`, so one set covers light and dark mode
// and the loader can be recoloured via CSS `color`.
const RINGS: { id: string; style: CSSProperties }[] = [
  {
    id: "outer",
    style: {
      background:
        "conic-gradient(from 0deg, transparent 0deg, currentColor 90deg, transparent 180deg)",
      mask: ringMask("transparent 35%, black 37%, black 39%, transparent 41%"),
      WebkitMask: ringMask(
        "transparent 35%, black 37%, black 39%, transparent 41%",
      ),
      opacity: 0.8,
      animationDuration: "3s",
    },
  },
  {
    id: "primary",
    style: {
      background:
        "conic-gradient(from 0deg, transparent 0deg, currentColor 120deg, color-mix(in srgb, currentColor 50%, transparent) 240deg, transparent 360deg)",
      mask: ringMask("transparent 42%, black 44%, black 48%, transparent 50%"),
      WebkitMask: ringMask(
        "transparent 42%, black 44%, black 48%, transparent 50%",
      ),
      opacity: 0.9,
      animationDuration: "1.2s",
    },
  },
  {
    id: "counter",
    style: {
      background:
        "conic-gradient(from 180deg, transparent 0deg, color-mix(in srgb, currentColor 60%, transparent) 45deg, transparent 90deg)",
      mask: ringMask("transparent 52%, black 54%, black 56%, transparent 58%"),
      WebkitMask: ringMask(
        "transparent 52%, black 54%, black 56%, transparent 58%",
      ),
      opacity: 0.35,
      animationDuration: "4s",
      animationDirection: "reverse",
    },
  },
  {
    id: "accent",
    style: {
      background:
        "conic-gradient(from 270deg, transparent 0deg, color-mix(in srgb, currentColor 40%, transparent) 20deg, transparent 40deg)",
      mask: ringMask("transparent 61%, black 62%, black 63%, transparent 64%"),
      WebkitMask: ringMask(
        "transparent 61%, black 62%, black 63%, transparent 64%",
      ),
      opacity: 0.5,
      animationDuration: "3.5s",
    },
  },
];

// Compact concentric rings for small inline button/icon spinners (13px-32px)
// so ring strokes remain crisp and clearly visible at small pixel sizes.
const COMPACT_RINGS: { id: string; style: CSSProperties }[] = [
  {
    id: "primary",
    style: {
      background:
        "conic-gradient(from 0deg, transparent 0deg, currentColor 140deg, color-mix(in srgb, currentColor 45%, transparent) 250deg, transparent 360deg)",
      mask: ringMask("transparent 52%, black 56%, black 68%, transparent 72%"),
      WebkitMask: ringMask(
        "transparent 52%, black 56%, black 68%, transparent 72%",
      ),
      opacity: 0.95,
      animationDuration: "1.1s",
    },
  },
  {
    id: "counter",
    style: {
      background:
        "conic-gradient(from 180deg, transparent 0deg, currentColor 110deg, transparent 220deg)",
      mask: ringMask("transparent 26%, black 30%, black 42%, transparent 46%"),
      WebkitMask: ringMask(
        "transparent 26%, black 30%, black 42%, transparent 46%",
      ),
      opacity: 0.5,
      animationDuration: "2.4s",
      animationDirection: "reverse",
    },
  },
];

function joinClasses(...parts: Array<string | undefined | false>): string {
  return parts.filter(Boolean).join(" ");
}

export interface KokonutSpinnerProps {
  size?: number;
  className?: string;
}

/**
 * Compact inline concentric rounded spinner using the Kokonut UI ring aesthetic.
 */
export function KokonutSpinner({ size = 18, className }: KokonutSpinnerProps) {
  const safeClass = className
    ? className
        .split(/\s+/)
        .filter((token) => token && token !== "spin")
        .join(" ")
    : undefined;
  const rings = size >= 40 ? RINGS : COMPACT_RINGS;

  return (
    <span
      aria-hidden="true"
      className={joinClasses("kokonut-spinner-inline", safeClass)}
      style={{ width: size, height: size }}
    >
      {rings.map((ring) => (
        <span
          key={ring.id}
          className="kokonut-loader-ring"
          style={ring.style}
        />
      ))}
    </span>
  );
}

/**
 * Kokonut UI Loader (adapted for Ratil's CSS theme system with zero Tailwind dependency).
 */
export default function Loader({
  title = "Configuring your account...",
  subtitle = "Please wait while we prepare everything for you",
  size = "md",
  className,
  ...props
}: LoaderProps) {
  const hasCopy = Boolean(title || subtitle);

  return (
    <div
      className={joinClasses(
        "kokonut-loader",
        `is-${size}`,
        !hasCopy && "is-rings-only",
        className,
      )}
      {...props}
    >
      <div
        aria-hidden="true"
        className={joinClasses("kokonut-loader-rings", `is-${size}`)}
      >
        {RINGS.map((ring) => (
          <div
            className="kokonut-loader-ring"
            key={ring.id}
            style={ring.style}
          />
        ))}
      </div>

      {hasCopy ? (
        <output
          aria-live="polite"
          className={joinClasses("kokonut-loader-copy", `is-${size}`)}
        >
          {title ? (
            <span className="kokonut-loader-title">{title}</span>
          ) : null}
          {subtitle ? (
            <span className="kokonut-loader-subtitle">{subtitle}</span>
          ) : null}
        </output>
      ) : null}
    </div>
  );
}
