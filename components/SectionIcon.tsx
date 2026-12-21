/** The small icon beside a section's label on Do, Plan and Capture. It lights up with its card (globals.css). */
const PATHS = {
  goals: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-4.500a4.500 4.500 0 1 0 0-9 4.500 4.500 0 0 0 0 9Zm0-4.500h.01",
  email: "M4 6h16v12H4V6Zm0 1 8 6 8-6",
  jobs: "M12 3l1.800 5.200L19 10l-5.200 1.800L12 17l-1.800-5.200L5 10l5.200-1.800L12 3Zm7 13v4m-2-2h4",
  memory: "M6 4h12v17l-6-4-6 4V4Z",
  schedule: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-14v5l3 2",
  calendar: "M7 3v3m10-3v3M4 10h16M5 5h14v15H5V5Z",
  capture: "M12 4v11m0 0-4-4m4 4 4-4M5 19h14",
  library: "M5 4h10l4 4v12H5V4Zm4 8h6m-6 4h6",
  slides: "M4 5h16v10H4V5Zm8 10v5m-4 0h8M8 12v-2m4 2V8m4 4v-3",
} as const;

export type SectionIconName = keyof typeof PATHS;

/** Only the drawing, for tiles with their own background. */
export function SectionGlyph({ name }: { name: SectionIconName }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
      <path d={PATHS[name]} />
    </svg>
  );
}

export default function SectionIcon({ name }: { name: SectionIconName }) {
  return <span aria-hidden="true" className="ai-icon print:!hidden"><SectionGlyph name={name} /></span>;
}
