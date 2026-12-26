import { create } from "zustand";

export interface SaveRequestChoice {
  name: string;
  collectionId: string | null;
  newCollectionName: string | null;
}

interface SaveDialogState {
  request: { initialName: string; initialCollectionId: string | null; resolve: (choice: SaveRequestChoice | null) => void } | null;
}

export const useSaveDialog = create<SaveDialogState>(() => ({ request: null }));

export const askSaveChoice = (initialName: string, initialCollectionId: string | null) =>
  new Promise<SaveRequestChoice | null>((resolve) => {
    useSaveDialog.setState({
      request: {
        initialName,
        initialCollectionId,
        resolve: (choice) => {
          useSaveDialog.setState({ request: null });
          resolve(choice);
        },
      },
    });
  });
