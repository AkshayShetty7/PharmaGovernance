/**
 * App logo: a certified document (seal + check) in front of a globe with an orbit —
 * global regulatory compliance. Colours follow the app's blue brand and read on both
 * the light and the dark sidebar.
 */
export default function BrandLogo({ size = 30, title = "Regulatory Affairs" }: { size?: number; title?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label={title}
      className="brand-logo"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id="bl-seal" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3243c9" />
          <stop offset="1" stopColor="#1c2680" />
        </linearGradient>
      </defs>

      {/* Globe */}
      <g fill="none" stroke="#3a5bd9" strokeWidth="2.4" strokeLinecap="round">
        <circle cx="35" cy="27" r="21" />
        <ellipse cx="35" cy="27" rx="9" ry="21" />
        <path d="M14 27h42M17.5 16h35M17.5 38h35" />
        {/* Orbit */}
        <ellipse cx="33" cy="30" rx="31" ry="9" transform="rotate(-14 33 30)" strokeWidth="2.2" />
      </g>

      {/* Document */}
      <path
        d="M9 13a3 3 0 0 1 3-3h17l8 8v31a3 3 0 0 1-3 3H12a3 3 0 0 1-3-3z"
        fill="#ffffff"
        stroke="#1c2680"
        strokeWidth="2.6"
        strokeLinejoin="round"
      />
      <path d="M29 10v8h8" fill="#d9defa" stroke="#1c2680" strokeWidth="2.2" strokeLinejoin="round" />
      <path d="M14.5 22h12M14.5 28h9M14.5 34h7" stroke="#3243c9" strokeWidth="2.6" strokeLinecap="round" />

      {/* Ribbons */}
      <path d="M36 48l-3.5 12 5-2.6 3.2 4.2 2.3-11.6z" fill="#1c2680" />
      <path d="M48 48l3.5 12-5-2.6-3.2 4.2-2.3-11.6z" fill="#2a38ad" />

      {/* Seal */}
      <polygon
        points="42.0,27.5 44.4,29.5 47.4,28.7 48.7,31.6 51.8,32.2 51.7,35.3 54.2,37.2 52.8,40.0 54.2,42.8 51.7,44.7 51.8,47.8 48.7,48.4 47.4,51.3 44.4,50.5 42.0,52.5 39.6,50.5 36.6,51.3 35.3,48.4 32.2,47.8 32.3,44.7 29.8,42.8 31.2,40.0 29.8,37.2 32.3,35.3 32.2,32.2 35.3,31.6 36.6,28.7 39.6,29.5"
        fill="url(#bl-seal)"
        stroke="#ffffff"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <circle cx="42" cy="40" r="7.6" fill="#2a38ad" stroke="#ffffff" strokeWidth="1.4" />
      <path d="M38.3 40.2l2.6 2.6 4.9-5.2" fill="none" stroke="#ffffff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
