/**
 * Screen recordings of the real app in public/demos (<clip>.mp4, with <clip>.jpg as the last
 * frame). Each was recorded from Mate-E's own components with sample data; `seconds` is the
 * clip's length and width/height its size, so the page keeps the space before it loads.
 */
export const DEMO_CLIPS = {
  do: { url: "mate-e.com/do", seconds: 7.4, width: 1200, height: 894 },
  agent: { url: "mate-e.com/do", seconds: 12, width: 1200, height: 774 },
  steps: { url: "mate-e.com/plan", seconds: 9.9, width: 1200, height: 964 },
  week: { url: "mate-e.com/plan", seconds: 3.2, width: 1200, height: 964 },
  capture: { url: "mate-e.com/capture", seconds: 10.8, width: 1200, height: 848 },
  draft: { url: "mate-e.com/capture/proposal-wrenfield-client-portal", seconds: 6.6, width: 1200, height: 938 },
  deck: { url: "mate-e.com/capture/wrenfield-pitch", seconds: 10.3, width: 1200, height: 938 },
  thin: { url: "mate-e.com/do", seconds: 11.1, width: 1200, height: 1052 },
  email: { url: "mate-e.com/do", seconds: 9.5, width: 1200, height: 1054 },
  autopilot: { url: "mate-e.com/do", seconds: 8.6, width: 1200, height: 850 },
} as const;

export type DemoClip = keyof typeof DEMO_CLIPS;
