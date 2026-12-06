"use client";

// Prices on the website. The real price is always in USD (what is charged);
// in another currency an estimate is added: "$1,450 ≈ €1,330".
import { useEffect, useSyncExternalStore } from "react";
import { formatPrice } from "@/lib/trips";
import { CURRENCIES, CURRENCY_NAMES, guessCurrency, useCurrencyStore, type Currency } from "@/store/currencyStore";

let ratesRequested = false;
const noSubscribe = () => () => {};

// The visitor's currency (guessed the first time) and its live rate
export function useCurrency() {
  const chosen = useCurrencyStore((s) => s.currency);
  const rates = useCurrencyStore((s) => s.rates);
  const loadRates = useCurrencyStore((s) => s.loadRates);
  useEffect(() => {
    if (ratesRequested) return;
    ratesRequested = true;
    loadRates();
  }, [loadRates]);

  // USD while rendering on the server: the visitor's currency is only known in the browser
  const inBrowser = useSyncExternalStore(noSubscribe, () => true, () => false);
  const currency: Currency = inBrowser ? (chosen ?? guessCurrency()) : "USD";
  const rate = rates[currency];
  return { currency, rate: rate ?? null };
}

// "$1,450"
export const usd = (n: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);

// "€1,330", "RWF 2,031,000"
export function inCurrency(n: number, currency: Currency, rate: number) {
  const value = n * rate;
  // Large currencies are rounded to look like real prices
  const rounded = currency === "RWF" || currency === "KES" ? Math.round(value / 100) * 100 : Math.round(value);
  return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 0 }).format(rounded);
}

// "$1,450" + " ≈ €1,330" (the estimate is hidden for USD, or before the rates load)
export function Money({ usd: amount, className = "", approxClassName = "" }: { usd: number; className?: string; approxClassName?: string }) {
  const { currency, rate } = useCurrency();
  return (
    <span className={className}>
      {usd(amount)}
      {currency !== "USD" && rate && (
        <span className={`ml-1.5 text-[0.75em] font-normal opacity-60 whitespace-nowrap ${approxClassName}`} title={`Estimate in ${CURRENCY_NAMES[currency]}, at today's rate. You pay in US dollars.`}>
          ≈ {inCurrency(amount, currency, rate)}
        </span>
      )}
    </span>
  );
}

// The visitor's estimate of a price set in another currency: "≈ €69" (null when not needed)
function useEstimate(amount: number, currency: string) {
  const { currency: visitor, rate: visitorRate } = useCurrency();
  const ownRate = useCurrencyStore((s) => s.rates[currency as Currency]);
  const text = visitor !== currency && ownRate && visitorRate ? inCurrency(amount / ownRate, visitor, visitorRate) : null;
  return { text, visitor };
}

// A price in its own currency (Admin > Trips: "RWF 100,000"), plus an estimate in the
// visitor's currency when it is another one and both rates are known: "RWF 100,000 ≈ $69"
export function TripMoney({
  amount,
  currency,
  className = "",
  approxClassName = "",
}: {
  amount: number;
  currency: string;
  className?: string;
  approxClassName?: string;
}) {
  const { text: estimate, visitor } = useEstimate(amount, currency);
  return (
    <span className={className}>
      {formatPrice(amount, currency)}
      {estimate && (
        <span className={`ml-1.5 text-[0.75em] font-normal opacity-60 whitespace-nowrap ${approxClassName}`} title={`Estimate in ${CURRENCY_NAMES[visitor]}, at today's rate.`}>
          ≈ {estimate}
        </span>
      )}
    </span>
  );
}

// "RWF 100,000" -> { symbol: "RWF", number: "100,000" }, "$1,450" -> { symbol: "$", number: "1,450" }
function priceParts(amount: number, currency: string) {
  const digits = Number.isInteger(amount) ? 0 : 2;
  try {
    const parts = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).formatToParts(amount);
    return {
      symbol: parts.filter((p) => p.type === "currency").map((p) => p.value).join(""),
      number: parts.filter((p) => p.type !== "currency" && p.type !== "literal").map((p) => p.value).join(""),
    };
  } catch {
    return { symbol: currency, number: amount.toLocaleString("en-US") };
  }
}

// The one look of a trip price on the website, everywhere. Calm and consistent:
//
//   FROM                       label: small caps, gold
//   RWF 450,000                currency code quiet and on the baseline, number in the serif
//   per person · ≈ $310        one muted line: unit and the visitor's estimate
//
// Discounted: "RWF 500,000  −10%" above, the old price struck through.
// tone: "light" on white / cream backgrounds, "dark" on the deep green ones.
const PRICE_SIZES = {
  sm: { number: "text-lg", symbol: "text-[0.65rem]", meta: "text-[11px]" },
  md: { number: "text-[1.75rem]", symbol: "text-xs", meta: "text-xs" },
  lg: { number: "text-4xl sm:text-[2.6rem]", symbol: "text-sm", meta: "text-[13px]" },
} as const;

export function PriceTag({
  amount,
  currency,
  label,
  unit,
  was,
  percentOff,
  size = "md",
  tone = "light",
  align = "start",
  estimate = true,
  className = "",
}: {
  amount: number;
  currency: string;
  label?: string; // e.g. "From"
  unit?: string | null;
  was?: number; // the price before the discount
  percentOff?: number;
  size?: keyof typeof PRICE_SIZES;
  tone?: "light" | "dark";
  align?: "start" | "end";
  estimate?: boolean; // false: no "≈ €69" (tight spots)
  className?: string;
}) {
  const { symbol, number } = priceParts(amount, currency);
  const { text: approx, visitor } = useEstimate(amount, currency);
  const s = PRICE_SIZES[size];
  const dark = tone === "dark";
  const discounted = was != null && was > amount;
  const meta = [unit, estimate && approx ? `≈ ${approx}` : null].filter(Boolean);
  const justify = align === "end" ? "justify-end text-right" : "";

  const c = dark
    ? { label: "text-[#c5a86d]", symbol: "text-white/55", number: "text-white", meta: "text-white/55", was: "text-white/40" }
    : { label: "text-[#b28236]", symbol: "text-[#0a1811]/50", number: "text-[#0a1811]", meta: "text-neutral-500", was: "text-neutral-400" };

  return (
    <div className={`${align === "end" ? "text-right" : ""} ${className}`}>
      {label && <p className={`mb-1.5 text-[10px] font-semibold uppercase tracking-[0.22em] ${c.label}`}>{label}</p>}
      {discounted && (
        <p className={`mb-1 flex items-center gap-2.5 ${justify}`}>
          <span className={`text-sm tabular-nums line-through ${c.was}`}>{formatPrice(was, currency)}</span>
          {percentOff ? (
            <span className="rounded border border-[#c5a86d]/60 px-1.5 py-px text-[10px] font-semibold tracking-[0.08em] text-[#b28236]">
              −{percentOff}%
            </span>
          ) : null}
        </p>
      )}
      <p className={`flex items-baseline gap-1.5 leading-none ${justify}`}>
        <span className={`font-sans font-semibold tracking-[0.08em] ${s.symbol} ${c.symbol}`}>{symbol}</span>
        <span className={`font-serif font-semibold tracking-tight tabular-nums ${s.number} ${c.number}`}>{number}</span>
      </p>
      {meta.length > 0 && (
        <p
          className={`mt-1.5 ${s.meta} ${c.meta}`}
          title={approx ? `Estimate in ${CURRENCY_NAMES[visitor]}, at today's rate.` : undefined}
        >
          {meta.join("  ·  ")}
        </p>
      )}
    </div>
  );
}

// Plain text version, for button labels: "$1,450 (≈ €1,330)"
export function useMoneyText() {
  const { currency, rate } = useCurrency();
  return (amount: number) =>
    currency !== "USD" && rate ? `${usd(amount)} (≈ ${inCurrency(amount, currency, rate)})` : usd(amount);
}

// A small select: "USD $", "EUR €"…
// compact: only the code ("EUR") in the closed menu, for the desktop navbar
export function CurrencyPicker({ className = "", dark = false, compact = false }: { className?: string; dark?: boolean; compact?: boolean }) {
  const { currency } = useCurrency();
  const setCurrency = useCurrencyStore((s) => s.setCurrency);
  return (
    <select
      aria-label="Currency"
      value={currency}
      onChange={(e) => setCurrency(e.target.value as Currency)}
      className={`rounded-full border px-3 py-1.5 text-xs font-semibold outline-none cursor-pointer ${
        dark ? "border-white/20 bg-white/10 text-white [&>option]:text-[#0a120b]" : "border-[#0a120b]/15 bg-white text-[#0a120b]"
      } ${className}`}
    >
      {CURRENCIES.map((c) => (
        <option key={c} value={c} title={CURRENCY_NAMES[c]}>
          {compact ? c : `${c} · ${CURRENCY_NAMES[c]}`}
        </option>
      ))}
    </select>
  );
}
