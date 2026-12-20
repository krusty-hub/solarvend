import React from 'react'

// Hand-drawn geometric glyphs for SolarVend. 24x24 grid, stroke based,
// built from panels, gauges, bolts and ledger motifs. No stock icon data.
const PATHS = {
  overview: (
    <>
      <rect x="3.5" y="3.5" width="7.5" height="7.5" rx="1.6" />
      <rect x="13" y="3.5" width="7.5" height="7.5" rx="1.6" />
      <path d="M3.5 15.5h7.5M7.2 15.5v5M13 15.5h7.5M16.8 15.5v5" />
    </>
  ),
  meter: (
    <>
      <path d="M4 16.5a8.5 8.5 0 1 1 16 0" />
      <path d="M12 15.5 15.8 9" />
      <circle cx="12" cy="15.5" r="1.4" />
      <path d="M4 20h16" />
    </>
  ),
  alert: (
    <>
      <path d="M12 3.8 21 19.5H3Z" />
      <path d="M12.8 9.5 10.6 13h2.2l-1.4 3.2" />
    </>
  ),
  registry: (
    <>
      <path d="M12 3.5 20 7.5 12 11.5 4 7.5Z" />
      <path d="M4 12.2 12 16.2 20 12.2" />
      <path d="M4 16.8 12 20.8 20 16.8" />
    </>
  ),
  tariff: (
    <>
      <path d="M4 4h7.2L20 12.8a1.8 1.8 0 0 1 0 2.6l-4.6 4.6a1.8 1.8 0 0 1-2.6 0L4 11.2Z" />
      <circle cx="8" cy="8" r="1.5" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="8.5" r="3.2" />
      <path d="M3.5 19.5c.8-3 2.9-4.5 5.5-4.5s4.7 1.5 5.5 4.5" />
      <path d="M15.8 5.6a3.2 3.2 0 0 1 0 5.8M17.6 15.3c1.6.7 2.6 2.1 3 4.2" />
    </>
  ),
  reports: (
    <>
      <path d="M4 4v16h16" />
      <path d="M8.5 16.5v-4M12.5 16.5V9M16.5 16.5v-6.5" />
    </>
  ),
  plug: (
    <>
      <path d="M9 3.5v5M15 3.5v5" />
      <path d="M6.5 8.5h11v2.6a5.5 5.5 0 0 1-11 0Z" />
      <path d="M12 16.6v3.9" />
    </>
  ),
  signout: (
    <>
      <path d="M9.5 4.5H6a1.5 1.5 0 0 0-1.5 1.5v12A1.5 1.5 0 0 0 6 19.5h3.5" />
      <path d="M15.5 8.5 19 12l-3.5 3.5M19 12H9" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.2 5.2l1.7 1.7M17.1 17.1l1.7 1.7M18.8 5.2l-1.7 1.7M6.9 17.1l-1.7 1.7" />
    </>
  ),
  moon: <path d="M19.5 14.5A8 8 0 1 1 9.5 4.5a6.6 6.6 0 0 0 10 10Z" />,
  search: (
    <>
      <circle cx="10.8" cy="10.8" r="6.3" />
      <path d="m15.6 15.6 4.9 4.9" />
    </>
  ),
  chevronDown: <path d="m5.5 9.5 6.5 6.5 6.5-6.5" />,
  chevronRight: <path d="m9.5 5.5 6.5 6.5-6.5 6.5" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  check: <path d="m4.5 12.8 4.8 4.8L19.5 6.8" />,
  plus: <path d="M12 5v14M5 12h14" />,
  arrowUpRight: <path d="M6 18 18 6M9.5 6H18v8.5" />,
  arrowDownRight: <path d="m6 6 12 12M18 9.5V18H9.5" />,
  battery: (
    <>
      <rect x="3" y="8" width="15" height="9" rx="2" />
      <path d="M21 11v3" />
      <path d="M6.5 11v3M10 11v3" />
    </>
  ),
  solarPanel: (
    <>
      <path d="m5 5 14 3-2 8H5Z" />
      <path d="M9.6 6.2 8.6 16M14.2 7.1l-1 8.9M4.6 10.6l14.6 1.2" />
      <path d="M12 16v3M8.5 20.5h7" />
    </>
  ),
  bolt: <path d="M13 2.8 5.2 13.2h5L8.8 21.2 18.4 10h-5.2Z" />,
  wallet: (
    <>
      <path d="M4 6.5A1.5 1.5 0 0 1 5.5 5H18v3" />
      <path d="M4 6.5v10A1.5 1.5 0 0 0 5.5 18h13a1.5 1.5 0 0 0 1.5-1.5v-7A1.5 1.5 0 0 0 18.5 8H5.5" />
      <circle cx="16" cy="13" r="1.1" />
    </>
  ),
  phone: (
    <>
      <rect x="7" y="3" width="10" height="18" rx="2" />
      <path d="M10.8 17.8h2.4" />
    </>
  ),
  mail: (
    <>
      <rect x="3.5" y="5.5" width="17" height="13" rx="1.8" />
      <path d="m4.5 7.5 7.5 5.5 7.5-5.5" />
    </>
  ),
  eye: (
    <>
      <path d="M3 12c2.4-4.2 5.5-6.3 9-6.3S18.6 7.8 21 12c-2.4 4.2-5.5 6.3-9 6.3S5.4 16.2 3 12Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  eyeOff: (
    <>
      <path d="M4.5 5.2C3.9 6 3.4 6.9 3 8c2.4 4.2 5.5 6.3 9 6.3 1.2 0 2.4-.3 3.5-.8M9.9 6.1c.7-.3 1.4-.4 2.1-.4 3.5 0 6.6 2.1 9 6.3-.7 1.2-1.5 2.2-2.4 3" />
      <path d="m4 4 16 16" />
    </>
  ),
  filter: <path d="M4 5.5h16M7 12h10M10 18.5h4" />,
  download: (
    <>
      <path d="M12 4v10.5M7.5 10.5 12 15l4.5-4.5" />
      <path d="M4.5 19.5h15" />
    </>
  ),
  refresh: (
    <>
      <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" />
      <path d="M19.8 3.8v4h-4" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.2" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3.5 19 6v5.5c0 4.4-2.9 7.4-7 9-4.1-1.6-7-4.6-7-9V6Z" />
      <path d="m9 11.8 2.2 2.2 3.8-4" />
    </>
  ),
  cash: (
    <>
      <rect x="3" y="6.5" width="18" height="11" rx="1.8" />
      <circle cx="12" cy="12" r="2.8" />
      <path d="M6.2 9.7h.01M17.8 14.3h.01" />
    </>
  ),
  receipt: (
    <>
      <path d="M6 3.5h12V20l-2-1.4L14 20l-2-1.4L10 20l-2-1.4L6 20Z" />
      <path d="M9 8h6M9 11.5h6" />
    </>
  ),
  home: (
    <>
      <path d="m4 11 8-7 8 7" />
      <path d="M6 9.5V20h12V9.5" />
      <path d="M10 20v-5h4v5" />
    </>
  ),
  more: (
    <>
      <circle cx="5" cy="12" r="1.3" />
      <circle cx="12" cy="12" r="1.3" />
      <circle cx="19" cy="12" r="1.3" />
    </>
  ),
  inverter: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="2" />
      <path d="M7.5 14.5c1.5-3 3-3 4.5 0s3 3 4.5 0" />
      <path d="M7.5 9h.01M16.5 9h.01" />
    </>
  ),
  feeder: (
    <>
      <path d="M12 3.5v6M12 9.5 6 14M12 9.5l6 4.5M12 9.5V14" />
      <circle cx="12" cy="3.5" r="1.2" />
      <circle cx="6" cy="17.5" r="2.2" />
      <circle cx="12" cy="17.5" r="2.2" />
      <circle cx="18" cy="17.5" r="2.2" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="8.2" />
      <path d="M12 11v5M12 7.8h.01" />
    </>
  ),
  upload: (
    <>
      <path d="M12 14.5V4M7.5 8 12 3.5 16.5 8" />
      <path d="M4.5 19.5h15" />
    </>
  ),
  copy: (
    <>
      <rect x="9" y="9" width="11" height="11" rx="1.8" />
      <path d="M5.5 15H5a1.5 1.5 0 0 1-1.5-1.5v-8A1.5 1.5 0 0 1 5 4h8a1.5 1.5 0 0 1 1.5 1.5v.5" />
    </>
  ),
  sortAsc: <path d="M8 5v13M4.5 14.5 8 18l3.5-3.5M13.5 7h6M13.5 12h4" />,
  sortDesc: <path d="M8 19V6M4.5 9.5 8 6l3.5 3.5M13.5 17h6M13.5 12h4" />,
  key: (
    <>
      <circle cx="8" cy="15.5" r="4.5" />
      <path d="m11.3 12.2 7.7-7.7M16 7.5l2.8 2.8M13.2 10.3l2.3 2.3" />
    </>
  ),
  scale: (
    <>
      <path d="M12 4v13M7 20h10M12 4 6 7m6-3 6 3" />
      <path d="m3.5 12.5 2.5-5.5 2.5 5.5a3.4 3.4 0 0 1-5 0ZM15.5 12.5 18 7l2.5 5.5a3.4 3.4 0 0 1-5 0Z" />
    </>
  ),
  arrowRight: (
    <>
      <path d="M4 12h15" />
      <path d="m13.5 6 6 6-6 6" />
    </>
  ),
  arrowDown: (
    <>
      <path d="M12 4v15" />
      <path d="m6 13.5 6 6 6-6" />
    </>
  ),
  play: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m10 8.8 5.2 3.2-5.2 3.2Z" />
    </>
  ),
  pause: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M9.8 8.8v6.4M14.2 8.8v6.4" />
    </>
  ),
  menu: (
    <>
      <path d="M4.5 7.5h15M4.5 12h15M4.5 16.5h15" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c2.4 2.3 3.6 5.2 3.6 8.5s-1.2 6.2-3.6 8.5c-2.4-2.3-3.6-5.2-3.6-8.5S9.6 5.8 12 3.5Z" />
    </>
  ),
  spark: (
    <>
      <path d="M12 3.5 13.9 9l5.6 1.9-5.6 1.9L12 18.3l-1.9-5.5L4.5 10.9 10.1 9Z" />
      <path d="M19 16.5l.8 2.2 2.2.8-2.2.8L19 22.5l-.8-2.2-2.2-.8 2.2-.8Z" />
    </>
  ),
  layers: (
    <>
      <path d="M12 4 20.5 8 12 12 3.5 8Z" />
      <path d="m3.5 12.5 8.5 4 8.5-4" />
      <path d="m3.5 16.8 8.5 4 8.5-4" />
    </>
  ),
  sunArc: (
    <>
      <path d="M4.5 18.5a7.5 7.5 0 0 1 15 0" />
      <path d="M12 6.5V4M5.6 9.6 3.8 7.8M18.4 9.6l1.8-1.8" />
      <path d="M3 21.5h18" />
    </>
  ),
  heat: (
    <>
      <rect x="4" y="4" width="4.4" height="4.4" rx="1.2" />
      <rect x="9.8" y="4" width="4.4" height="4.4" rx="1.2" />
      <rect x="15.6" y="4" width="4.4" height="4.4" rx="1.2" />
      <rect x="4" y="9.8" width="4.4" height="4.4" rx="1.2" />
      <rect x="9.8" y="9.8" width="4.4" height="4.4" rx="1.2" />
      <rect x="15.6" y="9.8" width="4.4" height="4.4" rx="1.2" />
      <rect x="4" y="15.6" width="4.4" height="4.4" rx="1.2" />
      <rect x="9.8" y="15.6" width="4.4" height="4.4" rx="1.2" />
      <rect x="15.6" y="15.6" width="4.4" height="4.4" rx="1.2" />
    </>
  ),
}

export function Icon({ name, size = 20, className = '', strokeWidth = 1.8 }) {
  const path = PATHS[name]
  if (!path) return null
  return (
    <svg
      className={'icon ' + className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {path}
    </svg>
  )
}
