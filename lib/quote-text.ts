import { formatPrice } from "./format";

/**
 * The exact text customer relations pastes into Clientbook.
 * The price is the jeweler's price, printed as-is.
 */
export function clientbookQuoteText(args: {
  firstName: string;
  workOrderNumber: string;
  title: string;
  price: string;
  scope: string;
  turnaround: string;
  version: number;
}): string {
  return [
    `Hi ${args.firstName}, here is your quote from Martin's Jewelry for your ${args.title.toLowerCase()} (#${args.workOrderNumber}${args.version > 1 ? ", revised" : ""}).`,
    ``,
    `Work: ${args.scope}`,
    `Price: ${formatPrice(args.price)}`,
    `Turnaround: ${args.turnaround}`,
    ``,
    `Just reply here to approve, or let us know if you have any questions.`,
  ].join("\n");
}
