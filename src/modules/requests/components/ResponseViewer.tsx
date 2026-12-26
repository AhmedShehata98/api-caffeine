import { useNavigate } from "@tanstack/react-router";
import { CircleAlert, Send } from "lucide-react";
import { useEffect, useState } from "react";

import { NoticeBanner } from "../../../components/NoticeBanner";
import { textButtonClass } from "../../../components/buttons";
import { CircularProgress } from "../../../components/Progress";
import { environmentsPath } from "../../environments/environments";
import { useCurrentProject } from "../../project/project";
import { ResponseResultView } from "./ResponseResultView";
import { isMissingSecret } from "../services/responseFormat";
import { cancelActiveRequest, sendActiveRequest } from "../services/send";
import type { SendState } from "../services/models";

function Message({ icon, children }: { icon: "send" | "error"; children: React.ReactNode }) {
  const Icon = icon === "send" ? Send : CircleAlert;
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-4 text-center text-sm">
      <div className="flex size-14 items-center justify-center rounded-card bg-surface-container">
        <Icon size={28} aria-hidden className={icon === "error" ? "text-error" : "text-primary"} />
      </div>
      {children}
    </div>
  );
}

/** Spinner that waits 150 ms first, so a fast response does not flash it. */
function DelayedProgress() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), 150);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="h-9">
      {visible ? (
        <CircularProgress label="Sending request" />
      ) : null}
    </div>
  );
}

/** Idle, sending, failed and the response. Port of `ResponseViewer`. */
export function ResponseViewer({ state, currentSchema }: { state: SendState; currentSchema: string }) {
  const navigate = useNavigate();
  const projectId = useCurrentProject().data?.id;

  if (state.kind === "idle") {
    return (
      <Message icon="send">
        <p>Send a request to see the response.</p>
        <p className="text-xs text-on-surface-variant">Press Ctrl+Enter to send</p>
      </Message>
    );
  }
  if (state.kind === "loading") {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3">
        <DelayedProgress />
        <p className="text-sm">Sending…</p>
        <button type="button" onClick={cancelActiveRequest} className={textButtonClass}>
          Cancel
        </button>
      </div>
    );
  }
  if (state.kind === "failed") {
    if (isMissingSecret(state.failure.message)) {
      return (
        <div className="p-4">
          <NoticeBanner
            tone="warning"
            message={state.failure.message}
            actionLabel="Open Environments"
            onAction={() => void navigate({ to: environmentsPath })}
          />
        </div>
      );
    }
    return (
      <Message icon="error">
        <p className="text-title-m">Request failed</p>
        <p role="alert">{state.failure.message}</p>
        <button
          type="button"
          onClick={() => projectId && void sendActiveRequest(projectId)}
          className={textButtonClass}
        >
          Retry
        </button>
      </Message>
    );
  }
  return (
    <ResponseResultView
      key={state.response.bodyId}
      response={state.response}
      schemaSource={state.schemaSource}
      currentSchema={currentSchema}
    />
  );
}
