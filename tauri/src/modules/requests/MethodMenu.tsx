import { ChevronDown } from "lucide-react";
import { DropdownMenu } from "radix-ui";

import { menuContentClass, menuItemClass } from "../../lib/ui/menu";
import { MethodPill } from "../../lib/ui/MethodPill";
import { httpMethods, type HttpMethod } from "./models";

export function MethodMenu({ method, onChange }: { method: HttpMethod; onChange: (method: HttpMethod) => void }) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label={`HTTP method: ${method}`}
          className="flex shrink-0 items-center rounded-tag p-1 hover:bg-surface-high"
        >
          <MethodPill method={method} />
          <ChevronDown size={18} aria-hidden className="text-on-surface-variant" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={4} className={menuContentClass}>
          {httpMethods.map((m) => (
            <DropdownMenu.Item key={m} className={menuItemClass} onSelect={() => onChange(m)}>
              <MethodPill method={m} />
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
