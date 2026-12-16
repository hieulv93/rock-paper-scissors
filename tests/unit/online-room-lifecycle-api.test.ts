import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));
const fake = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/features/online/supabase/server", () => ({ createServerSupabase: async () => ({ rpc: fake.rpc }) }));

import { GET as getActivity } from "@/app/api/online/activity/route";
import { POST as startMatchRoute } from "@/app/api/online/rooms/[roomId]/match/route";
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

  it("a refused start from an older page still records its contact, and returns the match the sync started", async () => {
    const refused = { data: null, error: { code: "P0001", message: "OPPONENT_AWAY" } };
    const sync = (match: unknown, removed = false) => ({ data: { room: null, match, removed }, error: null });
    const start = async () => startMatchRoute(post(), ctx);
    fake.rpc.mockResolvedValueOnce(refused).mockResolvedValueOnce(sync(null));
    const away = await start();
    expect([away.status, await away.json()]).toEqual([409, { error: { code: "OPPONENT_AWAY" } }]);
    expect(fake.rpc.mock.calls).toEqual([["rps_start_match", { p_room_id: ROOM_ID }], ["rps_sync_room", { p_room_id: ROOM_ID }]]);
    fake.rpc.mockResolvedValueOnce(refused).mockResolvedValueOnce(sync({ matchId: "m" }));
    expect(await (await start()).json()).toEqual({ match: { matchId: "m" } });
    fake.rpc.mockResolvedValueOnce(refused).mockResolvedValueOnce(sync(null, true));
    expect((await start()).status).toBe(404);
    // A successful start asks nothing else.
    fake.rpc.mockClear().mockResolvedValueOnce({ data: { matchId: "m" }, error: null });
    await start();
    expect(fake.rpc).toHaveBeenCalledOnce();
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
