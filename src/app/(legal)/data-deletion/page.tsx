import type { Metadata } from "next";
import Link from "next/link";
import {
  DATA_DELETION_PATH,
  DELETION_EMAIL_SUBJECT,
  DELETION_MAILTO,
  LEGAL_LAST_UPDATED,
  PRIVACY_POLICY_PATH,
  SUPPORT_EMAIL,
  SUPPORT_MAILTO,
  canonicalUrl,
} from "@/features/legal/legal-links";

const description =
  "How to ask RPS ARENA to delete your account and the personal information linked to it, by email to support@rpsarenaonline.com.";

export const metadata: Metadata = {
  title: "Data Deletion Instructions | RPS ARENA",
  description,
  alternates: { canonical: canonicalUrl(DATA_DELETION_PATH) },
  robots: { index: true, follow: true },
};

/**
 * Public Data Deletion Instructions. Deletion is a MANUAL process by email: the game has no in-app deletion, form, API
 * or automatic deletion, and this page must not suggest otherwise. No processing deadline is promised.
 */
export default function DataDeletionPage() {
  return (
    <article className="legal-document" aria-labelledby="deletion-heading">
      <h1 id="deletion-heading">Data Deletion Instructions</h1>
      <p className="legal-updated">
        Last updated: <time dateTime={LEGAL_LAST_UPDATED.iso}>{LEGAL_LAST_UPDATED.label}</time>
      </p>

      <p className="legal-lead">
        You can ask us to delete your RPS ARENA account and the personal information linked to it. This page explains how
        to send a request and what happens after you send it.
      </p>

      <div className="legal-notice">
        <p>
          <strong>Deletion requests are handled by email.</strong> RPS ARENA does not currently offer a delete-account
          button, form or automatic deletion process. Our support team reviews each request and verifies that you own the
          account. Sending a request does not mean your data is deleted automatically or immediately.
        </p>
      </div>

      <p>
        Computer Mode does not use an account and does not send your games to our servers, so there is nothing to delete
        for it. These instructions apply to Online Mode accounts.
      </p>

      <section aria-labelledby="how-to-request">
        <h2 id="how-to-request">How to request deletion</h2>
        <ol>
          <li>
            Send an email to <a href={DELETION_MAILTO}>{SUPPORT_EMAIL}</a>.
          </li>
          <li>
            Use the subject line <span className="legal-code">{DELETION_EMAIL_SUBJECT}</span>.
          </li>
          <li>
            If you can, send it from the email address of the account you use to sign in to RPS ARENA (your Google or
            Facebook account&apos;s email address).
          </li>
          <li>Include the information listed below so we can find your account.</li>
        </ol>
        <p>
          <a href={DELETION_MAILTO} className="legal-email-button">
            Email a deletion request
          </a>
        </p>
      </section>

      <section aria-labelledby="what-to-include">
        <h2 id="what-to-include">What to include in your email</h2>
        <ul>
          <li>
            The sign-in method you use (Google or Facebook) and the email address of that account, if it is different
            from the address you are writing from.
          </li>
          <li>
            If you are not sure which email address your account uses, the name shown on your Google or Facebook
            account.
          </li>
          <li>Your current RPS ARENA display name.</li>
          <li>
            Optionally, anything else that helps us identify the account, such as roughly when you created it or last
            played.
          </li>
          <li>Whether you want your whole account deleted, or only specific information (for example, your avatar photo).</li>
        </ul>
        <div className="legal-notice">
          <p>
            <strong>Never send your password</strong>, sign-in codes, verification codes, access tokens, recovery codes or
            any other security secret. RPS ARENA staff will never ask for them. RPS ARENA does not have your Google or
            Facebook password and does not need it to handle your request. Please include only the information needed to identify
            your account.
          </p>
        </div>
      </section>

      <section aria-labelledby="verification">
        <h2 id="verification">How we verify your request</h2>
        <p>
          To protect your account, we verify that you own it before we act on a request. We may ask you to reply from the
          email address of the account you sign in with, or for additional information to confirm that the account is
          yours. If we cannot verify ownership, we may not be able to act on the request.
        </p>
      </section>

      <section aria-labelledby="how-we-review">
        <h2 id="how-we-review">How we review your request</h2>
        <p>
          Each request is assessed individually, based on what our system can currently do and on the legal obligations
          that apply. When we review a verified request, we look at:
        </p>
        <ul>
          <li>what personal information is associated with your account;</li>
          <li>which of that information can be deleted or changed with the capabilities our system has today;</li>
          <li>which records may need to be kept for legitimate operational, security or legal reasons; and</li>
          <li>whether additional technical work is needed before the request can be fulfilled.</li>
        </ul>
        <p>
          Our system does not yet have an automated way to delete or anonymize an account. Some requests, especially a
          request to delete an entire account, may therefore need additional technical work before they can be completed.
        </p>
        <p>
          We will reply to the email address you wrote from to tell you what we have done and, if part of your request
          cannot be completed yet, what remains outstanding. We will only tell you that your data has been deleted once
          that deletion has actually been carried out.
        </p>
      </section>

      <section aria-labelledby="sign-in-data">
        <h2 id="sign-in-data">Your Google or Facebook sign-in information</h2>
        <p>
          When you sign in, Google or Facebook shares some information about your account with our authentication
          service: an identifier for your account, your name, a link to your profile picture and, where available, your
          email address. It is kept in your account record while your account exists. When an account deletion is carried
          out, that sign-in record is deleted, including this information and the link between your Google or Facebook
          account and your RPS ARENA account. After that, signing in with the same Google or Facebook account starts a
          new, empty RPS ARENA account.
        </p>
        <p>
          Deleting your RPS ARENA account does not delete anything that Google or Meta hold about you, and it does not
          remove RPS ARENA from your Google or Facebook settings. You can do that yourself, as described below.
        </p>
      </section>

      <section aria-labelledby="what-may-be-kept">
        <h2 id="what-may-be-kept">Information that may need to be kept</h2>
        <p>Even after a request has been handled, some information may need to be kept, for example:</p>
        <ul>
          <li>
            <strong>Match records shared with other players.</strong> A match is also part of your opponent&apos;s match
            history and of the ranking, so it may not be possible to remove it without affecting other players.
          </li>
          <li>
            <strong>Security and abuse prevention.</strong> Records needed to investigate or prevent cheating, fraud or
            misuse.
          </li>
          <li>
            <strong>Legal obligations.</strong> Information we are required to keep by law.
          </li>
          <li>
            <strong>Your request itself.</strong> A record of your request and our reply, so we can show how the request
            was handled.
          </li>
          <li>
            <strong>Backups and provider logs.</strong> Copies that may remain in backups and in logs kept by our hosting
            and database providers.
          </li>
        </ul>
      </section>

      <section aria-labelledby="sign-in-providers">
        <h2 id="sign-in-providers">Removing access from your sign-in provider</h2>
        <p>
          If you sign in with Google, you can remove RPS ARENA&apos;s access in your Google Account settings. If you sign
          in with Facebook, you can remove RPS ARENA in the Apps and websites section of your Facebook settings. Either
          way, this stops RPS ARENA from using that account to sign you in, but it does not delete the information we
          already hold.
        </p>
        <p>
          RPS ARENA does not receive an automatic deletion request from Google or Facebook when you remove access. To ask
          us to delete your information, send us a request by email as described above.
        </p>
      </section>

      <section aria-labelledby="deletion-contact">
        <h2 id="deletion-contact">Questions</h2>
        <p>
          For questions about deletion or about your personal information, email{" "}
          <a href={SUPPORT_MAILTO}>{SUPPORT_EMAIL}</a>. More details are in our{" "}
          <Link href={PRIVACY_POLICY_PATH} prefetch={false}>
            Privacy Policy
          </Link>
          .
        </p>
      </section>
    </article>
  );
}
