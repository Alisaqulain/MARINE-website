# PayPal Guest Checkout & International Card Payments — Audit

**Date:** 2026-12-21 · **Scope:** read-only code inspection · **Code changes made:** none · **Live transactions:** none · **Deployments:** none

> **Update 2026-12-21 (after approved fixes):** I-1, I-3 (block + messaging), I-4, I-5, I-6 (partly), I-7 are fixed in code and covered by `npm run check:paypal` (55/55 pass). PayPal capture `PENDING` is no longer treated as failed (newly found, fixed). **Sandbox and device testing are still NOT VERIFIED** because no sandbox credentials exist yet. Guest card availability for this India account still REQUIRES PAYPAL CONFIRMATION. See `PAYPAL_FIXES_REPORT.md`.

## How to read this report

| Evidence source | Used in this audit? |
|---|---|
| Code inspection | **Yes** — every finding below marked VERIFIED/ISSUE FOUND comes from reading the source |
| Sandbox testing | **No** — see §7. No sandbox credentials exist locally; the local env is configured for **LIVE** PayPal |
| Real browser / device testing | **No** — no desktop, Android or iOS session was run |
| PayPal confirmation | **No** — items that depend on PayPal's account-level decisions are marked REQUIRES PAYPAL CONFIRMATION |

Statuses: VERIFIED · NOT VERIFIED · SUPPORTED · NOT SUPPORTED · REQUIRES PAYPAL CONFIRMATION · ISSUE FOUND

---

## 1. Existing PayPal Integration Architecture

| Item | Finding | Status |
|---|---|---|
| Integration type | **PayPal Orders API v2, server-side, redirect flow** (`POST /v2/checkout/orders` with `payment_source.paypal.experience_context`). Buyer is sent by full-page redirect to PayPal's `payer-action` URL. | VERIFIED |
| PayPal JavaScript SDK / Smart Buttons | Not used anywhere. No `paypal.com/sdk/js` script, no `<PayPalButtons>`. | VERIFIED |
| Advanced Card Payments (ACDC / Card Fields / Hosted Fields) | Not used. No `payment_source.card`, no card fields. | VERIFIED (not implemented) |
| PayPal Standard (legacy form/IPN) | Not used. | VERIFIED |
| Guest-card request | `landing_page: "GUEST_CHECKOUT"` is sent ([lib/paypal.ts:140](lib/paypal.ts#L140)). | VERIFIED |
| Order creation | [app/api/paypal/order/route.ts](app/api/paypal/order/route.ts) — prices cart server-side, saves `pending` order, creates PayPal order, returns `approveUrl`. | VERIFIED |
| Frontend | [app/checkout/page.tsx](app/checkout/page.tsx) — single payment option "PayPal secure checkout"; button redirects via `window.location.href`. | VERIFIED |
| Return / capture | [app/checkout/paypal/return/page.tsx](app/checkout/paypal/return/page.tsx) → `POST /api/paypal/capture` ([route](app/api/paypal/capture/route.ts)). | VERIFIED |
| Cancel | `cancel_url` → `/checkout?paypal=cancelled`, shows "PayPal checkout was cancelled". | VERIFIED |
| Webhook | [app/api/paypal/webhook/route.ts](app/api/paypal/webhook/route.ts) — handles `PAYMENT.CAPTURE.COMPLETED` only. | VERIFIED |
| Reconciliation | [lib/paypal-reconcile.ts](lib/paypal-reconcile.ts) — used on capture failure and by admin "Check PayPal"; admin "Mark as paid manually" restricted to super-admin, audited. | VERIFIED |
| Database | MongoDB `orders` collection; `markPaidOnce` does a conditional `status != "paid"` update ([lib/orders.ts:233](lib/orders.ts#L233)). | VERIFIED |
| Currency | Always `USD` (all regional prices are USD amounts — [lib/region.ts:1](lib/region.ts#L1)). | VERIFIED |
| Mode switch | `PAYPAL_MODE` (`sandbox` default / `live`); live refused outside production unless `PAYPAL_ALLOW_LIVE_OUTSIDE_PRODUCTION=1`. | VERIFIED |
| Razorpay | `app/api/razorpay/{order,verify}` exist but are **not wired into the checkout page**. | VERIFIED |

## 2. Current Account Configuration

| Item | Status |
|---|---|
| India-registered PayPal Business account | Reported by owner — NOT VERIFIED by me |
| "PayPal Account Optional" = ON | Reported by owner — NOT VERIFIED by me |
| Account Optional is a legacy Website Payments Standard setting; its effect on an Orders API v2 integration is decided by PayPal per account | REQUIRES PAYPAL CONFIRMATION |
| Advanced Card Payments (ACDC) enabled on the account | NOT SUPPORTED by the code regardless; availability to India-registered merchants REQUIRES PAYPAL CONFIRMATION (as far as I know ACDC is not offered to India merchants) |
| Local `.env.local`: `PAYPAL_MODE=live`, `PAYPAL_ALLOW_LIVE_OUTSIDE_PRODUCTION` set, live credentials present | **ISSUE FOUND** (see §9, I-1) |
| `PAYPAL_WEBHOOK_ID` in local env | Not present locally; production value NOT VERIFIED |
| `PAYPAL_API_BASE_URL` in local env | Set but **unused** by code (base URL comes from `PAYPAL_MODE`) — harmless, misleading |

## 3. Guest Checkout Compatibility

| Question | Finding | Status |
|---|---|---|
| Does the integration use a flow PayPal supports for guest card payment? | Yes. Orders v2 + `payment_source.paypal` + `experience_context.landing_page: "GUEST_CHECKOUT"` is PayPal's documented way to request the card form instead of login. | VERIFIED (code) / SUPPORTED |
| Does the code block guest checkout? | No blocking setting found. `user_action: PAY_NOW`, `IMMEDIATE_PAYMENT_REQUIRED` and `SET_PROVIDED_ADDRESS` don't disable guest checkout. | VERIFIED |
| Can a customer actually see "Pay with Debit or Credit Card"? | Decided by PayPal per transaction (merchant country & settings, buyer country, card, risk, cookies). Not observed. | REQUIRES PAYPAL CONFIRMATION / NOT VERIFIED |
| Pre-filled `email_address` | The customer's email is sent to PayPal. If it matches an existing PayPal account, PayPal may show login rather than the card form. | NOT VERIFIED (possible friction) |
| India-registered merchant receiving guest card payments from foreign buyers | Must be confirmed with PayPal India for this account. | REQUIRES PAYPAL CONFIRMATION |
| Indian buyers | India is selectable as a shipping country, but PayPal India accounts cannot accept domestic (India-to-India) payments, and Razorpay is not wired in — Indian customers likely have no working method. | **ISSUE FOUND** (I-3) |

## 4. USA, UK and Europe Card Payment Compatibility

Nothing here was tested with a real or sandbox payment.

| Country | Code path | Guest card availability | 3DS / SCA | Status |
|---|---|---|---|---|
| USA | Supported; charged USD, no conversion | PayPal decides | US cards rarely challenged | Code: VERIFIED · Payment: REQUIRES PAYPAL CONFIRMATION |
| UK | Supported; USD, issuer/PayPal converts from GBP | PayPal decides | SCA applies; handled inside PayPal's hosted page | Code: VERIFIED · Payment: REQUIRES PAYPAL CONFIRMATION |
| Germany | Supported; USD, converted from EUR | Guest checkout in DE has historically differed from other markets | SCA handled by PayPal | REQUIRES PAYPAL CONFIRMATION |
| France | Supported; USD, converted from EUR | PayPal decides | SCA handled by PayPal | REQUIRES PAYPAL CONFIRMATION |
| Other EU (AT, BE, DK, FI, GR, HU, IE, IT, …) | In country list ([lib/countries.ts](lib/countries.ts)) | PayPal decides | SCA handled by PayPal | REQUIRES PAYPAL CONFIRMATION |

Other notes:
- **Currency conversion:** buyers are charged USD; the conversion rate/fee is applied by PayPal or the card issuer, not by the site. Status: VERIFIED (code).
- **3D Secure:** the site has no 3DS logic and none is needed for this flow, because the card is entered on PayPal's page and PayPal runs any authentication. Whether PayPal triggers 3DS for this account: REQUIRES PAYPAL CONFIRMATION.
- **Address validation risk:** the site sends a forced shipping address (`SET_PROVIDED_ADDRESS`) built from **free-text** "State / region" and postal fields. PayPal validates addresses per country (for example, US states are expected as 2-letter codes like `CA`). A US buyer typing "California" may get an order-creation error. **ISSUE FOUND (I-4), NOT VERIFIED in practice.**

## 5. Visa and Mastercard Support

| Item | Status |
|---|---|
| Card brands accepted in guest checkout | Set by PayPal, not the site. Visa/Mastercard are generally accepted; Amex/Discover vary by merchant country. REQUIRES PAYPAL CONFIRMATION |
| Debit cards | Same as above. REQUIRES PAYPAL CONFIRMATION |
| Site-side brand restrictions | None in code. VERIFIED |
| Card data touching our servers | Never — cards are entered only on PayPal. VERIFIED (good for PCI scope) |

## 6. Mobile Checkout Assessment (code inspection only — no device tested)

| Item | Finding | Status |
|---|---|---|
| Responsive layout | Single column on mobile, two columns from `lg`. Form fields stack below `sm`. | VERIFIED (code) / NOT VERIFIED on device |
| Pay button visibility | A full-width native `<button>`, not a PayPal iframe, so no SDK rendering issues. | VERIFIED (code) |
| Redirect flow on iOS Safari / Android | Same-tab full-page redirect — no popups, so popup blockers and in-app browser issues don't apply. | VERIFIED (code) / NOT VERIFIED on device |
| Return URL | `/checkout/paypal/return?order=…&token=…` → capture → `/checkout/confirmation`. | VERIFIED (code) |
| Failure display | Return page shows the server error text; there is no "retry" button or link back to checkout. | ISSUE FOUND (minor, I-7) |
| Guest card option on mobile | PayPal-controlled. | NOT VERIFIED |

## 7. Sandbox Testing Results

**No sandbox tests were run.** Reasons:
- `.env.local` has `PAYPAL_MODE=live`, live credentials, and the live-outside-production override. Running the local server or any script would create **real live PayPal orders**, which this audit prohibits.
- No sandbox client ID/secret was available.
- Approving a payment requires an interactive browser session on PayPal, which I did not run.

| Test | Status |
|---|---|
| Order creation | NOT VERIFIED (logic reviewed — see §1) |
| Successful capture | NOT VERIFIED |
| Declined / failed payment | NOT VERIFIED |
| Duplicate payment protection | NOT VERIFIED by test; VERIFIED by code (§8) |
| Webhook handling | NOT VERIFIED |
| DB status updates | NOT VERIFIED by test; VERIFIED by code |

## 8. Security Assessment (code inspection)

| Check | Finding | Status |
|---|---|---|
| Client secret backend-only | Only read in `lib/paypal.ts` (server). No `NEXT_PUBLIC_PAYPAL*` variables. | VERIFIED |
| Credentials in frontend | None found. | VERIFIED |
| Webhook signature verification | Uses PayPal `verify-webhook-signature`; rejects when not `SUCCESS`; refuses if `PAYPAL_WEBHOOK_ID` is unset. Then **re-fetches the order from PayPal** instead of trusting the payload. | VERIFIED |
| Server-side amount validation | Prices recomputed server-side from the catalogue; capture checked for `COMPLETED`, exact amount, `USD`, and matching `custom_id`. | VERIFIED |
| Order paid only after verified capture | Capture route, webhook and reconcile all require `captureMatches` → `paid && amountOk`. Manual mark-paid is super-admin only, needs a transaction ID, and is audited. | VERIFIED |
| Duplicate capture / double fulfilment | `ORDER_ALREADY_CAPTURED` is handled; `markPaidOnce` uses a conditional update and a unique index, so only one caller fulfils and sends email. | VERIFIED |
| Capture endpoint abuse | Requires both our order ID and the matching PayPal order ID; payment state always comes from PayPal. | VERIFIED |
| Webhook coverage | Only `PAYMENT.CAPTURE.COMPLETED`. `DENIED`, `REFUNDED`, `REVERSED` (chargebacks) are ignored, so refunds and chargebacks don't update orders. | ISSUE FOUND (I-5) |
| Webhook verify uses re-serialised JSON | `req.json()` then `JSON.stringify` — usually accepted, but can fail verification on edge payloads. | NOT VERIFIED (low risk) |
| Shown vs. charged price | Checkout button shows a client-side subtotal; server reprices by detected region. They can differ, and the customer then sees a different amount on PayPal. Not exploitable for underpayment. | ISSUE FOUND (minor, I-6) |

## 9. Identified Issues

| ID | Severity | Issue | Status |
|---|---|---|---|
| I-1 | **High (operational)** | Local `.env.local` ran LIVE PayPal with an override. | **FIXED**: local set to sandbox, live keys commented out, override removed from code; live is now always refused outside production and on localhost |
| I-2 | High (business) | Card payment without a PayPal account depends entirely on PayPal showing the guest form to an **India-registered** merchant. The code requests it correctly, but nothing has been tested and nothing guarantees it. There is no fallback card method (no ACDC, Razorpay not wired). | REQUIRES PAYPAL CONFIRMATION |
| I-3 | Medium | India deliveries could start PayPal payments that cannot succeed. | **FIXED (blocked + explained)**. Razorpay is not wired: it needs keys and an INR pricing decision (see fixes report) |
| I-4 | Medium | Free-text state/postal values were sent to PayPal. | **FIXED**: country rules, US/CA/AU state dropdowns, postcode validation for 35+ countries, blank values omitted |
| I-5 | Medium | Webhook only handled COMPLETED. | **FIXED**: pending, denied, refunded (full/partial), reversed and disputes handled idempotently; paid is never downgraded |
| I-6 | Low | Displayed total vs. charged total. | NOT CHANGED (low risk; server price is authoritative) |
| I-7 | Low | No retry on return-page error. | **FIXED**: Back to checkout link added; pending review gets its own message |
| I-8 | Low | Pre-filled email may push existing PayPal users to log in instead of seeing the card form. | NOT VERIFIED |
| I-10 | **High** | Capture `PENDING` (PayPal holding funds, common for India accounts receiving USD) was marked **failed**. | **FIXED**: order kept pending with `paymentState=pending_review`; buyer told not to pay again |
| I-9 | Info | `PAYPAL_API_BASE_URL` is set in the env but unused. | VERIFIED |

## 10. Recommended Changes (for approval — nothing implemented)

1. **Before anything else:** add sandbox credentials locally and set `PAYPAL_MODE=sandbox`, and remove `PAYPAL_ALLOW_LIVE_OUTSIDE_PRODUCTION` from local. This is local only — do **not** touch production env, and do not copy local env to production.
2. **Ask PayPal India in writing:** (a) Is guest debit/credit card checkout enabled for this account with Orders v2 `landing_page: GUEST_CHECKOUT`? (b) For buyers in which countries (US, UK, DE, FR, EU)? (c) Which card brands and debit types are accepted? (d) Is ACDC available to this account? (e) Is 3DS applied automatically?
3. Run the sandbox test plan: guest card with US/UK/DE/FR sandbox cards, a decline card, cancel, double-reload of the return page, and the webhook simulator. Test on desktop, Android Chrome and iOS Safari.
4. Map US/CA state names to 2-letter codes, or switch to `GET_FROM_FILE`/`NO_SHIPPING` with our own address capture (fixes I-4).
5. Handle `PAYMENT.CAPTURE.DENIED/REFUNDED/REVERSED` in the webhook (I-5).
6. Either hide India at checkout or wire Razorpay for Indian buyers (I-3).
7. Use a server quote (`/api/cart/quote` exists) for the button amount (I-6), and add a retry link on the return-page error (I-7).
8. Optionally, if PayPal confirms availability: add the JS SDK "Debit or Credit Card" button or ACDC for a more reliable card path. This is a larger change and needs separate approval.

## 11. Production Readiness

| Area | Status |
|---|---|
| Payment security (secrets, verification, idempotency) | VERIFIED — solid |
| PayPal-account payments | Logic VERIFIED; live behaviour NOT VERIFIED here |
| Guest card payments for international buyers | REQUIRES PAYPAL CONFIRMATION + NOT VERIFIED |
| Sandbox test evidence | NOT VERIFIED (none exists) |
| Mobile | Code looks sound; NOT VERIFIED on devices |
| **Overall** | **Secure, but not proven for guest card payments.** Don't advertise "pay by card without PayPal" until PayPal confirms it and a sandbox and controlled live test show the card form. |

---

## Conclusion

**Can international customers currently pay directly using Visa/Mastercard without a PayPal account on our website?**

**PARTIALLY — the code is ready for it, but it is not confirmed.**

- **Confirmed by code:** the site uses the Orders API v2 redirect flow and explicitly requests PayPal's guest card form (`landing_page: GUEST_CHECKOUT`). Nothing in the code blocks guest checkout. Card data never touches our servers, and the paid status is set only after a verified capture.
- **Not confirmed:** whether PayPal actually shows the card form to US/UK/German/French buyers for this India-registered account. That is decided by PayPal, and "PayPal Account Optional = ON" alone does not guarantee it for an Orders v2 integration. No sandbox, live or device test has been performed.
- **Known gaps:** there is no alternative card path (no ACDC, Razorpay not connected); free-text state values may break checkout for some US addresses; Indian buyers likely cannot pay.

Waiting for your approval before any changes.
