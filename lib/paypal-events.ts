/**
 * PayPal webhook events → what they mean for one shop order. Pure (no imports), so it is unit-tested by
 * `npm run check:paypal`. Database work lives in lib/paypal-webhook.ts.
 *
 * Safety rules encoded here:
 *  - Nothing in this file can mark an order paid. "completed" only asks the caller to run the verified path
 *    (re-read the order from PayPal, check amount/currency/custom_id, then markPaidOnce).
 *  - A paid order is never downgraded to pending/failed by a delayed or out-of-order event. Refunds, reversals and
 *    disputes are recorded beside the paid status (paymentState / dispute), preserving history.
 *  - Events for a capture that is not this order's capture are ignored.
 */

export type PaymentEventKind =
  | "approved"
  | "completed"
  | "pending"
  | "denied"
  | "refunded"
  | "reversed"
  | "dispute"
  | "ignored";

export type ClassifiedEvent = {
  kind: PaymentEventKind;
  eventType: string;
  paypalOrderId?: string;
  captureId?: string;
  refundId?: string;
  amount?: number;
  currency?: string;
  reason?: string;
  disputeId?: string;
  disputeStatus?: string;
  disputeOutcome?: string;
};

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});
const str = (v: unknown) => (typeof v === "string" ? v : undefined);

function money(v: unknown) {
  const m = obj(v);
  const value = Number(str(m.value));
  return Number.isFinite(value) ? { amount: value, currency: str(m.currency_code) } : {};
}

/** Capture id from a refund's "up" link: .../v2/payments/captures/{id} */
function captureFromLinks(links: unknown) {
  if (!Array.isArray(links)) return undefined;
  for (const l of links) {
    const href = str(obj(l).href) ?? "";
    const m = /\/captures\/([A-Z0-9]+)/i.exec(href);
    if (m && (obj(l).rel === "up" || /\/captures\/[A-Z0-9]+$/i.test(href))) return m[1];
  }
  return undefined;
}

export function classifyPayPalEvent(event: unknown): ClassifiedEvent {
  const e = obj(event);
  const eventType = str(e.event_type) ?? "";
  const r = obj(e.resource);
  const relatedOrder = str(obj(obj(r.supplementary_data).related_ids).order_id);
  const reason = str(obj(r.status_details).reason);

  switch (eventType) {
    case "CHECKOUT.ORDER.APPROVED":
      return { kind: "approved", eventType, paypalOrderId: str(r.id) };
    case "PAYMENT.CAPTURE.COMPLETED":
      return { kind: "completed", eventType, paypalOrderId: relatedOrder, captureId: str(r.id), ...money(r.amount) };
    case "PAYMENT.CAPTURE.PENDING":
      return { kind: "pending", eventType, paypalOrderId: relatedOrder, captureId: str(r.id), reason, ...money(r.amount) };
    case "PAYMENT.CAPTURE.DENIED":
    case "PAYMENT.CAPTURE.DECLINED":
      return { kind: "denied", eventType, paypalOrderId: relatedOrder, captureId: str(r.id), reason, ...money(r.amount) };
    case "PAYMENT.CAPTURE.REVERSED":
      return { kind: "reversed", eventType, paypalOrderId: relatedOrder, captureId: str(r.id), reason, ...money(r.amount) };
    case "PAYMENT.CAPTURE.REFUNDED":
      return {
        kind: "refunded",
        eventType,
        paypalOrderId: relatedOrder,
        refundId: str(r.id),
        captureId: captureFromLinks(r.links),
        ...money(r.amount),
      };
    case "CUSTOMER.DISPUTE.CREATED":
    case "CUSTOMER.DISPUTE.UPDATED":
    case "CUSTOMER.DISPUTE.RESOLVED": {
      const tx = Array.isArray(r.disputed_transactions) ? obj(r.disputed_transactions[0]) : {};
      return {
        kind: "dispute",
        eventType,
        captureId: str(tx.seller_transaction_id),
        disputeId: str(r.dispute_id),
        disputeStatus: str(r.status) ?? (eventType.endsWith("RESOLVED") ? "RESOLVED" : undefined),
        disputeOutcome: str(obj(r.dispute_outcome).outcome_code),
        reason: str(r.reason),
        ...money(r.dispute_amount),
      };
    }
    default:
      return { kind: "ignored", eventType };
  }
}

export type OrderSnapshot = {
  status: "pending" | "paid" | "failed";
  amount: number;
  paypalOrderId?: string;
  paypalCaptureId?: string;
  refundedTotal?: number;
};

export type PaymentPlan =
  | { action: "ignore"; why: string }
  /** Run the verified capture check against PayPal, then markPaidOnce. */
  | { action: "verify_and_mark_paid" }
  /** Ask PayPal for the order and capture it if approved (reconcile). */
  | { action: "reconcile" }
  | { action: "set_pending_review"; reason: string }
  | { action: "mark_failed"; reason: string }
  | { action: "record_refund"; refundId: string; amount: number }
  | { action: "set_reversed"; reason: string }
  | { action: "record_dispute"; disputeId: string; status: string; outcome?: string; reason?: string };

/** Does this event belong to this order's capture? Unknown capture on our side = cannot prove, so no. */
function captureMatchesOrder(order: OrderSnapshot, ev: ClassifiedEvent) {
  if (ev.captureId && order.paypalCaptureId) return ev.captureId === order.paypalCaptureId;
  if (ev.paypalOrderId && order.paypalOrderId) return ev.paypalOrderId === order.paypalOrderId;
  return false;
}

export function planPaymentUpdate(order: OrderSnapshot, ev: ClassifiedEvent): PaymentPlan {
  switch (ev.kind) {
    case "ignored":
      return { action: "ignore", why: `event ${ev.eventType || "unknown"} not handled` };
    case "approved":
      if (order.status === "paid") return { action: "ignore", why: "already paid" };
      return { action: "reconcile" };
    case "completed":
      if (order.status === "paid") return { action: "ignore", why: "already paid" };
      return { action: "verify_and_mark_paid" };
    case "pending":
      if (order.status === "paid") return { action: "ignore", why: "pending event after payment completed (delayed event)" };
      return { action: "set_pending_review", reason: ev.reason ?? "UNKNOWN" };
    case "denied":
      if (order.status === "paid") return { action: "ignore", why: "denied event for an order already paid; not downgrading, check PayPal" };
      return { action: "mark_failed", reason: ev.reason ?? "DENIED" };
    case "refunded":
      if (order.status !== "paid") return { action: "ignore", why: "refund for an order not marked paid" };
      if (!captureMatchesOrder(order, ev)) return { action: "ignore", why: "refund for a different capture" };
      if (!ev.refundId || ev.amount == null) return { action: "ignore", why: "refund without id or amount" };
      return { action: "record_refund", refundId: ev.refundId, amount: ev.amount };
    case "reversed":
      if (!captureMatchesOrder(order, ev)) return { action: "ignore", why: "reversal for a different capture" };
      return { action: "set_reversed", reason: ev.reason ?? "REVERSED" };
    case "dispute":
      if (!ev.disputeId || !captureMatchesOrder(order, ev)) return { action: "ignore", why: "dispute for a different capture" };
      return { action: "record_dispute", disputeId: ev.disputeId, status: ev.disputeStatus ?? "OPEN", outcome: ev.disputeOutcome, reason: ev.reason };
  }
}

/** After a refund is recorded: full or partial, by cumulative refunded amount (cents-safe). */
export function refundState(orderAmount: number, refundedTotal: number): "refunded" | "partially_refunded" {
  return Math.round(refundedTotal * 100) >= Math.round(orderAmount * 100) ? "refunded" : "partially_refunded";
}
