"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * A plain scrolling box for a list that can get long: it grows with its content up to maxHeight,
 * then scrolls with the browser's own scrollbar. The side padding keeps buttons' hover glow from
 * being cut off. Keyboard users can focus it to scroll, but only once there is something to scroll.
 */
export default function ScrollList({ children, label, maxHeight = "28rem", className = "" }: { children: ReactNode; label: string; maxHeight?: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);

  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const check = () => setScrolls(box.scrollHeight > box.clientHeight + 2);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(box);
    if (box.firstElementChild) observer.observe(box.firstElementChild);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      role="region"
      aria-label={label}
      tabIndex={scrolls ? 0 : undefined}
      style={{ maxHeight }}
      className={`-mx-3 overflow-y-auto overflow-x-hidden px-3 focus-visible:outline-2 focus-visible:outline-teal-500 ${className}`}
    >
      <div>{children}</div>
    </div>
  );
}
