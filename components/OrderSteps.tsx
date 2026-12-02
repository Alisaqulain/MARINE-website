import { Check } from "lucide-react";

export type StepOrder = {
  status: string;
  createdAt?: string;
  paidAt?: string;
  tracking?: { trackingNumber?: string; stage?: string; updatedAt?: string };
  closed?: { kind: "cancelled" | "refunded"; at: string };
};

function when(iso?: string) {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

/** Order placed → Payment confirmed → Packed → Shipped → Delivered, plus a Cancelled / Refunded banner. */
export function OrderSteps({ order }: { order: StepOrder }) {
  const paid = order.status === "paid";
  const stage = order.tracking?.stage ?? "";
  const shipped = paid && (Boolean(order.tracking?.trackingNumber) || ["in_transit", "out_for_delivery", "delivered"].includes(stage));
  const delivered = paid && stage === "delivered";
  const packed = paid && (shipped || stage === "processing");
  const steps = [
    { label: "Order placed", done: true, at: when(order.createdAt) },
    { label: "Payment confirmed", done: paid, at: when(order.paidAt) },
    { label: "Packed", done: packed, at: "" },
    { label: "Shipped", done: shipped, at: "" },
    { label: "Delivered", done: delivered, at: delivered ? when(order.tracking?.updatedAt) : "" },
  ];
  const closed = order.closed;
  return (
    <div>
      {closed ? (
        <p className={`mb-4 rounded-xl px-4 py-2.5 text-sm font-semibold ${closed.kind === "refunded" ? "bg-purple-50 text-purple-800" : "bg-red-50 text-red-700"}`}>
          {closed.kind === "refunded"
            ? `💸 Refunded on ${when(closed.at)}. It usually reaches your account in 5–7 working days.`
            : `✕ Cancelled on ${when(closed.at)}.`}
        </p>
      ) : null}
      <ol className="grid grid-cols-5 gap-1">
        {steps.map((s, i) => (
          <li key={s.label} className="relative flex flex-col items-center text-center">
            {i > 0 ? <span className={`absolute right-1/2 top-4 h-1 w-full -translate-y-1/2 rounded ${s.done ? "bg-emerald-500" : "bg-[#e5e7eb]"}`} aria-hidden /> : null}
            <span
              className={`relative z-10 flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold ${
                s.done ? "bg-emerald-500 text-white" : "bg-[#e5e7eb] text-navy-500"
              }`}
            >
              {s.done ? <Check className="h-4 w-4" /> : i + 1}
            </span>
            <span className={`mt-1.5 text-[11px] leading-tight sm:text-xs ${s.done ? "font-semibold text-navy-900" : "text-navy-500"}`}>{s.label}</span>
            {s.at ? <span className="text-[10px] text-navy-500 sm:text-[11px]">{s.at}</span> : null}
          </li>
        ))}
      </ol>
    </div>
  );
}
