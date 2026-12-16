import { useEffect, useRef, type MouseEvent } from "react";
import { BrandBadge } from "./brand-badge";
import { CharacterHand } from "./character-hand";
import { GameOptionsButton, SettingsButton } from "./game-options-button";
import { HelpButton } from "./help-button";
import { HelpDialog } from "./help-dialog";
import { LandingBackground } from "./landing-background";
import { LandingDecor } from "./landing-decor";
import { LandingLogo } from "./landing-logo";
import { LeaderboardLink, RankingNavLink } from "./leaderboard-link";
import { ModeStrip } from "./mode-strip";
import { PlayNowButton } from "./play-now-button";
import { PlayOnlineLink } from "./play-online-link";

interface LandingScreenProps {
  onPlayNow: (event: MouseEvent<HTMLButtonElement>) => void;
  onOpenOptions: () => void;
  onOpenHelp: () => void;
  onCloseHelp: () => void;
  helpOpen: boolean;
}

/**
 * RPS-010 Landing Screen V3. Presentational: one DOM for the mobile, tablet-portrait and desktop
 * compositions (layout is CSS only, §5.1). Focus order: Ranking → Help → Settings → PLAY NOW → PLAY ONLINE → RPS
 * RANKING → GAME OPTIONS; nothing is auto-focused on load (AX-05). PLAY ONLINE, LEADERBOARD (WS-08 WP-05) and GAME OPTIONS are the secondary
 * actions below PLAY NOW.
 */
export function LandingScreen({ onPlayNow, onOpenOptions, onOpenHelp, onCloseHelp, helpOpen }: LandingScreenProps) {
  const helpButtonRef = useRef<HTMLButtonElement>(null);
  const helpWasOpen = useRef(helpOpen);

  // FR-22 / AX-22: when Help closes, return focus to the Help control (after the background is no longer inert).
  useEffect(() => {
    if (helpWasOpen.current && !helpOpen) helpButtonRef.current?.focus();
    helpWasOpen.current = helpOpen;
  }, [helpOpen]);

  return (
    <div className="landing-root" data-testid="landing">
      <LandingBackground />
      <div className="landing" inert={helpOpen}>
        <header className="landing-header">
          <BrandBadge />
          <nav className="landing-nav" aria-label="Main">
            <RankingNavLink />
            <HelpButton ref={helpButtonRef} onClick={onOpenHelp} expanded={helpOpen} />
            <SettingsButton onClick={onOpenOptions} />
          </nav>
        </header>
        <main className="landing-main">
          <LandingDecor />
          <LandingLogo />
          <div className="landing-hands" aria-hidden="true">
            <CharacterHand side="player" />
            <CharacterHand side="computer" />
          </div>
          <PlayNowButton onClick={onPlayNow} />
          <div className="landing-secondary">
            <PlayOnlineLink />
            <LeaderboardLink />
            <GameOptionsButton onClick={onOpenOptions} />
          </div>
          <ModeStrip />
        </main>
      </div>
      {helpOpen && <HelpDialog onClose={onCloseHelp} />}
    </div>
  );
}
