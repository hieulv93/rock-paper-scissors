import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const fake = vi.hoisted(() => ({
  configured: true,
  getUser: vi.fn(),
}));

vi.mock("@/features/online/supabase/server", () => ({
  createServerSupabase: async () => (fake.configured ? { auth: { getUser: fake.getUser } } : null),
}));

// notFound() and redirect() end rendering by throwing, as in Next.js; the tests read what was thrown.
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (path: string) => {
    throw new Error(`NEXT_REDIRECT ${path}`);
  },
}));

import { displayEmail, getAdminSession } from "@/features/admin/admin-session";

async function thrownBy(returnPath: string): Promise<string> {
  try {
    await getAdminSession(returnPath);
  } catch (error) {
    return (error as Error).message;
  }
  return "returned";
}

beforeEach(() => {
  fake.configured = true;
  fake.getUser.mockReset();
});

describe("Admin session (F-02): the signed-in visitor of an Admin page", () => {
  it("Online not configured: page not found, without asking Auth", async () => {
    fake.configured = false;
    expect(await thrownBy("/admin")).toBe("NEXT_NOT_FOUND");
    expect(fake.getUser).not.toHaveBeenCalled();
  });

  it("signed out: the Online sign-in, returning to the Admin page asked for", async () => {
    fake.getUser.mockResolvedValue({ data: { user: null }, error: null });
    expect(await thrownBy("/admin/users")).toBe("NEXT_REDIRECT /online?next=%2Fadmin%2Fusers");
    expect(await thrownBy("/admin?range=30d")).toBe("NEXT_REDIRECT /online?next=%2Fadmin%3Frange%3D30d");
  });

  it("signed in: only the client and the trimmed email leave the function, no token or metadata", async () => {
    fake.getUser.mockResolvedValue({
      data: {
        user: {
          id: "auth-user-1",
          email: "  admin.person@example.com \n",
          access_token: "secret-token",
          app_metadata: { provider: "google" },
          identities: [{ provider: "google" }],
        },
      },
      error: null,
    });
    const session = await getAdminSession("/admin");
    expect(Object.keys(session).sort()).toEqual(["email", "supabase"]);
    expect(session.email).toBe("admin.person@example.com");
    expect(JSON.stringify(session)).not.toMatch(/secret-token|auth-user-1|app_metadata|identities/);
  });

  it.each([[undefined], [null], [""], ["   "], ["\t\n"], [42], [{}]])("a missing email (%o) is null, never text", (raw) => {
    expect(displayEmail(raw)).toBeNull();
  });

  it("an email is trimmed and otherwise kept whole, however long", () => {
    const long = `${"a-very-long-local-part.".repeat(6)}admin@an-equally-long-subdomain.example.com`;
    expect(displayEmail(`  ${long} `)).toBe(long);
    expect(displayEmail("Admin@Example.com")).toBe("Admin@Example.com");
  });
});
