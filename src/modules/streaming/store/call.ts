import { create } from "zustand";

/** Whether this computer's camera or microphone is on, for the signs that say so. */
export const useCameraOn = create<{ on: boolean }>(() => ({ on: false }));
