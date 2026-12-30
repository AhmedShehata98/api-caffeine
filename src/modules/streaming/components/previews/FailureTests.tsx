import { Unplug } from "lucide-react";
import { DropdownMenu } from "radix-ui";

import { smallTonalButtonClass } from "../styles";
import { askConfirm } from "../../../../components/dialog/dialogs";
import { menuContentClass, menuItemClass } from "../../../../components/menu";
import type { FailureTest } from "../../services/failureTests";

interface Props {
  tests: FailureTest[];
  /** The name of the active environment when it is marked production. */
  production: string | null;
}

/** Breaks a live connection on purpose, to see how the server takes it (S13). */
export function FailureTests({ tests, production }: Props) {
  const choose = async (test: FailureTest) => {
    const agreed =
      production === null ||
      (await askConfirm({
        title: "Test a failure on production?",
        message: `"${production}" is marked as production. ${test.label}: ${test.detail}.`,
        confirmLabel: "Run the test",
        destructive: true,
      }));
    if (agreed) test.run();
  };

  return (
    <div className="flex shrink-0 justify-center px-3 py-2">
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <button type="button" className={smallTonalButtonClass}>
            <Unplug size={16} aria-hidden /> Test a failure
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content side="top" sideOffset={4} className={menuContentClass}>
            {tests.map((test) => (
              <DropdownMenu.Item key={test.label} className={menuItemClass} onSelect={() => void choose(test)}>
                <span className="flex max-w-80 flex-col">
                  <span className="truncate">{test.label}</span>
                  <span className="text-xs text-on-surface-variant">{test.detail}</span>
                </span>
              </DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );
}
