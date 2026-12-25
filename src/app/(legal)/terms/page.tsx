import type { Metadata } from "next";
import Link from "next/link";
import {
  DATA_DELETION_PATH,
  OPERATOR_STATEMENT,
  PRIVACY_POLICY_PATH,
  SUPPORT_EMAIL,
  SUPPORT_MAILTO,
  TERMS_LAST_UPDATED,
  TERMS_PATH,
  canonicalUrl,
} from "@/features/legal/legal-links";

const description =
  "The rules for using RPS ARENA: accounts and sign-in, fair play, Private Rooms, Quick Match, Ranked Mode and the ranking.";

export const metadata: Metadata = {
  title: "Terms of Service | RPS ARENA",
  description,
  alternates: { canonical: canonicalUrl(TERMS_PATH) },
  robots: { index: true, follow: true },
};

const sections = [
  { id: "acceptance", title: "Acceptance of these Terms" },
  { id: "eligibility", title: "Eligibility and your account" },
  { id: "sign-in", title: "Signing in" },
  { id: "fair-play", title: "Fair play and prohibited conduct" },
  { id: "online-matches", title: "Online matches and Private Rooms" },
  { id: "quick-match", title: "Quick Match and Ranked Mode" },
  { id: "ranking", title: "Ranking and leaderboard rules" },
  { id: "availability", title: "Service availability and maintenance" },
  { id: "suspension", title: "Suspension and termination" },
  { id: "intellectual-property", title: "Intellectual property" },
  { id: "liability", title: "Disclaimer and limitation of liability" },
  { id: "changes", title: "Changes to these Terms" },
  { id: "contact", title: "Contact us" },
] as const;

/**
 * Public Terms of Service. Shared by every client: the Android app opens this URL rather than keeping its own copy.
 * Every rule describes what the current build and the approved product decisions do (Ranked Mode = Quick Match only,
 * PO 2026-12-21; Online rules PO-ON-01 to PO-ON-28). The operator is an individual whose name and country are not
 * published (PO 2026-12-25); it names no company, address, country or governing law, and none may be invented.
 * Update it together with the product.
 */
export default function TermsPage() {
  return (
    <article className="legal-document" aria-labelledby="terms-heading">
      <h1 id="terms-heading">Terms of Service</h1>
      <p className="legal-updated">
        Last updated: <time dateTime={TERMS_LAST_UPDATED.iso}>{TERMS_LAST_UPDATED.label}</time>
      </p>

      <nav className="legal-toc" aria-labelledby="terms-toc-heading">
        <p id="terms-toc-heading" className="legal-toc__title">
          On this page
        </p>
        <ol>
          {sections.map((section) => (
            <li key={section.id}>
              <a href={`#${section.id}`}>{section.title}</a>
            </li>
          ))}
        </ol>
      </nav>

      <section aria-labelledby="acceptance">
        <h2 id="acceptance">1. Acceptance of these Terms</h2>
        <p className="legal-lead">
          These Terms of Service (&quot;Terms&quot;) apply when you use RPS ARENA (&quot;RPS ARENA&quot;, &quot;we&quot;,
          &quot;us&quot;), a Rock, Paper, Scissors game, on its website or in an RPS ARENA app that links to these Terms. By
          playing, you agree to these Terms. If you do not agree, please do not use RPS ARENA.
        </p>
        <p data-testid="terms-operator">{OPERATOR_STATEMENT}</p>
        <p>
          RPS ARENA has two ways to play. <strong>Computer Mode</strong> (playing against the computer) needs no account.{" "}
          <strong>Online Mode</strong> (playing against other people in Private Rooms or Quick Match, and the ranking)
          needs you to sign in. How we handle information is described in our{" "}
          <Link href={PRIVACY_POLICY_PATH} prefetch={false}>
            Privacy Policy
          </Link>
          .
        </p>
      </section>

      <section aria-labelledby="eligibility">
        <h2 id="eligibility">2. Eligibility and your account</h2>
        <ul>
          <li>
            Online Mode is not directed to children under 13. You may use Online Mode only if you are at least 13, or at
            least the higher minimum age that applies where you live, and if the sign-in provider you use allows you to
            have an account.
          </li>
          <li>
            You are responsible for what happens with your account. Keep access to your sign-in account secure, and do not
            share your account or use another person&apos;s account.
          </li>
          <li>
            Your display name and avatar photo are shown to other players, and the display name of ranked players is shown
            publicly in the ranking. Choose a display name and photo that are yours to use and are not offensive,
            misleading or impersonating someone else. You can change them in Profile Settings.
          </li>
        </ul>
      </section>

      <section aria-labelledby="sign-in">
        <h2 id="sign-in">3. Signing in</h2>
        <p>
          You sign in to Online Mode with a third-party account, such as your Google account, using one of the options
          shown on the sign-in screen. The provider&apos;s own terms also apply to that account. We never receive your
          provider password. Each RPS ARENA account is linked to one sign-in method, and accounts are never linked or merged
          automatically; keep using the sign-in method you started with for your account.
        </p>
      </section>

      <section aria-labelledby="fair-play">
        <h2 id="fair-play">4. Fair play and prohibited conduct</h2>
        <p>Every Online round and match is decided by our server. When you use RPS ARENA, you must not:</p>
        <ul>
          <li>cheat, or try to see or influence your opponent&apos;s move before the round is resolved;</li>
          <li>use bots, scripts or other automation to play, to search for matches or to create rooms;</li>
          <li>
            manipulate the ranking, for example by arranging results, losing on purpose, or playing against yourself or
            with several accounts;
          </li>
          <li>exploit bugs or errors instead of reporting them to us;</li>
          <li>
            try to access accounts, data or parts of the service that are not meant for you, or to get around the limits we
            set, such as how often a player can search for a match;
          </li>
          <li>overload, disrupt or damage the service, or interfere with other players&apos; games; or</li>
          <li>harass other players or use RPS ARENA for anything unlawful.</li>
        </ul>
      </section>

      <section aria-labelledby="online-matches">
        <h2 id="online-matches">5. Online matches and Private Rooms</h2>
        <ul>
          <li>
            Online matches use the same rules in Private Rooms and Quick Match: Single Round, Best of 3 or Best of 5, with
            a Tie-break when it is needed. The result of every round and match is decided by our server.
          </li>
          <li>
            Each round has a time limit for choosing a move. A player who does not choose in time can lose the round, and
            in a Single Round or a Tie-break round, the match. If both players miss their moves again in the retry of the
            same round, the match is cancelled: it has no winner or loser.
          </li>
          <li>
            Leaving a match that is still being played ends it, and the player who leaves loses by forfeit.
          </li>
          <li>You can take part in only one Online activity (a room, a match or a Quick Match search) at a time.</li>
          <li>
            <strong>Private Room is Casual Mode.</strong> You create a room, share its Room Code with a friend, and play
            when the friend joins. Rooms close automatically after a short time when they are not used. A Private Room
            match never counts toward the ranking.
          </li>
          <li>
            A rematch is possible only in a Private Room, only when both players agree, and it is a new match.
          </li>
        </ul>
      </section>

      <section aria-labelledby="quick-match">
        <h2 id="quick-match">6. Quick Match and Ranked Mode</h2>
        <ul>
          <li>
            <strong>Quick Match is Ranked Mode.</strong> Our server pairs you with another player who is searching at the
            same time. A Quick Match is a Best of 3 match.
          </li>
          <li>
            A search ends after 3 minutes if no opponent is found. Searching again starts a new search. You can cancel a
            search at any time before the match starts.
          </li>
          <li>
            When an opponent is found, both players must press START MATCH within the time shown. If a player does not, no
            match is created; the player who pressed it keeps searching.
          </li>
          <li>There is no rematch after a Quick Match; either player can start a new search.</li>
        </ul>
      </section>

      <section aria-labelledby="ranking">
        <h2 id="ranking">7. Ranking and leaderboard rules</h2>
        <ul>
          <li>
            Only valid, completed Quick Match matches count toward the global ranking. Private Room matches and cancelled
            matches never count, and Computer Mode is not recorded.
          </li>
          <li>A player appears in the ranking after at least 10 completed Ranked (Quick Match) matches.</li>
          <li>The ranking is all-time. It has no seasons and is not reset.</li>
          <li>
            Players are ranked by wins (more is better), then by draws (more is better), then by the difference between
            wins and losses (higher is better). Players with exactly the same results share a rank. Win rate is not used.
          </li>
          <li>
            The ranking is calculated by our server from the recorded match results; no player can set or change it
            directly. It is public: anyone can see the display name, rank and match statistics of ranked players.
          </li>
          <li>
            The ranking shows the match results as they are recorded. RPS ARENA does not currently have a tool for
            removing individual results from the ranking. Any future change to how results are counted or ranked will be
            described by an update of these Terms (see Section 12).
          </li>
        </ul>
      </section>

      <section aria-labelledby="availability">
        <h2 id="availability">8. Service availability and maintenance</h2>
        <p>
          RPS ARENA is provided free of charge. We work to keep it available, but we do not promise that it will always be
          available, uninterrupted or free of errors. We may pause it for maintenance, and we may change, add or remove
          features, including how matches, rooms and the ranking work. Computer Mode works without an account; Online Mode
          needs an internet connection and our servers.
        </p>
      </section>

      <section aria-labelledby="suspension">
        <h2 id="suspension">9. Suspension and termination</h2>
        <p>
          <strong>What the game does today.</strong> The game applies its rules automatically: for example the limits on
          how often a player can search for a match or create a room, the time limit for each move, and the forfeit when a
          player leaves a match that is still being played. RPS ARENA does not currently have an automatic system or an
          administrator tool that suspends or bans accounts, or that removes individual results from the ranking.
        </p>
        <p>
          <strong>Our general rights.</strong> Where the law allows, we may restrict or stop providing Online Mode to an
          account that breaks these Terms, or when this is needed to protect other players or the service. This would be
          a decision about the individual case, not an automatic feature of the game.
        </p>
        <p>
          You can stop using RPS ARENA at any time, and you can ask us to delete your account by following the{" "}
          <Link href={DATA_DELETION_PATH} prefetch={false}>
            Data Deletion Instructions
          </Link>
          .
        </p>
      </section>

      <section aria-labelledby="intellectual-property">
        <h2 id="intellectual-property">10. Intellectual property</h2>
        <p>
          The RPS ARENA name, logo, artwork, design and software belong to us or to our licensors. You may use them only to
          play RPS ARENA as offered. You may not copy, sell or redistribute them, or use the RPS ARENA name or logo in a way
          that suggests a connection with us, without our permission. Fonts and other third-party materials are used under
          their own licences. Your display name and avatar photo stay yours; you allow us to store them and show them to
          other players and in the ranking while you use RPS ARENA.
        </p>
      </section>

      <section aria-labelledby="liability">
        <h2 id="liability">11. Disclaimer and limitation of liability</h2>
        <p>
          RPS ARENA is provided &quot;as is&quot; and &quot;as available&quot;. To the extent permitted by applicable law,
          we make no promises about it beyond those in these Terms, and we are not liable for indirect or consequential
          loss, for loss of data, match results or ranking positions, or for interruptions of the service. Nothing in these
          Terms limits any right you have, or any liability we have, that cannot be limited under the law that applies to
          you.
        </p>
      </section>

      <section aria-labelledby="changes">
        <h2 id="changes">12. Changes to these Terms</h2>
        <p>
          We may update these Terms when RPS ARENA changes. We will post the updated Terms on this page and change the
          &quot;Last updated&quot; date at the top. If a change is significant, we will make reasonable efforts to let you
          know, for example with a notice in the game. If you keep playing after a change, the updated Terms apply.
        </p>
      </section>

      <section aria-labelledby="contact">
        <h2 id="contact">13. Contact us</h2>
        <p>
          If you have questions about these Terms, please contact <a href={SUPPORT_MAILTO}>{SUPPORT_EMAIL}</a>, the
          official contact of RPS ARENA. {OPERATOR_STATEMENT}
        </p>
      </section>
    </article>
  );
}
