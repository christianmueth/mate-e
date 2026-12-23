"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * The look of every page: a slow ambient background, buttons
 * that light up, and cards (`ai-card`, and highlighted `section.ai-glow` ones) lit where the pointer is. The styles are in globals.css
 * under .ai-ui; this only tells the card under the pointer where the light goes.
 */
export default function AiSurface({ children, className = "" }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const surface = ref.current;
    if (!surface) return;
    let lit: HTMLElement | null = null;
    let frame = 0;
    const turnOff = () => {
      cancelAnimationFrame(frame);
      lit?.style.removeProperty("--mx");
      lit?.style.removeProperty("--my");
      lit = null;
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      const card = (event.target as Element).closest?.<HTMLElement>(".ai-card, section.ai-glow") ?? null;
      if (card !== lit) turnOff();
      if (!card) return;
      lit = card;
      const { clientX, clientY } = event;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = card.getBoundingClientRect();
        card.style.setProperty("--mx", `${Math.round(clientX - box.left)}px`);
        card.style.setProperty("--my", `${Math.round(clientY - box.top)}px`);
      });
    };
    surface.addEventListener("pointermove", onMove, { passive: true });
    surface.addEventListener("pointerleave", turnOff);
    return () => {
      turnOff();
      surface.removeEventListener("pointermove", onMove);
      surface.removeEventListener("pointerleave", turnOff);
    };
  }, []);

  return <div ref={ref} className={`ai-ui ${className}`}>{children}</div>;
}
