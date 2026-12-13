/** December 13: how a checkout price reads ("$1,500", "$147 a month for 6 months", "$147 a month"). Safe in the browser. */
export const dollars = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
export const priceLine = (l: { kind: string; amount_cents: number; payments: number | null }) =>
  l.kind === "once" ? dollars(l.amount_cents) : `${dollars(l.amount_cents)} a month${l.payments ? ` for ${l.payments} months` : ""}`;
