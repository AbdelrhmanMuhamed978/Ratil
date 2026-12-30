import { useCallback, useRef } from "react";
import { flushSync } from "react-dom";

export type ThemeMode = "light" | "dark";

type ViewTransitionDocument = Document & {
  startViewTransition?: (callback: () => void | Promise<void>) => {
    ready: Promise<void>;
    finished: Promise<void>;
  };
};

/**
 * Triggers a circular radial View Transition expanding from `originEl`'s center
 * (inspired by @arunachalam's AnimatedThemeToggler). Falls back cleanly when
 * View Transitions are unavailable or reduced motion is preferred.
 */
export async function runThemeViewTransition(
  originEl: HTMLElement | null,
  applyTheme: () => void,
): Promise<void> {
  const doc = document as ViewTransitionDocument;
  const reducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  if (!doc.startViewTransition || reducedMotion) {
    applyTheme();
    return;
  }

  let centerX = window.innerWidth / 2;
  let centerY = window.innerHeight / 2;
  if (originEl) {
    const { left, top, width, height } = originEl.getBoundingClientRect();
    centerX = left + width / 2;
    centerY = top + height / 2;
  }

  const maxDistance = Math.hypot(
    Math.max(centerX, window.innerWidth - centerX),
    Math.max(centerY, window.innerHeight - centerY),
  );

  const transition = doc.startViewTransition(() => {
    flushSync(() => {
      applyTheme();
    });
  });

  try {
    await transition.ready;
    document.documentElement.animate(
      {
        clipPath: [
          `circle(0px at ${centerX}px ${centerY}px)`,
          `circle(${maxDistance}px at ${centerX}px ${centerY}px)`,
        ],
      },
      {
        duration: 700,
        easing: "ease-in-out",
        pseudoElement: "::view-transition-new(root)",
      },
    );
  } catch {
    // Theme was already applied inside flushSync; ignore cancelled transition.
  }
}

export interface AnimatedThemeTogglerProps {
  theme: ThemeMode;
  onThemeChange: (next: ThemeMode) => void;
  className?: string;
}

const SUN_PATHS = [
  "M12.4058 17.7625C15.1672 17.7625 17.4058 15.5239 17.4058 12.7625C17.4058 10.0011 15.1672 7.76251 12.4058 7.76251C9.64434 7.76251 7.40576 10.0011 7.40576 12.7625C7.40576 15.5239 9.64434 17.7625 12.4058 17.7625Z",
  "M12.4058 1.76251V3.76251",
  "M12.4058 21.7625V23.7625",
  "M4.62598 4.98248L6.04598 6.40248",
  "M18.7656 19.1225L20.1856 20.5425",
  "M1.40576 12.7625H3.40576",
  "M21.4058 12.7625H23.4058",
  "M4.62598 20.5425L6.04598 19.1225",
  "M18.7656 6.40248L20.1856 4.98248",
];

const MOON_PATH =
  "M21.1918 13.2013C21.0345 14.9035 20.3957 16.5257 19.35 17.8781C18.3044 19.2305 16.8953 20.2571 15.2875 20.8379C13.6797 21.4186 11.9398 21.5294 10.2713 21.1574C8.60281 20.7854 7.07479 19.9459 5.86602 18.7371C4.65725 17.5283 3.81774 16.0003 3.4457 14.3318C3.07367 12.6633 3.18451 10.9234 3.76526 9.31561C4.346 7.70783 5.37263 6.29868 6.72501 5.25307C8.07739 4.20746 9.69959 3.56862 11.4018 3.41132C10.4052 4.75958 9.92564 6.42077 10.0503 8.09273C10.175 9.76469 10.8957 11.3364 12.0812 12.5219C13.2667 13.7075 14.8384 14.4281 16.5104 14.5528C18.1823 14.6775 19.8435 14.1979 21.1918 13.2013Z";

/**
 * Combines @arunachalam's circular View Transition reveal with
 * @axai-kaizoku's SolarSwitch animated SVG sun/moon morph.
 */
export function AnimatedThemeToggler({
  theme,
  onThemeChange,
  className = "",
}: AnimatedThemeTogglerProps) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const isDark = theme === "dark";

  const handleToggle = useCallback(() => {
    const nextTheme: ThemeMode = isDark ? "light" : "dark";
    void runThemeViewTransition(buttonRef.current, () => {
      document.documentElement.dataset.theme = nextTheme;
      onThemeChange(nextTheme);
    });
  }, [isDark, onThemeChange]);

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={handleToggle}
      className={`animated-theme-toggler ${isDark ? "is-dark" : "is-light"} ${className}`.trim()}
      aria-label={isDark ? "تفعيل الوضع الفاتح" : "تفعيل الوضع الليلي"}
      title={isDark ? "الوضع الفاتح" : "الوضع الليلي"}
      aria-pressed={isDark}
    >
      <svg
        className="solar-switch-svg"
        width="20"
        height="20"
        viewBox="0 0 25 25"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        {SUN_PATHS.map((d, idx) => (
          <path
            key={idx}
            d={d}
            pathLength={1}
            className="solar-switch-path is-sun"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
        <path
          d={MOON_PATH}
          pathLength={1}
          className="solar-switch-path is-moon"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}
