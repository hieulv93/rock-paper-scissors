import Link from "next/link";
import { LEADERBOARD_PATH } from "../leaderboard-client";
import { GamepadIcon, PersonIcon, RankingIcon } from "./lobby-icons";
import { SignOutForm } from "./sign-out-form";

/** The Lobby's links to the other Online screens, below the player (desktop) or below the two ways to play (mobile). */
export function LobbyNav() {
  return (
    <nav aria-label="Online" className="lobby-nav">
      <span className="lobby-nav__item lobby-nav__item--current" aria-current="page">
        <GamepadIcon /> Play Online
      </span>
      <Link href={LEADERBOARD_PATH} className="lobby-nav__item" data-testid="open-leaderboard">
        <RankingIcon /> Ranking
      </Link>
      <Link href="/online/profile" className="lobby-nav__item" data-testid="edit-profile">
        <PersonIcon /> Profile Settings
      </Link>
      <SignOutForm className="lobby-nav__sign-out" />
    </nav>
  );
}
