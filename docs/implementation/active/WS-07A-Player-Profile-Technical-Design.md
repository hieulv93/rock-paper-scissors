# WS-07A – Player Profile
## Technical Design Specification

**Status:** Design complete – pending implementation authorization  
**Work package:** WS-07A  
**Repository:** `hieulv93/rock-paper-scissors`  
**Scope:** Online Player Profile  
**Implementation status:** Not started. This document does not authorize source-code changes, database migrations, Storage configuration, merge, or deployment.

---

## 1. Objective

Provide a basic editable player profile for authenticated RPS ARENA Online users.

Each player can:
- Set and edit a Display Name.
- Upload and replace an Avatar.
- View their own profile.
- View other Online players' profiles.
- Retain profile data across sessions and devices.

The implementation must reuse Supabase Auth, the existing RPS identity mapping, and existing Online membership tables.

### Design principles

1. Do not create another User, Profile, or Identity table.
2. `rps_users.id` remains the stable RPS User ID.
3. Supabase Auth remains the authentication source.
4. Profile fields are managed by RPS ARENA; do not copy Google/Facebook profile data.
5. Only the authenticated owner can edit their profile.
6. Computer Mode remains independent of authentication, Supabase, and Online services.

---

## 2. Confirmed Product Decisions

| Decision | Confirmed value |
|---|---|
| Display Name length | 3–20 characters |
| Profile visibility | All authenticated Online players |
| Default Avatar | One shared default image |

“Visible to all Online players” means authenticated users with a valid RPS identity mapping. It does not mean an anonymous public profile endpoint.

---

## 3. Existing Architecture Reuse

The database review identified the following existing objects:

| Existing object | WS-07A usage |
|---|---|
| `auth.users` / `auth.identities` | Authentication and OAuth identities |
| `rps_users` | Stable RPS User ID; extend with profile fields |
| `rps_user_identities` | Maps provider identity and Supabase user to RPS User ID |
| `rps_room_members` | Existing room-to-player relationship |
| `rps_match_players` | Existing match-to-player relationship |
| `rps_matches` and round/move tables | Existing match history and outcomes |

Do not duplicate profile data into room or match membership tables. Resolve player profiles through the existing `rps_user_id` relationships.

The current server-side Supabase client and identity resolver should be reused. Do not introduce a service-role key or client-side direct table writes.

---

## 4. Database Design

### 4.1 Extend `public.rps_users`

Retain existing columns, including `id` and `created_at`. Add:

| Column | Type | Constraint | Purpose |
|---|---|---|---|
| `display_name` | `TEXT` | NOT NULL | Player-visible name |
| `avatar_path` | `TEXT` | NULL | Storage object path; NULL means shared default |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL | Last profile update |

Do not store:
- Email address.
- Google/Facebook provider subject.
- Supabase `auth_user_id` (already represented by identity mapping).
- Wins, losses, draws, or other derived match statistics.

**Avatar path, not URL:** Persist the Storage object path. Do not persist signed URLs or generated public URLs because they can expire or change.

### 4.2 Existing-user backfill and new-user creation

For existing `rps_users` rows:
- Backfill a non-empty Display Name.
- Set `avatar_path = NULL`.
- Set `updated_at` to the migration timestamp.

For newly resolved identities:
- Extend the existing identity-resolution creation path so profile defaults are created in the same database transaction.
- Suggested default name: `Player-XXXX`, where the suffix is derived from the RPS User ID.
- Set `avatar_path = NULL`.

Do not change existing RPS User IDs or identity mappings. Preserve PD-12: no automatic account linking.

**Open implementation detail:** The default-name suffix generation must be deterministic and collision-safe enough for display; names are not unique identifiers, so duplicate Display Names remain allowed.

---

## 5. Display Name Rules

### 5.1 Confirmed rule

Display Name length is **3–20 characters**.

### 5.2 Validation contract

1. Trim leading and trailing whitespace.
2. Normalize Unicode to NFC.
3. Collapse repeated whitespace to a single space.
4. Reject empty values, control characters, and line breaks.
5. Support Unicode names.
6. Render as plain text using normal output escaping.
7. Allow duplicate Display Names.

The RPS User ID remains the identity and authorization key. Display Name must never be used for access control.

### 5.3 Consistent length calculation

Application and database validation must use the same defined character-counting rule. The implementation must explicitly test Vietnamese diacritics, emoji, combining marks, and supplementary Unicode characters rather than relying on JavaScript string length and PostgreSQL character length being interchangeable.

Validation is required in the UI, server/API, and database RPC. Client-side validation alone is insufficient.

---

## 6. Avatar Storage

### 6.1 Proposed constraints

| Item | Proposed rule |
|---|---|
| Input formats | JPEG, PNG, WebP |
| Maximum upload size | 2 MB |
| Display aspect ratio | 1:1 |
| Recommended output | 512 × 512 px |
| Crop | Square crop |
| Storage | Supabase Storage |
| Default | Shared static image |
| Replacement | One stable object path per player |

These are technical proposals, not additional PO decisions.

### 6.2 Bucket and object path

Proposed bucket: `rps-avatars`

Proposed object path:

`avatars/{rps_user_id}/avatar`

Use a stable object path so replacement does not create an unbounded series of old avatar files. Set the correct Content-Type on upload. The client should crop/resize to the agreed output dimensions before upload, with server-side validation of content type and size.

### 6.3 Access model

Recommended initial configuration: **public bucket for avatar images only**.

- All authenticated Online users can read profile metadata through authenticated profile/room/match APIs.
- Avatar objects can be fetched by URL. A public bucket means anyone who obtains an avatar URL may fetch that image, even without signing in.
- Upload and replacement must be restricted to the authenticated owner’s RPS User ID path.
- No other Storage objects or private application data may be placed in this bucket.

This is a deliberate privacy trade-off: profile visibility is Online-wide, while the image itself is technically URL-accessible outside the authenticated application. If that is not acceptable, use a private bucket and generate short-lived signed URLs for authorized Online viewers instead. Do not silently change this access model during implementation.

### 6.4 Upload/update sequence

1. Player selects an image.
2. UI validates type and size and provides a square crop/preview.
3. Authenticated upload targets only the current player's object path.
4. Server validates the authenticated RPS identity and controls the profile update.
5. Update `rps_users.avatar_path` and `updated_at`.
6. Refresh the displayed avatar.

Failure handling:
- If upload fails, retain the existing avatar.
- If the database update fails after upload, restore the previous object or safely clean up the new object.
- Do not leave the profile pointing at an object that was not successfully stored.

The shared default image is used whenever `avatar_path` is NULL or the avatar cannot be loaded.

---

## 7. API / RPC Design

Use the existing request-scoped Supabase server client and current authenticated session. Derive the actor from `auth.uid()` and the existing identity mapping. Never trust a client-supplied RPS User ID as the actor for a write.

### 7.1 `rps_get_my_profile()`

Returns the current authenticated player's:
- `rps_user_id`
- `display_name`
- `avatar_path`
- `updated_at`

Reject unauthenticated or unmapped identities.

### 7.2 `rps_update_my_profile(p_display_name)`

- Resolves the actor from the authenticated session.
- Applies the canonical Display Name validation.
- Updates only the current player's `rps_users` row.
- Updates `updated_at`.
- Returns the updated profile.

### 7.3 `rps_get_online_profile(p_rps_user_id)`

Returns the requested player's Online-visible profile:
- `rps_user_id`
- `display_name`
- `avatar_path`

Access is limited to authenticated, mapped Online users. Do not return email, `auth_user_id`, provider subject, identity mapping details, or other private account fields.

The name “Online profile” is intentional: this is not an anonymous public Gamer Profile endpoint.

### 7.4 Avatar upload

Use Supabase Storage for image bytes; do not store image binaries in PostgreSQL.

The authenticated upload path must be scoped to the current player's RPS User ID. After upload, update the profile path through a server-controlled operation. The implementation must define rollback/cleanup behavior for partial failure.

### 7.5 Extend existing room/match responses

Extend existing viewer-relative room and match responses to include the permitted profile fields for each participant:
- `display_name`
- `avatar_path` or a resolved image URL
- Existing seat and viewer fields

Reuse existing membership relationships. Preserve all current hidden-move and participant authorization rules.

---

## 8. UI Integration

### 8.1 Online Lobby – Profile Settings

Add a simple Profile Settings entry:
- Current Avatar and Display Name.
- Edit Display Name.
- Select/replace Avatar.
- Save action.
- Validation, upload progress, success, and error states.

Keep the flow lightweight and consistent with the existing RPS ARENA UI.

### 8.2 Lobby

Show the signed-in player's Avatar and Display Name. Do not show email or OAuth provider details.

### 8.3 Room

Show Host and Guest Avatar and Display Name alongside the existing seat labels. Seat identity remains separate from profile identity.

### 8.4 Match

Show both participants' Avatar and Display Name while preserving:
- Existing Blue/Red player distinction.
- Existing score and round history.
- Existing result presentation.
- Existing hidden-move privacy.

---

## 9. Security and Data Integrity

1. Keep RLS enabled on `rps_users`.
2. Preserve the current no-direct-table-write model for `anon` and `authenticated`.
3. Profile writes must use authenticated server-controlled operations.
4. Resolve actor identity from `auth.uid()` and the existing identity mapping.
5. A player cannot update another player's Display Name or Avatar.
6. Storage upload paths must be scoped to the authenticated player's RPS User ID.
7. Profile responses must not expose OAuth identity or private account data.
8. Profile changes must not mutate historical match results.
9. Do not add automatic account linking.
10. Computer Mode must not call profile APIs or depend on Supabase.

---

## 10. Implementation Work Breakdown

### WS-07A.1 – Database Profile Foundation
- Add profile columns to `rps_users`.
- Backfill existing users.
- Initialize defaults in the existing identity-resolution path.
- Implement canonical validation.
- Add authenticated profile read/update RPCs.
- Preserve current RLS and grants.

### WS-07A.2 – Avatar Storage
- Create the dedicated avatar bucket.
- Configure MIME type and size restrictions.
- Configure owner-only upload/replacement policy.
- Implement upload, replacement, and partial-failure cleanup.
- Use the shared default image when no avatar is present.

### WS-07A.3 – Profile Settings UI
- Add Profile Settings to Online Lobby.
- Implement Display Name editing and validation.
- Implement Avatar selection, crop, preview, upload, and errors.

### WS-07A.4 – Online Integration
- Extend existing room and match response types/RPCs.
- Display participant names and avatars in Room and Match.
- Preserve seat semantics and hidden-move privacy.

### WS-07A.5 – Verification
- Database migration and backfill tests.
- Unicode/length validation tests.
- Profile owner authorization tests.
- Storage upload/read policy tests.
- Two-player room/match visibility tests.
- Refresh and re-login persistence tests.
- Computer Mode regression checks.

---

## 11. Acceptance Criteria

### Profile lifecycle
- [ ] New Online users receive a default Display Name and default Avatar.
- [ ] Existing users are backfilled without changing RPS User IDs or identity mappings.
- [ ] Profile persists across refresh, sign-out/sign-in, and another device.

### Display Name
- [ ] Accepts valid 3–20 character names.
- [ ] Rejects names outside the allowed range.
- [ ] Supports Unicode and Vietnamese text.
- [ ] Handles whitespace and control characters consistently.
- [ ] Allows duplicate names.
- [ ] A player cannot change another player's name.

### Avatar
- [ ] Shared default image is shown when no avatar exists.
- [ ] Supported formats and 2 MB limit are enforced.
- [ ] A player can upload and replace their own avatar.
- [ ] Another player cannot upload to or replace the owner's object.
- [ ] Partial failures do not leave a broken profile reference.

### Visibility and integration
- [ ] Authenticated Online players can view one another's profile fields.
- [ ] Profile is displayed in Lobby, Room, and Match.
- [ ] Email and OAuth identity data are never exposed.
- [ ] Existing room, match, rematch, leave-room, and forfeit behavior is unchanged.

### Regression
- [ ] Computer Mode works without login, network, or Supabase.
- [ ] Existing match scores and results remain unchanged.
- [ ] Existing hidden-move privacy and participant checks remain intact.

---

## 12. Out of Scope

- Anonymous/public Gamer Profile page.
- Search players by Display Name.
- Unique username/handle.
- Profile bio or personal description.
- Facebook sharing.
- Friends/follow system.
- Account linking changes.
- Global leaderboard.
- Persisted profile statistics.
- Avatar gallery or multiple avatars.

These can be considered in later work packages without changing the core identity model.

---

## 13. Implementation Readiness and Gates

Before implementation begins:
1. Reconcile the current `main` branch documentation and source against the latest merged WS-05/WS-06 state.
2. Confirm the avatar bucket privacy choice (public object URLs versus private bucket with signed URLs).
3. Confirm the Unicode character-counting contract and default-name generation approach.
4. Review the exact migration/RPC/Storage policy plan against the current schema and current migrations.
5. Obtain explicit implementation authorization.

Separate gates remain:
- PO design approval.
- G-4 implementation authorization.
- Permission to execute database migrations and Storage configuration.
- Git commit/push authorization.
- Merge authorization.
- Deployment authorization.

**This specification records the design only. It does not grant any of those permissions.**
