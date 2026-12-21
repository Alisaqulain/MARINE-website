import { applyPaymentChange, findOrderByPayPal, fulfillPaidOrder, getOrderDurable, markPaidOnce, sendOrderConfirmation } from "@/lib/orders";
import { captureMatches, getPayPalOrder } from "@/lib/paypal";
import { classifyPayPalEvent, planPaymentUpdate, refundState } from "@/lib/paypal-events";
import { reconcilePayPalOrder } from "@/lib/paypal-reconcile";

type Result = { status: number; body: Record<string, unknown> };

function log(fields: Record<string, unknown>) {
  // Event type, ids and outcome only: no names, emails, addresses or card data.
  console.info("[paypal-webhook]", JSON.stringify(fields));
}

/**
 * Idempotency: each PayPal event id is processed once. A record is claimed before processing; if processing throws,
 * the claim is released so PayPal's retry can run it again.
 */
async function claimEvent(eventId: string, type: string) {
  const { getDb } = await import("@/lib/mongodb");
  const col = (await getDb()).collection<{ _id: string; type: string; at: string; state: string; result?: string; orderId?: string }>(
    "paypal_webhook_events"
  );
  try {
    await col.insertOne({ _id: eventId, type, at: new Date().toISOString(), state: "processing" });
  } catch (err) {
    if (err && typeof err === "object" && (err as { code?: unknown }).code === 11000) return null;
    throw err;
  }
  return {
    done: (result: string, orderId?: string) => col.updateOne({ _id: eventId }, { $set: { state: "done", result, ...(orderId ? { orderId } : {}) } }),
    release: () => col.deleteOne({ _id: eventId }),
  };
}

/** Process a webhook event whose signature has ALREADY been verified by the route. */
export async function handleVerifiedPayPalEvent(event: Record<string, unknown>): Promise<Result> {
  const eventId = typeof event.id === "string" ? event.id : "";
  const ev = classifyPayPalEvent(event);
  if (!eventId) return { status: 400, body: { error: "Webhook has no event id." } };
  if (ev.kind === "ignored") {
    log({ eventId, type: ev.eventType, result: "ignored_type" });
    return { status: 200, body: { ok: true } };
  }

  const claim = await claimEvent(eventId, ev.eventType);
  if (!claim) {
    log({ eventId, type: ev.eventType, result: "duplicate" });
    return { status: 200, body: { ok: true, duplicate: true } };
  }

  try {
    // Find the order. For completed/approved we trust only PayPal's own order record (custom_id), as before.
    let order = null;
    if (ev.kind === "completed" || ev.kind === "approved") {
      if (ev.paypalOrderId) {
        const paypalOrder = await getPayPalOrder(ev.paypalOrderId);
        const customId = paypalOrder.purchase_units?.[0]?.custom_id ?? "";
        const candidate = customId ? await getOrderDurable(customId) : null;
        if (candidate && candidate.paypalOrderId === ev.paypalOrderId) order = candidate;
      }
    } else {
      order = await findOrderByPayPal({ paypalOrderId: ev.paypalOrderId, captureId: ev.captureId });
    }
    if (!order) {
      log({ eventId, type: ev.eventType, result: "no_matching_order" });
      await claim.done("no_matching_order");
      return { status: 200, body: { ok: true } };
    }

    const plan = planPaymentUpdate(order, ev);
    const at = new Date().toISOString();
    const event = (detail: string) => ({ at, source: "webhook" as const, type: ev.eventType, eventId, detail });
    let result: string = plan.action;

    switch (plan.action) {
      case "ignore":
        result = `ignored: ${plan.why}`;
        break;
      case "reconcile": {
        const r = await reconcilePayPalOrder(order);
        result = `reconcile: ${r.status}`;
        break;
      }
      case "verify_and_mark_paid": {
        // Never trust the webhook payload for money: re-read the order from PayPal and check it.
        const paypalOrder = await getPayPalOrder(order.paypalOrderId!);
        const check = captureMatches(order.amount, paypalOrder);
        if (!check.paid || !check.amountOk || (check.customId && check.customId !== order.id)) {
          result = "not_verified";
          await applyPaymentChange(order.id, { event: event("completed event but PayPal order did not verify (amount/status/reference)") });
          break;
        }
        const won = await markPaidOnce(order, { paypalCaptureId: check.captureId || ev.captureId, paidAt: at });
        await applyPaymentChange(order.id, { unset: ["paymentState", "paymentStateReason"], event: event(`capture ${check.captureId} verified`) });
        if (won) {
          await fulfillPaidOrder(order);
          try {
            await sendOrderConfirmation(order);
          } catch {
            console.error("[order-email] confirmation not sent", { orderId: order.id });
          }
        }
        result = won ? "marked_paid" : "already_paid";
        break;
      }
      case "set_pending_review":
        await applyPaymentChange(order.id, {
          guard: { status: { $ne: "paid" } },
          set: { paymentState: "pending_review", paymentStateReason: plan.reason },
          event: event(`pending: ${plan.reason}`),
        });
        break;
      case "mark_failed":
        await applyPaymentChange(order.id, {
          guard: { status: { $ne: "paid" } },
          set: { status: "failed", paymentState: "declined", paymentStateReason: plan.reason },
          event: event(`declined: ${plan.reason}`),
        });
        break;
      case "record_refund": {
        const changed = await applyPaymentChange(order.id, {
          addRefundId: plan.refundId,
          inc: { refundedTotal: plan.amount },
          event: event(`refund ${plan.refundId} ${plan.amount.toFixed(2)}`),
        });
        if (changed) {
          const fresh = await getOrderDurable(order.id);
          const state = refundState(order.amount, fresh?.refundedTotal ?? plan.amount);
          await applyPaymentChange(order.id, {
            set: {
              paymentState: state,
              // Full refund: show "Refunded" to the customer unless the admin already closed it.
              ...(state === "refunded" && !fresh?.closed ? { closed: { kind: "refunded" as const, at, by: "paypal-webhook" } } : {}),
            },
            event: event(`refund total now ${(fresh?.refundedTotal ?? plan.amount).toFixed(2)} → ${state}`),
          });
          result = state;
        } else {
          result = "refund_already_recorded";
        }
        break;
      }
      case "set_reversed":
        await applyPaymentChange(order.id, {
          set: { paymentState: "reversed", paymentStateReason: plan.reason },
          event: event(`reversed: ${plan.reason}`),
        });
        break;
      case "record_dispute":
        await applyPaymentChange(order.id, {
          set: { dispute: { id: plan.disputeId, status: plan.status, outcome: plan.outcome, reason: plan.reason, updatedAt: at } },
          event: event(`dispute ${plan.disputeId} ${plan.status}${plan.outcome ? ` (${plan.outcome})` : ""}`),
        });
        break;
    }

    await claim.done(result, order.id);
    log({ eventId, type: ev.eventType, orderId: order.id, result });
    return { status: 200, body: { ok: true } };
  } catch (err) {
    await claim.release().catch(() => undefined);
    log({ eventId, type: ev.eventType, result: "error", error: err instanceof Error ? err.message.slice(0, 200) : "unknown" });
    // 500 makes PayPal retry later.
    return { status: 500, body: { error: "Webhook processing failed." } };
  }
}
