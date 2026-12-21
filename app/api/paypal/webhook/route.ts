import { NextResponse } from "next/server";
import { paypalAccessToken, paypalBaseUrl, paypalEnvProblem } from "@/lib/paypal";
import { handleVerifiedPayPalEvent } from "@/lib/paypal-webhook";

/**
 * PayPal webhook. Subscribe this URL in the PayPal app to:
 * CHECKOUT.ORDER.APPROVED, PAYMENT.CAPTURE.COMPLETED, PAYMENT.CAPTURE.PENDING, PAYMENT.CAPTURE.DENIED,
 * PAYMENT.CAPTURE.DECLINED, PAYMENT.CAPTURE.REFUNDED, PAYMENT.CAPTURE.REVERSED,
 * CUSTOMER.DISPUTE.CREATED, CUSTOMER.DISPUTE.UPDATED, CUSTOMER.DISPUTE.RESOLVED.
 */
export async function POST(req: Request) {
  const problem = paypalEnvProblem();
  if (problem) {
    return NextResponse.json({ error: "PayPal is not configured." }, { status: 503 });
  }
  const webhookId = process.env.PAYPAL_WEBHOOK_ID;
  if (!webhookId) {
    return NextResponse.json({ error: "PAYPAL_WEBHOOK_ID is not set." }, { status: 503 });
  }
  const event = await req.json().catch(() => null);
  if (!event || typeof event !== "object") {
    return NextResponse.json({ error: "Invalid webhook." }, { status: 400 });
  }

  // 1. Signature first: nothing below runs for an unverified request.
  const token = await paypalAccessToken();
  const verify = await fetch(`${paypalBaseUrl()}/v1/notifications/verify-webhook-signature`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      auth_algo: req.headers.get("paypal-auth-algo"),
      cert_url: req.headers.get("paypal-cert-url"),
      transmission_id: req.headers.get("paypal-transmission-id"),
      transmission_sig: req.headers.get("paypal-transmission-sig"),
      transmission_time: req.headers.get("paypal-transmission-time"),
      webhook_id: webhookId,
      webhook_event: event,
    }),
  });
  const verified = (await verify.json().catch(() => ({}))) as { verification_status?: string };
  if (verified.verification_status !== "SUCCESS") {
    console.warn("[paypal-webhook]", JSON.stringify({ result: "signature_rejected" }));
    return NextResponse.json({ error: "Webhook signature was rejected." }, { status: 400 });
  }

  // 2. Idempotent, verified processing.
  const result = await handleVerifiedPayPalEvent(event as Record<string, unknown>);
  return NextResponse.json(result.body, { status: result.status });
}
