// A glass office door that opens after a quick face check. The person wears an
// IDEO lanyard. Pure SVG, animated with the .cpin-* classes in globals.css.
export function FaceScene() {
  return (
    <svg viewBox="0 0 400 320" preserveAspectRatio="xMidYMid meet" className="cpin-scene h-full w-full overflow-visible" role="img" aria-label="A person looks at a camera and the office door opens">
      <defs>
        <clipPath id="cpin-clip"><rect x="100" y="44" width="200" height="248" /></clipPath>
        <linearGradient id="cpin-room" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#3a1f3a" /><stop offset="1" stopColor="#7a2a54" /></linearGradient>
        <linearGradient id="cpin-glass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#cfe0ff" stopOpacity=".22" /><stop offset="1" stopColor="#cfe0ff" stopOpacity=".07" /></linearGradient>
        <path id="cpin-sl" d="M180 232L196 262" />
        <path id="cpin-sr" d="M204 262L220 232" />
      </defs>
      <rect x="-800" y="-400" width="2000" height="1400" fill="#15121b" />
      <rect x="-800" y="292" width="2000" height="400" fill="#0f0d14" />
      <rect x="96" y="40" width="208" height="252" fill="#0e0c12" />
      <g className="cpin-hall">
        <rect x="100" y="44" width="200" height="248" fill="url(#cpin-room)" />
        <rect x="128" y="196" width="70" height="8" rx="3" fill="#1b1220" /><rect x="136" y="204" width="4" height="40" fill="#1b1220" /><rect x="186" y="204" width="4" height="40" fill="#1b1220" />
        <circle cx="252" cy="150" r="14" fill="#1b1220" opacity=".7" /><path d="M232 222a20 30 0 0 1 40 0z" fill="#1b1220" opacity=".7" />
        <rect x="118" y="60" width="64" height="40" rx="3" fill="#B92D63" opacity=".35" />
        <text x="150" y="85" textAnchor="middle" fontSize="13" fontWeight="800" fill="#fff" opacity=".8" letterSpacing="2">IDEO</text>
      </g>
      <rect x="92" y="36" width="216" height="260" fill="none" stroke="#3b3744" strokeWidth="5" />
      <g clipPath="url(#cpin-clip)">
        <g className="cpin-dl"><rect x="100" y="44" width="100" height="248" fill="url(#cpin-glass)" stroke="#e8eefc" strokeOpacity=".4" /><path d="M118 292L168 44h14L132 292z" fill="#fff" opacity=".07" /><rect x="186" y="96" width="4" height="40" rx="2" fill="#cfd3dc" opacity=".6" /></g>
        <g className="cpin-dr"><rect x="200" y="44" width="100" height="248" fill="url(#cpin-glass)" stroke="#e8eefc" strokeOpacity=".4" /><path d="M230 292l50-248h10l-50 248z" fill="#fff" opacity=".06" /><rect x="210" y="96" width="4" height="40" rx="2" fill="#cfd3dc" opacity=".6" /></g>
      </g>
      <rect x="176" y="22" width="48" height="14" rx="7" fill="#26232d" stroke="#3b3744" />
      <circle cx="200" cy="29" r="3.4" className="cpin-led" />
      <g className="cpin-person">
        <path d="M130 292c0-46 32-66 70-66s70 20 70 66z" fill="#2a2631" />
        <rect x="190" y="206" width="20" height="24" rx="6" fill="#3a3541" />
        <ellipse cx="200" cy="170" rx="29" ry="36" fill="#3a3541" />
        <path d="M176 160c2-26 46-26 48 0-8-8-38-8-48 0z" fill="#221f27" />
        <path d="M178 228l22 56 22-56" stroke="#B92D63" strokeWidth="11" fill="none" strokeLinejoin="round" />
        <g fill="#fff" fontSize="5.6" fontWeight="800" letterSpacing="1">
          <text dy="2"><textPath href="#cpin-sl">IDEO</textPath></text>
          <text dy="2"><textPath href="#cpin-sr">IDEO</textPath></text>
        </g>
        <g transform="translate(200,258) scale(.62)">
          <rect x="-9" y="-44" width="18" height="8" rx="2" fill="#9a9aa2" />
          <rect x="-28" y="-38" width="56" height="86" rx="7" fill="#f4f2f6" />
          <path d="M-28 -31a7 7 0 0 1 7-7h42a7 7 0 0 1 7 7v16h-56z" fill="#17151B" />
          <text x="0" y="-22.5" textAnchor="middle" fontSize="9.5" fontWeight="800" letterSpacing="2" fill="#fff">IDEO</text>
          <circle cx="0" cy="5" r="12" fill="#c9c3cf" /><circle cx="0" cy="1" r="4.6" fill="#8f8a96" /><path d="M-9 14a9 6 0 0 1 18 0z" fill="#8f8a96" />
          <rect x="-17" y="24" width="34" height="3.5" rx="1.7" fill="#B92D63" /><rect x="-13" y="31" width="26" height="2.6" rx="1.3" fill="#c9c3cf" />
        </g>
        <g className="cpin-mesh" fill="#D44784">
          {[[190,160],[210,160],[200,172],[188,182],[212,182],[200,192],[178,170],[222,170],[194,150],[206,150]].map(([x,y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.6" />)}
        </g>
      </g>
      <g fill="none" strokeWidth="3" strokeLinecap="round" className="cpin-brk">
        <path d="M152 126v-22h22" /><path d="M248 126v-22h-22" /><path d="M152 214v22h22" /><path d="M248 214v22h-22" />
      </g>
      <g className="cpin-scan"><rect x="152" y="112" width="96" height="3" rx="1.5" fill="#D44784" /><rect x="152" y="104" width="96" height="14" fill="#D44784" opacity=".18" /></g>
      <g transform="translate(262 60)"><g className="cpin-tick"><circle r="11" fill="#34d399" /><path d="M-5 0l3.5 3.5 6-7" stroke="#0b1f17" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" /></g></g>
    </svg>
  );
}
