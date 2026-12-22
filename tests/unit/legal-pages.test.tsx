import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import LegalLayout from "@/app/(legal)/layout";
import DataDeletionPage, { metadata as deletionMetadata } from "@/app/(legal)/data-deletion/page";
import PrivacyPolicyPage, { metadata as privacyMetadata } from "@/app/(legal)/privacy-policy/page";

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

const renderInLayout = (page: ReactElement) => render(<LegalLayout>{page}</LegalLayout>);

describe("legal pages metadata", () => {
  it.each([
    ["privacy policy", privacyMetadata, "Privacy Policy | RPS ARENA", "https://rpsarenaonline.com/privacy-policy"],
    ["data deletion", deletionMetadata, "Data Deletion Instructions | RPS ARENA", "https://rpsarenaonline.com/data-deletion"],
  ])("%s has its title, a description, an absolute canonical URL and index, follow", (_name, metadata, title, canonical) => {
    expect(metadata.title).toBe(title);
    expect(typeof metadata.description).toBe("string");
    expect((metadata.description as string).length).toBeGreaterThan(50);
    expect(metadata.alternates?.canonical).toBe(canonical);
    expect(metadata.robots).toEqual({ index: true, follow: true });
  });
});

describe("legal layout", () => {
  it("links back to the homepage and to both legal pages and the support address", () => {
    renderInLayout(<p>content</p>);
    expect(screen.getByRole("link", { name: "RPS ARENA home" })).toHaveAttribute("href", "/");
    const nav = screen.getByRole("navigation", { name: "Legal" });
    expect(within(nav).getByRole("link", { name: "Back to Home" })).toHaveAttribute("href", "/");
    expect(within(nav).getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("href", "/privacy-policy");
    expect(within(nav).getByRole("link", { name: "Data Deletion" })).toHaveAttribute("href", "/data-deletion");
    expect(within(nav).getByRole("link", { name: "support@rpsarenaonline.com" })).toHaveAttribute(
      "href",
      "mailto:support@rpsarenaonline.com",
    );
  });
});

describe("Privacy Policy page", () => {
  it("has one h1 and the ten required sections", () => {
    renderInLayout(<PrivacyPolicyPage />);
    expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toEqual(["Privacy Policy"]);
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "1. Introduction and scope",
      "2. Information we collect",
      "3. How we use information",
      "4. Sign-in providers and other services",
      "5. Storage, security and retention",
      "6. Sharing and disclosure",
      "7. Your rights and data deletion",
      "8. Children's privacy",
      "9. Changes to this Privacy Policy",
      "10. Contact us",
    ]);
  });

  it("every 'On this page' entry points at an existing section", () => {
    const { container } = renderInLayout(<PrivacyPolicyPage />);
    const toc = screen.getByRole("navigation", { name: "On this page" });
    const anchors = within(toc).getAllByRole("link");
    expect(anchors).toHaveLength(10);
    for (const a of anchors) {
      const id = a.getAttribute("href")!.slice(1);
      expect(container.querySelector(`h2#${id}`)).not.toBeNull();
    }
  });

  const notOfferedYet = "Facebook Login is being introduced and is not offered on the sign-in screen yet";

  it("switch OFF: describes Facebook Login in full and says it is not offered on the sign-in screen yet", () => {
    vi.stubEnv("RPS_FACEBOOK_LOGIN_POC", undefined);
    renderInLayout(<PrivacyPolicyPage />);
    const text = document.body.textContent ?? "";
    expect(text).toContain(notOfferedYet);
    expect(text).toContain("Google is the only available sign-in option");
    expect(screen.getByRole("heading", { level: 3, name: "Signing in with Facebook (Facebook Login)" })).toBeVisible();
  });

  it("switch ON: Facebook is a current sign-in option, without the not-yet-offered sentence", () => {
    vi.stubEnv("RPS_FACEBOOK_LOGIN_POC", "on");
    renderInLayout(<PrivacyPolicyPage />);
    const text = document.body.textContent ?? "";
    expect(text).not.toContain(notOfferedYet);
    expect(text).not.toContain("only available sign-in option");
    expect(text).toContain("you sign in with a third-party account: Google or Facebook");
  });

  it("states what Facebook shares, why, the one-sign-in-method rule and how access and deletion work", () => {
    renderInLayout(<PrivacyPolicyPage />);
    const text = document.body.textContent ?? "";
    expect(text).toContain("only for basic permissions: your public profile and your email address");
    expect(text).toContain("We use this information only to sign you in");
    expect(text).toContain("we do not post to Facebook");
    expect(text).toContain("accounts are never linked or merged automatically");
    expect(text).toContain("the new sign-in is refused and nothing is linked");
    expect(text).toContain("Apps and websites section of your Facebook settings");
    expect(text).toContain("does not receive an automatic deletion request from Google or Facebook");
    expect(text).toContain("does not delete information that Google or Meta hold about you");
    expect(text).not.toMatch(/not available yet|Coming soon|only if Facebook Login is enabled/i);
  });

  it("makes no unverified security or retention promises", () => {
    renderInLayout(<PrivacyPolicyPage />);
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/certified|ISO 27001|SOC 2|end-to-end encrypt|never share|100% secure/i);
    expect(text).toContain("No system is completely secure");
  });

  it("links to the Data Deletion page and the support address", () => {
    renderInLayout(<PrivacyPolicyPage />);
    const article = screen.getByRole("article");
    expect(within(article).getByRole("link", { name: "Data Deletion Instructions" })).toHaveAttribute(
      "href",
      "/data-deletion",
    );
    for (const mail of within(article).getAllByRole("link", { name: "support@rpsarenaonline.com" })) {
      expect(mail).toHaveAttribute("href", "mailto:support@rpsarenaonline.com");
    }
  });
});

describe("Data Deletion page", () => {
  const mailto = "mailto:support@rpsarenaonline.com?subject=Request%20to%20Delete%20My%20RPS%20ARENA%20Account";

  it("has one h1 and a mailto link with the suggested subject", () => {
    renderInLayout(<DataDeletionPage />);
    expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toEqual([
      "Data Deletion Instructions",
    ]);
    const article = screen.getByRole("article");
    expect(within(article).getByRole("link", { name: "Email a deletion request" })).toHaveAttribute("href", mailto);
    expect(within(article).getAllByRole("link", { name: "support@rpsarenaonline.com" })[0]).toHaveAttribute(
      "href",
      mailto,
    );
    expect(article).toHaveTextContent("Request to Delete My RPS ARENA Account");
  });

  it("explains the manual process, ownership check and secrets warning without promising speed or automation", () => {
    renderInLayout(<DataDeletionPage />);
    const text = screen.getByRole("article").textContent ?? "";
    expect(text).toContain("does not mean your data is deleted automatically or immediately");
    expect(text).toContain("we verify that you own it");
    expect(text).toContain("Never send your password");
    expect(text).not.toMatch(/\b\d+\s*(business\s+)?(days?|hours?)\b/i);
    expect(screen.queryByRole("form")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("explains the review and what may be kept, without promising deletion the system cannot yet perform", () => {
    renderInLayout(<DataDeletionPage />);
    expect(screen.getByRole("heading", { level: 2, name: "How we review your request" })).toBeVisible();
    expect(screen.getByRole("heading", { level: 2, name: "Information that may need to be kept" })).toBeVisible();
    const text = screen.getByRole("article").textContent ?? "";
    expect(text).toContain("does not yet have an automated way to delete or anonymize an account");
    expect(text).toContain("only tell you that your data has been deleted once that deletion has actually been carried out");
    expect(text).not.toMatch(/permanently|de-identify|no longer identifies you|we delete:|entry in the ranking/i);
  });

  it("covers Facebook sign-in data and what deletion does and does not do at Google or Meta", () => {
    renderInLayout(<DataDeletionPage />);
    expect(screen.getByRole("heading", { level: 2, name: "Your Google or Facebook sign-in information" })).toBeVisible();
    const text = screen.getByRole("article").textContent ?? "";
    expect(text).toContain("The sign-in method you use (Google or Facebook)");
    expect(text).toContain("that sign-in record is deleted");
    expect(text).toContain("does not delete anything that Google or Meta hold about you");
    expect(text).toContain("Apps and websites section of your Facebook settings");
    expect(text).toContain("does not receive an automatic deletion request from Google or Facebook");
    expect(text).not.toMatch(/not available|Coming soon|automatically delete/i);
  });
});
