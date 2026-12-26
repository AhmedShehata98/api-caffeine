import { CloudOff, RefreshCw, WifiOff, type LucideIcon } from "lucide-react";
import {
  addTransitionType,
  startTransition,
  useLayoutEffect,
  useState,
  ViewTransition,
  type ReactNode,
} from "react";

import { filledButtonClass } from "../components/buttons";
import { CircularProgress } from "../components/Progress";
import {
  recheckConnection,
  useSettingsStore,
} from "../modules/settings/settings";
import { NavRail } from "./nav-rail/components/NavRail";

type Blocked = "offline" | "serviceDown";

interface View {
  icon: LucideIcon;
  /** Tint of the icon circle. */
  tone: string;
  title: string;
  body: string;
}

const views: Record<Blocked, View> = {
  offline: {
    icon: WifiOff,
    tone: "bg-surface-high text-on-surface-variant",
    title: "You're offline",
    body: "Check your connection. We'll reconnect automatically.",
  },
  serviceDown: {
    icon: CloudOff,
    tone: "bg-status-4xx/20 text-status-4xx",
    title: "Can't reach API Caffeine servers",
    body: "Your internet works, but our backend isn't responding.",
  },
};

/**
 * What blocks the app: no internet, or the internet works but Supabase does not
 * answer. `supabaseUp` stays null until the first check, so a slow start is not a failure.
 */
function useBlocked(): Blocked | null {
  return useSettingsStore((s) => {
    if (!s.networkOnline) return "offline";
    return s.supabaseUp === false ? "serviceDown" : null;
  });
}

/** The same class pair as a page change in AppShell (material.css): it rises 56 px on the spring and fades. */
const screenMotion = "page page-down";

/**
 * What to draw, one React Transition behind the store. The store commits synchronously, and
 * `<ViewTransition>` only animates a Transition, so the change is held back here until ours runs.
 */
function useShownBlocked(blocked: Blocked | null) {
  const [shown, setShown] = useState(blocked);
  useLayoutEffect(() => {
    if (shown === blocked) return;
    document.activeViewTransition?.skipTransition();
    startTransition(() => {
      addTransitionType("connectivity");
      setShown(blocked);
    });
  }, [shown, blocked]);
  return shown;
}

/**
 * Replaces the whole app with a full-screen notice while there is no connection.
 * It sits above the session gate, so a signed-out user sees it instead of the sign-in
 * page. The children stay mounted but hidden: open tabs and unsaved edits survive.
 * The notice slides in and out like a page; switching between the two notices animates too.
 */
export function ConnectivityGate({ children }: { children: ReactNode }) {
  const shown = useShownBlocked(useBlocked());
  return (
    <>
      <div hidden={shown !== null} className="h-full">
        {children}
      </div>
      {shown ? (
        <ViewTransition key={shown} default="none" enter={screenMotion} exit={screenMotion}>
          <ConnectivityScreen kind={shown} />
        </ViewTransition>
      ) : null}
    </>
  );
}

function ConnectivityScreen({ kind }: { kind: Blocked }) {
  const { icon: Icon, tone, title, body } = views[kind];
  const [checking, setChecking] = useState(false);

  const tryAgain = async () => {
    setChecking(true);
    try {
      await recheckConnection();
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="flex h-full">
      <NavRail disabled />
      <main className="flex min-w-0 flex-1 items-center justify-center p-8">
        <div className="flex max-w-md flex-col items-center gap-6 text-center">
          <span
            aria-hidden
            className={`flex size-24 items-center justify-center rounded-full ${tone}`}
          >
            <Icon size={48} />
          </span>
          <div className="flex flex-col items-center gap-2">
            <h1 className="font-headline text-headline-s whitespace-nowrap">{title}</h1>
            <p className="text-sm text-on-surface-variant">{body}</p>
          </div>
          <button
            type="button"
            className={filledButtonClass}
            disabled={checking}
            onClick={() => void tryAgain()}
          >
            <RefreshCw size={18} aria-hidden />
            Try again
          </button>
          <p
            role="status"
            className="flex items-center gap-2 text-xs text-on-surface-variant"
          >
            {checking ? (
              <>
                <CircularProgress label="Checking connection" size={14} />
                <span aria-hidden>Checking…</span>
              </>
            ) : (
              "We check again automatically."
            )}
          </p>
          <p className="text-xs text-on-surface-variant">
            Your open work stays on this device.
          </p>
        </div>
      </main>
    </div>
  );
}
