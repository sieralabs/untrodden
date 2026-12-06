export function TrailArt() {
  return (
    <svg
      className="trail-art"
      viewBox="0 0 520 300"
      fill="none"
      aria-hidden="true"
    >
      <g stroke="currentColor" strokeWidth="1" opacity=".2">
        <path d="M-30 240C80 290 105 115 205 160S305 5 420 50s130 95 160 35" />
        <path d="M-30 258C85 310 115 140 210 180S315 30 430 70s120 90 150 35" />
        <path d="M-30 278C85 330 120 160 220 200S325 50 440 90s120 90 150 35" />
        <path d="M-30 220C70 270 95 90 195 140S295-20 410 30s130 95 160 35" />
        <path d="M-30 200C60 250 85 70 185 120S285-40 400 10s130 95 160 35" />
        <path d="M-30 180C50 230 75 50 175 100S275-60 390-10s130 95 160 35" />
      </g>
      <path
        d="m38 235 112-126 55 65 99-143 153 204H38Z"
        fill="var(--forest)"
        opacity=".06"
      />
      <path
        d="m38 235 112-126 55 65 99-143 153 204M268 83l36-52 42 56-25-11-18 13-14-15-21 9Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M103 236c5-30 71-14 75-40s-37-16-29-38 85-9 104-36 6-32 28-46"
        stroke="var(--rust)"
        strokeWidth="3"
        strokeDasharray="5 7"
        strokeLinecap="round"
      />
      <circle cx="103" cy="236" r="6" fill="var(--rust)" />
      <path
        d="M304 31V8m0 0 24 6-24 6"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M460 33v32m-16-16h32m-25-9 18 18m0-18-18 18"
        stroke="currentColor"
        opacity=".5"
      />
      <text
        x="455"
        y="26"
        fill="currentColor"
        fontSize="10"
        fontFamily="monospace"
      >
        N
      </text>
      <text
        x="42"
        y="269"
        fill="currentColor"
        fontSize="10"
        letterSpacing="3"
        fontFamily="monospace"
      >
        THE WAY IS YOURS TO FIND
      </text>
    </svg>
  );
}
