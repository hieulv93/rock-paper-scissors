# WS-09 – Online Player Presence
**RPS ARENA Web | Implementation Specification | PO-approved scope**

- **Workstream:** WS-09 – Online Player Presence
- **Target:** Web application only
- **Status:** Ready for Dev Migration Review
- **Purpose:** Deliver a working realtime online-player list in the Online Lobby with trustworthy availability indicators.
- **Review approach:** One consolidated review only, after implementation and validation. Do not create intermediate drafts or request repeated document reviews.

---

## 1. Product outcome

Players signed in to RPS ARENA can see who else is currently online in the Online Lobby, each player's public display name, avatar and current availability.

The list updates automatically when players connect, disconnect, enter a match or return to the Lobby. It must not require manual refresh.

This workstream is **WS-09**, not WS-04. WS-04 is already assigned to Best of N Matches and Tie-break.

## 2. Scope

Implement:

1. Authenticated realtime presence for Online Lobby users.
2. A live list of online players.
3. Public display name and current avatar.
4. Availability/status presentation.
5. Correct reconnect, multi-tab/device and sign-out lifecycle handling.
6. Loading, empty, degraded-connection and error states.
7. Responsive presentation for desktop and mobile web.

Out of scope:

- Quick Match queue or matchmaking.
- Direct Challenge, invitations, accept/decline.
- Ranking or leaderboard changes.
- Mobile native application.
- Changes to Computer Mode.
- Changes to room/match business rules or room lifecycle.
- Any unrelated UI redesign.

## 3. Status semantics

> **PO decision 2026-12-15 (status correction).** Replaces the former Available / Online / In Match states. Rationale: rooms and matches have no timeout (PD-03 and PD-04 are open), so the database alone cannot tell a match being played from an abandoned one. A single abandoned match showed both players as In Match for good, even in the Lobby. The place of each tab supplies the missing signal (Section 4.2). It has three values: with `lobby` and `room` alone, a player with several open rooms could not be shown correctly, because nothing guarantees that the room joined last is the one on screen.

Use these meanings:

| Display state | Icon | Condition |
|---|---|---|
| **Online** | Green | Connected, and no tab reports `room` or `match` |
| **In Room** | Orange | Not In Match, and at least one tab reports `room` or `match`: waiting for an opponent, full but not started, match completed, or waiting for a rematch answer |
| **In Match** | Red | At least one tab reports `match`, **and** the database confirms that the player has an unfinished match |
| **Offline** | Not listed | No active presence connection remains for that player |

Important:
- A player can belong to several rooms that are not closed, each with an unfinished match, and may return to any of them. No "current room" is inferred; `joined_at` does not change when a room is reopened.
- A completed match is never In Match. The result page is still a room page, so it shows In Room until the player returns to the Lobby.
- Online is not matchmaking availability: a player may have left a waiting room or an unfinished match open.
- These are display rules only. They end, time out or change no room or match. (2026-12-16: PD-03 and PD-04, open when this was written, are now decided but not implemented. Presence alone must not decide a timeout, disconnect or match eligibility, PO-ON-05.)
- Client-supplied metadata must never be authoritative for another player's match status.
- Offline players are not shown in the online list.

## 4. Technical approach

### 4.1 Realtime connection presence

Prefer Supabase Realtime Presence for ephemeral connection tracking, provided the existing project configuration supports a secure implementation.

Requirements:
- Use an authenticated, appropriately authorized channel.
- Verify the channel authorization and Realtime RLS requirements against the actual project setup.
- Use a stable, non-sensitive RPS player identity as the presence key.
- Do not expose email addresses, access tokens, secrets, private profile fields or unnecessary database identifiers.
- Handle multiple tabs/devices for one player. A player remains online while at least one valid connection remains.
- Closing one tab must not remove the player if another tab/device remains connected.
- Handle temporary network loss and reconnect without duplicate player entries or incorrect permanent Offline state.
- Remove subscriptions and listeners on unmount/sign-out.
- Prevent duplicate subscriptions and memory leaks.

Do not introduce a persistent heartbeat table unless repository inspection demonstrates that Presence cannot meet the requirements.

### 4.2 Authoritative availability

Presence is a connection signal, not a source of truth for game state.

Derive the state of rooms and matches from existing authoritative server/database state. Reuse existing APIs, RPCs, subscriptions and room/match models wherever possible.

**Place signal (PO decision 2026-12-15).** This section used to forbid trusting client metadata to claim In Match *or Available*. That rule now reads: client metadata may say what the player's own tab shows, and nothing else.
- Each tab reports `place`: `match` while it shows an unfinished match, `room` while it shows a private room page without one (waiting, or the result), otherwise `lobby`. Whether a match is unfinished comes from the match state the page reads from the server. Room IDs, join codes, match IDs, opponents and scores are never sent.
- Several tabs or devices: `match` wins over `room`, and `room` over `lobby`. A missing or unknown value counts as `lobby`.
- Security boundary: `place` is untrusted display metadata. A forged `match` without an unfinished match in the database gives In Room at most, never In Match. The database confirms that the player has an unfinished match, not that it is the one on screen, so a player with an abandoned match can make themselves appear In Match. A player can also hide their own match. Neither has any effect on rooms, matches, results or ranking.
- The database does not receive `place`. `rps_get_online_players` returns the player's match state unchanged since the first WS-09 migration (`in_match` = any unfinished match, `online` = waiting, `available` = neither), and the Lobby combines the two. No further migration is needed.
- Navigation: opening a room page reports `room` or `match`, and the end of the match reports `room`; leaving the page, also when it is only hidden by Next.js, reports `lobby`. A refresh reports the page that is opened.
- Reconnect: the current place is announced with every join, so a change made while offline is not lost. A place the server did not acknowledge is sent again a few times by the existing session check.
- A tab that disappears takes its place with it once Realtime notices the lost connection.

Do not:
- Trust client metadata to claim In Match.
- Change game rules, room lifecycle, disconnect or forfeit behavior.
- Implement automatic room departure on disconnect.
- Expose private room or match data to unrelated players.

### 4.3 Profile and avatar

Reuse existing profile/avatar infrastructure:
- Public display name.
- Current avatar through the existing secure signing mechanism.
- Existing default-avatar fallback.
- Never return **another player's** Storage object path from an RPC that a client can call. `rps_get_online_players` and `rps_get_online_leaderboard` return an opaque `avatarKey` instead (null without a custom avatar).
- The existing profile and upload RPCs may still return the caller's **own** object names; do not redesign that flow.
- The browser receives a signed URL, valid for 15 minutes. It contains the Storage path, which is accepted; an image proxy is not required.
- Do not make the avatar bucket public.
- Do not create a duplicate profile API or avatar implementation.

## 5. Lobby UI

Add a clearly labelled **Online Players** section to the existing Online Lobby.

Each player entry shows:
- Avatar.
- Display name.
- Status dot and readable status label.

Suggested status styling:
- Online: green.
- In Room: orange.
- In Match: red.

Keep the existing RPS ARENA visual identity and current Lobby layout. Do not redesign Private Room functionality.

States to support:
- Initial loading.
- Players present.
- No other players online (friendly empty message; never fabricate sample players).
- Realtime disconnected/reconnecting.
- Partial avatar/profile failure.
- Presence service unavailable (graceful degradation; the rest of the Lobby remains usable).

Responsive checks:
- Desktop: 1280px.
- Mobile web: 390px.
- Small mobile web: 320px.
- No horizontal overflow.

## 6. Expected user flows

1. **Enter Lobby:** authenticated player connects; their presence appears.
2. **Another player enters:** all subscribed Lobby clients see the new player without refresh.
3. **Enter active match:** status changes to In Match once the database confirms the match.
4. **Finish match and return:** status becomes In Room when the match is completed, and Online after returning to the Lobby. Returning during an unfinished match also shows Online; the match itself is unchanged and can be resumed.
5. **Close browser / lose network:** connection presence disappears when no connection remains.
6. **Reconnect:** player reappears once; no duplicate row.
7. **Multiple tabs/devices:** player remains online until the last active connection leaves.
8. **Sign out:** own subscriptions and presence are cleaned up.
9. **Private room waiting:** In Room while the room page is open; existing room semantics are preserved.

Unexpected disconnect, refresh and navigation must not trigger voluntary room departure or forfeit. Preserve the existing room lifecycle behavior.

## 7. Security and database constraints

Inspect the existing implementation before deciding whether a migration is needed.

If private Realtime channel authorization requires a migration:
- Add a new forward-only migration.
- Do not edit historical migrations.
- Restrict access to authenticated, correctly mapped RPS users.
- Use least-privilege policies.
- Do not weaken existing RLS or Storage policies.
- Add a focused SQL verification script where applicable.

Avatar key lookup (PO decision 2026-12-15; amends WS-08 Technical Design Sections 9.4–9.5):
- Only the server resolves an `avatarKey` to an object name, through `rps_get_avatar_object_names`, which only `service_role` may execute.
- The server uses `SUPABASE_SERVICE_ROLE_KEY` for this lookup only. The key never reaches the browser and never has a `NEXT_PUBLIC_` prefix.
- The caller's session is validated by the player or leaderboard RPC first. Only keys returned by that RPC are looked up, never keys from request input; guests and unmapped accounts cause no lookup.
- Signing uses the caller's own session and the existing Storage policies, not the service role.
- If the key is missing, or the lookup or signing fails, the default avatar is shown and the list keeps working.
- Rolling back Presence must keep this protection, including the patched leaderboard RPC.

**Preparation is authorized; remote mutation is not.**
- Do not execute SQL or migrations on Supabase Dev or Production.
- Do not mutate any remote Supabase project or project settings.
- Do not change Supabase Production.
- Do not change Vercel Production configuration or deploy manually.
- Do not change domain or DNS.
- Report any required remote operation as a clearly described follow-up for the PO.

If the existing authorized setup can support the feature safely without a migration, prefer that.

## 8. Repository and change control

Before editing:
1. Confirm the actual Web repository root.
2. Read `AGENTS.md` and `docs/AI_WORKING_RULES.md`.
3. Inspect current branch, HEAD, working tree and remote state.
4. Inspect existing Online Lobby, profile/avatar, room/match and Realtime code.
5. Identify any overlapping unmerged work before changing shared files.

Preserve all user changes and existing stashes. Do not reset, force-push, drop/apply stashes or overwrite remote changes.

Implement on the current authorized working branch according to the user's latest explicit Git instruction. If no Git instruction is present in the active task, complete the implementation and report the proposed commit; do not assume permission to merge, push or deploy.

## 9. Validation

Run focused checks for changed code; do not run the full test suite routinely.

Cover:
- Authenticated Presence connection.
- Unauthorized/guest channel access denied.
- Two distinct players visible.
- Join and leave events update the list.
- Multiple tabs/devices aggregate to one player.
- Closing one tab does not incorrectly mark Offline.
- Last connection leaving removes the player.
- Reconnect does not duplicate entries.
- Sign-out cleanup.
- Online / In Room / In Match derived from the place and the authoritative match state (Section 3), including an abandoned match and a forged place.
- Private room waiting semantics preserved.
- No private profile/avatar data exposed.
- Existing Private Room and Computer Mode behavior unchanged.
- Desktop 1280px, mobile 390px and 320px without overflow.

Report the evidence level accurately:
- Unit/mocked tests.
- Local browser checks.
- Real Supabase Dev checks.
- Two-player real-device checks.

Do not claim a check that was not actually performed. Remote Supabase verification is not authorized by this specification.

## 10. One-pass delivery and review policy

The user explicitly wants to avoid repeated review cycles.

Therefore:
1. Do not create a series of draft specifications, review reports or intermediate approval documents.
2. Do not stop after analysis to request review of ordinary implementation details already covered here.
3. Implement the complete in-scope feature in one focused pass.
4. Run the relevant checks once after implementation.
5. Perform **one consolidated final review** of the complete diff against this specification, security requirements and regression scope.
6. Fix any issues found in that final review before reporting completion.
7. Do not start another review/fix/re-review loop for non-critical stylistic preferences. Record minor follow-ups in the final report instead.
8. Stop and ask the PO only if a genuine blocker or a new product/business decision is discovered, or if a remote operation outside this authorization is required.

## 11. Final report

Provide one concise final report containing:
- Implementation status.
- Files changed.
- Realtime architecture and channel authorization.
- Multi-tab/reconnect handling.
- How Online, In Room and In Match are derived.
- Lobby UI states and responsive results.
- Focused checks and exact results.
- Migration created (yes/no) and why.
- Explicit confirmation that no remote Supabase mutation, Production change, DNS change or manual deployment occurred.
- Remaining blockers/follow-ups.
- Git branch, commit and push status (only if actually performed and authorized).

**Definition of done:** the Online Lobby displays real authenticated online players with correct, secure, realtime availability; lifecycle and responsive behavior pass focused validation; the complete diff has passed the single consolidated final review; and all unperformed remote checks/operations are clearly disclosed.
