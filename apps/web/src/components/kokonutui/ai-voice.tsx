import { type HTMLAttributes, useEffect, useRef } from "react";

const POINTS = 44;
const WAVE_SPEED = 3.2; // radians per second — calm horizontal travel
const EDGE_MASK =
  "linear-gradient(to right, transparent, black 12%, black 88%, transparent)";

function buildFlatLinePath(width: number, midY: number): string {
  return `M 0 ${midY.toFixed(2)} L ${width.toFixed(2)} ${midY.toFixed(2)}`;
}

function buildWavePath(
  width: number,
  midY: number,
  maxAmp: number,
  amplitude: number,
  phase: number,
): string {
  if (amplitude <= 0.004) {
    return buildFlatLinePath(width, midY);
  }
  const ampPx = maxAmp * amplitude;
  let d = "";
  for (let i = 0; i < POINTS; i += 1) {
    const u = i / (POINTS - 1);
    const x = u * width;
    // Smooth envelope keeps both ends anchored cleanly to the horizontal centerline
    const envelope = Math.pow(Math.sin(Math.PI * u), 1.5);
    const harmonic =
      0.72 * Math.sin(u * Math.PI * 3.5 - phase) +
      0.28 * Math.sin(u * Math.PI * 7 - phase * 1.45);
    const y = midY + envelope * ampPx * harmonic;
    d += i === 0 ? `M ${x.toFixed(2)} ${y.toFixed(2)}` : ` L ${x.toFixed(2)} ${y.toFixed(2)}`;
  }
  return d;
}

export interface VoiceWaveProps
  extends Omit<HTMLAttributes<HTMLDivElement>, "children"> {
  /** Whether live audio capture is currently active. */
  active: boolean;
  /** Whether the session is paused (holds a calm straight horizontal line). */
  paused?: boolean;
  /** Live normalized input level from 0 to 1 from the microphone analyser. */
  level?: number;
  /** Controls horizontal width (`barCount * 5` px, default 48 -> 240px). */
  barCount?: number;
  /** Height of the waveform viewport in pixels (default 32). */
  height?: number;
}

/**
 * Smooth horizontal sound-wave line driven directly by live microphone input.
 * Rests as a straight horizontal line in silence/idle and ripples calmly along
 * the horizontal axis with speech amplitude (60fps rAF, zero React re-renders).
 */
export function VoiceWave({
  active,
  paused = false,
  level = 0,
  barCount = 48,
  height = 32,
  className = "",
  style,
  ...props
}: VoiceWaveProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const pathRef = useRef<SVGPathElement>(null);
  const levelRef = useRef(level);

  useEffect(() => {
    levelRef.current = level;
  }, [level]);

  const width = Math.max(48, barCount * 5);
  const midY = height / 2;
  const maxAmp = Math.max(8, height * 0.48 - 1);

  useEffect(() => {
    const pathEl = pathRef.current;
    const root = rootRef.current;
    if (!pathEl || !root) return;

    if (!active) {
      pathEl.setAttribute("d", buildFlatLinePath(width, midY));
      return;
    }

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      pathEl.setAttribute("d", buildFlatLinePath(width, midY));
      return;
    }

    let phase = 0;
    let smoothAmp = 0;
    let last = performance.now();
    let frame = 0;

    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.08);
      last = now;
      phase += dt * WAVE_SPEED;

      const raw = Number.isFinite(levelRef.current) ? levelRef.current : 0;
      const clamped = Math.max(0, Math.min(1, raw));
      // Noise floor keeps silence as a clean straight horizontal line, while a
      // responsive power curve amplifies normal speech so wave peaks rise higher.
      const targetAmp = clamped < 0.04 ? 0 : Math.min(1, Math.pow(clamped, 0.58) * 1.18);
      const lerpRate = targetAmp > smoothAmp ? 0.28 : 0.12;
      smoothAmp += (targetAmp - smoothAmp) * lerpRate;

      pathEl.setAttribute("d", buildWavePath(width, midY, maxAmp, smoothAmp, phase));
      frame = window.requestAnimationFrame(tick);
    };

    const start = () => {
      window.cancelAnimationFrame(frame);
      last = performance.now();
      frame = window.requestAnimationFrame(tick);
    };

    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) start();
      else window.cancelAnimationFrame(frame);
    });
    observer.observe(root);
    start();

    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frame);
    };
  }, [active, maxAmp, midY, width]);

  return (
    <div
      {...props}
      ref={rootRef}
      dir="ltr"
      aria-hidden="true"
      className={`ai-voice-wave ${active ? "is-active" : ""} ${paused ? "is-paused" : ""} ${className}`.trim()}
      style={{
        height,
        width,
        maskImage: EDGE_MASK,
        WebkitMaskImage: EDGE_MASK,
        ...style,
      }}
    >
      <svg
        className="ai-voice-wave-svg"
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        fill="none"
      >
        <path
          ref={pathRef}
          className="ai-voice-wave-line"
          d={buildFlatLinePath(width, midY)}
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

export default VoiceWave;
