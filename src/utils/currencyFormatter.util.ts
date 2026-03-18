import { convertCurrency } from "./currency.util";
import { roundToNearestHalf } from "./rounding.util";

export function formatCurrencyILS(amount: number, currency: string = "JOD"): string {
  const amountILS = convertCurrency(amount, currency, "ILS");
  const value = roundToNearestHalf(amountILS);

  if (value % 1 === 0.5) {
    return `${Math.floor(value)} ونص شيكل`;
  }

  return `${value} شيكل`;
}