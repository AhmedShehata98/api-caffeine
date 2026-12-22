import { create } from "zustand";

interface ImportDialogState {
  open: boolean;
}

export const useImportDialog = create<ImportDialogState>(() => ({ open: false }));

/** Opens the Import dialog: paste a cURL command or choose a Postman file. */
export const openImportDialog = () => useImportDialog.setState({ open: true });
export const closeImportDialog = () => useImportDialog.setState({ open: false });
