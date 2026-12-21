/** PayPal environment safety rules. Pure (no imports) so `npm run check:paypal` can test them. */

export function paypalConfigured() {
  return Boolean(process.env.PAYPAL_CLIENT_ID?.trim() && process.env.PAYPAL_CLIENT_SECRET?.trim());
}

/** "live" only when PAYPAL_MODE is exactly live; anything else (unset, typo) is sandbox, so a typo can never charge cards. */
export function paypalMode() {
  return (process.env.PAYPAL_MODE ?? "sandbox").trim().toLowerCase() === "live" ? "live" : "sandbox";
}

export const SANDBOX_HELP =
  "Create a sandbox REST app at developer.paypal.com → Apps & Credentials → Sandbox, then set PAYPAL_MODE=sandbox, PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET in .env.local.";

/**
 * Hard safety rule: LIVE PayPal only runs on a production build. There is no override. A local or development server
 * (NODE_ENV !== "production") must use sandbox credentials, so it can never create a real charge.
 */
export function paypalEnvProblem(): string | null {
  const raw = (process.env.PAYPAL_MODE ?? "").trim().toLowerCase();
  if (raw && raw !== "live" && raw !== "sandbox") return `PAYPAL_MODE must be "sandbox" or "live" (got an unknown value).`;
  if (paypalMode() === "live" && process.env.NODE_ENV !== "production") {
    return `PayPal LIVE mode is blocked outside production. ${SANDBOX_HELP}`;
  }
  if (!paypalConfigured()) {
    return paypalMode() === "sandbox"
      ? `PayPal sandbox credentials are missing. ${SANDBOX_HELP}`
      : "PayPal is not configured. Set PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET on the server.";
  }
  return null;
}

