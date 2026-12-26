import { showFailure } from "../../../components/toast/toast";
import { installUpdate } from "../store/updates";

/** Installs the ready update and says when that fails. */
export async function installOrReport(confirmLeaving: () => Promise<boolean>): Promise<void> {
  const result = await installUpdate(confirmLeaving);
  if (!result.ok) showFailure(result.failure);
}
