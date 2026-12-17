import type { NextRequest } from "next/server";
import { createServerSupabase } from "@/features/online/supabase/server";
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
 * 2 MiB); no other input is read — no user, path or object name. The player is derived from the validated session, the
 * image is decoded and re-encoded on the server (512 × 512 WebP, no metadata), and only then stored in the private
 * bucket with the player's own session. Responds with the caller's profile (signed avatar URL, never the path).
 */
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return forbiddenOrigin();

  const declaredType = parseAvatarContentType(request.headers.get("content-type"));
  if (!declaredType) return jsonError("AVATAR_UNSUPPORTED_TYPE");
  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (declaredLength > AVATAR_MAX_INPUT_BYTES) return jsonError("AVATAR_TOO_LARGE");

  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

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
