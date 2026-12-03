const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

export const money = (n: number) => usd.format(n);
export const pct = (ratio: number) => `${Math.round(ratio * 100)}%`;
export const num = (n: number) => n.toLocaleString("en-US");

/** Dates are stored as UTC midnight; always render in UTC so they never shift a day. */
export const fmtDate = (d: Date) =>
  d.toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" });

export const dateInput = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "");

export const titleCase = (s: string) =>
  s
    .toLowerCase()
    .split(/[_\s]+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
