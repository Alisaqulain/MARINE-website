# PayPal Fixes Report

**Date:** 2026-12-21 · **Follows:** `PAYPAL_GUEST_CHECKOUT_AUDIT.md`
**Deployed:** no · **Production env changed:** no · **Live transactions:** none · **Secrets printed:** none

## Summary

| Area | Result |
|---|---|
| Local live-payment risk (I-1) | **Fixed.** Live PayPal now refuses to run on anything except a production build, and never on localhost. |
| Address validation (I-4) | **Fixed.** Country-specific state and postcode rules are applied in the browser and on the server. |
| India payments (I-3) | **Blocked with a clear message.** Razorpay is not wired yet — it needs keys and a pricing decision (see below). |
| Webhooks / payment lifecycle (I-5) | **Fixed.** Pending, declined, refunded, reversed and disputed payments are handled idempotently. |
| PayPal "pending" capture treated as failed (new, I-10) | **Fixed.** |
| Return-page retry (I-7) | **Fixed.** |
| Guest card checkout | Configuration re-checked; no change needed. **REQUIRES PAYPAL CONFIRMATION.** |
| Unit tests | `npm run check:paypal`: **55 / 55 pass**. `tsc --noEmit`: **pass**. |
| Sandbox / device tests | **NOT VERIFIED.** No sandbox credentials exist yet. |

## Modified files

| File | Change |
|---|---|
| `.env.local` (local only) | `PAYPAL_MODE=sandbox`; the outside-production override was deleted; the live client ID, secret and API base URL were **commented out, not deleted**; empty sandbox slots were added. No values were printed. |
| `.env.example` | Override documented as no longer used. |
| `lib/ai/env-registry.ts` | Same wording for the override variable. |
| `lib/paypal-env.ts` (new) | Pure environment rules: `paypalEnvProblem()`, `paypalMode()`, sandbox help text. |
| `lib/paypal.ts` | Uses the new guard, which applies to create, capture and order reads. Adds a localhost fence for live mode, a hint when sandbox mode gets live keys, omits a blank state or postcode from PayPal, adds `PayPal-Request-Id` idempotency keys on create and capture, and adds a `pending` flag to `captureMatches`. |
| `lib/address.ts` (new) | Country address rules, normalisation, the India block and the India message. |
| `lib/paypal-events.ts` (new) | Pure webhook event classifier and decision rules. |
| `lib/paypal-webhook.ts` (new) | Idempotent, database-backed webhook processor. |
| `lib/orders.ts` | New optional order fields (`paymentState`, `paymentStateReason`, `refundedTotal`, `refundIds`, `dispute`, `paymentEvents`) and two helpers, `findOrderByPayPal` and `applyPaymentChange`. |
| `lib/paypal-reconcile.ts` | Explains pending (held) payments to the admin. |
| `app/api/paypal/order/route.ts` | Environment guard, India block, address validation and normalisation. |
| `app/api/paypal/capture/route.ts` | Handles pending captures (202, not failed) and clearer messages. |
| `app/api/paypal/webhook/route.ts` | Signature check unchanged and still first; processing is now delegated to the idempotent handler. |
| `app/checkout/page.tsx` | Country-first address layout, state dropdown for US/CA/AU, country-specific postcode label and example, field errors, India notice with the pay button disabled, and a guest-card hint. |
| `app/checkout/paypal/return/page.tsx` | "Payment under review" state and a "Back to checkout" link on error. |
| `app/api/admin/orders/route.ts`, `components/AdminOrdersPanel.tsx` | Admin sees the PayPal payment state, refunded amount and dispute. |
| `scripts/check-paypal.ts` (new), `package.json` | New `npm run check:paypal` self-test. |
| `PAYPAL_GUEST_CHECKOUT_AUDIT.md` | Status update. |

Not changed: the Razorpay routes, production env and credentials, other payment or website features, and the PayPal flow type (still Orders v2 redirect).

## Issues fixed

### I-1: Local live-payment safety
- `PAYPAL_ALLOW_LIVE_OUTSIDE_PRODUCTION` is **ignored by code**; there is no override any more.
- Live mode runs only when `NODE_ENV=production`. Even then it refuses a checkout whose origin is `localhost`, `127.0.0.1` or `::1`.
- An unknown `PAYPAL_MODE` value such as `prod` is refused. An unset value means sandbox.
- Missing sandbox credentials give: *"PayPal sandbox credentials are missing. Create a sandbox REST app at developer.paypal.com → Apps & Credentials → Sandbox…"*
- **Production is unaffected**: it runs with `NODE_ENV=production` and `PAYPAL_MODE=live`, which still passes. This is unit-tested.
- Remaining limit: someone running `next start` locally with live keys re-enabled could still pass the production check. The localhost fence blocks that case unless they use a public hostname.

### I-4: International addresses
- **US, Canada, Australia:** a required dropdown. Full names are converted to PayPal codes ("California" → `CA`).
- **UK:** a validated postcode, normalised to `SW1A 1AA` format; county is optional.
- **Europe:** postcode formats for DE, FR, IT, ES, NL, BE, AT, CH, DK, NO, SE, FI, PL, PT, GR, CZ, HU and IE. The Irish Eircode is optional. Normalisation such as `1012ab` → `1012 AB` and `00001` → `00-001` is included.
- **Other countries:** IN, JP, MX, BR, CN, SG, MY, KR, NZ, ZA and SA have rules. HK, AE and QA need no postcode. Unknown countries get a lenient generic check.
- A blank state or postcode is **omitted** from the PayPal payload. Previously the city was sent as the state.
- The server re-validates every order; the browser check is only for user experience.

### I-3: India
- If the delivery country is India, the form shows a notice and disables the pay button. The server also returns **422** with the same message before anything is sent to PayPal, so no unsupported payment is started and nothing can look successful.
- **Razorpay was inspected and deliberately not wired in yet.** Reasons:
  1. `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` are not set.
  2. The existing route charges in **USD**. Indian domestic cards and UPI need **INR**, but every price on the site is a USD amount (`priceIndia` is in USD too), so we need an INR price or a conversion rule from you.
  3. `app/api/razorpay/verify/route.ts` uses the in-memory `getOrder` and sets `paid` without `markPaidOnce`. It needs the same idempotent paid path and a server-side amount check before it goes live.

### I-5: Webhook lifecycle
| Event | Effect |
|---|---|
| `CHECKOUT.ORDER.APPROVED` | Reconcile: the server captures if the buyer approved but never returned to the site. |
| `PAYMENT.CAPTURE.COMPLETED` | Unchanged rule: re-read the order from PayPal, check status, amount, USD and `custom_id`, then `markPaidOnce`. |
| `PAYMENT.CAPTURE.PENDING` | `paymentState=pending_review` with PayPal's reason. Ignored if already paid. |
| `PAYMENT.CAPTURE.DENIED` / `DECLINED` | `status=failed`, `paymentState=declined`. **Never applied to a paid order.** |
| `PAYMENT.CAPTURE.REFUNDED` | Adds to the refunded total, counting each refund ID once. Sets `partially_refunded` or `refunded`; a full refund also shows "Refunded" to the customer. `status` stays `paid`, so history is kept. |
| `PAYMENT.CAPTURE.REVERSED` | `paymentState=reversed` (chargeback). |
| `CUSTOMER.DISPUTE.*` | `dispute` is recorded with its status and outcome. |

- The signature is still verified before anything else.
- **Idempotency:** each PayPal event ID is claimed in a new `paypal_webhook_events` collection. A duplicate delivery is acknowledged and skipped. If processing fails, the claim is released and a 500 is returned so PayPal retries.
- Events are matched to the order's own capture or PayPal order ID; unrelated captures are ignored.
- History is kept in `order.paymentEvents` (last 50 entries).
- Logs contain the event type, IDs and result only — no names, emails, addresses or card data.

### I-10 (newly found): PENDING capture was marked failed
India accounts receiving USD often get `PENDING` until the payment is accepted in PayPal. The money was held, but the shop said "failed". Now the order stays pending, and the buyer sees *"PayPal has received your payment and is reviewing it… Please don't pay again"*. The `COMPLETED` webhook or the admin "Check PayPal" button finishes it.

### Guest card checkout (objective 5)
- I re-checked the parameters: Orders v2, `payment_source.paypal.experience_context.landing_page = "GUEST_CHECKOUT"`, `user_action = PAY_NOW`, and the provided shipping address. This is the documented way to ask for the card form, so **no change was made**.
- Added duplicate-protection headers (`PayPal-Request-Id`) on create and capture.
- **Possible tuning, not applied:** we pre-fill the buyer's email. If that email has a PayPal account, PayPal may show login instead of the card form. Decide this after sandbox testing.
- Advanced Card Payments was **not** implemented, as instructed.

## Testing results

### Done: automated logic tests (`npm run check:paypal`, no network or DB) — 55/55 pass
- Address rules (25): US, CA, AU, GB, DE, FR, NL, SE, PL, PT, IE, IT, ES, AE, unknown countries and invalid input.
- India block (2).
- Environment safety (6): live refused in development **even with the old override set**, live allowed in production, missing-sandbox message, `Live ` with odd case or spacing, an unknown mode, and an unset mode.
- Webhook classification (8) and decision rules (14): never marks paid directly, never downgrades a paid order, ignores refunds for another capture, and handles partial and full refunds with cents-safe maths.
- `npx tsc --noEmit`: pass. `npm run check:phase2`: 271 pass, 3 fail. All 3 failures existed before this work and come from social, YouTube and WhatsApp variables missing from the registry.

### NOT VERIFIED (sandbox credentials needed)
PayPal order creation, successful capture, failed payment, pending payment, duplicate protection against real PayPal, webhook signature verification, DB status updates end to end, and desktop, Android and iPhone Safari checkout. **International guest card payments have not been tested and are not verified.**

### Sandbox test plan, ready to run once credentials are provided
1. `npm run dev`, then open `/test` and confirm PayPal shows **sandbox OK**.
2. Check out with a US address that has state `CA` and choose "Pay with Debit or Credit Card". Use a test Visa from the PayPal sandbox card generator, then confirm the order is paid and exactly one email is sent.
3. Repeat with GB, DE and FR addresses and Mastercard test cards.
4. Run the decline scenario using PayPal's negative-testing card/rules and confirm the order shows failed or declined.
5. Reload the return page twice and confirm there is still one paid transition and one email.
6. Use the webhook simulator (or a real sandbox refund) for refund, reversal and dispute events, then check the admin panel.
7. Repeat steps 2 and 5 on an Android phone and on iPhone Safari over a tunnel such as ngrok, because PayPal can't call localhost webhooks.

## What I need from you

**Sandbox (needed now):**
1. A PayPal **sandbox REST app** (developer.paypal.com → Apps & Credentials → Sandbox → Create App). Send me nothing — put these in `.env.local` yourself:
   - `PAYPAL_CLIENT_ID` (sandbox)
   - `PAYPAL_CLIENT_SECRET` (sandbox)
2. A **sandbox webhook** on that app pointing to `<your tunnel URL>/api/paypal/webhook`, subscribed to the 10 events listed in `app/api/paypal/webhook/route.ts`. Put its ID in `PAYPAL_WEBHOOK_ID` in `.env.local`.
3. Ideally, set the sandbox business account's country to **India**, so the sandbox behaves like your real account.

**Production (later, after your approval to deploy):**
4. Add the same 10 event subscriptions to the **live** webhook in the live PayPal app. The current live webhook probably only sends `COMPLETED`. Without this, refunds and disputes won't sync.

**From PayPal India, in writing:**
5. Is guest debit/credit card checkout (Orders v2 `GUEST_CHECKOUT`) enabled for this account, and for buyers in which countries (US, UK, DE, FR, the rest of the EU)?
6. Which card brands and debit types are accepted? Is 3-D Secure applied automatically?
7. Are USD payments auto-accepted, or do they go to PENDING for manual acceptance? If they need manual acceptance, enable auto-accept or set a USD balance and conversion preference.
8. Is Advanced Card Payments available to this account? This is only needed if guest checkout proves unreliable.

**Razorpay (only if you want India checkout):**
9. Razorpay key ID and secret (test keys first), and a decision on INR pricing — either set an INR price per product or tell me which conversion rule to use.

## Production readiness

**International guest card payments are NOT production-ready yet, because they are NOT VERIFIED.**
- The code is ready: safe environment, valid addresses, correct guest-checkout request, verified and idempotent payment handling.
- Still missing: (a) PayPal confirming guest card availability for this India account, (b) sandbox evidence, (c) a controlled live test with a small real payment that you approve, and (d) the live webhook subscribed to the new events.
- Nothing has been deployed. Deployment needs your separate approval.
