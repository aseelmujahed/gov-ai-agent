export function convertCurrency(amount: number, from: string, to: string): number {
const RATE = 4.4;

if (from === to) return amount;

if (from === "JOD" && to === "ILS") return amount * RATE;

throw new Error(`Unsupported conversion: ${from} -> ${to}`);
}

export function roundTo2Decimals(value: number): number {
return Math.round(value * 100) / 100;
}