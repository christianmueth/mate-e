"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";
import styles from "./AnimatedLogo.module.css";

/**
 * The Mate-E robot, alive: it powers on in front of a glowing core, its eyes blink and follow the
 * pointer, its chest shows a live readout and its spyglass scans. Everything is CSS and SVG over
 * /logo-base.webp, which is /logo.png with the eyes, smile and chart erased so they can be drawn
 * here. All drawings share the artwork's 1000 x 1000 coordinates.
 */
const ORBIT = "M20 560a480 128 0 1 1 960 0a480 128 0 1 1 -960 0";
/** Data rising through the core: x, size, seconds, delay. */
const SPARKS = [[250, 9, 5, 0], [330, 6, 6.5, 2.1], [410, 8, 5.6, 3.4], [600, 6, 6, 0.9], [680, 9, 5.2, 2.7], [750, 7, 6.8, 1.6]];
const NODES = [[235, 330], [330, 215], [500, 160], [665, 215], [772, 330], [800, 520], [690, 720], [300, 720], [200, 520]];

/** Eyes and smile in the artwork's coordinates; hovering swaps in happy eyes. */
function Face() {
  return (
    <g className={styles.face}>
      <g className={styles.look}>
        <g className={styles.eyes}>
          <ellipse cx="464" cy="351" rx="15" ry="23" />
          <ellipse cx="551" cy="351" rx="15" ry="23" />
        </g>
        <g className={styles.happy}>
          <path d="M446 362q18-34 36 0" />
          <path d="M533 362q18-34 36 0" />
        </g>
        <path d="M493 391q19 20 39 0" />
      </g>
    </g>
  );
}

export default function AnimatedLogo({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const logo = ref.current;
    if (!logo) return;
    // Nothing runs while the logo is off screen.
    const observer = new IntersectionObserver(([entry]) => {
      logo.dataset.paused = String(!entry.isIntersecting);
    });
    observer.observe(logo);

    let frame = 0;
    const onMove = (event: PointerEvent) => {
      if (event.pointerType === "touch" || logo.dataset.paused === "true") return;
      const { clientX, clientY } = event;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = logo.getBoundingClientRect();
        const limit = (value: number) => Math.max(-1, Math.min(1, value));
        logo.style.setProperty("--look-x", limit((clientX - box.left - box.width / 2) / 360).toFixed(3));
        logo.style.setProperty("--look-y", limit((clientY - box.top - box.height / 2) / 300).toFixed(3));
      });
    };
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!still) window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
    };
  }, []);

  return (
    <div ref={ref} className={`${styles.logo} ${className}`}>
      <div aria-hidden="true" className={styles.aura} />
      <svg aria-hidden="true" viewBox="0 0 1000 1000" className={styles.layer}>
        <defs>
          <radialGradient id="logo-core" cx="50%" cy="42%" r="62%">
            <stop offset="0" stopColor="#12616b" />
            <stop offset="0.5" stopColor="#0a2f45" />
            <stop offset="1" stopColor="#050d1f" />
          </radialGradient>
          <linearGradient id="logo-rim" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#5eead4" />
            <stop offset="0.5" stopColor="#22d3ee" />
            <stop offset="1" stopColor="#818cf8" />
          </linearGradient>
          <pattern id="logo-grid" width="46" height="46" patternUnits="userSpaceOnUse">
            <path d="M46 0H0V46" fill="none" stroke="#5eead4" strokeOpacity="0.16" strokeWidth="1.5" />
          </pattern>
          <clipPath id="logo-disc"><circle cx="500" cy="500" r="372" /></clipPath>
        </defs>
        <g className={styles.core}>
          <circle cx="500" cy="500" r="378" fill="url(#logo-core)" />
          <g clipPath="url(#logo-disc)">
            <rect x="100" y="54" width="800" height="892" fill="url(#logo-grid)" className={styles.grid} />
            <path d={`M${NODES.map((node) => node.join(" ")).join("L")}Z`} className={styles.links} />
            {NODES.map(([x, y], index) => <circle key={x + y * 1000} cx={x} cy={y} r="7" className={styles.node} style={{ animationDelay: `${index * 0.28}s` }} />)}
            {SPARKS.map(([x, size, seconds, delay]) => <rect key={x} x={x} y="860" width={size} height={size * 2.6} rx="3" className={styles.spark} style={{ animationDuration: `${seconds}s`, animationDelay: `${delay}s` }} />)}
          </g>
          <circle cx="500" cy="500" r="378" fill="none" stroke="url(#logo-rim)" strokeWidth="9" className={styles.rim} />
        </g>
        <circle cx="500" cy="500" r="414" className={styles.ticks} />
        <circle cx="500" cy="500" r="444" className={styles.arcs} />
        <g transform="rotate(-14 500 560)">
          <path d="M20 560a480 128 0 0 1 960 0" className={styles.orbit} />
          <circle r="15" className={styles.satellite} style={{ offsetPath: `path("${ORBIT}")` }} />
        </g>
      </svg>

      <div className={styles.robot}>
        <Image src="/logo-base.webp" alt="Mate-E logo" fill sizes="(min-width: 640px) 304px, 240px" priority className={styles.art} />
        <svg aria-hidden="true" viewBox="0 0 1000 1000" className={styles.layer}>
          <defs>
            <linearGradient id="logo-beam" gradientUnits="userSpaceOnUse" x1="830" y1="0" x2="1090" y2="0">
              <stop offset="0" stopColor="#22d3ee" stopOpacity="0.75" />
              <stop offset="1" stopColor="#818cf8" stopOpacity="0" />
            </linearGradient>
          </defs>
          <Face />
          <g className={styles.bars}>
            <rect x="490" y="490" width="14" height="40" />
            <rect x="512" y="490" width="14" height="40" />
            <rect x="534" y="490" width="15" height="40" />
          </g>
          <path d="M826 288L1090 190V400L826 344Z" fill="url(#logo-beam)" className={styles.beam} />
          <ellipse cx="823" cy="313" rx="11" ry="23" className={styles.lens} />
        </svg>
        <div aria-hidden="true" className={styles.scan} />
      </div>

      <svg aria-hidden="true" viewBox="0 0 1000 1000" className={styles.layer}>
        <g transform="rotate(-14 500 560)">
          <path d="M980 560a480 128 0 0 1 -960 0" className={styles.orbit} />
          <circle r="17" className={`${styles.satellite} ${styles.near}`} style={{ offsetPath: `path("${ORBIT}")` }} />
        </g>
      </svg>
    </div>
  );
}

/**
 * The small version, in the top bar and wherever Mate-E does the work: the robot's blinking face in
 * a turning ring. While `busy` it glows and looks around. `small` fits inside a button.
 */
export function LogoMark({ busy = false, small = false }: { busy?: boolean; small?: boolean }) {
  return (
    <span aria-hidden="true" className={`${styles.mark} ${small ? styles.small : ""} ${busy ? styles.busy : ""}`}>
      <span className={styles.markFace}>
        <Image src="/logo-base.webp" alt="" fill sizes="88px" className={styles.art} />
        <svg viewBox="0 0 1000 1000" className={styles.layer}><Face /></svg>
      </span>
    </span>
  );
}
