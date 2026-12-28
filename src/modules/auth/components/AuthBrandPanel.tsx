import background from "../../../assets/auth_bg.jpg";
import logo from "../../../assets/logo_256.png";

const features = [
  "Send requests and inspect responses",
  "Organize requests in collections",
  "Environments with {{variables}}",
  "Import cURL and Postman collections",
  "Test MCP servers in MCP Lab",
  "Share work with your team",
];

/** Left pane of the sign-in screen: name, tagline and the top features. */
export function AuthBrandPanel() {
  return (
    <aside
      className="relative isolate flex h-full flex-col justify-between overflow-hidden bg-surface-low p-10"
      aria-hidden="true"
    >
      <img src={background} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover" />
      {/* Theme-colored overlay keeps the text contrast in both themes. */}
      <div className="absolute inset-0 -z-10 bg-surface-low/85" />
      <div className="flex flex-col items-start gap-3">
        <div className="font-headline text-2xl font-semibold text-primary">API Caffeine</div>
        <img src={logo} alt="" width={56} height={56} />
      </div>
      <div className="flex flex-col gap-4">
        <h2 className="font-headline text-4xl font-semibold">Send, inspect, repeat.</h2>
        <p className="text-on-surface-variant">Your collections and environments, on every computer.</p>
        <ul className="mt-4 flex flex-col items-start gap-2">
          {features.map((feature) => (
            <li
              key={feature}
              className="flex max-w-full items-center gap-2 rounded-full border border-outline-variant bg-surface-container px-4 py-1.5 text-sm"
            >
              <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-primary" />
              <span className="truncate">{feature}</span>
            </li>
          ))}
        </ul>
      </div>
      <div />
    </aside>
  );
}
