import type { MascotMood } from "@/lib/mascot";

export function Fox({ mood }: { mood: MascotMood | "roam" }) {
  return (
    <svg className="pip" data-mood={mood} viewBox="0 0 128 112" width="104" height="91" aria-hidden="true">
      <ellipse className="pip-shadow" cx="64" cy="106" rx="22" ry="4" fill="currentColor" opacity="0.15" />
      <g className="pip-tail">
        <path d="M28 74c-16 4-26-10-18-22 6-10 20-8 24 2 2 6 0 14-6 20z" fill="#f08a3c" />
        <path d="M14 58c3-7 10-8 14-3" fill="#fff1dc" />
      </g>
      <ellipse cx="64" cy="80" rx="30" ry="20" fill="#f08a3c" />
      <ellipse cx="70" cy="86" rx="16" ry="11" fill="#ffe7c7" />
      <g className="pip-legs">
        <rect x="46" y="92" width="9" height="12" rx="4" fill="#d86b28" />
        <rect x="74" y="92" width="9" height="12" rx="4" fill="#d86b28" />
      </g>
      <g className="pip-head">
        <path d="M56 34 62 10l16 22z" fill="#f08a3c" />
        <path d="M88 28 104 8l2 26z" fill="#f08a3c" />
        <path d="M60 30l4-12 8 10z" fill="#f4b5a0" />
        <path d="M92 26l8-10 2 14z" fill="#f4b5a0" />
        <circle cx="82" cy="48" r="26" fill="#f08a3c" />
        <ellipse cx="90" cy="56" rx="14" ry="11" fill="#ffe7c7" />
        <g className="eye-open">
          <ellipse cx="74" cy="48" rx="3.2" ry="3.6" fill="#2b2118" />
          <ellipse cx="92" cy="46" rx="3.2" ry="3.6" fill="#2b2118" />
          <circle cx="75.1" cy="46.8" r="1" fill="#fff" />
          <circle cx="93.1" cy="44.8" r="1" fill="#fff" />
        </g>
        <g className="eye-happy">
          <path d="M69 48q5-7 10 0" fill="none" stroke="#2b2118" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M87 46q5-7 10 0" fill="none" stroke="#2b2118" strokeWidth="2.2" strokeLinecap="round" />
        </g>
        <g className="eye-sleep">
          <path d="M69 49h10" stroke="#2b2118" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M87 47h10" stroke="#2b2118" strokeWidth="2.2" strokeLinecap="round" />
        </g>
        <g className="eye-wide">
          <circle cx="74" cy="48" r="5.2" fill="#fff" stroke="#2b2118" strokeWidth="1.4" />
          <circle cx="92" cy="46" r="5.2" fill="#fff" stroke="#2b2118" strokeWidth="1.4" />
          <circle cx="74" cy="48.4" r="2.2" fill="#2b2118" />
          <circle cx="92" cy="46.4" r="2.2" fill="#2b2118" />
        </g>
        <ellipse cx="100" cy="56" rx="3.1" ry="2.3" fill="#3a271c" />
        <path className="mouth-smile" d="M86 62q8 7 16 1" fill="none" stroke="#3a271c" strokeWidth="1.7" strokeLinecap="round" />
        <path className="mouth-laugh" d="M84 60q10 14 20 1" fill="#3a271c" />
        <path className="mouth-sad" d="M86 68q8-8 16 0" fill="none" stroke="#3a271c" strokeWidth="1.7" strokeLinecap="round" />
        <ellipse className="mouth-o" cx="94" cy="64" rx="3.2" ry="3.6" fill="#3a271c" />
        <ellipse className="cheek" cx="68" cy="58" rx="4.2" ry="2.4" fill="#f3a08a" opacity="0.85" />
        <ellipse className="cheek" cx="104" cy="56" rx="3.2" ry="2" fill="#f3a08a" opacity="0.75" />
        <g className="tears">
          <ellipse cx="70" cy="58" rx="2.1" ry="3.2" fill="#7ec4e6" />
          <ellipse cx="70" cy="66" rx="1.5" ry="2.3" fill="#9fd4ee" />
          <ellipse cx="88" cy="56" rx="2.1" ry="3.2" fill="#7ec4e6" />
          <ellipse cx="88" cy="64" rx="1.5" ry="2.3" fill="#9fd4ee" />
        </g>
      </g>
      <g className="zzz">
        <text x="108" y="22" fontSize="11" fontFamily="ui-sans-serif, system-ui" fill="currentColor">z</text>
        <text x="116" y="12" fontSize="8" fontFamily="ui-sans-serif, system-ui" fill="currentColor">z</text>
      </g>
      <g className="sparks">
        <path d="M18 28l2.2 4.6 5 .6-3.8 3.2 1.2 4.8-4.6-2.6-4.6 2.6 1.2-4.8-3.8-3.2 5-.6z" fill="#f2c14e" />
        <path d="M34 16l1.4 3 3.2.4-2.4 2 .8 3.1-3-1.7-3 1.7.8-3.1-2.4-2 3.2-.4z" fill="#f6d98a" />
      </g>
    </svg>
  );
}
