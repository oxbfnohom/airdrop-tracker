"use client";

export default function FocusBeam({ radius = 19 }: { radius?: number }) {
  return (
    <svg
      className="focus-beam-svg"
      aria-hidden="true"
      focusable="false"
      preserveAspectRatio="none"
    >
      {/* Comet A — warm primary flare (tail -> mid -> hot tip, aligned at s=24) */}
      <rect
        className="focus-beam-stroke focus-beam-a-tail"
        x="0"
        y="0"
        width="100%"
        height="100%"
        rx={radius}
        ry={radius}
        pathLength={100}
        fill="none"
        strokeLinecap="round"
      />
      <rect
        className="focus-beam-stroke focus-beam-a-mid"
        x="0"
        y="0"
        width="100%"
        height="100%"
        rx={radius}
        ry={radius}
        pathLength={100}
        fill="none"
        strokeLinecap="round"
      />
      <rect
        className="focus-beam-stroke focus-beam-a-core"
        x="0"
        y="0"
        width="100%"
        height="100%"
        rx={radius}
        ry={radius}
        pathLength={100}
        fill="none"
        strokeLinecap="round"
      />

      {/* Comet B — cool complementary sheen 180deg opposite (aligned at s=74) */}
      <rect
        className="focus-beam-stroke focus-beam-b-tail"
        x="0"
        y="0"
        width="100%"
        height="100%"
        rx={radius}
        ry={radius}
        pathLength={100}
        fill="none"
        strokeLinecap="round"
      />
      <rect
        className="focus-beam-stroke focus-beam-b-mid"
        x="0"
        y="0"
        width="100%"
        height="100%"
        rx={radius}
        ry={radius}
        pathLength={100}
        fill="none"
        strokeLinecap="round"
      />
      <rect
        className="focus-beam-stroke focus-beam-b-core"
        x="0"
        y="0"
        width="100%"
        height="100%"
        rx={radius}
        ry={radius}
        pathLength={100}
        fill="none"
        strokeLinecap="round"
      />
    </svg>
  );
}
