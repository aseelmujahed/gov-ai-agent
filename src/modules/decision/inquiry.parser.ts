// decision/inquiry.parser.ts

export type InquiryType = "PRICE" | "DOCUMENTS" | "BOTH" | null;

const PRICE_KEYWORDS = [
  "سعر",
  "السعر",
  "كم",
  "كم بتكلف",
  "تكلفة",
  "رسوم",
  // English
  "price",
  "cost",
  "how much",
  "fee",
  "fees",
];

const DOCUMENTS_KEYWORDS = [
  "مستندات",
  "المستندات",
  "اوراق",
  "أوراق",
  "شو لازم",
  "شو اجيب",
  "الوثائق",
  // English
  "documents",
  "what documents",
  "required documents",
  "papers",
  "documents required",
];

const BOTH_KEYWORDS = [
  "الاثنين",
  "الاثنان",
  "الكل",
  "كلشي",
  "الثنين",
  "اثنينهم",
  "النوعين",
  "الجهتين",
  "جهتين",
  "التنين",
  "الإتنين",
  "الأثنين",
  "االتنين",
  "both",
  "all",
  "two",
  "everything",
  "السعر والمستندات", 
  "تنين"
];

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[؟?!.،,]/g, "")
    .trim();
}

export function parseInquiryType(text: string): InquiryType {
  const t = normalize(text);

  if (BOTH_KEYWORDS.some((k) => t.includes(k))) {
    return "BOTH";
  }

  if (PRICE_KEYWORDS.some((k) => t.includes(k))) {
    return "PRICE";
  }

  if (DOCUMENTS_KEYWORDS.some((k) => t.includes(k))) {
    return "DOCUMENTS";
  }

  return null;
}
