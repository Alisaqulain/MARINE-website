// PayPal / checkout logic self-test (no network, no database, no credentials): npm run check:paypal
import { checkAddress, addressRule, paypalBlockedFor } from "../lib/address.ts";
import { classifyPayPalEvent, planPaymentUpdate, refundState, type OrderSnapshot } from "../lib/paypal-events.ts";
import { paypalEnvProblem, paypalMode } from "../lib/paypal-env.ts";

let pass = 0;
let fail = 0;
function t(name: string, ok: boolean, detail = "") {
  if (ok) pass++;
  else fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  → ${detail}` : ""}`);
}
const addr = (country: string, state: string, postal: string) => checkAddress({ country, state, postal });
const okWith = (r: ReturnType<typeof checkAddress>, state: string, postal: string) =>
  r.ok && r.state === state && r.postal === postal;

// ── Address validation ──
console.log("\n# Address validation");
t("US: full state name → code", okWith(addr("US", "California", "94105"), "CA", "94105"), JSON.stringify(addr("US", "California", "94105")));
t("US: code accepted, ZIP+4", okWith(addr("us", "ny", "10001-1234"), "NY", "10001-1234"));
t("US: invalid state rejected", !addr("US", "Calif", "94105").ok);
t("US: missing state rejected", !addr("US", "", "94105").ok);
t("US: bad ZIP rejected", !addr("US", "TX", "7500").ok);
t("CA: province + postal normalised", okWith(addr("CA", "Ontario", "k1a0b1"), "ON", "K1A 0B1"));
t("AU: state code", okWith(addr("AU", "New South Wales", "2000"), "NSW", "2000"));
t("GB: postcode normalised, county optional", okWith(addr("GB", "", "sw1a1aa"), "", "SW1A 1AA"));
t("GB: free-text county kept", okWith(addr("GB", "Greater London", "EC1A 1BB"), "Greater London", "EC1A 1BB"));
t("GB: invalid postcode rejected", !addr("GB", "", "12345").ok);
t("DE: 5-digit PLZ", okWith(addr("DE", "", "10115"), "", "10115"));
t("DE: 4-digit rejected", !addr("DE", "", "1011").ok);
t("FR: 5-digit", okWith(addr("FR", "", "75001"), "", "75001"));
t("NL: 1012ab → 1012 AB", okWith(addr("NL", "", "1012ab"), "", "1012 AB"));
t("SE: 11122 → 111 22", okWith(addr("SE", "", "11122"), "", "111 22"));
t("PL: 00001 → 00-001", okWith(addr("PL", "", "00001"), "", "00-001"));
t("PT: 1000001 → 1000-001", okWith(addr("PT", "", "1000001"), "", "1000-001"));
t("IE: Eircode optional", addr("IE", "", "").ok);
t("IE: Eircode normalised", okWith(addr("IE", "Dublin", "d02x285"), "Dublin", "D02 X285"));
t("IT/ES: 5-digit", addr("IT", "", "00118").ok && addr("ES", "", "28001").ok);
t("AE: no postal code needed", addr("AE", "Dubai", "").ok && addressRule("AE").postalHidden);
t("Unknown country: generic postal accepted", addr("ZZ", "", "AB-123").ok);
t("Bad country code rejected", !addr("", "", "").ok);
t("US region dropdown offered", (addressRule("US").subdivisions?.length ?? 0) >= 51);
t("DE region optional", !addressRule("DE").regionRequired);

// ── India restriction ──
console.log("\n# India restriction");
t("IN blocked for PayPal", paypalBlockedFor("IN") && paypalBlockedFor(" in "));
t("US/GB/DE/FR not blocked", !["US", "GB", "DE", "FR"].some(paypalBlockedFor));

// ── Environment safety ──
console.log("\n# Environment safety");
const saved = { ...process.env };
const setEnv = (vars: Record<string, string | undefined>) => {
  for (const [k, v] of Object.entries(vars)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
};
setEnv({ NODE_ENV: "development", PAYPAL_MODE: "live", PAYPAL_CLIENT_ID: "x", PAYPAL_CLIENT_SECRET: "y", PAYPAL_ALLOW_LIVE_OUTSIDE_PRODUCTION: "1" });
t("LIVE refused in development even with the old override set", /blocked outside production/.test(paypalEnvProblem() ?? ""));
setEnv({ NODE_ENV: "production" });
t("LIVE allowed in production with credentials", paypalEnvProblem() === null);
setEnv({ NODE_ENV: "development", PAYPAL_MODE: "sandbox", PAYPAL_CLIENT_ID: "", PAYPAL_CLIENT_SECRET: "" });
t("Sandbox without credentials → clear sandbox message", /sandbox credentials are missing/.test(paypalEnvProblem() ?? ""));
setEnv({ PAYPAL_MODE: "Live " , NODE_ENV: "development", PAYPAL_CLIENT_ID: "x", PAYPAL_CLIENT_SECRET: "y" });
t("'Live ' (case/space) still treated as live and blocked", paypalMode() === "live" && paypalEnvProblem() !== null);
setEnv({ PAYPAL_MODE: "prod" });
t("Unknown PAYPAL_MODE refused", /must be "sandbox" or "live"/.test(paypalEnvProblem() ?? ""));
setEnv({ PAYPAL_MODE: undefined });
t("Unset PAYPAL_MODE = sandbox", paypalMode() === "sandbox");
for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
Object.assign(process.env, saved);

// ── Webhook event classification ──
console.log("\n# Webhook classification");
const cap = (type: string, extra: Record<string, unknown> = {}) => ({
  id: "WH-1",
  event_type: type,
  resource: { id: "CAP1", amount: { value: "50.00", currency_code: "USD" }, supplementary_data: { related_ids: { order_id: "PPO1" } }, ...extra },
});
t("COMPLETED", classifyPayPalEvent(cap("PAYMENT.CAPTURE.COMPLETED")).kind === "completed");
const pend = classifyPayPalEvent(cap("PAYMENT.CAPTURE.PENDING", { status_details: { reason: "PENDING_REVIEW" } }));
t("PENDING with reason", pend.kind === "pending" && pend.reason === "PENDING_REVIEW");
t("DENIED", classifyPayPalEvent(cap("PAYMENT.CAPTURE.DENIED")).kind === "denied");
t("REVERSED", classifyPayPalEvent(cap("PAYMENT.CAPTURE.REVERSED")).kind === "reversed");
const refund = classifyPayPalEvent({
  id: "WH-2",
  event_type: "PAYMENT.CAPTURE.REFUNDED",
  resource: { id: "REF1", amount: { value: "20.00", currency_code: "USD" }, links: [{ rel: "up", href: "https://api.sandbox.paypal.com/v2/payments/captures/CAP1" }] },
});
t("REFUNDED: refund id, amount, capture id from link", refund.kind === "refunded" && refund.refundId === "REF1" && refund.amount === 20 && refund.captureId === "CAP1", JSON.stringify(refund));
const dispute = classifyPayPalEvent({
  id: "WH-3",
  event_type: "CUSTOMER.DISPUTE.CREATED",
  resource: { dispute_id: "PP-D-1", status: "OPEN", reason: "MERCHANDISE_OR_SERVICE_NOT_RECEIVED", disputed_transactions: [{ seller_transaction_id: "CAP1" }] },
});
t("DISPUTE: id, status, capture", dispute.kind === "dispute" && dispute.disputeId === "PP-D-1" && dispute.captureId === "CAP1");
t("Unknown event ignored", classifyPayPalEvent({ event_type: "BILLING.PLAN.CREATED" }).kind === "ignored");
t("Garbage input ignored safely", classifyPayPalEvent(null).kind === "ignored");

// ── Decision rules ──
console.log("\n# Decision rules (never mark paid / never downgrade)");
const pending: OrderSnapshot = { status: "pending", amount: 50, paypalOrderId: "PPO1" };
const paid: OrderSnapshot = { status: "paid", amount: 50, paypalOrderId: "PPO1", paypalCaptureId: "CAP1" };
const plan = (o: OrderSnapshot, e: unknown) => planPaymentUpdate(o, classifyPayPalEvent(e)).action;
t("COMPLETED on pending order → verify with PayPal first (never direct paid)", plan(pending, cap("PAYMENT.CAPTURE.COMPLETED")) === "verify_and_mark_paid");
t("COMPLETED on paid order → ignore (duplicate)", plan(paid, cap("PAYMENT.CAPTURE.COMPLETED")) === "ignore");
t("PENDING on pending order → pending review", plan(pending, cap("PAYMENT.CAPTURE.PENDING")) === "set_pending_review");
t("Delayed PENDING on paid order → ignored (no downgrade)", plan(paid, cap("PAYMENT.CAPTURE.PENDING")) === "ignore");
t("DENIED on pending order → failed", plan(pending, cap("PAYMENT.CAPTURE.DENIED")) === "mark_failed");
t("DENIED on paid order → ignored (no downgrade)", plan(paid, cap("PAYMENT.CAPTURE.DENIED")) === "ignore");
t("REFUND on paid order, same capture → record", plan(paid, { event_type: "PAYMENT.CAPTURE.REFUNDED", resource: { id: "R", amount: { value: "5.00" }, links: [{ rel: "up", href: "/v2/payments/captures/CAP1" }] } }) === "record_refund");
t("REFUND for other capture → ignore", plan(paid, { event_type: "PAYMENT.CAPTURE.REFUNDED", resource: { id: "R", amount: { value: "5.00" }, links: [{ rel: "up", href: "/v2/payments/captures/OTHER" }] } }) === "ignore");
t("REFUND on unpaid order → ignore", plan(pending, { event_type: "PAYMENT.CAPTURE.REFUNDED", resource: { id: "R", amount: { value: "5.00" }, links: [{ rel: "up", href: "/v2/payments/captures/CAP1" }] } }) === "ignore");
t("REVERSED on paid order → recorded beside paid", plan(paid, cap("PAYMENT.CAPTURE.REVERSED")) === "set_reversed");
t("DISPUTE on paid order → recorded", plan(paid, { event_type: "CUSTOMER.DISPUTE.CREATED", resource: { dispute_id: "D", disputed_transactions: [{ seller_transaction_id: "CAP1" }] } }) === "record_dispute");
t("APPROVED on pending → reconcile (server-side capture)", plan(pending, { event_type: "CHECKOUT.ORDER.APPROVED", resource: { id: "PPO1" } }) === "reconcile");
t("Partial refund", refundState(50, 20) === "partially_refunded");
t("Full refund (cents-safe)", refundState(49.99, 49.99) === "refunded" && refundState(10.1, 10.1) === "refunded");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
