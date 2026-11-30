// The icon set.
//
// Tesla's screen is drawn almost entirely in thin white line icons on black.
// Emoji were the single biggest reason the old screen read as a sketch of the
// car's UI rather than the UI itself, so every glyph here is a real stroked
// path on a 24 unit grid, inheriting colour from its button.

const S = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round",
  strokeLinejoin: "round",
};

function svg(children, extra = {}) {
  return function IconComponent({ size = 24, className = "", style }) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        className={className}
        style={style}
        aria-hidden="true"
        focusable="false"
        {...S}
        {...extra}
      >
        {children}
      </svg>
    );
  };
}

/* ── car and body ─────────────────────────────────────────────────── */

export const CarIcon = svg(
  <>
    <path d="M3 13.5h18M4.5 13.5l1.9-5a2.4 2.4 0 0 1 2.2-1.5h6.8a2.4 2.4 0 0 1 2.2 1.5l1.9 5" />
    <path d="M3 13.5V17a1 1 0 0 0 1 1h1.6a1 1 0 0 0 1-1v-.6h10.8v.6a1 1 0 0 0 1 1H20a1 1 0 0 0 1-1v-3.5" />
    <path d="M6.3 15.6h1.4M16.3 15.6h1.4" />
  </>,
);

export const LockIcon = svg(
  <>
    <rect x="5" y="10.5" width="14" height="9.5" rx="1.8" />
    <path d="M8.2 10.5V7.6a3.8 3.8 0 0 1 7.6 0v2.9" />
    <circle cx="12" cy="15.2" r="1.1" />
  </>,
);

export const UnlockIcon = svg(
  <>
    <rect x="5" y="10.5" width="14" height="9.5" rx="1.8" />
    <path d="M8.2 10.5V7.6a3.8 3.8 0 0 1 7.3-1.4" />
    <circle cx="12" cy="15.2" r="1.1" />
  </>,
);

export const FrunkIcon = svg(
  <>
    <path d="M3.5 16h17M5 16l1.6-4.4" />
    <path d="M6.6 11.6 9 6.4a1.8 1.8 0 0 1 1.6-1h5.6a1.8 1.8 0 0 1 1.6 1L20 11.6" />
    <path d="M18.4 11.6H6.6" />
    <path d="M12 5.4v6.2" />
  </>,
);

export const TrunkIcon = svg(
  <>
    <path d="M3.5 16h17M19 16l-1.6-4.4" />
    <path d="M17.4 11.6 15 6.4a1.8 1.8 0 0 0-1.6-1H7.8a1.8 1.8 0 0 0-1.6 1L4 11.6" />
    <path d="M5.6 11.6h11.8" />
  </>,
);

export const ChargePortIcon = svg(
  <>
    <circle cx="12" cy="12" r="8" />
    <circle cx="9.4" cy="9.8" r="1.1" />
    <circle cx="14.6" cy="9.8" r="1.1" />
    <circle cx="9.4" cy="14.4" r="1.1" />
    <circle cx="14.6" cy="14.4" r="1.1" />
    <circle cx="12" cy="12" r="1.1" />
  </>,
);

export const BoltIcon = svg(<path d="M13.4 3 6.2 13.4h5L10.6 21l7.2-10.4h-5L13.4 3Z" />);

export const DoorIcon = svg(
  <>
    <path d="M4 19.5V8.2L13.2 4v15.5H4Z" />
    <path d="M13.2 8.2H20v11.3h-6.8" />
    <path d="M10.4 12.4h.01" />
  </>,
);

export const MirrorIcon = svg(
  <>
    <rect x="3.5" y="8.5" width="8" height="7" rx="2" />
    <rect x="12.5" y="8.5" width="8" height="7" rx="2" />
    <path d="M12 6v12" />
  </>,
);

export const WiperIcon = svg(
  <>
    <path d="M3.6 18.4h16.8" />
    <path d="M5.6 18.4 11 6.6" />
    <path d="M9.2 10.6 19 15" />
  </>,
);

export const SteeringIcon = svg(
  <>
    <circle cx="12" cy="12" r="8.4" />
    <circle cx="12" cy="12" r="2.4" />
    <path d="M3.9 10.6h16.2M12 14.4V20.4" />
  </>,
);

/* ── lights ───────────────────────────────────────────────────────── */

export const HeadlightIcon = svg(
  <>
    <path d="M3.6 7.4h5.2a6 6 0 0 1 0 9.2H3.6V7.4Z" />
    <path d="M13 9h6M13 12h7M13 15h6" />
  </>,
);

export const HighBeamIcon = svg(
  <>
    <path d="M3.6 7.4h5.2a6 6 0 0 1 0 9.2H3.6V7.4Z" />
    <path d="M13 8.4h7M13 12h7M13 15.6h7" />
  </>,
);

export const FogIcon = svg(
  <>
    <path d="M3.6 7.4h5.2a6 6 0 0 1 0 9.2H3.6V7.4Z" />
    <path d="M13.4 8.6h6.4M13 12h6.8M13.4 15.4h6.4" />
    <path d="M16 6.4v.01M17.6 17.6v.01" />
  </>,
);

export const CabinLightIcon = svg(
  <>
    <path d="M12 3.6v2M5.6 6.2l1.4 1.4M18.4 6.2 17 7.6M3.6 13h2M18.4 13h2" />
    <path d="M8 16.6a4.8 4.8 0 1 1 8 0" />
    <path d="M9.4 19.2h5.2M10.2 21h3.6" />
  </>,
);

export const HazardIcon = svg(
  <>
    <path d="M12 4.4 3.6 19h16.8L12 4.4Z" />
    <path d="M12 10v4M12 16.6v.01" />
  </>,
);

/* ── climate ──────────────────────────────────────────────────────── */

export const FanIcon = svg(
  <>
    <circle cx="12" cy="12" r="2.1" />
    <path d="M12 9.9c0-3.4.9-5.3 2.6-5.3 1.4 0 2.2 1 2.2 2.3 0 2-2 3-4.8 3Z" />
    <path d="M13.8 13.1c2.9-1.7 4.9-2 5.8-.5.7 1.2.2 2.4-.9 3.1-1.7 1-3.6-.6-4.9-2.6Z" />
    <path d="M10.2 13.1c-2.9 1.7-4.2 3.2-3.3 4.7.7 1.2 2 1.3 3.1.7 1.7-1 1.5-3.4.2-5.4Z" />
  </>,
);

export const AcIcon = svg(
  <>
    <path d="M12 3.4v17.2M4.6 7.7l14.8 8.6M19.4 7.7 4.6 16.3" />
    <path d="M12 6.6 9.9 4.9M12 6.6l2.1-1.7M12 17.4l-2.1 1.7M12 17.4l2.1 1.7" />
    <path d="m7.4 9.3-2.6.3M7.4 9.3 6.6 6.8M16.6 14.7l2.6-.3M16.6 14.7l.8 2.5" />
    <path d="m7.4 14.7-2.6-.3M7.4 14.7l-.8 2.5M16.6 9.3l2.6.3M16.6 9.3l.8-2.5" />
  </>,
);

export const HeatIcon = svg(
  <>
    <path d="M9.4 14.6c0-2.6 2.4-3.2 2.4-5.6 0-1.4-.7-2.6-1.6-3.4 2.8.3 5 2.6 5 5.5 0 1.3-.5 2.2-.5 3.1" />
    <path d="M8.6 20.4h6.8" />
    <path d="M10.4 17.6h3.2" />
  </>,
);

export const DefrostFrontIcon = svg(
  <>
    <path d="M4.4 12.4c0-4 3.4-7 7.6-7s7.6 3 7.6 7v2.2H4.4v-2.2Z" />
    <path d="M8 18.4c.9-.7.9-1.7 0-2.4M12 18.4c.9-.7.9-1.7 0-2.4M16 18.4c.9-.7.9-1.7 0-2.4" />
    <path d="M8 21.4c.9-.7.9-1.7 0-2.4M12 21.4c.9-.7.9-1.7 0-2.4M16 21.4c.9-.7.9-1.7 0-2.4" />
  </>,
);

export const DefrostRearIcon = svg(
  <>
    <path d="M4.4 15.6V13c0-4 3.4-7 7.6-7s7.6 3 7.6 7v2.6" />
    <path d="M4.4 15.6h15.2" />
    <path d="M7.6 9.4h8.8M6.4 12.4h11.2" />
  </>,
);

export const SeatIcon = svg(
  <>
    <path d="M7.4 4.6h3.2a2 2 0 0 1 2 1.8l.7 6.4H8.9a2 2 0 0 1-2-1.8l-.6-4.6a1.6 1.6 0 0 1 1.1-1.8Z" />
    <path d="M7.6 14.4h8.2a2 2 0 0 1 2 2v.6a2 2 0 0 1-2 2H7.6" />
    <path d="M6.2 13.6v6.2" />
  </>,
);

export const RecircIcon = svg(
  <>
    <path d="M5.6 11a6.4 6.4 0 0 1 11-4.4" />
    <path d="M18.4 13a6.4 6.4 0 0 1-11 4.4" />
    <path d="M16.6 3.4v3.2h-3.2M7.4 20.6v-3.2h3.2" />
  </>,
);

/* ── apps and media ───────────────────────────────────────────────── */

export const MediaIcon = svg(
  <>
    <path d="M9.4 18.4V5.8l9.2-1.8v12.2" />
    <circle cx="7.2" cy="18.4" r="2.2" />
    <circle cx="16.4" cy="16.2" r="2.2" />
  </>,
);

export const NavIcon = svg(
  <>
    <path d="M20.4 3.6 3.6 10.2l7 2.8 2.8 7 7-16.4Z" />
  </>,
);

export const PhoneIcon = svg(
  <path d="M7.6 3.8 9.9 8 8 10.2a12 12 0 0 0 5.8 5.8L16 14l4.2 2.3-.6 3.1a1.6 1.6 0 0 1-1.7 1.3C10.6 20.1 3.9 13.4 3.3 6.1A1.6 1.6 0 0 1 4.6 4.4l3-.6Z" />,
);

export const CameraIcon = svg(
  <>
    <rect x="3" y="6.6" width="18" height="12.4" rx="2.4" />
    <circle cx="12" cy="12.8" r="3.4" />
    <path d="M8.6 6.6 9.8 4.4h4.4l1.2 2.2" />
  </>,
);

export const EnergyIcon = svg(
  <>
    <rect x="2.6" y="7.4" width="15.4" height="9.2" rx="1.8" />
    <path d="M20.4 10.6v2.8" />
    <path d="M5.6 12h2.4l1.4-2.6L11.6 15l1.6-3h2" />
  </>,
);

export const ToyboxIcon = svg(
  <>
    <rect x="3.4" y="9" width="17.2" height="11.4" rx="1.8" />
    <path d="M3.4 13.4h17.2M12 9v11.4" />
    <path d="M12 9c-1.6-3.4-6.4-3.6-6.4-.6 0 .4.3.6.8.6H12Zm0 0c1.6-3.4 6.4-3.6 6.4-.6 0 .4-.3.6-.8.6H12Z" />
  </>,
);

export const CalendarIcon = svg(
  <>
    <rect x="3.6" y="5.6" width="16.8" height="15" rx="2" />
    <path d="M3.6 10h16.8M8.4 3.4v4M15.6 3.4v4" />
    <path d="M7.6 13.6h2M11 13.6h2M14.4 13.6h2M7.6 16.8h2M11 16.8h2" />
  </>,
);

export const ServiceIcon = svg(
  <path d="M14.8 3.6a5 5 0 0 0-5.4 7.9L3.8 17a2 2 0 1 0 2.8 2.8l5.5-5.6a5 5 0 0 0 7.9-5.4l-3 3-2.9-.7-.7-2.9 3-3Z" />,
);

export const SoftwareIcon = svg(
  <>
    <path d="M12 3.6v10.8" />
    <path d="M8.2 10.8 12 14.6l3.8-3.8" />
    <path d="M4.4 16.4v2.2a1.8 1.8 0 0 0 1.8 1.8h11.6a1.8 1.8 0 0 0 1.8-1.8v-2.2" />
  </>,
);

export const SettingsIcon = svg(
  <>
    <circle cx="12" cy="12" r="3.2" />
    <path d="M19.4 14.6a1.5 1.5 0 0 0 .3 1.7l.1.1a1.8 1.8 0 1 1-2.6 2.6l-.1-.1a1.5 1.5 0 0 0-2.6 1.1v.3a1.8 1.8 0 1 1-3.6 0v-.2a1.5 1.5 0 0 0-2.6-1l-.1.1a1.8 1.8 0 1 1-2.6-2.6l.1-.1a1.5 1.5 0 0 0-1-2.6h-.3a1.8 1.8 0 0 1 0-3.6h.2a1.5 1.5 0 0 0 1-2.6l-.1-.1a1.8 1.8 0 1 1 2.6-2.6l.1.1a1.5 1.5 0 0 0 1.7.3h.1a1.5 1.5 0 0 0 .9-1.4v-.3a1.8 1.8 0 1 1 3.6 0v.2a1.5 1.5 0 0 0 2.6 1l.1-.1a1.8 1.8 0 1 1 2.6 2.6l-.1.1a1.5 1.5 0 0 0 1 2.6h.3a1.8 1.8 0 0 1 0 3.6h-.2a1.5 1.5 0 0 0-1.4.9Z" />
  </>,
);

export const DisplayIcon = svg(
  <>
    <rect x="3.4" y="4.6" width="17.2" height="12" rx="2" />
    <path d="M8.6 20h6.8M12 16.6V20" />
  </>,
);

export const AutopilotIcon = svg(
  <>
    <path d="M12 3.4 4.4 20.6l7.6-4 7.6 4L12 3.4Z" />
    <path d="M12 7.6v9" />
  </>,
);

export const SafetyIcon = svg(
  <>
    <path d="M12 3.4 4.8 6.2v5.6c0 4.4 3 8.2 7.2 9.4 4.2-1.2 7.2-5 7.2-9.4V6.2L12 3.4Z" />
    <path d="M9.4 12.2 11.3 14l3.3-3.6" />
  </>,
);

export const DrivingIcon = svg(
  <>
    <path d="M12 20.4V8.6" />
    <path d="M7.4 13.2 12 8.6l4.6 4.6" />
    <circle cx="12" cy="12" r="9" />
  </>,
);

/* ── transport controls ───────────────────────────────────────────── */

export const PlayIcon = svg(<path d="M8 5.2 19 12 8 18.8V5.2Z" />, { fill: "currentColor" });
export const PauseIcon = svg(
  <>
    <rect x="7" y="5" width="3.4" height="14" rx="1" fill="currentColor" />
    <rect x="13.6" y="5" width="3.4" height="14" rx="1" fill="currentColor" />
  </>,
);
export const NextIcon = svg(
  <>
    <path d="M6 5.4 15 12 6 18.6V5.4Z" fill="currentColor" />
    <rect x="16.4" y="5.4" width="2.2" height="13.2" rx="1" fill="currentColor" />
  </>,
);
export const PrevIcon = svg(
  <>
    <path d="M18 5.4 9 12l9 6.6V5.4Z" fill="currentColor" />
    <rect x="5.4" y="5.4" width="2.2" height="13.2" rx="1" fill="currentColor" />
  </>,
);
export const ShuffleIcon = svg(
  <>
    <path d="M3.6 6.6h3.1c1.3 0 2.5.7 3.2 1.8l4.2 7.2c.7 1.1 1.9 1.8 3.2 1.8h3.1" />
    <path d="M3.6 17.4h3.1c1.3 0 2.5-.7 3.2-1.8l.9-1.5M14.1 8.4l.9-1.5c.7-1.1 1.9-1.8 3.2-1.8h3.2" />
    <path d="M18.4 3.4 20.8 5.1 18.4 6.8M18.4 14.6l2.4 1.7-2.4 1.7" />
  </>,
);
export const RepeatIcon = svg(
  <>
    <path d="M6.8 7.4h10.4a2.6 2.6 0 0 1 2.6 2.6v1.4" />
    <path d="M17.2 16.6H6.8a2.6 2.6 0 0 1-2.6-2.6v-1.4" />
    <path d="M8.8 4.8 6.2 7.4l2.6 2.6M15.2 19.2l2.6-2.6-2.6-2.6" />
  </>,
);
export const VolumeIcon = svg(
  <>
    <path d="M4 9.4h3.4L12 5.4v13.2l-4.6-4H4V9.4Z" />
    <path d="M15.6 9.4a4 4 0 0 1 0 5.2M18.2 7a7.4 7.4 0 0 1 0 10" />
  </>,
);
export const MuteIcon = svg(
  <>
    <path d="M4 9.4h3.4L12 5.4v13.2l-4.6-4H4V9.4Z" />
    <path d="m16 9.6 4.4 4.8M20.4 9.6 16 14.4" />
  </>,
);

/* ── chrome ───────────────────────────────────────────────────────── */

export const SearchIcon = svg(
  <>
    <circle cx="10.8" cy="10.8" r="6.4" />
    <path d="m15.6 15.6 4.4 4.4" />
  </>,
);
export const HomeIcon = svg(
  <>
    <path d="M3.8 10.4 12 3.8l8.2 6.6v9a1.2 1.2 0 0 1-1.2 1.2H5a1.2 1.2 0 0 1-1.2-1.2v-9Z" />
    <path d="M9.6 20.6v-6h4.8v6" />
  </>,
);
export const WorkIcon = svg(
  <>
    <rect x="3" y="7.4" width="18" height="12.6" rx="2" />
    <path d="M8.6 7.4V5.6a1.6 1.6 0 0 1 1.6-1.6h3.6a1.6 1.6 0 0 1 1.6 1.6v1.8" />
    <path d="M3 12.6h18" />
  </>,
);
export const PersonIcon = svg(
  <>
    <circle cx="12" cy="8.4" r="3.8" />
    <path d="M4.8 20.4a7.2 7.2 0 0 1 14.4 0" />
  </>,
);
export const GridIcon = svg(
  <>
    <circle cx="6.4" cy="6.4" r="1.8" fill="currentColor" stroke="none" />
    <circle cx="12" cy="6.4" r="1.8" fill="currentColor" stroke="none" />
    <circle cx="17.6" cy="6.4" r="1.8" fill="currentColor" stroke="none" />
    <circle cx="6.4" cy="12" r="1.8" fill="currentColor" stroke="none" />
    <circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none" />
    <circle cx="17.6" cy="12" r="1.8" fill="currentColor" stroke="none" />
    <circle cx="6.4" cy="17.6" r="1.8" fill="currentColor" stroke="none" />
    <circle cx="12" cy="17.6" r="1.8" fill="currentColor" stroke="none" />
    <circle cx="17.6" cy="17.6" r="1.8" fill="currentColor" stroke="none" />
  </>,
);
export const CloseIcon = svg(<path d="M6 6 18 18M18 6 6 18" />);
export const ChevronIcon = svg(<path d="m9 5 7 7-7 7" />);
export const BluetoothIcon = svg(<path d="m7 7.6 10 8.8-5 4.2V3.4l5 4.2-10 8.8" />);
export const WifiIcon = svg(
  <>
    <path d="M2.6 9.2a13.4 13.4 0 0 1 18.8 0" />
    <path d="M6 12.6a8.6 8.6 0 0 1 12 0" />
    <path d="M9.4 16a3.8 3.8 0 0 1 5.2 0" />
    <path d="M12 19.4v.01" />
  </>,
);
export const SignalIcon = svg(
  <>
    <rect x="3" y="15" width="3" height="5" rx="0.8" fill="currentColor" stroke="none" />
    <rect x="8" y="11.6" width="3" height="8.4" rx="0.8" fill="currentColor" stroke="none" />
    <rect x="13" y="8.2" width="3" height="11.8" rx="0.8" fill="currentColor" stroke="none" />
    <rect x="18" y="4.8" width="3" height="15.2" rx="0.8" fill="currentColor" stroke="none" />
  </>,
);
export const PlusIcon = svg(<path d="M12 5v14M5 12h14" />);
export const MinusIcon = svg(<path d="M5 12h14" />);
export const SunIcon = svg(
  <>
    <circle cx="12" cy="12" r="4.2" />
    <path d="M12 2.8v2.4M12 18.8v2.4M4.5 4.5l1.7 1.7M17.8 17.8l1.7 1.7M2.8 12h2.4M18.8 12h2.4M4.5 19.5l1.7-1.7M17.8 6.2l1.7-1.7" />
  </>,
);
export const MoonIcon = svg(<path d="M20.4 14.2A8.8 8.8 0 1 1 9.8 3.6a7 7 0 0 0 10.6 10.6Z" />);
export const DogIcon = svg(
  <>
    <path d="M4.6 8.2 3.4 4.4l3.6 1.8h10l3.6-1.8-1.2 3.8" />
    <path d="M4.6 8.2v5.2a7.4 7.4 0 0 0 14.8 0V8.2" />
    <path d="M9.6 11.6v.01M14.4 11.6v.01M12 15.2v.01" />
  </>,
);
export const TentIcon = svg(
  <>
    <path d="M12 4.4 3 19.6h18L12 4.4Z" />
    <path d="m12 10.6 5 9H7l5-9Z" />
  </>,
);
export const SentryIcon = svg(
  <>
    <circle cx="12" cy="12" r="3.2" />
    <path d="M2.6 12s3.6-6.6 9.4-6.6S21.4 12 21.4 12s-3.6 6.6-9.4 6.6S2.6 12 2.6 12Z" />
  </>,
);

/* ── gear rail, map chrome and turn-by-turn ───────────────────────── */

export const ArrowUpIcon = svg(
  <path d="M12 19V5M6.5 10.5 12 5l5.5 5.5" />,
);

export const ArrowDownIcon = svg(
  <path d="M12 5v14M6.5 13.5 12 19l5.5-5.5" />,
);

export const CompassIcon = svg(
  <>
    <circle cx="12" cy="12" r="8.5" />
    <path d="m14.6 9.4-1.4 3.8-3.8 1.4 1.4-3.8z" />
  </>,
);

export const SatelliteIcon = svg(
  <>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M3.6 9.5h16.8M3.6 14.5h16.8" />
    <path d="M12 3.5c2.2 2.4 3.3 5.3 3.3 8.5s-1.1 6.1-3.3 8.5c-2.2-2.4-3.3-5.3-3.3-8.5S9.8 5.9 12 3.5Z" />
  </>,
);

export const PinIcon = svg(
  <>
    <path d="M12 21s6-5.3 6-10a6 6 0 1 0-12 0c0 4.7 6 10 6 10Z" />
    <circle cx="12" cy="11" r="2.3" />
  </>,
);

export const LocateIcon = svg(
  <>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v3M12 19v3M22 12h-3M5 12H2" />
  </>,
);

export const AlarmIcon = svg(
  <>
    <circle cx="12" cy="13" r="7" />
    <path d="M12 9.6V13l2.2 1.4" />
    <path d="M4.7 4.6 7 2.9M19.3 4.6 17 2.9" />
  </>,
);

export const AirbagIcon = svg(
  <>
    <circle cx="12" cy="12" r="8.5" />
    <path d="m6.5 6.5 11 11" />
    <path d="M9.6 14.4c0-2 1.1-3 2.4-3s2.4 1 2.4 3" />
  </>,
);

export const TurnLeftIcon = svg(
  <path d="M17 20v-7a4 4 0 0 0-4-4H7M11 5 7 9l4 4" />,
);

export const TurnRightIcon = svg(
  <path d="M7 20v-7a4 4 0 0 1 4-4h6M13 5l4 4-4 4" />,
);

export const StraightIcon = svg(
  <path d="M12 20V5M7.5 9.5 12 5l4.5 4.5" />,
);

export const UturnIcon = svg(
  <path d="M7 20v-9a4.5 4.5 0 0 1 9 0v5M12.5 12.5 16 16l3.5-3.5" />,
);

export const ClockIcon = svg(
  <>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.2V12l3.2 2" />
  </>,
);

export const RouteIcon = svg(
  <>
    <circle cx="6" cy="18" r="2.4" />
    <circle cx="18" cy="6" r="2.4" />
    <path d="M8.4 18h4.4a3.2 3.2 0 0 0 0-6.4h-1.6a3.2 3.2 0 0 1 0-6.4h4.4" />
  </>,
);
