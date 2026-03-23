import { customRound } from "./rounding.util";

export function formatCurrencyILS(amount: number, currency: string = "ILS"): string {
const amountILS = amount;
  const value = customRound(amountILS);

  if (value % 1 === 0.5) {
    return `${Math.floor(value)} ونص شيكل`;
  }

  return `${value} شيكل`;
}