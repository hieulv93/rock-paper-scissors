import type { NextRequest } from "next/server";
import { createServerSupabase, type ServerSupabase } from "@/features/online/supabase/server";
import {
  createBearerSupabase,
  parseAuthorizationHeader,
  verifyBearerToken,
  type BearerSupabase,
} from "@/features/online/supabase/bearer";
import { getCurrentRpsUserId, removeMyAvatar, replaceMyAvatar } from "@/features/online/server-api";
import {
  AVATAR_MAX_INPUT_BYTES,
  normalizeAvatarImage,
  parseAvatarContentType,
} from "@/features/online/avatar-image";
import { readLimitedBody } from "@/features/online/request-body";
import { forbiddenOrigin, isSameOrigin, jsonError, jsonNoStore } from "@/features/online/http";

/**
 * WS-07A.2 UploadMyAvatar. The body is the raw image (`Content-Type: image/jpeg | image/png | image/webp`, at most
 * 2 MiB); no other input is read — no user, path or object name. The player is derived from the validated session
 * (the Web Cookie session, or a Supabase access token in `Authorization: Bearer` from the Android app), the image is
 * decoded and re-encoded on the server (512 × 512 WebP, no metadata), and only then stored in the private
 * bucket with the player's own session. Responds with the caller's profile (signed avatar URL, never the path).
 */
export async function POST(request: NextRequest) {
  // Avatar Upload Phase 1 (Technical Design V1.0 rev. 3, Section 5). Steps 1–2 read headers only, before any network
  // or database call, on both authentication paths.
  const declaredType = parseAvatarContentType(request.headers.get("content-type"));
  if (!declaredType) return jsonError("AVATAR_UNSUPPORTED_TYPE");
  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (declaredLength > AVATAR_MAX_INPUT_BYTES) return jsonError("AVATAR_TOO_LARGE");

  // Step 3: exactly one authentication path. Any Authorization header selects the Bearer path (Android), which needs no
  // Origin and never falls back to the Cookie session; without one, the Web Cookie path with its same-origin check.
  const authorization = parseAuthorizationHeader(request.headers.get("authorization"));
  let supabase: ServerSupabase | BearerSupabase | null;
  if (authorization.kind !== "absent") {
    if (authorization.kind === "invalid") return jsonError("NOT_AUTHENTICATED");
    const bearer = createBearerSupabase(authorization.token);
    if (!bearer) return jsonError("NOT_CONFIGURED");
    const verified = await verifyBearerToken(bearer, authorization.token);
    if (!verified.ok) return jsonError(verified.code);
    supabase = bearer;
  } else {
    if (!isSameOrigin(request)) return forbiddenOrigin();
    supabase = await createServerSupabase();
    if (!supabase) return jsonError("NOT_CONFIGURED");
  }

  // Only a signed-in player with a valid RPS identity may make the server decode an image. The RPS User ID itself is
  // internal and is not used or returned here.
  const identity = await getCurrentRpsUserId(supabase);
  if (!identity.ok) return jsonError(identity.code);
  if (!identity.data) return jsonError("IDENTITY_NOT_MAPPED");

  const body = await readLimitedBody(request.body, AVATAR_MAX_INPUT_BYTES);
  if (body === "too_large") return jsonError("AVATAR_TOO_LARGE");

  const image = await normalizeAvatarImage(body, declaredType);
  if (!image.ok) return jsonError(image.code);

  const result = await replaceMyAvatar(supabase, image.data);
  if (!result.ok) return jsonError(result.code);
  return jsonNoStore({ profile: result.data });
}

/** WS-07A.2 RemoveMyAvatar: back to the default avatar (the Display Name initial). Idempotent. */
export async function DELETE(request: NextRequest) {
  if (!isSameOrigin(request)) return forbiddenOrigin();

  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  const result = await removeMyAvatar(supabase);
  if (!result.ok) return jsonError(result.code);
  return jsonNoStore({ profile: result.data });
}
