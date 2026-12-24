import { NextResponse } from "next/server";
import { paypalEnvProblem, paypalMode } from "@/lib/paypal";

/** Public PayPal client ID for the on-site JS SDK checkout. The client ID is public by design; the secret never leaves the server. */
export async function GET() {
  if (paypalEnvProblem()) return NextResponse.json({ clientId: null });
  return NextResponse.json({ clientId: process.env.PAYPAL_CLIENT_ID?.trim() ?? null, mode: paypalMode() });
}
