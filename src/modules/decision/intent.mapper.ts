// src/decision/intent.mapper.ts

import { UserIntent } from "./conversation.state";

export function mapRasaIntent(name: string): UserIntent {
  switch (name) {
    case "book_appointment":
      return "BOOK_APPOINTMENT";
    case "inquiry":
      return "INQUIRY";
    case "modify_appointment":
      return "MODIFY_APPOINTMENT";
    case "cancel_appointment":
      return "CANCEL_APPOINTMENT";
    default:
      return "UNKNOWN";
  }
}
