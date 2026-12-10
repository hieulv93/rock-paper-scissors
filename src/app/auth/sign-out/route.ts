import type { NextRequest } from "next/server";
import { createServerSupabase } from "@/features/online/supabase/server";
import { ONLINE_HOME_PATH } from "@/features/online/redirect";
import { forbiddenOrigin, isSameOrigin, seeOther } from "@/features/online/http";

/** WS-01 logout. POST only (a GET link cannot sign a user out); clears this browser's session cookies. */
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return forbiddenOrigin();

  const supabase = await createServerSupabase();
  if (supabase) await supabase.auth.signOut({ scope: "local" });

  // Relative Location: returns to the origin the browser used (localhost or LAN), not the bind address.
  return seeOther(ONLINE_HOME_PATH);
}
