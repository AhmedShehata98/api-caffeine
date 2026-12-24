import type { ReactNode } from "react";

/** One titled card on the Settings screen. */
export function SettingsGroup({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-card bg-surface-container p-4">
      <div>
        <h2 className="text-title-m">{title}</h2>
        <p className="mt-1 text-xs text-on-surface-variant">{subtitle}</p>
      </div>
      {children}
    </section>
  );
}
