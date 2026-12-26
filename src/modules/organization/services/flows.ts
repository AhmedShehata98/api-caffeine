import { showFailure } from "../../../components/toast/toast";
import { askName } from "../../../components/dialog/dialogs";
import { confirmProjectSwitch } from "../../../lib/workspace";
import type { Result } from "../../../lib/ipc/result";
import { organizationController } from "./controller";
import type { Organization } from "./models";

const report = (result: Result<unknown>) => {
  if (!result.ok) showFailure(result.failure);
};

/** "New organization…": ask for a name, let tabs close, create and open it. */
export async function startCreateOrganization(): Promise<void> {
  const name = await askName({ title: "New organization", confirmLabel: "Create", label: "Organization name" });
  if (name === null) return;
  if (!(await confirmProjectSwitch())) return;
  report(await organizationController.create(name));
}

export async function startConvertOrganization(org: Organization): Promise<void> {
  const name = await askName({
    title: "Convert to a company organization",
    confirmLabel: "Convert",
    label: "Company name",
    initialValue: org.name,
  });
  if (name === null) return;
  report(await organizationController.convertToCompany(org.id, name));
}

export { report as reportResult };
