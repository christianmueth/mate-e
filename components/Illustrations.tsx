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

export function ConsultantScene() {
  return (
    <Art viewBox="0 0 320 200" className={SCENE} label="A consultant presenting a rising chart to clients">
      <rect width="320" height="200" fill="#ecfeff" />
      <rect x="106" y="20" width="176" height="106" rx="10" fill="#0f766e" />
      <rect x="120" y="34" width="64" height="8" rx="4" fill="#99f6e4" />
      <path d="M132 112V92m26 20V80m26 32V86m26 26V68m26 44V54" stroke="#2dd4bf" strokeWidth="13" strokeLinecap="butt" />
      <path d="m130 82 28-14 26 6 26-20 28-14m-12-2 13 1-1 13" stroke="#fbbf24" strokeWidth="4.500" />
      <Person x={58} y={74} s={1.35} shirt="#6366f1" />
      <path d="M84 118c12-4 20-12 28-24" stroke="#6366f1" strokeWidth="11" />
      <circle cx="114" cy="91" r="6" fill="#f2c7a5" />
      <Person x={160} y={156} s={0.95} shirt="#f59e0b" skin="#8d5a3b" hair="#1f1410" />
      <Person x={218} y={156} s={0.95} shirt="#14b8a6" skin="#e8b28c" hair="#7c4a21" />
      <Person x={274} y={156} s={0.95} shirt="#fb7185" skin="#c98d62" hair="#241a17" />
    </Art>
  );
}

export function FreelancerScene() {
  return (
    <Art viewBox="0 0 320 200" className={SCENE} label="A freelancer relaxing beside a laptop with the work already done">
      <rect width="320" height="200" fill="#eef2ff" />
      <rect x="22" y="20" width="96" height="92" rx="8" fill="#bae6fd" stroke="#fff" strokeWidth="6" />
      <circle cx="84" cy="54" r="15" fill="#fbbf24" />
      <path d="M25 96c18-18 34-14 48-4s28 4 42-6v23H25Z" fill="#5eead4" />
      <path d="M70 23v86M25 66h90" stroke="#fff" strokeWidth="5" />
      <Person x={160} y={68} s={1.45} shirt="#0d9488" skin="#c98d62" hair="#241a17" />
      <path d="M152 77q8 7 16 0" stroke="#5b3320" strokeWidth="2.500" />
      <rect y="144" width="320" height="56" fill="#c7d2fe" />
      <path d="M200 82h84a7 7 0 0 1 7 7v55h-98V89a7 7 0 0 1 7-7Z" fill={INK} />
      <rect x="201" y="90" width="82" height="48" rx="3" fill="#fff" />
      <Lines x={228} y={101} widths={[42, 34, 42]} gap={13} />
      <Check x={214} y={101} r={5.5} /><Check x={214} y={114} r={5.5} /><Check x={214} y={127} r={5.5} />
      <path d="M182 144h120l8 9H174Z" fill="#64748b" />
      <path d="M52 124h34v18a12 12 0 0 1-12 12H64a12 12 0 0 1-12-12Zm34 5h6a7 7 0 0 1 0 14h-6" fill="#fff" stroke="#fb7185" strokeWidth="4" />
      <path d="M62 114c-4-6 4-8 0-14m13 14c-4-6 4-8 0-14" stroke="#94a3b8" strokeWidth="3" />
    </Art>
  );
}

export function SmallBusinessScene() {
  return (
    <Art viewBox="0 0 320 200" className={SCENE} label="A small shop, open for business, with finished work flying out to clients">
      <rect width="320" height="200" fill="#f0fdfa" />
      <path d="M0 176h320v24H0Z" fill="#99f6e4" />
      <rect x="40" y="66" width="156" height="112" fill="#fff" stroke="#cbd5e1" strokeWidth="2.500" />
      <rect x="56" y="102" width="66" height="50" rx="4" fill="#bae6fd" />
      <Person x={89} y={112} s={0.76} shirt="#f59e0b" skin="#e8b28c" hair="#7c4a21" />
      <path d="M54 152h70" stroke={INK} strokeWidth="6" />
      <rect x="140" y="102" width="40" height="76" rx="3" fill="#0f766e" />
      <circle cx="172" cy="142" r="3" fill="#fbbf24" />
      <path d="M34 52h168l10 34H24Z" fill="#14b8a6" />
      <path d="M62 52 57 86h32l2-34Zm56 0v34h31l-3-34Zm56 0 7 34h31l-10-34Z" fill="#fff" />
      <path d="M24 86a15.700 13 0 0 0 31.300 0 15.700 13 0 0 0 31.300 0 15.700 13 0 0 0 31.400 0 15.700 13 0 0 0 31.300 0 15.700 13 0 0 0 31.300 0 15.700 13 0 0 0 31.400 0" fill="#0d9488" />
      <path d="M208 128c18-4 24-20 32-34" stroke="#94a3b8" strokeWidth="3" strokeDasharray="2 9" />
      <rect x="236" y="34" width="60" height="42" rx="7" fill="#fff" stroke="#14b8a6" strokeWidth="3" transform="rotate(8 266 55)" />
      <path d="m242 38 25 21 28-14" stroke="#14b8a6" strokeWidth="3.500" />
      <g transform="rotate(-7 258 120)"><rect x="238" y="96" width="42" height="54" rx="6" fill="#fff" stroke="#6366f1" strokeWidth="3" /><Lines x={247} y={110} widths={[24, 24, 16]} /></g>
      <Check x={298} y={38} />
      <Sparkle x={222} y={30} />
      <Sparkle x={300} y={108} s={0.8} color="#818cf8" />
    </Art>
  );
}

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
