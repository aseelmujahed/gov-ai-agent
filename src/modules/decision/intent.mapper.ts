// src/decision/intent.mapper.ts

import { UserIntent } from "./conversation.state";

export function mapRasaIntent(name: string): UserIntent {
  switch (name) {
    case "book_appointment":
      return "BOOK_APPOINTMENT";
    case "ask_information":
      return "INQUIRY";
    case "modify_appointment":
      return "MODIFY_APPOINTMENT";
    case "cancel_appointment":
      return "CANCEL_APPOINTMENT";
    case "greet":
      return "GREET";
    case "thanks":
      return "THANKS";
    default:
      return "UNKNOWN";
  }
}
