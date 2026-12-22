import type { ReactNode } from "react";

/**
 * Hologram-style pictures of the people Mate-E is for: a see-through, scan-lined bust standing
 * on a light projector, with floating screens that show their work. Pure SVG, so they stay sharp
 * and light. The motion (flicker, a scan sweep, floating screens) is CSS in globals.css
 * (.holo-*) and stops for people who ask for reduced motion.
 */

type Holo = { id: string; label: string; x: number; color: string; accent: string; panels: ReactNode };

/** Head and shoulders, standing on y = 0 and centered on x = 0. */
const BUST = "M-60 0C-60-30-44-45-14-49V-58C-22-62-28-72-29-86-31-110-17-124 0-124S31-110 29-86C28-72 22-62 14-58V-49C44-45 60-30 60 0Z";

function Scene({ id, label, x, color, accent, panels }: Holo) {
  const p = (name: string) => `holo-${id}-${name}`;
  return (
    <svg viewBox="0 0 320 200" className="h-auto w-full" role="img" aria-label={label}>
      <defs>
        <linearGradient id={p("bg")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#020617" />
          <stop offset="1" stopColor="#0b1a33" />
        </linearGradient>
        <radialGradient id={p("glow")} cx="0.5" cy="1" r="0.75">
          <stop offset="0" stopColor={color} stopOpacity="0.35" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={p("beam")} x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor={color} stopOpacity="0.45" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
        <linearGradient id={p("body")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.55" />
          <stop offset="1" stopColor={accent} stopOpacity="0.12" />
        </linearGradient>
        <pattern id={p("lines")} width="4" height="3.5" patternUnits="userSpaceOnUse">
          <path d="M0 .5h4" stroke="#e0f2fe" strokeWidth="0.7" strokeOpacity="0.55" />
        </pattern>
        <clipPath id={p("clip")}>
          <path d={BUST} />
        </clipPath>
        <filter id={p("blur")} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="3" />
        </filter>
      </defs>

      <rect width="320" height="200" fill={`url(#${p("bg")})`} />
      <rect width="320" height="200" fill={`url(#${p("glow")})`} />
      {/* Floor grid, in perspective. */}
      <g stroke={color} strokeOpacity="0.16" strokeWidth="0.8">
        {[-260, -180, -100, -40, 0, 40, 100, 180, 260].map((dx) => <path key={dx} d={`M${160 + dx * 0.25} 150L${160 + dx} 200`} />)}
        {[156, 166, 180, 198].map((y) => <path key={y} d={`M0 ${y}H320`} />)}
      </g>

      <g>{panels}</g>

      {/* The person, projected from a pad on the floor. */}
      <g transform={`translate(${x} 168)`}>
        <path d="M-34 0L-70-150H70L34 0Z" fill={`url(#${p("beam")})`} opacity="0.55" />
        <g className="holo-flicker">
          <path d={BUST} fill={color} opacity="0.35" filter={`url(#${p("blur")})`} />
          <path d={BUST} fill={`url(#${p("body")})`} />
          <g clipPath={`url(#${p("clip")})`}>
            <rect x="-62" y="-130" width="124" height="132" fill={`url(#${p("lines")})`} />
            {/* Contour lines across the head and shoulders. */}
            <g fill="none" stroke="#e0f2fe" strokeOpacity="0.4" strokeWidth="0.8">
              <ellipse cx="0" cy="-92" rx="30" ry="8" />
              <ellipse cx="0" cy="-108" rx="26" ry="6.500" />
              <ellipse cx="0" cy="-75" rx="25" ry="6" />
              <path d="M-11-88h7M4-88h7M-3-80l3 4 3-4" strokeOpacity="0.7" />
              <path d="M0-124v66M-16-120c-8 18-8 40 0 58M16-120c8 18 8 40 0 58M-58-6c20 6 96 6 116 0M-50-28c18 6 82 6 100 0" />
            </g>
            <rect className="holo-scan" x="-62" y="-130" width="124" height="10" fill="#f0f9ff" opacity="0.28" />
          </g>
          <path d={BUST} fill="none" stroke="#e0f2fe" strokeWidth="1.2" strokeOpacity="0.85" />
        </g>
        <ellipse cx="0" cy="2" rx="40" ry="7" fill={color} opacity="0.35" filter={`url(#${p("blur")})`} />
        <ellipse cx="0" cy="2" rx="34" ry="5" fill="none" stroke={color} strokeWidth="2" />
        <ellipse cx="0" cy="2" rx="22" ry="3" fill="none" stroke="#e0f2fe" strokeOpacity="0.7" strokeWidth="1" />
      </g>
    </svg>
  );
}

/** A floating holographic screen. */
function Panel({ x, y, w, h, color, children, delay = 0 }: { x: number; y: number; w: number; h: number; color: string; children?: ReactNode; delay?: number }) {
  return (
    <g className="holo-float" style={{ animationDelay: `${delay}s` }}>
      <rect x={x} y={y} width={w} height={h} rx="6" fill={color} fillOpacity="0.08" stroke={color} strokeOpacity="0.8" strokeWidth="1.1" />
      <path d={`M${x + 6} ${y}h${Math.min(26, w / 3)}`} stroke="#e0f2fe" strokeWidth="2" strokeLinecap="round" />
      {children}
    </g>
  );
}

const CYAN = "#22d3ee";
const VIOLET = "#a78bfa";
const TEAL = "#2dd4bf";
const PINK = "#f0abfc";
const INDIGO = "#818cf8";

export function ConsultantHolo() {
  return (
    <Scene
      id="consultant"
      label="Hologram of a consultant beside floating screens: a rising bar chart and a stack of slides"
      x={92}
      color={CYAN}
      accent={VIOLET}
      panels={
        <>
          <Panel x={212} y={18} w={84} h={52} color={VIOLET} delay={0.8}>
            <path d="M222 34h40M222 44h52M222 54h30" stroke={VIOLET} strokeOpacity="0.8" strokeWidth="3" strokeLinecap="round" />
          </Panel>
          <Panel x={172} y={52} w={124} h={84} color={CYAN}>
            <g fill={CYAN} fillOpacity="0.55">
              {[22, 34, 30, 48, 60].map((h, i) => <rect key={i} x={186 + i * 20} y={124 - h} width="11" height={h} rx="2" />)}
            </g>
            <path d="M190 96l20-10 20 4 20-16 20-12" fill="none" stroke="#fde68a" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M262 61l9 1-1 9" fill="none" stroke="#fde68a" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          </Panel>
        </>
      }
    />
  );
}

export function FreelancerHolo() {
  return (
    <Scene
      id="freelancer"
      label="Hologram of a freelancer between floating screens: a finished checklist and a clock with time freed up"
      x={160}
      color={TEAL}
      accent={PINK}
      panels={
        <>
          <Panel x={16} y={34} w={86} h={78} color={TEAL}>
            {[0, 1, 2].map((i) => (
              <g key={i}>
                <circle cx={30} cy={56 + i * 18} r="5.5" fill={TEAL} fillOpacity="0.85" />
                <path d={`M27.5 ${56 + i * 18}l2 2 3.5-4`} fill="none" stroke="#022c22" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                <path d={`M41 ${56 + i * 18}h${[50, 40, 46][i]}`} stroke={TEAL} strokeOpacity="0.7" strokeWidth="3" strokeLinecap="round" />
              </g>
            ))}
          </Panel>
          <Panel x={226} y={30} w={78} h={78} color={PINK} delay={1}>
            <circle cx="265" cy="71" r="24" fill="none" stroke={PINK} strokeOpacity="0.25" strokeWidth="6" />
            <path d="M265 47a24 24 0 0 1 22.8 31.400" fill="none" stroke={PINK} strokeWidth="6" strokeLinecap="round" />
            <path d="M265 71V58m0 13 9 6" stroke="#fdf4ff" strokeWidth="2.2" strokeLinecap="round" />
          </Panel>
        </>
      }
    />
  );
}

export function SmallBusinessHolo() {
  return (
    <Scene
      id="small-business"
      label="Hologram of a small business owner beside a floating storefront, with documents and emails flying out to clients"
      x={96}
      color={INDIGO}
      accent={CYAN}
      panels={
        <>
          <Panel x={176} y={60} w={86} h={76} color={INDIGO}>
            <path d="M184 84h70l-6-14h-58Z" fill={INDIGO} fillOpacity="0.5" />
            <path d="M184 84q8.750 9 17.500 0 8.750 9 17.500 0 8.750 9 17.500 0 8.750 9 17.500 0" fill="none" stroke="#e0e7ff" strokeWidth="1.4" />
            <rect x="192" y="96" width="24" height="18" rx="2" fill="none" stroke={INDIGO} strokeWidth="1.4" />
            <rect x="226" y="96" width="20" height="32" rx="2" fill={INDIGO} fillOpacity="0.35" stroke={INDIGO} strokeWidth="1.4" />
          </Panel>
          <path d="M248 60c14-14 22-22 30-36" fill="none" stroke={CYAN} strokeOpacity="0.6" strokeWidth="1.4" strokeDasharray="2 6" strokeLinecap="round" />
          <Panel x={262} y={14} w={42} h={30} color={CYAN} delay={0.6}>
            <path d="M266 20l17 12 17-12" fill="none" stroke={CYAN} strokeWidth="1.5" strokeLinejoin="round" />
          </Panel>
          <Panel x={276} y={70} w={30} h={40} color={CYAN} delay={1.3}>
            <path d="M282 84h18M282 92h18M282 100h12" stroke={CYAN} strokeOpacity="0.8" strokeWidth="2" strokeLinecap="round" />
          </Panel>
        </>
      }
    />
  );
}
