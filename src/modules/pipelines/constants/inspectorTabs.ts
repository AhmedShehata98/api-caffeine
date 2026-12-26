

export const inspectorTabs = ["config", "inputs", "outputs", "tests", "advanced"] as const;

export type InspectorTab = (typeof inspectorTabs)[number];
