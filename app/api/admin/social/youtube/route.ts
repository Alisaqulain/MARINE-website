import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/admin-auth";
import { getSiteOrigin } from "@/lib/auth-url";
import { youtube } from "@/lib/social/config";
import { socialAudit } from "@/lib/social/store";
import { youtubeAuthUrl, youtubeExchangeCode } from "@/lib/social/youtube";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const COOKIE = "yt_oauth_state";

function page(title: string, body: string) {
  return new Response(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<body style="font-family:system-ui;max-width:720px;margin:40px auto;padding:0 16px;color:#031D38"><h2>${title}</h2>${body}</body>`,
    { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
  );
}

/**
 * Connect YouTube (main admin only). Step 1: /api/admin/social/youtube → Google sign-in with the channel's account.
 * Step 2: Google returns here with ?code → the refresh token is shown ONCE to paste into .env.local as
 * YOUTUBE_REFRESH_TOKEN (it is not stored anywhere by the website).
 * Authorized redirect URI to add in Google Cloud: https://<site>/api/admin/social/youtube
 */
export async function GET(req: Request) {
  const { error, session } = await requireAdminSession("team");
  if (error) return error;
  if (!youtube.clientId() || !youtube.clientSecret()) return page("YouTube", "<p>Set YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET in .env.local first, then restart.</p>");
  const url = new URL(req.url);
  const redirect = `${getSiteOrigin()}/api/admin/social/youtube`;
  const code = url.searchParams.get("code");
  if (!code) {
    const state = randomBytes(16).toString("hex");
    const res = NextResponse.redirect(youtubeAuthUrl(redirect, state));
    res.cookies.set(COOKIE, state, { httpOnly: true, secure: true, sameSite: "lax", maxAge: 600, path: "/api/admin/social/youtube" });
    return res;
  }
  const cookie = req.headers.get("cookie") ?? "";
  const expected = new RegExp(`${COOKIE}=([a-f0-9]+)`).exec(cookie)?.[1];
  if (!expected || expected !== url.searchParams.get("state")) return page("YouTube", "<p>Sign-in expired. Please start again from Marina AI → Social.</p>");
  try {
    const token = await youtubeExchangeCode(code, redirect);
    await socialAudit("youtube_connected", { actor: session?.user?.email });
    return page(
      "YouTube connected",
      `<p>Copy this line into <b>/var/www/excelpro/.env.local</b> on the server, then restart (same deploy command as always). It is shown only now and is not saved by the website.</p>
<textarea readonly style="width:100%;height:90px;font-family:monospace">YOUTUBE_REFRESH_TOKEN=${token}</textarea>
<p>Keep it private (password manager). Close this tab afterwards.</p>`,
    );
  } catch (err) {
    return page("YouTube", `<p>Google refused: ${(err instanceof Error ? err.message : "error").replace(/[<>]/g, "")}</p>`);
  }
}
