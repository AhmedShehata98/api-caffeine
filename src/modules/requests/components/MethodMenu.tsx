import { Check, ChevronDown } from "lucide-react";
import { DropdownMenu } from "radix-ui";

import { menuContentClass, menuItemClass } from "../../../components/menu";
import { MethodPill } from "../../../components/MethodPill";
import { type HttpMethod } from "../services/models";
import { httpMethods } from "../constants/httpMethods";

export function MethodMenu({ method, onChange }: { method: HttpMethod; onChange: (method: HttpMethod) => void }) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label={`HTTP method: ${method}`}
          className="state-layer flex h-10 shrink-0 items-center gap-1 rounded-card px-2"
        >
          <MethodPill method={method} />
          <ChevronDown size={18} aria-hidden className="text-on-surface-variant" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={4} className={menuContentClass}>
          {httpMethods.map((m) => (
            <DropdownMenu.Item key={m} data-current={m === method} className={menuItemClass} onSelect={() => onChange(m)}>
              <MethodPill method={m} />
              {m === method ? <Check size={18} aria-hidden className="ml-auto" /> : null}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
