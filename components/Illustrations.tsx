import type { ReactNode } from "react";
import AnimatedLogo from "@/components/AnimatedLogo";

/**
 * Drawn scenes for the homepage and About page, in the site's colors. They carry the message,
 * so the text beside them stays to a line. Each is one image to assistive tech.
 */

const INK = "#134e4a";
const LINE = "#cbd5e1";

function Art({ label, viewBox, className = "", children }: { label?: string; viewBox: string; className?: string; children: ReactNode }) {
  return (
    <svg viewBox={viewBox} className={className} fill="none" strokeLinecap="round" strokeLinejoin="round" {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}>
      {children}
    </svg>
  );
}

/** A sheet with faint lines of writing. */
function Lines({ x, y, widths, gap = 9, color = LINE, width = 4 }: { x: number; y: number; widths: number[]; gap?: number; color?: string; width?: number }) {
  return <>{widths.map((w, i) => <path key={i} d={`M${x} ${y + i * gap}h${w}`} stroke={color} strokeWidth={width} />)}</>;
}

function Check({ x, y, r = 11 }: { x: number; y: number; r?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${r / 11})`}>
      <circle r="11" fill="#10b981" stroke="#fff" strokeWidth="2.500" />
      <path d="m-4.500 .5 3 3 6-6.500" stroke="#fff" strokeWidth="2.800" />
    </g>
  );
}

function Sparkle({ x, y, s = 1, color = "#22d3ee" }: { x: number; y: number; s?: number; color?: string }) {
  return <path transform={`translate(${x} ${y}) scale(${s})`} d="M0-8C1-2 2-1 8 0 2 1 1 2 0 8-1 2-2 1-8 0-2-1-1-2 0-8Z" fill={color} />;
}

/** A simple person: head and shoulders. */
function Person({ x, y, s = 1, shirt, skin = "#f2c7a5", hair = "#3f2a20" }: { x: number; y: number; s?: number; shirt: string; skin?: string; hair?: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M-26 52c0-20 10-30 26-30s26 10 26 30Z" fill={shirt} />
      <path d="M-6 14h12v12a6 6 0 0 1-12 0Z" fill={skin} />
      <circle cy="3" r="15" fill={skin} />
      <path d="M-16 3C-18-13-8-19 2-18c11 0 16 8 14 20-3-6-7-9-12-9-7 1-14 1-20 10Z" fill={hair} />
    </g>
  );
}

function MessyInputs() {
  return (
    <Art viewBox="0 0 200 240" className="art-float w-full max-w-64 justify-self-end">
      <g transform="rotate(-9 62 58)">
        <rect x="24" y="20" width="78" height="76" rx="5" fill="#fde68a" />
        <path d="M36 40c8-7 12 6 20-1s14 5 24-2M36 56c10-5 15 5 26 0s12 3 18 0M36 72c7-4 14 4 25-1" stroke="#b45309" strokeWidth="3.500" />
      </g>
      <g transform="rotate(8 140 80)">
        <rect x="106" y="46" width="68" height="84" rx="6" fill="#fff" stroke={LINE} strokeWidth="2.500" />
        <rect x="114" y="56" width="26" height="13" rx="3" fill="#ef4444" />
        <Lines x={116} y={82} widths={[46, 32, 42, 22]} />
      </g>
      <g transform="rotate(5 58 150)">
        <rect x="22" y="112" width="74" height="70" rx="5" fill="#fecdd3" />
        <path d="M34 132c9-6 13 5 22 0s12 4 22-2M34 148c8-5 14 4 24 0M36 164l8-7 7 6 10-10" stroke="#be123c" strokeWidth="3.500" />
      </g>
      <g transform="rotate(-6 136 178)">
        <rect x="100" y="146" width="74" height="58" rx="6" fill="#fff" stroke={LINE} strokeWidth="2.500" />
        <rect x="107" y="153" width="60" height="44" rx="3" fill="#bae6fd" />
        <circle cx="153" cy="164" r="5" fill="#fbbf24" />
        <path d="m107 192 18-20 13 13 9-8 20 15v5h-60Z" fill="#0d9488" />
      </g>
      <text x="8" y="118" fontSize="30" fontWeight="700" fill="#94a3b8" transform="rotate(-14 8 118)">?</text>
      <text x="82" y="226" fontSize="26" fontWeight="700" fill="#94a3b8">?</text>
    </Art>
  );
}

function FinishedOutputs() {
  return (
    <Art viewBox="0 0 200 240" className="art-float art-float-late w-full max-w-64">
      <rect x="30" y="16" width="126" height="68" rx="10" fill="#fff" stroke="#99f6e4" strokeWidth="2.500" />
      <path d="m34 24 53 34c4 2.500 8 2.500 12 0l53-34" stroke="#14b8a6" strokeWidth="4" />
      <Check x={154} y={20} />
      <rect x="22" y="100" width="66" height="118" rx="8" fill="#fff" stroke="#a5b4fc" strokeWidth="2.500" />
      <rect x="32" y="111" width="34" height="8" rx="4" fill="#6366f1" />
      <Lines x={34} y={132} widths={[42, 42, 34, 42, 28]} />
      <path d="M36 198c6-10 9 6 14-2s8 3 14-3" stroke={INK} strokeWidth="3" />
      <Check x={87} y={104} />
      <rect x="102" y="116" width="86" height="60" rx="8" fill="#0f766e" />
      <path d="M115 162v-12m15 12v-22m15 22v-17m15 17v-32" stroke="#5eead4" strokeWidth="8" strokeLinecap="butt" />
      <path d="M145 176v20m-16 12 16-12 16 12" stroke="#94a3b8" strokeWidth="4" />
      <Check x={187} y={118} />
      <Sparkle x={14} y={88} />
      <Sparkle x={178} y={96} s={0.7} color="#818cf8" />
      <Sparkle x={108} y={226} s={0.8} color="#2dd4bf" />
    </Art>
  );
}

/** Rough notes go in, finished work comes out, with the robot in the middle. */
export function HandOffScene() {
  return (
    <div role="img" aria-label="Rough notes, files and photos go to Mate-E, and come back as a finished email, document and presentation" className="grid w-full grid-cols-[1fr_auto_1fr] items-center gap-1 sm:gap-5">
      <MessyInputs />
      <AnimatedLogo className="w-36 sm:w-60" />
      <FinishedOutputs />
    </div>
  );
}

const SCENE = "h-auto w-full";

export function CalendarScene() {
  const meetings = [[0, 0], [1, 2], [3, 1], [4, 0]];
  const work = [[0, 1], [2, 0], [3, 2]];
  return (
    <Art viewBox="0 0 320 180" className={SCENE} label="A week with focused work fitted neatly between meetings">
      <rect width="320" height="180" fill="#ecfeff" />
      <rect x="34" y="20" width="252" height="144" rx="14" fill="#fff" stroke="#99f6e4" strokeWidth="2.500" />
      <path d="M34 48V34a14 14 0 0 1 14-14h224a14 14 0 0 1 14 14v14Z" fill="#0d9488" />
      <path d="M84 12v16m152-16v16" stroke={INK} strokeWidth="6" />
      {[0, 1, 2, 3, 4].map((day) => [0, 1, 2].map((row) => <rect key={`${day}-${row}`} x={46 + day * 47} y={60 + row * 33} width="40" height="26" rx="5" fill="#f1f5f9" />))}
      {meetings.map(([day, row]) => <rect key={`m${day}-${row}`} x={46 + day * 47} y={60 + row * 33} width="40" height="26" rx="5" fill="#bae6fd" />)}
      {work.map(([day, row]) => <g key={`w${day}-${row}`}><rect x={46 + day * 47} y={60 + row * 33} width="40" height="26" rx="5" fill="#6366f1" /><Sparkle x={66 + day * 47} y={73 + row * 33} s={0.85} color="#fff" /></g>)}
      <Check x={284} y={160} r={14} />
    </Art>
  );
}

export function InboxScene() {
  return (
    <Art viewBox="0 0 320 180" className={SCENE} label="A reply arriving in an inbox, with the answer already drafted">
      <rect width="320" height="180" fill="#eef2ff" />
      <path d="M46 78 122 30a14 14 0 0 1 15 0l76 48v74a10 10 0 0 1-10 10H56a10 10 0 0 1-10-10Z" fill="#0f766e" />
      <rect x="66" y="46" width="127" height="90" rx="7" fill="#fff" />
      <circle cx="86" cy="66" r="9" fill="#fb7185" />
      <Lines x={104} y={62} widths={[66, 44]} />
      <Lines x={80} y={88} widths={[98, 84]} />
      <path d="m46 80 72 46a21 21 0 0 0 23 0l72-46v72a10 10 0 0 1-10 10H56a10 10 0 0 1-10-10Z" fill="#14b8a6" />
      <path d="M218 58c22-20 48-12 58 6m2-18-1 19-19-2" stroke="#6366f1" strokeWidth="6" />
      <rect x="222" y="88" width="76" height="52" rx="12" fill="#fff" stroke="#a5b4fc" strokeWidth="2.500" />
      <Lines x={236} y={104} widths={[48, 48, 28]} gap={10} />
      <Check x={297} y={90} r={13} />
      <Sparkle x={34} y={40} />
    </Art>
  );
}
