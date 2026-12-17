import { useEffect, useRef, type MouseEvent } from "react";
import { BrandBadge } from "./brand-badge";
import { GameOptionsButton } from "./game-options-button";
import { HelpButton } from "./help-button";
import { HelpDialog } from "./help-dialog";
import { LandingBackground } from "./landing-background";
import { LandingDecor } from "./landing-decor";
import { LandingHero } from "./landing-hero";
import { LeaderboardLink } from "./leaderboard-link";
import { ModeStrip } from "./mode-strip";
import { PlayComputerButton } from "./play-computer-button";
import { PlayOnlineLink } from "./play-online-link";

interface LandingScreenProps {
  /** Starts a Computer Mode match (PLAY VS COMPUTER). */
  onPlayNow: (event: MouseEvent<HTMLButtonElement>) => void;
  onOpenOptions: () => void;
  onOpenHelp: () => void;
  onCloseHelp: () => void;
  helpOpen: boolean;
}

/**
 * RPS-010 Landing Screen V3. Presentational: one DOM for the mobile, tablet-portrait and desktop
 * compositions (layout is CSS only, §5.1). Focus order: Help → PLAY ONLINE → PLAY VS COMPUTER → RPS RANKING →
 * GAME OPTIONS; nothing is auto-focused on load (AX-05). PLAY ONLINE is the main action, the other three are the secondary
 * actions below it.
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
          <HelpButton ref={helpButtonRef} onClick={onOpenHelp} expanded={helpOpen} />
        </header>
        <main className="landing-main">
          <LandingDecor />
          <LandingHero />
          <PlayOnlineLink />
          {/* On desktop the two rows share this wrapper's width, so their edges line up; elsewhere it has no box. */}
          <div className="landing-rows">
            <div className="landing-secondary">
              <PlayComputerButton onClick={onPlayNow} />
              <LeaderboardLink />
              <GameOptionsButton onClick={onOpenOptions} />
            </div>
            <ModeStrip />
          </div>
        </main>
      </div>
      {helpOpen && <HelpDialog onClose={onCloseHelp} />}
    </div>
  );
}
