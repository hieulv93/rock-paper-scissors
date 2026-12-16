import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));
const fake = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/features/online/supabase/server", () => ({ createServerSupabase: async () => ({ rpc: fake.rpc }) }));

import { GET as getActivity } from "@/app/api/online/activity/route";
import { POST as syncRoomRoute } from "@/app/api/online/rooms/[roomId]/sync/route";

const ROOM_ID = "11111111-2222-4333-8444-555555555555";
const ROOM = `/api/online/rooms/${ROOM_ID}`;
beforeEach(() => void fake.rpc.mockReset());

describe("Phase 2 routes", () => {
  const ctx = { params: Promise.resolve({ roomId: ROOM_ID }) };
  const post = (origin = "http://localhost:3000") =>
    new NextRequest(`http://localhost:3000${ROOM}/sync`, { method: "POST", headers: { host: "localhost:3000", origin } });

  it("sync passes only the room ID, refuses other sites, and is FEATURE_OFF before the migration", async () => {
    fake.rpc.mockResolvedValue({ data: { room: null, match: null, removed: true }, error: null });
    expect(await (await syncRoomRoute(post(), ctx)).json()).toEqual({ room: null, match: null, removed: true });
    expect(fake.rpc).toHaveBeenCalledExactlyOnceWith("rps_sync_room", { p_room_id: ROOM_ID });
    expect((await syncRoomRoute(post("https://evil.example"), ctx)).status).toBe(403);
    expect(fake.rpc).toHaveBeenCalledOnce();
    fake.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "x" } });
    expect((await syncRoomRoute(post(), ctx)).status).toBe(409);
  });

  it("activity returns only the activity, and none before the migration", async () => {
    const activity = { kind: "room", roomId: ROOM_ID, matchId: null };
    fake.rpc.mockResolvedValue({ data: { roomLifecycle: true, activity }, error: null });
    expect(await (await getActivity()).json()).toEqual({ activity });
    fake.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "x" } });
    const before = await getActivity();
    expect([before.status, await before.json()]).toEqual([200, { activity: null }]);
  });
});
