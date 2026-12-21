import { Orbitron } from "next/font/google";
import type { CSSProperties } from "react";
import styles from "./RobotText.module.css";

const orbitron = Orbitron({ subsets: ["latin"], weight: "700" });

/**
 * Text in Mate-E's robotic voice: it powers on letter by letter, then a light keeps running through
 * it. With `typed`, it is typed out behind a block cursor. Its space is reserved from the start, so
 * nothing on the page moves. Screen readers get the plain sentence.
 */
export default function RobotText({ text, typed = false, delay = 0, className = "" }: { text: string; typed?: boolean; delay?: number; className?: string }) {
  const step = typed ? 65 : 90;
  return (
    <span className={`${orbitron.className} ${styles.text} ${typed ? styles.typed : ""} ${className}`}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {[...text].map((letter, index) => (
          <span key={index} className={styles.letter} style={{ "--on": `${delay + index * step}ms`, "--i": index } as CSSProperties}>{letter}</span>
        ))}
        {typed ? <span className={styles.cursor} style={{ "--on": `${delay + text.length * step}ms` } as CSSProperties} /> : null}
      </span>
    </span>
  );
}
