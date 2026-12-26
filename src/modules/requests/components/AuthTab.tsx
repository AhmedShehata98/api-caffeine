import { SegmentedControl } from "../../../components/SegmentedControl";
import { TextField } from "../../../components/TextField";
import type { RequestAuth } from "../services/models";

type Kind = RequestAuth["type"];

const kinds: { value: Kind; label: string }[] = [
  { value: "none", label: "None" },
  { value: "bearer", label: "Bearer token" },
  { value: "basic", label: "Basic auth" },
  { value: "apiKey", label: "API key" },
];

const defaults: Record<Kind, RequestAuth> = {
  none: { type: "none" },
  bearer: { type: "bearer", token: "" },
  basic: { type: "basic", username: "", password: "" },
  apiKey: { type: "apiKey", name: "", value: "", location: "header" },
};

function Field({
  label,
  value,
  secret = false,
  onChange,
}: {
  label: string;
  value: string;
  secret?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div className="mb-4 w-[420px] max-w-full">
      <TextField
        label={label}
        type={secret ? "password" : "text"}
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

export function AuthTab({ auth, onChange }: { auth: RequestAuth; onChange: (auth: RequestAuth) => void }) {
  return (
    <div className="h-full overflow-y-auto p-4">
      <SegmentedControl label="Authorization type" value={auth.type} options={kinds} onChange={(k) => onChange(defaults[k])} />
      <div className="mt-4">
        {auth.type === "none" ? <p className="text-sm text-on-surface-variant">This request does not use authorization.</p> : null}
        {auth.type === "bearer" ? (
          <Field label="Token" secret value={auth.token} onChange={(token) => onChange({ ...auth, token })} />
        ) : null}
        {auth.type === "basic" ? (
          <>
            <Field label="Username" value={auth.username} onChange={(username) => onChange({ ...auth, username })} />
            <Field label="Password" secret value={auth.password} onChange={(password) => onChange({ ...auth, password })} />
          </>
        ) : null}
        {auth.type === "apiKey" ? (
          <>
            <Field label="Key" value={auth.name} onChange={(name) => onChange({ ...auth, name })} />
            <Field label="Value" secret value={auth.value} onChange={(value) => onChange({ ...auth, value })} />
            <SegmentedControl
              label="API key location"
              value={auth.location}
              options={[
                { value: "header", label: "Header" },
                { value: "query", label: "Query params" },
              ]}
              onChange={(location) => onChange({ ...auth, location })}
            />
          </>
        ) : null}
      </div>
    </div>
  );
}
