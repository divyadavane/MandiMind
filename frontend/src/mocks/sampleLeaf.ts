// Lightweight inline SVG data URIs so sample crop photos load instantly offline (<2 KB)

export const SAMPLE_TOMATO_LEAF_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 220">
  <rect width="320" height="220" fill="#DDE8D2"/>
  <path d="M52 178 C72 86, 156 32, 266 44 C252 132, 184 192, 52 178 Z" fill="#2E7D32" stroke="#1B5E20" stroke-width="5"/>
  <path d="M62 172 Q158 108 258 50" stroke="#A5D6A7" stroke-width="4" fill="none"/>
  <path d="M126 130 L108 88 M168 104 L156 64 M206 82 L202 52 M146 122 L188 136 M184 98 L224 106" stroke="#81C784" stroke-width="3" fill="none"/>
  <circle cx="152" cy="116" r="14" fill="#6D4C41" opacity="0.88"/>
  <circle cx="152" cy="116" r="7" fill="#4E342E"/>
  <circle cx="196" cy="96" r="11" fill="#795548" opacity="0.85"/>
  <circle cx="196" cy="96" r="5" fill="#4E342E"/>
  <circle cx="118" cy="144" r="9" fill="#8D6E63" opacity="0.8"/>
</svg>`);

export const SAMPLE_ONION_LEAF_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 220">
  <rect width="320" height="220" fill="#E3ECD8"/>
  <path d="M84 210 L118 36 L142 36 L124 210 Z" fill="#388E3C" stroke="#1B5E20" stroke-width="4"/>
  <path d="M150 210 L182 24 L208 28 L188 210 Z" fill="#43A047" stroke="#1B5E20" stroke-width="4"/>
  <path d="M204 210 L240 54 L262 60 L236 210 Z" fill="#2E7D32" stroke="#1B5E20" stroke-width="4"/>
  <ellipse cx="186" cy="108" rx="9" ry="18" fill="#8D6E63" opacity="0.85"/>
  <ellipse cx="118" cy="126" rx="7" ry="14" fill="#A1887F" opacity="0.85"/>
</svg>`);

export const SAMPLE_BLURRY_PHOTO_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 220">
  <defs>
    <filter id="blur"><feGaussianBlur stdDeviation="11"/></filter>
  </defs>
  <rect width="320" height="220" fill="#C9D3BE"/>
  <g filter="url(#blur)">
    <ellipse cx="160" cy="115" rx="110" ry="62" fill="#4E7A45"/>
    <circle cx="115" cy="96" r="34" fill="#8B7355"/>
    <circle cx="215" cy="134" r="30" fill="#2E5727"/>
  </g>
</svg>`);

export const SAMPLE_WEATHER_DAMAGE_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 220">
  <rect width="320" height="220" fill="#CFD8DC"/>
  <rect y="128" width="320" height="92" fill="#6D5847"/>
  <path d="M40 164 Q90 120 142 162 M154 176 Q210 132 276 168" stroke="#33691E" stroke-width="8" fill="none" stroke-linecap="round"/>
  <circle cx="72" cy="54" r="8" fill="#FFFFFF"/>
  <circle cx="136" cy="78" r="9" fill="#FFFFFF"/>
  <circle cx="204" cy="48" r="8" fill="#FFFFFF"/>
  <circle cx="258" cy="84" r="7" fill="#FFFFFF"/>
  <circle cx="102" cy="154" r="6" fill="#ECEFF1"/>
  <circle cx="192" cy="162" r="7" fill="#ECEFF1"/>
</svg>`);
