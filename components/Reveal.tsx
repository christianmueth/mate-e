"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Animates its children in when they scroll into view (styles in globals.css).
 * Content is visible in the HTML and only hidden after mount if it is still below the
 * screen, so it shows without JavaScript, for search engines and with reduced motion.
 */
export default function Reveal({
  children,
  effect = "drop",
  delay = 0,
  className = "",
}: {
  children: ReactNode;
  effect?: "drop" | "pop";
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element || !("IntersectionObserver" in window)) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (element.getBoundingClientRect().top < window.innerHeight) return;

    element.dataset.reveal = "hidden";
    const show = () => {
      element.dataset.reveal = "shown";
      observer.disconnect();
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        // Also show anything that was jumped past, for example by an anchor link.
        if (entry.isIntersecting || entry.boundingClientRect.top < 0) show();
      },
      { rootMargin: "0px 0px -8% 0px" }
    );
    observer.observe(element);
    element.addEventListener("focusin", show, { once: true });
    return () => {
      observer.disconnect();
      element.removeEventListener("focusin", show);
      delete element.dataset.reveal;
    };
  }, []);

  return (
    <div ref={ref} className={`reveal reveal-${effect} ${className}`} style={delay ? { transitionDelay: `${delay}ms` } : undefined}>
      {children}
    </div>
  );
}
