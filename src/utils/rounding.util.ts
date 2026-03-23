export function roundToNearestHalf(value: number): number {
return Math.round(value * 2) / 2;
}

export function customRound(value: number): number {
  const integerPart = Math.floor(value);
  const decimalPart = value - integerPart;

  if (decimalPart < 0.5) return integerPart;
  if (decimalPart === 0.5) return integerPart + 0.5;

  return Math.ceil(value);
}