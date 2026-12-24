import { getSiteOrigin } from "@/lib/auth-url";
import { paypalConfigured, paypalEnvProblem, paypalMode, SANDBOX_HELP } from "@/lib/paypal-env";

export { paypalConfigured, paypalEnvProblem, paypalMode };

export function paypalBaseUrl() {
  return paypalMode() === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";
}

function assertPayPalModeAllowed(origin?: string) {
  const problem = paypalEnvProblem();
  if (problem) throw new Error(problem);
  // Second fence: even a production build must not take live payments from a localhost checkout.
  if (paypalMode() === "live" && origin && /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(origin)) {
    throw new Error(`PayPal LIVE mode is blocked on localhost. ${SANDBOX_HELP}`);
  }
}

export async function pingPayPal() {
  const mode = paypalMode();
  const webhookSet = Boolean(process.env.PAYPAL_WEBHOOK_ID?.trim());
  const problem = paypalEnvProblem();
  if (problem) return { ok: false, mode, webhookSet, message: problem };
  try {
    await paypalAccessToken();
    return {
      ok: true,
      mode,
      webhookSet,
      message: webhookSet
        ? "PayPal accepted the client id and secret."
        : "PayPal accepted the client id and secret. PAYPAL_WEBHOOK_ID is still empty, so payment webhooks will be rejected.",
    };
  } catch (err) {
    return {
      ok: false,
      mode,
      webhookSet,
      message: err instanceof Error ? err.message : "Could not sign in to PayPal.",
    };
  }
}

export async function paypalAccessToken() {
  const clientId = process.env.PAYPAL_CLIENT_ID ?? "";
  const secret = process.env.PAYPAL_CLIENT_SECRET ?? "";
  if (!clientId || !secret) {
    throw new Error("PayPal is not configured. Set PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET.");
  }
  const auth = Buffer.from(`${clientId}:${secret}`).toString("base64");
  const res = await fetch(`${paypalBaseUrl()}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  const data = (await res.json()) as { access_token?: string; error_description?: string };
  if (!res.ok || !data.access_token) {
    const hint = paypalMode() === "sandbox" ? " (sandbox mode: make sure these are SANDBOX app credentials, not live ones)" : "";
    throw new Error((data.error_description ?? "Could not sign in to PayPal.") + hint);
  }
  return data.access_token;
}

export async function createPayPalCheckout(input: {
  orderId: string;
  amount: number;
  email: string;
  name: string;
  address: string;
  city: string;
  state: string;
  postal: string;
  country: string;
  origin: string;
  whatsapp?: boolean;
  /** On-site checkout (JS SDK buttons / card fields): no redirect URLs, the SDK picks the payment source. */
  inline?: boolean;
}) {
  const origin = input.origin.replace(/\/$/, "") || getSiteOrigin();
  assertPayPalModeAllowed(origin);
  const token = await paypalAccessToken();
  const value = input.amount.toFixed(2);
  const country = input.country.trim().toUpperCase();
  // state/postal arrive already validated and normalised by lib/address.ts; blank ones are omitted, never faked.
  const address = {
    address_line_1: input.address.slice(0, 300),
    admin_area_2: input.city.slice(0, 120),
    ...(input.state.trim() ? { admin_area_1: input.state.trim().slice(0, 300) } : {}),
    ...(input.postal.trim() ? { postal_code: input.postal.trim().slice(0, 60) } : {}),
    country_code: country,
  };
  const returnUrl = `${origin}/checkout/paypal/return?order=${encodeURIComponent(input.orderId)}${
    input.whatsapp ? "&wa=1" : ""
  }`;
  const cancelUrl = `${origin}/checkout?paypal=cancelled`;
  const res = await fetch(`${paypalBaseUrl()}/v2/checkout/orders`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
      // Idempotency: a retried create for the same shop order returns the same PayPal order instead of a second one.
      "PayPal-Request-Id": `create-${input.inline ? "inline-" : ""}${input.orderId}`,
    },
    body: JSON.stringify({
      intent: "CAPTURE",
      purchase_units: [
        {
          custom_id: input.orderId,
          invoice_id: input.orderId,
          amount: { currency_code: "USD", value },
          shipping: {
            name: { full_name: input.name.slice(0, 300) },
            address,
          },
        },
      ],
      ...(input.inline
        ? {
            application_context: {
              brand_name: "Marina Muse International",
              shipping_preference: "SET_PROVIDED_ADDRESS",
              user_action: "PAY_NOW",
            },
          }
        : {
      payment_source: {
        paypal: {
          email_address: input.email,
          address,
          experience_context: {
            brand_name: "Marina Muse International",
            shipping_preference: "SET_PROVIDED_ADDRESS",
            user_action: "PAY_NOW",
            payment_method_preference: "IMMEDIATE_PAYMENT_REQUIRED",
            // Ask PayPal to open the guest debit/credit card form instead of the login page.
            // PayPal still decides eligibility (country, account settings, risk); it may show login instead.
            landing_page: "GUEST_CHECKOUT",
            return_url: returnUrl,
            cancel_url: cancelUrl,
          },
        },
      },
          }),
    }),
  });
  const data = (await res.json()) as {
    id?: string;
    links?: { rel: string; href: string }[];
    message?: string;
    details?: { description?: string }[];
  };
  if (!res.ok || !data.id) {
    throw new Error(data.details?.[0]?.description ?? data.message ?? "Could not start PayPal checkout.");
  }
  if (input.inline) return { paypalOrderId: data.id, approveUrl: "" };
  const approve = data.links?.find((link) => link.rel === "payer-action" || link.rel === "approve");
  if (!approve?.href) throw new Error("PayPal did not return a checkout link.");
  return { paypalOrderId: data.id, approveUrl: approve.href };
}

export type PayPalCapture = {
  status?: string;
  purchase_units?: {
    custom_id?: string;
    payments?: { captures?: { id?: string; status?: string; status_details?: { reason?: string }; amount?: { value?: string; currency_code?: string } }[] };
  }[];
};

export async function capturePayPalOrder(paypalOrderId: string) {
  assertPayPalModeAllowed();
  const token = await paypalAccessToken();
  const res = await fetch(`${paypalBaseUrl()}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/capture`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      // Idempotency: PayPal replays the first capture result for repeated calls (reloads, webhook + browser race).
      "PayPal-Request-Id": `capture-${paypalOrderId}`,
    },
  });
  const data = (await res.json()) as PayPalCapture & { message?: string; details?: { description?: string; issue?: string }[] };
  if (!res.ok) {
    const issue = data.details?.[0]?.issue;
    if (issue === "ORDER_ALREADY_CAPTURED") {
      return getPayPalOrder(paypalOrderId);
    }
    throw new Error(data.details?.[0]?.description ?? data.message ?? "PayPal could not capture this payment.");
  }
  return data;
}

export async function getPayPalOrder(paypalOrderId: string) {
  assertPayPalModeAllowed();
  const token = await paypalAccessToken();
  const res = await fetch(`${paypalBaseUrl()}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await res.json()) as PayPalCapture & { message?: string };
  if (!res.ok) throw new Error(data.message ?? "Could not read the PayPal order.");
  return data;
}

export function captureMatches(orderAmount: number, captured: PayPalCapture) {
  const unit = captured.purchase_units?.[0];
  const capture = unit?.payments?.captures?.[0];
  const value = capture?.amount?.value;
  const currency = capture?.amount?.currency_code;
  const status = capture?.status ?? captured.status;
  const paid = status === "COMPLETED";
  // PENDING = PayPal holds the money for review / manual acceptance; it is NOT paid yet and must not be marked failed.
  const pending = capture?.status === "PENDING";
  const amountOk = value === orderAmount.toFixed(2) && currency === "USD";
  return { paid, pending, amountOk, captureId: capture?.id ?? "", customId: unit?.custom_id ?? "" };
}
