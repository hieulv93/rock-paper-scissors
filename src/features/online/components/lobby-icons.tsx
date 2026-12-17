import type { ReactNode } from "react";

/** Line icons and small artwork of the Online Lobby and Quick Match (approved design). All decorative. */
type IconProps = { className?: string };

function LineIcon({ className = "lobby-icon", children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export const BackIcon = () => (
  <LineIcon>
    <path d="M20 12H5M11 5l-7 7 7 7" strokeWidth="3.5" />
  </LineIcon>
);
export const GearIcon = () => (
  <LineIcon>
    <circle cx="12" cy="12" r="3.2" />
    <path d="M10.4 4.78L10.52 2.11L13.48 2.11L13.6 4.78A7.4 7.4 0 0 1 15.98 5.76L17.95 3.96L20.04 6.05L18.24 8.02A7.4 7.4 0 0 1 19.22 10.4L21.89 10.52L21.89 13.48L19.22 13.6A7.4 7.4 0 0 1 18.24 15.98L20.04 17.95L17.95 20.04L15.98 18.24A7.4 7.4 0 0 1 13.6 19.22L13.48 21.89L10.52 21.89L10.4 19.22A7.4 7.4 0 0 1 8.02 18.24L6.05 20.04L3.96 17.95L5.76 15.98A7.4 7.4 0 0 1 4.78 13.6L2.11 13.48L2.11 10.52L4.78 10.4A7.4 7.4 0 0 1 5.76 8.02L3.96 6.05L6.05 3.96L8.02 5.76A7.4 7.4 0 0 1 10.4 4.78z" />
  </LineIcon>
);
export const GamepadIcon = () => (
  <LineIcon>
    <path d="M7.5 7h9a4.5 4.5 0 0 1 4.4 3.8l.7 4.3a2.4 2.4 0 0 1-4.2 1.9L15.5 15h-7l-1.9 2a2.4 2.4 0 0 1-4.2-1.9l.7-4.3A4.5 4.5 0 0 1 7.5 7z" />
    <path d="M8.5 9.5v3M7 11h3M15 10h.01M17 12h.01" />
  </LineIcon>
);
export const RankingIcon = () => (
  <LineIcon>
    <path d="M3 20h18M5 20v-6h3v6M10.5 20V5h3v15M16 20V10h3v10" />
  </LineIcon>
);
export const PersonIcon = () => (
  <LineIcon>
    <circle cx="12" cy="8" r="4" />
    <path d="M4.5 20.5c.5-4 3.5-6 7.5-6s7 2 7.5 6z" />
  </LineIcon>
);
export const PeopleIcon = () => (
  <LineIcon>
    <circle cx="12" cy="8" r="3.2" />
    <path d="M6 20c.3-4 2.6-6 6-6s5.7 2 6 6zM6.5 11.5A2.6 2.6 0 1 1 6.8 6.4M4.6 17.5H1.5c.2-2.6 1.5-4 3.6-4.3M17.5 11.5a2.6 2.6 0 1 0-.3-5.1M19.4 17.5h3.1c-.2-2.6-1.5-4-3.6-4.3" />
  </LineIcon>
);
export const PlusIcon = () => (
  <LineIcon>
    <circle cx="12" cy="12" r="9.5" />
    <path d="M12 7.5v9M7.5 12h9" />
  </LineIcon>
);
export const InfoIcon = () => (
  <LineIcon>
    <circle cx="12" cy="12" r="9.5" />
    <path d="M12 11v6M12 7.2v.01" />
  </LineIcon>
);
export const BoltIcon = () => (
  <svg viewBox="0 0 24 24" className="lobby-icon" aria-hidden="true" focusable="false">
    <path d="M14.5 1.5L4.5 13.5h6L9 22.5l10.5-13h-6.3z" fill="#ff9d00" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
  </svg>
);

/** Three gold strokes pointing away from the centre; the right side is mirrored in CSS. */
export function RaysIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 40 70" className={className} aria-hidden="true" focusable="false" fill="var(--landing-gold)">
      <path d="M36 20L10 2 6 10zM34 32L2 28v10zM36 46L6 58l4 9z" />
    </svg>
  );
}

export function VsIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden="true" focusable="false">
      <path
        d="M50 2l8 20 15-15 1 21 21-7-11 19 15 10-16 8 12 17-21-3 2 22-16-14-10 18-10-18-16 14 2-22-21 3 12-17L1 50l15-10L5 21l21 7 1-21 15 15z"
        fill="#e11d2e"
        stroke="var(--landing-navy)"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <text
        x="50"
        y="66"
        textAnchor="middle"
        fontSize="46"
        fontStyle="italic"
        fontWeight="700"
        fill="var(--landing-gold)"
        stroke="var(--landing-navy)"
        strokeWidth="7"
        paintOrder="stroke"
        strokeLinejoin="round"
      >
        VS
      </text>
    </svg>
  );
}

/** Quick Match: two face-down cards. */
export function MysteryCardsArt({ className }: IconProps) {
  const card = (fill: string, transform: string) => (
    <g transform={transform}>
      <rect x="-34" y="-40" width="68" height="80" rx="10" fill={fill} stroke="var(--landing-gold)" strokeWidth="7" />
      <text y="19" textAnchor="middle" fontSize="54" fontWeight="700" fill="#fff" fontFamily="system-ui, Arial, sans-serif">
        ?
      </text>
    </g>
  );
  return (
    <svg viewBox="0 0 190 120" className={className} aria-hidden="true" focusable="false">
      {card("#1e6bff", "translate(58 60) rotate(-14)")}
      {card("#0b2a6b", "translate(132 60) rotate(14)")}
    </svg>
  );
}

/** Play with Friend: two players and a room code ticket. */
export function FriendsArt({ className }: IconProps) {
  const friend = (x: number) => (
    <g transform={`translate(${x} 0)`} fill="#8b5cf6" stroke="#fff" strokeWidth="5" strokeLinejoin="round">
      <path d="M-34 104c0-30 12-44 34-44s34 14 34 44z" />
      <circle cy="34" r="25" />
    </g>
  );
  return (
    <svg viewBox="0 0 190 120" className={className} aria-hidden="true" focusable="false">
      {friend(58)}
      {friend(132)}
      <g transform="translate(95 88) rotate(-5)">
        <path
          d="M-46-20h92v12a8 8 0 0 0 0 16v12h-92v-12a8 8 0 0 0 0-16z"
          fill="var(--landing-gold)"
          stroke="var(--landing-navy)"
          strokeWidth="4"
          strokeLinejoin="round"
        />
        <text y="17" textAnchor="middle" fontSize="40" fontWeight="700" letterSpacing="4" fill="var(--landing-navy)" fontFamily="system-ui, Arial, sans-serif">
          ***
        </text>
      </g>
    </svg>
  );
}
