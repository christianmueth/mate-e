import type { ReactNode } from "react";

/**
 * Hologram-style pictures of the people Mate-E is for, each acting out its card's line:
 * a consultant turning one call into a plan and a pitch, a freelancer at a laptop with the
 * admin done and billable hours up, and a small business owner with a projected team behind
 * the shop. Pure SVG, so they stay sharp and light. The motion (flicker, a scan sweep,
 * floating screens) is CSS in globals.css (.holo-*) and stops for people who ask for reduced motion.
 */

/** Head and shoulders, standing on y = 0 and centered on x = 0. */
const BUST = "M-60 0C-60-30-44-45-14-49V-58C-22-62-28-72-29-86-31-110-17-124 0-124S31-110 29-86C28-72 22-62 14-58V-49C44-45 60-30 60 0Z";

const CYAN = "#22d3ee";
const VIOLET = "#a78bfa";
const TEAL = "#2dd4bf";
const PINK = "#f0abfc";
const INDIGO = "#818cf8";
const AMBER = "#fde68a";
const ICE = "#e0f2fe";

function Scene({ id, label, color, children }: { id: string; label: string; color: string; children: ReactNode }) {
  return (
    <svg viewBox="0 0 320 200" className="h-auto w-full" role="img" aria-label={label}>
      <defs>
        <linearGradient id={`holo-${id}-bg`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#020617" />
          <stop offset="1" stopColor="#0b1a33" />
        </linearGradient>
        <radialGradient id={`holo-${id}-glow`} cx="0.5" cy="1" r="0.75">
          <stop offset="0" stopColor={color} stopOpacity="0.35" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </radialGradient>
        <filter id={`holo-${id}-blur`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="3" />
        </filter>
      </defs>
      <rect width="320" height="200" fill={`url(#holo-${id}-bg)`} />
      <rect width="320" height="200" fill={`url(#holo-${id}-glow)`} />
      {/* Floor grid, in perspective. */}
      <g stroke={color} strokeOpacity="0.16" strokeWidth="0.8">
        {[-260, -180, -100, -40, 0, 40, 100, 180, 260].map((dx) => <path key={dx} d={`M${160 + dx * 0.25} 150L${160 + dx} 200`} />)}
        {[156, 166, 180, 198].map((y) => <path key={y} d={`M0 ${y}H320`} />)}
      </g>
      {children}
    </svg>
  );
}

/**
 * One projected person on a light pad. `wear` is drawn over the bust (a tie, headphones) and
 * `front` in front of it (a laptop), both in the figure's own coordinates.
 */
function Figure({ id, x, scale = 1, color, accent, dim = false, wear, front }: { id: string; x: number; scale?: number; color: string; accent: string; dim?: boolean; wear?: ReactNode; front?: ReactNode }) {
  const p = (name: string) => `holo-${id}-${name}`;
  return (
    <g transform={`translate(${x} 168) scale(${scale})`} opacity={dim ? 0.7 : 1}>
      <defs>
        <linearGradient id={p("beam")} x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor={color} stopOpacity="0.45" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
        <linearGradient id={p("body")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.55" />
          <stop offset="1" stopColor={accent} stopOpacity="0.12" />
        </linearGradient>
        <pattern id={p("lines")} width="4" height="3.5" patternUnits="userSpaceOnUse">
          <path d="M0 .5h4" stroke={ICE} strokeWidth="0.7" strokeOpacity="0.55" />
        </pattern>
        <clipPath id={p("clip")}>
          <path d={BUST} />
        </clipPath>
        <filter id={p("blur")} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="3" />
        </filter>
      </defs>
      <path d="M-34 0L-70-150H70L34 0Z" fill={`url(#${p("beam")})`} opacity="0.55" />
      <g className="holo-flicker">
        <path d={BUST} fill={color} opacity="0.35" filter={`url(#${p("blur")})`} />
        <path d={BUST} fill={`url(#${p("body")})`} />
        <g clipPath={`url(#${p("clip")})`}>
          <rect x="-62" y="-130" width="124" height="132" fill={`url(#${p("lines")})`} />
          {/* Contour lines across the head and shoulders. */}
          <g fill="none" stroke={ICE} strokeOpacity="0.4" strokeWidth="0.8">
            <ellipse cx="0" cy="-92" rx="30" ry="8" />
            <ellipse cx="0" cy="-108" rx="26" ry="6.5" />
            <ellipse cx="0" cy="-75" rx="25" ry="6" />
            <path d="M-11-88h7M4-88h7M-3-80l3 4 3-4" strokeOpacity="0.7" />
            <path d="M0-124v66M-16-120c-8 18-8 40 0 58M16-120c8 18 8 40 0 58M-58-6c20 6 96 6 116 0M-50-28c18 6 82 6 100 0" />
          </g>
          <rect className="holo-scan" x="-62" y="-130" width="124" height="10" fill="#f0f9ff" opacity="0.28" />
        </g>
        <path d={BUST} fill="none" stroke={ICE} strokeWidth="1.2" strokeOpacity="0.85" />
        {wear}
      </g>
      {front}
      <ellipse cx="0" cy="2" rx="40" ry="7" fill={color} opacity="0.35" filter={`url(#${p("blur")})`} />
      <ellipse cx="0" cy="2" rx="34" ry="5" fill="none" stroke={color} strokeWidth="2" />
      <ellipse cx="0" cy="2" rx="22" ry="3" fill="none" stroke={ICE} strokeOpacity="0.7" strokeWidth="1" />
    </g>
  );
}

/** A floating holographic screen, with an optional small caption in its top edge. */
function Panel({ x, y, w, h, color, caption, children, delay = 0 }: { x: number; y: number; w: number; h: number; color: string; caption?: string; children?: ReactNode; delay?: number }) {
  return (
    <g className="holo-float" style={{ animationDelay: `${delay}s` }}>
      <rect x={x} y={y} width={w} height={h} rx="6" fill={color} fillOpacity="0.08" stroke={color} strokeOpacity="0.8" strokeWidth="1.1" />
      {caption ? (
        <text x={x + 7} y={y + 11} fill={ICE} fillOpacity="0.85" fontSize="7" fontFamily="ui-monospace, monospace" letterSpacing="1.2">{caption}</text>
      ) : (
        <path d={`M${x + 6} ${y}h${Math.min(26, w / 3)}`} stroke={ICE} strokeWidth="2" strokeLinecap="round" />
      )}
      {children}
    </g>
  );
}

/** A dashed beam from one screen to the next, ending in an arrowhead. */
function Flow({ d, head, color }: { d: string; head: string; color: string }) {
  return (
    <g fill="none" stroke={color} strokeOpacity="0.75" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} strokeDasharray="2 5" />
      <path d={head} />
    </g>
  );
}

function Check({ cx, cy, color }: { cx: number; cy: number; color: string }) {
  return (
    <g>
      <circle cx={cx} cy={cy} r="4.5" fill={color} fillOpacity="0.85" />
      <path d={`M${cx - 2} ${cy}l1.6 1.6 2.8-3.2`} fill="none" stroke="#022c22" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  );
}

/** One client call becomes the plan and the pitch: call, then plan, then a pitch slide. */
export function ConsultantHolo() {
  return (
    <Scene id="consultant" color={CYAN} label="Hologram of a consultant in a suit and tie. Beside them, a client call flows into a checked-off plan, then into a pitch slide with a rising chart">
      <Panel x={150} y={14} w={66} h={46} color={VIOLET} caption="CALL" delay={0.4}>
        <circle cx="166" cy="40" r="7" fill="none" stroke={VIOLET} strokeWidth="1.4" />
        <path d="M159 52c2-5 12-5 14 0" fill="none" stroke={VIOLET} strokeWidth="1.4" strokeLinecap="round" />
        <path d="M180 40v0M185 35v10M190 31v18M195 36v8M200 33v14M205 38v4" stroke={VIOLET} strokeWidth="2" strokeLinecap="round" />
      </Panel>
      <Flow d="M218 37h14" head="M229 33l4 4-4 4" color={CYAN} />
      <Panel x={236} y={14} w={70} h={58} color={CYAN} caption="PLAN" delay={0.9}>
        {[0, 1, 2].map((i) => (
          <g key={i}>
            <Check cx={247} cy={29 + i * 13} color={CYAN} />
            <path d={`M256 ${29 + i * 13}h${[38, 30, 42][i]}`} stroke={CYAN} strokeOpacity="0.7" strokeWidth="2.5" strokeLinecap="round" />
          </g>
        ))}
      </Panel>
      <Flow d="M271 74v8" head="M267 79l4 4 4-4" color={CYAN} />
      <Panel x={160} y={86} w={146} h={62} color={CYAN} caption="PITCH">
        <g fill={CYAN} fillOpacity="0.55">
          {[14, 20, 18, 28, 36].map((h, i) => <rect key={i} x={176 + i * 16} y={140 - h} width="9" height={h} rx="2" />)}
        </g>
        <path d="M178 122l16-6 16 2 16-10 16-8" fill="none" stroke={AMBER} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M258 102h38M258 112h30M258 122h34" stroke={ICE} strokeOpacity="0.6" strokeWidth="2.2" strokeLinecap="round" />
      </Panel>
      <Figure
        id="consultant"
        x={80}
        color={CYAN}
        accent={VIOLET}
        wear={
          <g>
            {/* Lapels and a tie. */}
            <path d="M-14-49L-2-16M14-49L2-16" fill="none" stroke={ICE} strokeOpacity="0.8" strokeWidth="1.2" />
            <path d="M-4-48h8l-2 6 3 20-5 7-5-7 3-20Z" fill={VIOLET} fillOpacity="0.8" stroke={ICE} strokeOpacity="0.7" strokeWidth="0.8" />
          </g>
        }
      />
    </Scene>
  );
}

/** The admin is handled, the hours stay billable: a freelancer at a laptop between the two. */
export function FreelancerHolo() {
  return (
    <Scene id="freelancer" color={TEAL} label="Hologram of a freelancer in headphones working at a laptop, between a screen of admin tasks all checked off and a clock showing billable hours filling up">
      <Panel x={14} y={26} w={90} h={78} color={PINK} caption="ADMIN" delay={0.6}>
        {["Invoice", "Follow-up", "Receipts"].map((item, i) => (
          <g key={item}>
            <Check cx={27} cy={50 + i * 17} color={PINK} />
            <path d={`M37 ${50 + i * 17}h${[44, 54, 40][i]}`} stroke={PINK} strokeOpacity="0.55" strokeWidth="2.5" strokeLinecap="round" />
          </g>
        ))}
        <path d="M30 50h55" stroke={ICE} strokeOpacity="0.5" strokeWidth="0.8" />
      </Panel>
      <Panel x={218} y={22} w={88} h={86} color={TEAL} caption="BILLABLE" delay={1.1}>
        <circle cx="262" cy="68" r="24" fill="none" stroke={TEAL} strokeOpacity="0.22" strokeWidth="6" />
        <path d="M262 44a24 24 0 1 1-22.8 31.4" fill="none" stroke={TEAL} strokeWidth="6" strokeLinecap="round" />
        <path d="M262 68V54m0 14 9 5" stroke={ICE} strokeWidth="2" strokeLinecap="round" />
        <path d="M286 98l4-6 4 6" fill="none" stroke={AMBER} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </Panel>
      <Figure
        id="freelancer"
        x={160}
        color={TEAL}
        accent={PINK}
        wear={
          <g fill="none" stroke={ICE} strokeOpacity="0.85" strokeWidth="2">
            {/* Headphones. */}
            <path d="M-31-92C-34-132 34-132 31-92" />
            <rect x="-37" y="-100" width="9" height="17" rx="4" fill={PINK} fillOpacity="0.7" strokeWidth="1" />
            <rect x="28" y="-100" width="9" height="17" rx="4" fill={PINK} fillOpacity="0.7" strokeWidth="1" />
          </g>
        }
        front={
          <g className="holo-flicker">
            {/* A holographic laptop in front of them. */}
            <path d="M-40-46h80v36h-80Z" fill={TEAL} fillOpacity="0.18" stroke={ICE} strokeOpacity="0.85" strokeWidth="1.2" />
            <path d="M-32-38h30M-32-30h44M-32-22h22" stroke={ICE} strokeOpacity="0.7" strokeWidth="2" strokeLinecap="round" />
            <path d="M-50-10h100l8 8h-116Z" fill={TEAL} fillOpacity="0.3" stroke={ICE} strokeOpacity="0.85" strokeWidth="1.2" />
          </g>
        }
      />
    </Scene>
  );
}

/** Look like a bigger team: the owner in front, two projected helpers behind, the shop and its mail going out. */
export function SmallBusinessHolo() {
  return (
    <Scene id="small-business" color={INDIGO} label="Hologram of a small business owner in front of two smaller projected helpers, one sending emails and one writing documents, beside a floating storefront that is open">
      <Panel x={12} y={12} w={84} h={58} color={INDIGO} caption="OPEN" delay={0.3}>
        <path d="M20 38h68l-6-12H26Z" fill={INDIGO} fillOpacity="0.5" />
        <path d="M20 38q8.5 7 17 0 8.5 7 17 0 8.5 7 17 0 8.5 7 17 0" fill="none" stroke="#e0e7ff" strokeWidth="1.3" />
        <rect x="28" y="48" width="20" height="15" rx="2" fill="none" stroke={INDIGO} strokeWidth="1.3" />
        <rect x="60" y="46" width="18" height="20" rx="2" fill={INDIGO} fillOpacity="0.35" stroke={INDIGO} strokeWidth="1.3" />
      </Panel>
      {/* The helpers' jobs, floating over their heads. */}
      <Panel x={232} y={14} w={50} h={34} color={CYAN} delay={0.8}>
        <path d="M240 22l17 12 17-12" fill="none" stroke={CYAN} strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M240 22h34v20h-34Z" fill="none" stroke={CYAN} strokeOpacity="0.6" strokeWidth="1" />
      </Panel>
      <Flow d="M284 31c10 0 16-6 22-14" head="M300 16l6 1 0 6" color={CYAN} />
      <Panel x={100} y={62} w={30} h={38} color={PINK} delay={1.4}>
        <path d="M106 74h18M106 82h18M106 90h11" stroke={PINK} strokeOpacity="0.85" strokeWidth="2" strokeLinecap="round" />
      </Panel>
      <Figure id="small-business-helper-a" x={54} scale={0.68} color={PINK} accent={INDIGO} dim />
      <Figure id="small-business-helper-b" x={262} scale={0.68} color={CYAN} accent={INDIGO} dim />
      <Figure
        id="small-business"
        x={168}
        color={INDIGO}
        accent={CYAN}
        wear={
          <g>
            {/* An apron, for the person behind the counter. */}
            <path d="M-18-48h36v30q0 10-10 10h-16q-10 0-10-10Z" fill={INDIGO} fillOpacity="0.45" stroke={ICE} strokeOpacity="0.7" strokeWidth="1" />
            <path d="M-8-30h16v9h-16Z" fill="none" stroke={ICE} strokeOpacity="0.6" strokeWidth="0.9" />
            <path d="M-18-48L-12-58M18-48L12-58" stroke={ICE} strokeOpacity="0.7" strokeWidth="1" />
          </g>
        }
      />
    </Scene>
  );
}
