import { TriangleAlert } from "lucide-react";

import { Avatar } from "../Avatar";
import { deliveryLimitMs, type Delivery } from "../../services/delivery";

const duration = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);

function words(delivery: Delivery, name: string): string {
  switch (delivery.state) {
    case "delivered":
      return `${duration(delivery.ms)}${delivery.ms > deliveryLimitMs ? ", late" : ""}`;
    case "waiting":
      return `Waiting for ${name}`;
    case "missed":
      return `Not received by ${name}`;
    case "offline":
      return `${name} was offline`;
    case "unknown":
      return `Cannot tell if ${name} got it: no ID came back`;
  }
}

/** Under an own message: what became of it for each of the others. */
export function DeliveryLine({ deliveries, names }: { deliveries: Delivery[]; names: string[] }) {
  return (
    <ul aria-label="Delivery" className="flex flex-wrap justify-end gap-x-3 self-end px-1.5 text-[0.6875rem] leading-4 tabular-nums text-on-surface-variant">
      {deliveries.map((delivery) => (
        <li key={delivery.participant} className="flex items-center gap-1">
          {delivery.state === "missed" ? (
            <TriangleAlert size={12} className="shrink-0 text-error" aria-hidden />
          ) : (
            <Avatar name={names[delivery.participant] ?? `User ${delivery.participant + 1}`} index={delivery.participant} size={16} />
          )}
          {/* The avatar says who; the name is for a screen reader. */}
          {delivery.state === "delivered" ? <span className="sr-only">{names[delivery.participant] ?? `User ${delivery.participant + 1}`}</span> : null}
          {words(delivery, names[delivery.participant] ?? `User ${delivery.participant + 1}`)}
        </li>
      ))}
    </ul>
  );
}
