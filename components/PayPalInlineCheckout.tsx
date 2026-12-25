"use client";

import { useEffect, useRef, useState } from "react";

/* Minimal typings for the parts of the PayPal JS SDK used here. */
type PayPalCardField = { render: (el: HTMLElement) => Promise<void> };
type PayPalCardFields = {
  isEligible: () => boolean;
  NameField: () => PayPalCardField;
  NumberField: () => PayPalCardField;
  ExpiryField: () => PayPalCardField;
  CVVField: () => PayPalCardField;
  submit: () => Promise<void>;
};
type PayPalSdk = {
  Buttons: (opts: Record<string, unknown>) => { isEligible: () => boolean; render: (el: HTMLElement) => Promise<void>; close?: () => void };
  CardFields?: (opts: Record<string, unknown>) => PayPalCardFields;
};
declare global {
  interface Window {
    paypal?: PayPalSdk;
  }
}

let sdkPromise: Promise<PayPalSdk> | null = null;

function loadSdk(clientId: string) {
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise<PayPalSdk>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(clientId)}&components=buttons,card-fields&currency=USD&intent=capture`;
    script.async = true;
    script.onload = () => (window.paypal ? resolve(window.paypal) : reject(new Error("PayPal did not load.")));
    script.onerror = () => {
      sdkPromise = null;
      reject(new Error("PayPal did not load."));
    };
    document.head.appendChild(script);
  });
  return sdkPromise;
}

/**
 * On-site payment: the customer pays with the PayPal button (a popup over this page) or with card fields shown
 * right here, without leaving the website. The order is created and captured by the same server routes as before;
 * after approval the existing return page captures and confirms it.
 */
export function PayPalInlineCheckout({
  customer,
  buyNow,
  whatsapp,
  onUnavailable,
  onError,
}: {
  customer: Record<string, unknown>;
  buyNow: boolean;
  whatsapp: boolean;
  /** SDK missing or not configured: the page falls back to the PayPal redirect. */
  onUnavailable: () => void;
  onError: (message: string) => void;
}) {
  const buttonsRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLDivElement>(null);
  const numberRef = useRef<HTMLDivElement>(null);
  const expiryRef = useRef<HTMLDivElement>(null);
  const cvvRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<PayPalCardFields | null>(null);
  const shopOrder = useRef("");
  const [loading, setLoading] = useState(true);
  const [cardsOk, setCardsOk] = useState(false);
  const [paying, setPaying] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function createOrder() {
      const res = await fetch("/api/paypal/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...customer, inline: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.paypalOrderId) {
        const message = typeof data.error === "string" ? data.error : "Could not start the payment.";
        onError(message);
        throw new Error(message);
      }
      shopOrder.current = String(data.orderId);
      return String(data.paypalOrderId);
    }

    function onApprove(data: { orderID?: string }) {
      try {
        // Tells the return page whether to clear the bag or only the buy-now item.
        sessionStorage.setItem("marina-muse-checkout-mode", buyNow ? "buy-now" : "cart");
      } catch {
        /* ignore */
      }
      const qs = new URLSearchParams({ order: shopOrder.current, token: String(data.orderID ?? "") });
      if (whatsapp) qs.set("wa", "1");
      // Same-site page: captures on the server and shows the confirmation.
      window.location.href = `/checkout/paypal/return?${qs.toString()}`;
    }

    const onSdkError = () => {
      setPaying(false);
      onError("The payment did not go through. Please check the details and try again.");
    };

    void (async () => {
      try {
        const cfg = await fetch("/api/paypal/config", { cache: "no-store" }).then((r) => r.json());
        if (!cfg.clientId) throw new Error("not configured");
        const paypal = await loadSdk(String(cfg.clientId));
        if (cancelled) return;

        if (buttonsRef.current) {
          buttonsRef.current.innerHTML = "";
          const buttons = paypal.Buttons({
            style: { layout: "vertical", shape: "pill", label: "pay" },
            createOrder,
            onApprove,
            onError: onSdkError,
          });
          if (buttons.isEligible()) await buttons.render(buttonsRef.current);
        }

        // Advanced card fields: only when the PayPal account is approved for them.
        if (paypal.CardFields) {
          const fields = paypal.CardFields({
            createOrder,
            onApprove,
            onError: onSdkError,
            style: { input: { "font-size": "15px", padding: "10px" } },
          });
          if (fields.isEligible() && nameRef.current && numberRef.current && expiryRef.current && cvvRef.current) {
            for (const el of [nameRef, numberRef, expiryRef, cvvRef]) el.current!.innerHTML = "";
            await Promise.all([
              fields.NameField().render(nameRef.current),
              fields.NumberField().render(numberRef.current),
              fields.ExpiryField().render(expiryRef.current),
              fields.CVVField().render(cvvRef.current),
            ]);
            cardRef.current = fields;
            if (!cancelled) setCardsOk(true);
          }
        }
        if (!cancelled) setLoading(false);
      } catch {
        if (!cancelled) onUnavailable();
      }
    })();

    return () => {
      cancelled = true;
    };
    // customer is fixed while this component is shown (the page remounts it after edits).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    // isolate + z-0: PayPal's button and card iframes carry their own z-index; keep them under the sticky menu bar.
    <div className="relative isolate z-0 space-y-4">
      {loading ? <p className="text-center text-sm text-navy-600">Loading secure payment…</p> : null}
      <div ref={buttonsRef} />
      <div className={cardsOk ? "space-y-2 rounded-xl border border-cream-300 p-4" : "hidden"}>
        <p className="text-sm font-semibold text-navy-900">Or pay by debit / credit card</p>
        <div ref={nameRef} />
        <div ref={numberRef} />
        <div className="grid grid-cols-2 gap-2">
          <div ref={expiryRef} />
          <div ref={cvvRef} />
        </div>
        <button
          type="button"
          className="btn-gold w-full"
          disabled={paying}
          onClick={() => {
            if (!cardRef.current) return;
            setPaying(true);
            onError("");
            cardRef.current.submit().catch(() => {
              setPaying(false);
              onError("Card payment failed. Please check the card details and try again.");
            });
          }}
        >
          {paying ? "Processing…" : "Pay by card"}
        </button>
      </div>
    </div>
  );
}
