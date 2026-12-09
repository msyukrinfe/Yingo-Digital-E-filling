export function DigitalDocumentIllustration({ className = '' }: { className?: string }) {
  return (
    <div
      className={`relative w-full max-w-[380px] mx-auto select-none brand-fade-in ${className}`}
      aria-hidden="true"
    >
      {/* Subtle radial glow behind the visual */}
      <div
        className="absolute inset-6 rounded-full blur-2xl opacity-35 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(36, 76, 128, 0.7) 0%, rgba(223, 181, 92, 0.14) 55%, transparent 80%)',
        }}
      />

      <svg
        viewBox="0 0 400 280"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="relative w-full h-auto drop-shadow-[0_18px_36px_rgba(10,18,40,0.45)]"
      >
        <defs>
          <linearGradient id="glassCardBg" x1="90" y1="54" x2="310" y2="236" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1E3562" stopOpacity="0.88" />
            <stop offset="100%" stopColor="#101B38" stopOpacity="0.92" />
          </linearGradient>
          <linearGradient id="folderTabGrad" x1="72" y1="68" x2="292" y2="220" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#244C80" stopOpacity="0.72" />
            <stop offset="100%" stopColor="#172A50" stopOpacity="0.82" />
          </linearGradient>
          <linearGradient id="goldAccent" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#F7E6B9" />
            <stop offset="100%" stopColor="#DFB55C" />
          </linearGradient>
          <linearGradient id="cloudGrad" x1="250" y1="28" x2="346" y2="92" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#244C80" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#16294F" stopOpacity="0.95" />
          </linearGradient>
        </defs>

        {/* Outer Orbital Geometry */}
        <circle cx="200" cy="146" r="118" stroke="#94A3B8" strokeOpacity="0.12" strokeWidth="1" strokeDasharray="3 5" />
        <circle cx="200" cy="146" r="88" stroke="#DFB55C" strokeOpacity="0.14" strokeWidth="1" />

        {/* Digital Network Connector Lines */}
        <path
          d="M66 112 C94 112, 98 134, 120 134"
          stroke="#94A3B8"
          strokeOpacity="0.32"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
        <path
          d="M286 102 C312 102, 314 78, 330 78"
          stroke="#DFB55C"
          strokeOpacity="0.45"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
        <path
          d="M276 198 C306 198, 318 178, 338 178"
          stroke="#94A3B8"
          strokeOpacity="0.3"
          strokeWidth="1.2"
          strokeLinecap="round"
        />

        {/* Network Nodes */}
        <circle cx="62" cy="112" r="4" fill="#101B38" stroke="#94A3B8" strokeOpacity="0.55" strokeWidth="1.5" />
        <circle cx="342" cy="178" r="4" fill="#101B38" stroke="#DFB55C" strokeOpacity="0.7" strokeWidth="1.5" />
        <circle cx="76" cy="196" r="3" fill="#DFB55C" fillOpacity="0.45" />

        {/* Back Digital Folder Layer */}
        <path
          d="M84 88 C84 80.268 90.268 74 98 74 H158 C163.2 74 168 76.8 170.6 81.2 L177 92 H302 C309.732 92 316 98.268 316 106 V212 C316 219.732 309.732 226 302 226 H98 C90.268 226 84 219.732 84 212 V88 Z"
          fill="url(#folderTabGrad)"
          stroke="#94A3B8"
          strokeOpacity="0.22"
          strokeWidth="1"
        />

        {/* Secondary Document Sheet Behind */}
        <rect
          x="132"
          y="60"
          width="148"
          height="148"
          rx="12"
          transform="rotate(-4 132 60)"
          fill="#1A2F5A"
          fillOpacity="0.85"
          stroke="#F1F5F9"
          strokeOpacity="0.16"
          strokeWidth="1"
        />

        {/* Primary Glass Electronic Document Card */}
        <g className="brand-float-slow">
          <rect
            x="116"
            y="84"
            width="168"
            height="136"
            rx="14"
            fill="url(#glassCardBg)"
            stroke="#F1F5F9"
            strokeOpacity="0.22"
            strokeWidth="1.2"
          />

          {/* Top champagne hairline accent inside document */}
          <rect x="134" y="102" width="44" height="4" rx="2" fill="url(#goldAccent)" />
          <rect x="134" y="114" width="96" height="5" rx="2.5" fill="#F1F5F9" fillOpacity="0.85" />
          <rect x="134" y="127" width="122" height="3.5" rx="1.75" fill="#94A3B8" fillOpacity="0.45" />
          <rect x="134" y="137" width="108" height="3.5" rx="1.75" fill="#94A3B8" fillOpacity="0.35" />

          {/* Workflow Progress Track inside card */}
          <rect
            x="134"
            y="156"
            width="132"
            height="44"
            rx="9"
            fill="#101B38"
            fillOpacity="0.58"
            stroke="#94A3B8"
            strokeOpacity="0.18"
            strokeWidth="1"
          />
          {/* 3-step workflow nodes */}
          <line x1="154" y1="178" x2="246" y2="178" stroke="#94A3B8" strokeOpacity="0.35" strokeWidth="1.5" />
          <line x1="154" y1="178" x2="200" y2="178" stroke="#DFB55C" strokeWidth="1.5" />
          <circle cx="154" cy="178" r="5" fill="#DFB55C" />
          <circle cx="200" cy="178" r="5" fill="#DFB55C" />
          <circle cx="246" cy="178" r="5" fill="#1E3562" stroke="#F1F5F9" strokeOpacity="0.6" strokeWidth="1.5" />
        </g>

        {/* Cloud Storage Glass Module (Top Right) */}
        <g className="brand-float-alt">
          <rect
            x="252"
            y="36"
            width="86"
            height="54"
            rx="12"
            fill="url(#cloudGrad)"
            stroke="#DFB55C"
            strokeOpacity="0.35"
            strokeWidth="1.1"
          />
          <path
            d="M284 71 H309 C314.523 71 319 66.523 319 61 C319 55.86 315.12 51.62 310.12 51.06 C308.48 45.82 303.58 42 297.8 42 C290.62 42 284.8 47.82 284.8 55 C284.8 55.38 284.82 55.76 284.85 56.13 C280.42 56.86 277 60.71 277 65.35 C277 68.47 280.13 71 284 71 Z"
            stroke="#F1F5F9"
            strokeOpacity="0.88"
            strokeWidth="1.8"
            strokeLinejoin="round"
            fill="#244C80"
            fillOpacity="0.45"
          />
        </g>

        {/* Document Verification & Security Shield Badge (Bottom Right) */}
        <g>
          <rect
            x="256"
            y="182"
            width="64"
            height="64"
            rx="14"
            fill="#101B38"
            fillOpacity="0.94"
            stroke="#DFB55C"
            strokeOpacity="0.55"
            strokeWidth="1.2"
          />
          <path
            d="M288 197 L303 203.2 V213.8 C303 223.4 296.6 231.9 288 234.5 C279.4 231.9 273 223.4 273 213.8 V203.2 L288 197 Z"
            fill="#1E3562"
            stroke="url(#goldAccent)"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path
            d="M281.8 214.5 L286.2 218.8 L294.8 210.2"
            stroke="#F7E6B9"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>

        {/* Subtle Bottom Accent Bar */}
        <rect x="150" y="242" width="100" height="2" rx="1" fill="url(#goldAccent)" fillOpacity="0.45" />
      </svg>
    </div>
  );
}
