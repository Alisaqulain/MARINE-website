import { NextResponse } from "next/server";
import {
  applyPaymentChange,
  fulfillPaidOrder,
  getOrderDurable,
  markPaidOnce,
  publicOrder,
  saveOrder,
  sendOrderConfirmation,
  whatsappConfirmUrl,
} from "@/lib/orders";
import { captureMatches, capturePayPalOrder, paypalEnvProblem } from "@/lib/paypal";
import { reconcilePayPalOrder } from "@/lib/paypal-reconcile";

export async function POST(req: Request) {
  const problem = paypalEnvProblem();
  if (problem) {
    return NextResponse.json({ error: problem }, { status: 503 });
  }

  const body = await req.json().catch(() => null);
  const orderId = String(body?.orderId ?? "");
  const paypalOrderId = String(body?.paypalOrderId ?? "");
  const order = await getOrderDurable(orderId);
  if (!order || !order.paypalOrderId) {
    return NextResponse.json({ error: "Order not found." }, { status: 404 });
  }
  if (order.paypalOrderId !== paypalOrderId) {
    return NextResponse.json({ error: "This PayPal payment does not match the order." }, { status: 400 });
  }
  if (order.status === "paid") {
    if (!order.tracking?.trackingNumber) await fulfillPaidOrder(order);
    return NextResponse.json({
      ok: true,
      order: publicOrder(order),
      token: order.token,
      whatsappUrl: whatsappConfirmUrl(order),
    });
  }

  try {
    const captured = await capturePayPalOrder(paypalOrderId);
    const check = captureMatches(order.amount, captured);
    if (check.pending && check.amountOk) {
      // PayPal accepted the payment but is holding it (review, currency acceptance, etc.). Not paid, not failed:
      // the PAYMENT.CAPTURE.COMPLETED webhook (or admin "Check PayPal") will finish it.
      const reason = captured.purchase_units?.[0]?.payments?.captures?.[0]?.status_details?.reason ?? "UNKNOWN";
      await applyPaymentChange(order.id, {
        guard: { status: { $ne: "paid" } },
        set: { paymentState: "pending_review", paymentStateReason: reason, paypalCaptureId: check.captureId },
        event: { at: new Date().toISOString(), source: "capture", type: "CAPTURE_PENDING", detail: `pending: ${reason}` },
      });
      return NextResponse.json(
        {
          ok: false,
          pending: true,
          orderId: order.id,
          message:
            "PayPal has received your payment and is reviewing it. Your order is not confirmed yet. We'll email you as soon as PayPal completes it. Please don't pay again.",
        },
        { status: 202 }
      );
    }
    if (!check.paid || !check.amountOk || (check.customId && check.customId !== order.id)) {
      order.status = "failed";
      saveOrder(order);
      return NextResponse.json({ error: "PayPal payment could not be verified, so this order is not confirmed. Please contact us before paying again." }, { status: 400 });
    }
    // Phase 2 commerce 1: only the caller that wins the conditional paid transition fulfils and emails.
    const won = await markPaidOnce(order, { paypalCaptureId: check.captureId, paidAt: new Date().toISOString() });
    if (won) {
      await fulfillPaidOrder(order);
      try {
        await sendOrderConfirmation(order);
      } catch {
        console.error("[order-email] confirmation not sent", { orderId: order.id });
      }
    }
    return NextResponse.json({
      ok: true,
      order: publicOrder(order),
      token: order.token,
      whatsappUrl: whatsappConfirmUrl(order),
    });
  } catch (error) {
    // The capture call can fail after PayPal already took the money (timeout, reload): ask PayPal before giving up.
    const recovered = await reconcilePayPalOrder(order);
    if (recovered.status === "paid") {
      return NextResponse.json({ ok: true, order: publicOrder(order), token: order.token, whatsappUrl: whatsappConfirmUrl(order) });
    }
    const message = error instanceof Error ? error.message : "PayPal capture failed.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
