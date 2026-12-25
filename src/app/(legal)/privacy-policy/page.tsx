import type { Metadata } from "next";
import Link from "next/link";
import {
  DATA_DELETION_PATH,
  OPERATOR_STATEMENT,
  PRIVACY_LAST_UPDATED,
  PRIVACY_POLICY_PATH,
  SUPPORT_EMAIL,
  SUPPORT_MAILTO,
  canonicalUrl,
} from "@/features/legal/legal-links";
import { isFacebookLoginEnabled } from "@/features/online/facebook-login-flag";

const description =
  "How RPS ARENA collects, uses, stores and shares information when you play Rock, Paper, Scissors against the computer or online.";

export const metadata: Metadata = {
  title: "Privacy Policy | RPS ARENA",
  description,
  alternates: { canonical: canonicalUrl(PRIVACY_POLICY_PATH) },
  robots: { index: true, follow: true },
};

const sections = [
  { id: "introduction", title: "Introduction and scope" },
  { id: "information-we-collect", title: "Information we collect" },
  { id: "how-we-use-information", title: "How we use information" },
  { id: "service-providers", title: "Sign-in providers and other services" },
  { id: "storage-security-retention", title: "Storage, security and retention" },
  { id: "sharing", title: "Sharing and disclosure" },
  { id: "your-rights", title: "Your rights and data deletion" },
  { id: "children", title: "Children's privacy" },
  { id: "changes", title: "Changes to this Privacy Policy" },
  { id: "contact", title: "Contact us" },
] as const;

/**
 * Public Privacy Policy. Every statement describes what the current build actually does (Computer Mode stores nothing,
 * Online uses Supabase with Google and Facebook sign-in). Facebook Login is described in full in every deployment, so
 * Meta can review it before it is switched on; while the RPS_FACEBOOK_LOGIN_POC switch is off, one sentence says it is
 * not offered on the sign-in screen yet. Update it together with the product.
 */
export default function PrivacyPolicyPage() {
  const facebookOffered = isFacebookLoginEnabled();
  return (
    <article className="legal-document" aria-labelledby="privacy-heading">
      <h1 id="privacy-heading">Privacy Policy</h1>
      <p className="legal-updated">
        Last updated: <time dateTime={PRIVACY_LAST_UPDATED.iso}>{PRIVACY_LAST_UPDATED.label}</time>
      </p>

      <nav className="legal-toc" aria-labelledby="privacy-toc-heading">
        <p id="privacy-toc-heading" className="legal-toc__title">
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

      <section aria-labelledby="introduction">
        <h2 id="introduction">1. Introduction and scope</h2>
        <p className="legal-lead">
          RPS ARENA (&quot;RPS ARENA&quot;, &quot;we&quot;, &quot;us&quot;) is a Rock, Paper, Scissors game played in a web
          browser at rpsarenaonline.com. This Privacy Policy explains what information we collect, how we use it, who we
          share it with and the choices you have.
        </p>
        <p data-testid="privacy-operator">{OPERATOR_STATEMENT}</p>
        <p>RPS ARENA has two ways to play, and they handle information very differently:</p>
        <ul>
          <li>
            <strong>Computer Mode</strong> (playing against the computer) works without an account. Your moves, scores and
            results stay in your browser while you play. They are not sent to our servers, and Computer Mode does not
            save them in your browser after you leave.
          </li>
          <li>
            <strong>Online Mode</strong> (playing against other people in Private Rooms or Quick Match, and the ranking)
            requires you to sign in. The rest of this policy mainly describes Online Mode.
          </li>
        </ul>
      </section>

      <section aria-labelledby="information-we-collect">
        <h2 id="information-we-collect">2. Information we collect</h2>

        <h3>Account and sign-in information</h3>
        <p>
          To use Online Mode you sign in with a third-party account: <strong>Google</strong> or{" "}
          <strong>Facebook</strong>.
          {facebookOffered ? null : (
            <>
              {" "}
              Facebook Login is being introduced and is not offered on the sign-in screen yet; until it is, Google is the
              only available sign-in option.
            </>
          )}{" "}
          When you sign in, the provider you choose shares information about your account with our authentication
          service (Supabase Auth), which keeps it in your account record together with when you last signed in.
        </p>
        <p>
          We create an internal RPS ARENA user ID and link it to the account you signed in with. The game&apos;s own
          database stores only which provider you use and that provider&apos;s identifier for your account, linked to your
          RPS ARENA user ID. The game does not show your email address, or the name, profile picture or account
          identifier from Google or Facebook, to other players, and does not use them for gameplay. You get a default
          display name instead and can choose your own. We never receive your Google or Facebook password.
        </p>
        <p>
          Each RPS ARENA account is linked to one sign-in method, and accounts are never linked or merged automatically.
          If the email address of your Facebook account already belongs to an RPS ARENA account that signs in with
          Google (or the other way around), the new sign-in is refused and nothing is linked; keep using the sign-in
          method you started with for that account.
        </p>

        <h3>Signing in with Google</h3>
        <p>
          Google shares your Google account identifier and your email address, and may share the basic profile
          information Google provides, such as your name and profile picture.
        </p>

        <h3>Signing in with Facebook (Facebook Login)</h3>
        <p>
          RPS ARENA asks Facebook only for basic permissions: your public profile and your email address. With your
          permission in the Facebook Login dialog, Facebook shares:
        </p>
        <ul>
          <li>
            your Facebook user ID for RPS ARENA (an identifier that Facebook issues for RPS ARENA only, not the
            address of your Facebook profile);
          </li>
          <li>your name and a link to your profile picture; and</li>
          <li>your email address, if your Facebook account has one and you allow it to be shared.</li>
        </ul>
        <p>
          We use this information only to sign you in, to keep your RPS ARENA account linked to your Facebook account,
          and to identify your account when you send us a request. We do not read your friends list, posts, photos or any
          other Facebook information, and we do not post to Facebook or act on Facebook on your behalf. To complete
          sign-in, Facebook issues an access token to our authentication service; RPS ARENA does not use it to request
          further information from Facebook.
        </p>

        <h3>Profile information</h3>
        <ul>
          <li>
            <strong>Display name.</strong> A display name of 3 to 20 characters is shown to other players. You get a
            default display name when you first sign in, and you can change it in Profile Settings.
          </li>
          <li>
            <strong>Avatar photo (optional).</strong> If you upload a profile photo, it is cropped, resized to a small
            square image and re-encoded before it is stored. Photo metadata such as camera details or location (EXIF data)
            is not kept, and the original file is not stored. You can replace or remove your photo at any time.
          </li>
        </ul>

        <h3>Gameplay, match and ranking information</h3>
        <ul>
          <li>
            Private Rooms you create or join, including room codes and who is in a room. Rooms close automatically shortly
            after they are no longer used.
          </li>
          <li>
            Online matches: the players, the moves played in each round, round and match results, timing information
            (for example when a round started and whether a player ran out of time) and rematch requests.
          </li>
          <li>Quick Match searches: when you start or cancel a search for an opponent and whether a match was found.</li>
          <li>
            Online status: whether you are currently connected and whether you are available, waiting in a room or playing
            a match.
          </li>
          <li>
            Ranking statistics calculated from your completed Quick Matches (wins, draws, losses, matches played and rank).
            Private Room matches do not count toward the ranking.
          </li>
        </ul>

        <h3>Technical information, cookies and logs</h3>
        <ul>
          <li>
            <strong>Cookies.</strong> Online Mode uses cookies set by our authentication service to keep you signed in, and
            a short-lived cookie (about 10 minutes) that returns you to the right page after sign-in. These cookies are
            necessary for signing in. RPS ARENA does not use advertising cookies and does not include third-party
            analytics or advertising trackers.
          </li>
          <li>
            <strong>Server and error logs.</strong> Our application records limited error diagnostics, such as which
            operation failed and an error code. It is designed not to record your moves, request contents or sign-in
            tokens in these logs.
          </li>
          <li>
            <strong>Infrastructure data.</strong> Like most websites, our hosting and database providers automatically
            process technical information when your browser connects to them, such as your IP address, browser and device
            type, and the time of each request. They use it to deliver the service, keep it secure and diagnose problems.
          </li>
        </ul>
      </section>

      <section aria-labelledby="how-we-use-information">
        <h2 id="how-we-use-information">3. How we use information</h2>
        <p>We use the information described above to:</p>
        <ul>
          <li>sign you in and keep your RPS ARENA account linked to the account you signed in with;</li>
          <li>show your display name, avatar and online status to other players;</li>
          <li>create rooms, find opponents, run matches fairly and record their results;</li>
          <li>calculate and display the ranking;</li>
          <li>
            protect the service and its players, for example by limiting how often a player can search for a match and by
            investigating misuse;
          </li>
          <li>diagnose errors and keep the game working; and</li>
          <li>comply with legal obligations and respond to requests you send us.</li>
        </ul>
        <p>
          We do not sell your personal information, we do not show advertising, and we do not use your information for
          advertising profiles.
        </p>
      </section>

      <section aria-labelledby="service-providers">
        <h2 id="service-providers">4. Sign-in providers and other services</h2>
        <p>RPS ARENA relies on the following third-party services, which process information on our behalf or as part of signing you in:</p>
        <ul>
          <li>
            <strong>Supabase</strong> provides our database, sign-in (authentication), file storage for avatar photos, and
            the real-time connection used for online status. Your account, profile, match and ranking information is stored
            with Supabase.
          </li>
          <li>
            <strong>Vercel</strong> hosts the RPS ARENA website and runs its server code.
          </li>
          <li>
            <strong>Google</strong> provides &quot;Continue with Google&quot; sign-in. Google&apos;s handling of your
            information is described in Google&apos;s own privacy policy.
          </li>
          <li>
            <strong>Meta (Facebook)</strong> provides &quot;Continue with Facebook&quot; sign-in (Facebook Login), as
            described in Section 2. Meta&apos;s handling of your information is described in Meta&apos;s own privacy
            policy.
          </li>
        </ul>
        <p>
          Each of these providers also has its own privacy policy and terms. Fonts and images used by the game are served
          from our own website, not from third-party font or image services.
        </p>
      </section>

      <section aria-labelledby="storage-security-retention">
        <h2 id="storage-security-retention">5. Storage, security and retention</h2>
        <h3>Where information is stored</h3>
        <p>
          Online Mode information is stored by Supabase and processed by Vercel. Their servers may be located in a country
          other than the one where you live.
        </p>
        <h3>Security</h3>
        <p>
          We take reasonable steps to protect your information. The website is served over HTTPS, the database only lets
          a signed-in player perform actions that are allowed for their own account, avatar photos are kept in private
          storage and are shown through links that expire after a short time, and your opponent&apos;s move is not
          revealed until the round is resolved. No system is completely secure, and we cannot guarantee the security of
          information sent over the internet.
        </p>
        <h3>Retention</h3>
        <ul>
          <li>
            Account, profile, room, match and ranking information is kept while your account exists, so that match
            history and the ranking stay accurate for you and for the players you played against.
          </li>
          <li>
            The information Google or Facebook shared when you signed in is kept in your account record while your
            account exists. When an account deletion is carried out (see Section 7), that sign-in record is deleted,
            including the information from Google or Facebook and the link to your RPS ARENA user ID. Copies may remain
            in backups and in logs kept by our providers.
          </li>
          <li>Records of finished Quick Match searches are deleted automatically 7 days after the search ends.</li>
          <li>
            Technical records of match and room timing events, which do not contain names or moves, are deleted
            automatically after 30 days.
          </li>
          <li>
            When you replace or remove your avatar photo, we delete the previous photo from storage. If a deletion
            fails, it is tried again the next time you change your photo.
          </li>
          <li>
            Logs kept by our hosting and database providers are retained according to their own retention settings.
          </li>
        </ul>
      </section>

      <section aria-labelledby="sharing">
        <h2 id="sharing">6. Sharing and disclosure</h2>
        <p>We share information only in the following ways:</p>
        <ul>
          <li>
            <strong>With other players.</strong> Signed-in players can see your display name, avatar photo and online
            status. Your opponent sees the moves and results of the matches you play together.
          </li>
          <li>
            <strong>Publicly.</strong> The ranking is public: anyone, including visitors who are not signed in, can see the
            display name, rank and match statistics of ranked players. Visitors who are not signed in see a default avatar
            instead of players&apos; photos.
          </li>
          <li>
            <strong>With service providers</strong> listed in Section 4, so they can run the service for us.
          </li>
          <li>
            <strong>For legal reasons</strong>, when we believe in good faith that disclosure is required by law, or is
            needed to protect the rights, safety or security of our players, the public or RPS ARENA.
          </li>
          <li>
            <strong>If the service changes ownership</strong>, information may be transferred as part of that change. We
            will provide notice of any material changes to how your information is handled, as required by applicable law.
          </li>
        </ul>
        <p>
          RPS ARENA does not currently post or share anything to social networks. A feature to share match results on
          Facebook may be added in the future; it would only share what you choose to share.
        </p>
      </section>

      <section aria-labelledby="your-rights">
        <h2 id="your-rights">7. Your rights and data deletion</h2>
        <p>Depending on where you live, you may have the right to:</p>
        <ul>
          <li>ask for a copy of the personal information we hold about you;</li>
          <li>correct inaccurate information;</li>
          <li>ask us to delete your account and personal information;</li>
          <li>object to or ask us to restrict certain processing; and</li>
          <li>complain to your local data protection authority.</li>
        </ul>
        <p>
          You can change your display name and change or remove your avatar photo yourself in Profile Settings. For any
          other request, email us at <a href={SUPPORT_MAILTO}>{SUPPORT_EMAIL}</a>. We may need to confirm that you own the
          account before we act on a request.
        </p>
        <p>
          RPS ARENA does not yet offer automatic account deletion inside the game. To request deletion of your
          account and the personal information linked to it, follow the steps on our{" "}
          <Link href={DATA_DELETION_PATH} prefetch={false}>
            Data Deletion Instructions
          </Link>{" "}
          page.
        </p>
        <p>
          You can also remove RPS ARENA&apos;s access at any time: in your Google Account settings if you sign in with
          Google, or in the Apps and websites section of your Facebook settings if you sign in with Facebook. Doing so
          stops future sign-ins with that account but does not by itself delete the information we already hold.
          RPS ARENA does not receive an automatic deletion request from Google or Facebook, so please also email us.
          Deleting your RPS ARENA account does not delete information that Google or Meta hold about you; that is
          managed in your Google or Facebook settings.
        </p>
      </section>

      <section aria-labelledby="children">
        <h2 id="children">8. Children&apos;s privacy</h2>
        <p>
          Online Mode is not directed to children under 13, and we do not knowingly collect personal information from
          children under 13, or under the higher minimum age that applies where they live. Signing in also requires an
          account with Google or Facebook, which have their own age requirements. If you believe that a child has
          given us personal information, please contact us at <a href={SUPPORT_MAILTO}>{SUPPORT_EMAIL}</a> to request a
          review of that information. We will assess the request based on our system&apos;s current capabilities and
          applicable legal obligations. Computer Mode does not require an account and does not send gameplay information to
          our servers.
        </p>
      </section>

      <section aria-labelledby="changes">
        <h2 id="changes">9. Changes to this Privacy Policy</h2>
        <p>
          We may update this Privacy Policy when RPS ARENA changes, for example before new sign-in options or sharing
          features become available. We will post the updated policy on this page and change the &quot;Last updated&quot;
          date at the top. If a change significantly affects how we use your information, we will make reasonable efforts
          to let you know, for example with a notice in the game.
        </p>
      </section>

      <section aria-labelledby="contact">
        <h2 id="contact">10. Contact us</h2>
        <p>
          For questions about this Privacy Policy, personal data, or privacy-related requests, please contact{" "}
          <a href={SUPPORT_MAILTO}>{SUPPORT_EMAIL}</a>. {OPERATOR_STATEMENT}
        </p>
      </section>
    </article>
  );
}
