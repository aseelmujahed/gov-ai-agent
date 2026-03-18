import { roundToNearestHalf } from "./rounding.util";

export function formatCurrencyForVoice(
amount: number,
currency: string,
lang: string = "ar"
): string {
const value = roundToNearestHalf(amount);

if (lang === "ar") {
const currencyLabel =
currency === "ILS" ? "شيكل" :
currency === "JOD" ? "دينار" :
currency;

if (value % 1 === 0.5) {
  return `${Math.floor(value)} ونص ${currencyLabel}`;
}

return `${value} ${currencyLabel}`;
}

return `${value} ${currency}`;
}