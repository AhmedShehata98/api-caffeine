import { TriangleAlert } from "lucide-react";
import { useEffect, useRef } from "react";

import { SelectField, TextField } from "../../../../components/TextField";
import { Switch } from "../../../../components/Switch";
import { textAreaClass } from "../../../../components/forms";
import { KeyValueTable } from "../../../requests/requests";
import { llmApiLabels, llmProvider, llmProviders } from "../../constants/llmProviders";
import type { ConnectionDraft } from "../../services/models";
import { chatUrl } from "../../services/llm/endpoint";
import { keyOf, withKey, withProvider } from "../../services/llm/draft";
import { efforts, parseExtra, type LlmOptions } from "../../services/llm/options";
import { allowModels } from "../../store/chats";
import type { OpenConnection } from "../../store/drafts";
import { ConnectedButtonGroup } from "../ConnectedButtonGroup";
import { headerSecrets } from "../setup/headerSecrets";
import { SetupSection } from "../setup/SetupSection";
import { Sheet } from "../setup/Sheet";
import { segmentedListClass } from "../styles";
import { ModelPicker } from "./ModelPicker";

const onThisComputer = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])([:/]|$)/i;

interface Props {
  open: OpenConnection;
  saveBlocked: string | null;
  onChange: (change: (draft: ConnectionDraft) => ConnectionDraft) => void;
  /** Counts the requests to show the key; each one focuses its field. */
  revealKey: number;
  /** Counts the requests to show the answer settings. */
  revealAnswer: number;
}

const optionalNumber = (text: string): number | null => {
  const value = Number(text);
  return text.trim() === "" || !Number.isFinite(value) || value < 0 ? null : value;
};

export function LlmSetup({ open, saveBlocked, onChange, revealKey, revealAnswer }: Props) {
  const { draft, missing, id } = open;
  const options = draft.llm;
  const keyField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (revealKey > 0) keyField.current?.focus();
  }, [revealKey]);
  if (!options) return null;

  const provider = llmProvider(options.provider);
  const { url, auth, headers } = draft.request;
  const set = (change: Partial<LlmOptions>) =>
    onChange((d) => (d.llm ? { ...d, llm: { ...d.llm, ...change } } : d));
  /** Changes what the list of models depends on. */
  const aim = (change: (draft: ConnectionDraft) => ConnectionDraft) => {
    onChange(change);
    allowModels(id);
  };
  const { secrets, setHeaders } = headerSecrets(draft, missing, onChange);
  const key = keyOf(auth);
  const extra = parseExtra(options.extra);
  const keyMissing = missing.some((name) => name.startsWith("auth."));
  const exposed = key !== "" && /^http:\/\//i.test(url.trim()) && !onThisComputer.test(url.trim());
  const answer = [
    options.temperature === null ? null : `temperature ${options.temperature}`,
    options.maxTokens === null ? null : `${options.maxTokens} tokens`,
    options.effort === null ? null : `${options.effort} effort`,
    options.showReasoning ? "reasoning shown" : null,
  ].filter(Boolean);

  return (
    <Sheet title="Set up">
      <div className="flex flex-col gap-3 px-3 pb-3">
        {saveBlocked === null ? null : <p className="text-xs text-on-surface-variant">{saveBlocked}</p>}
        <SelectField
          label="Provider"
          value={options.provider}
          onChange={(e) => {
            const next = llmProviders.find((p) => p.id === e.target.value)?.id;
            if (next) aim((d) => withProvider(d, { provider: next }));
          }}
        >
          {llmProviders
            .filter((p) => p.group !== null || p.id === options.provider)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </SelectField>
        {provider.apis.length > 1 ? (
          <ConnectedButtonGroup
            label="API format"
            fill
            value={options.api}
            options={provider.apis.map((api) => ({ value: api, label: llmApiLabels[api] }))}
            onChange={(api) => aim((d) => withProvider(d, { provider: options.provider, api }))}
          />
        ) : null}
        {options.provider === "bedrock" ? (
          <TextField
            label="Region"
            value={options.region}
            spellCheck={false}
            onChange={(e) => aim((d) => withProvider(d, { provider: "bedrock", region: e.target.value.trim() }))}
          />
        ) : null}
        {options.provider === "practice" ? null : (
          <>
            <TextField
              label="Base URL"
              className="font-mono"
              spellCheck={false}
              value={url}
              helper={url.trim() === "" ? (provider.hint ?? "The address before /chat/completions and the like.") : `Sends to ${chatUrl(url, options.api, options.model || "{model}")}`}
              onChange={(e) => aim((d) => ({ ...d, request: { ...d.request, url: e.target.value } }))}
            />
            {provider.hint && url.trim() !== "" ? <p className="-mt-2 text-xs text-on-surface-variant">{provider.hint}</p> : null}
          </>
        )}
        {auth.type === "none" ? (
          <p className="text-xs text-on-surface-variant">No key needed.</p>
        ) : (
          <TextField
            ref={keyField}
            label="API key"
            type="password"
            autoComplete="off"
            className="font-mono"
            value={key}
            placeholder={keyMissing ? "Not set on this device" : ""}
            helper="Stays on this device. {{variables}} work too."
            onChange={(e) => aim((d) => ({ ...d, request: { ...d.request, auth: withKey(d.request.auth, e.target.value) } }))}
          />
        )}
        {exposed ? (
          <p role="status" className="flex gap-2 text-xs text-status-4xx">
            <TriangleAlert size={14} aria-hidden className="mt-px shrink-0" />
            This address is not encrypted, so the key can be read on the way.
          </p>
        ) : null}
        <div className="text-sm">
          <p className="mb-1 text-on-surface-variant">Model</p>
          <ModelPicker open={open} onKey={() => keyField.current?.focus()} />
        </div>
        <ul className={segmentedListClass}>
          <SetupSection title="Instructions" value={options.instructions.trim() || "None"}>
            <div className="p-3">
              <textarea
                aria-label="Instructions"
                rows={5}
                className={textAreaClass}
                placeholder="How the model should answer. Sent exactly as written."
                value={options.instructions}
                onChange={(e) => set({ instructions: e.target.value })}
              />
            </div>
          </SetupSection>
          <SetupSection key={revealAnswer} defaultOpen={revealAnswer > 0} title="Answer" value={answer.join(" · ") || "The server's own values"}>
            <div className="flex flex-col gap-3 p-3">
              <TextField
                label="Temperature"
                type="number"
                min={0}
                max={2}
                step={0.1}
                placeholder="Server's value"
                value={options.temperature ?? ""}
                onChange={(e) => set({ temperature: optionalNumber(e.target.value) })}
              />
              <TextField
                label="Max output tokens"
                type="number"
                min={1}
                placeholder={options.api === "anthropicMessages" ? "8192" : "Server's value"}
                value={options.maxTokens ?? ""}
                onChange={(e) => set({ maxTokens: optionalNumber(e.target.value) === null ? null : Math.max(1, Math.trunc(Number(e.target.value))) })}
              />
              <SelectField label="Effort" value={options.effort ?? ""} onChange={(e) => set({ effort: e.target.value || null })}>
                <option value="">Server's value</option>
                {efforts.map((effort) => (
                  <option key={effort} value={effort}>
                    {effort}
                  </option>
                ))}
              </SelectField>
              <Switch
                label="Ask for the reasoning"
                description="Some models refuse this."
                checked={options.showReasoning}
                onCheckedChange={(showReasoning) => set({ showReasoning })}
              />
            </div>
          </SetupSection>
          <SetupSection
            title="Headers"
            value={headers.filter((h) => h.enabled && h.key.trim() !== "").map((h) => h.key.trim()).join(", ") || "None"}
          >
            <KeyValueTable label="Headers" items={headers} onChange={setHeaders} secrets={secrets} />
          </SetupSection>
          <SetupSection title="Extra fields" value={options.extra.trim() ? "Set" : "None"}>
            <div className="p-3">
              <textarea
                aria-label="Extra fields"
                rows={4}
                spellCheck={false}
                aria-invalid={"error" in extra ? true : undefined}
                className={`${textAreaClass} font-mono`}
                placeholder={'{ "top_p": 0.9 }'}
                value={options.extra}
                onChange={(e) => set({ extra: e.target.value })}
              />
              <p className={`mt-1 text-xs ${"error" in extra ? "text-error" : "text-on-surface-variant"}`}>
                {"error" in extra ? extra.error : "Added to the request's body. null removes a field."}
              </p>
            </div>
          </SetupSection>
        </ul>
      </div>
    </Sheet>
  );
}
