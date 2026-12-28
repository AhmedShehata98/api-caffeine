import { Plus, Trash2 } from "lucide-react";

import type { McpFormSpec } from "../../../lib/ipc/mcp";
import { smallTextButtonClass } from "../../../components/buttons";
import { Checkbox } from "../../../components/Checkbox";
import { IconButton } from "../../../components/IconButton";
import { Switch } from "../../../components/Switch";
import { SelectField, TextField } from "../../../components/TextField";
import { isVariantValue, type VariantValue } from "../services/toolForm";

interface FieldProps {
  spec: McpFormSpec;
  value: unknown;
  onChange: (value: unknown) => void;
  path: string;
  label: string;
  errors: Record<string, string>;
  enabled: boolean;
}

interface Props {
  spec: McpFormSpec;
  value: unknown;
  onChange: (value: unknown) => void;
  errors: Record<string, string>;
  enabled: boolean;
}

const asObject = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const optionText = (value: unknown): string => (typeof value === "string" ? value : JSON.stringify(value));

function Hint({ spec, error }: { spec: McpFormSpec; error: string | undefined }) {
  return (
    <>
      {spec.description ? <p className="mt-1 text-xs text-on-surface-variant">{spec.description}</p> : null}
      {error ? (
        <p role="alert" className="mt-1 text-xs text-error">
          {error}
        </p>
      ) : null}
    </>
  );
}

function Variant({ spec, value, onChange, path, label, errors, enabled }: FieldProps) {
  const picked: VariantValue = isVariantValue(value) ? value : { $variant: 0, value };
  const branch = spec.variants[picked.$variant] ?? spec.variants[0];
  if (!branch) return null;
  return (
    <div className="space-y-3">
      <SelectField
        label={label}
        helper={spec.description ?? undefined}
        error={errors[path]}
        className="truncate"
        disabled={!enabled}
        value={picked.$variant}
        onChange={(e) => {
          const index = Number(e.target.value);
          onChange({ $variant: index, value: spec.variants[index]?.initial });
        }}
      >
        {spec.variants.map((variant, index) => (
          <option key={index} value={index}>
            {variant.title ?? `Variant ${index + 1}`}
          </option>
        ))}
      </SelectField>
      <Field
        key={`${path}.variant${picked.$variant}`}
        spec={branch}
        value={picked.value}
        onChange={(next) => onChange({ $variant: picked.$variant, value: next })}
        path={path}
        label={label}
        errors={errors}
        enabled={enabled}
      />
    </div>
  );
}

function ObjectField({ spec, value, onChange, path, label, errors, enabled }: FieldProps) {
  const values = asObject(value);
  return (
    <div className="space-y-4">
      {path !== "$" ? <p className="truncate text-title-s">{label}</p> : null}
      {spec.properties.map(({ name, spec: child }) => {
        const required = spec.required.includes(name);
        const included = name in values;
        return (
          <div key={name} className="space-y-2">
            {required ? null : (
              <label className="flex items-center gap-1 text-sm">
                <Checkbox
                  disabled={!enabled}
                  checked={included}
                  onChange={(e) => {
                    const next = { ...values };
                    if (e.target.checked) next[name] = child.initial;
                    else delete next[name];
                    onChange(next);
                  }}
                />
                <span className="truncate">Include {name}</span>
              </label>
            )}
            {required || included ? (
              <Field
                spec={child}
                value={values[name]}
                onChange={(next) => onChange({ ...values, [name]: next })}
                path={`${path}.${name}`}
                label={`${name}${required ? " *" : ""}`}
                errors={errors}
                enabled={enabled}
              />
            ) : null}
          </div>
        );
      })}
      {errors[path] ? (
        <p role="alert" className="text-xs text-error">
          {errors[path]}
        </p>
      ) : null}
    </div>
  );
}

function ArrayField({ spec, value, onChange, path, label, errors, enabled }: FieldProps) {
  const values = asList(value);
  const items = spec.items;
  return (
    <div className="space-y-3">
      <p className="truncate text-sm">{label}</p>
      {items
        ? values.map((item, index) => (
            <div key={index} className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <Field
                  spec={items}
                  value={item}
                  onChange={(next) => onChange(values.map((old, at) => (at === index ? next : old)))}
                  path={`${path}[${index}]`}
                  label={`Item ${index + 1}`}
                  errors={errors}
                  enabled={enabled}
                />
              </div>
              <IconButton
                icon={Trash2}
                label={`Remove item ${index + 1}`}
                disabled={!enabled}
                onClick={() => onChange(values.filter((_, at) => at !== index))}
                className="mt-6"
              />
            </div>
          ))
        : null}
      <button
        type="button"
        disabled={!enabled || !items}
        onClick={() => onChange([...values, items?.initial])}
        className={smallTextButtonClass}
      >
        <Plus size={16} aria-hidden /> Add item
      </button>
      {errors[path] ? (
        <p role="alert" className="text-xs text-error">
          {errors[path]}
        </p>
      ) : null}
    </div>
  );
}

function Choice({ spec, value, onChange, path, label, errors, enabled }: FieldProps) {
  const options = spec.enumValues ?? [];
  const picked = options.findIndex((option) => JSON.stringify(option) === JSON.stringify(value));
  return (
    <SelectField
      label={label}
      helper={spec.description ?? undefined}
      error={errors[path]}
      className="truncate"
      disabled={!enabled}
      value={picked < 0 ? "" : picked}
      onChange={(e) => onChange(options[Number(e.target.value)])}
    >
      {picked < 0 ? <option value="" /> : null}
      {options.map((option, index) => (
        <option key={index} value={index}>
          {optionText(option)}
        </option>
      ))}
    </SelectField>
  );
}

function ValueField({ spec, value, onChange, path, label, errors, enabled }: FieldProps) {
  const text = typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
  return (
    <TextField
      label={label}
      helper={spec.description ?? undefined}
      error={errors[path]}
      disabled={!enabled}
      value={text}
      inputMode={spec.type === "string" ? "text" : "decimal"}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

function Field(props: FieldProps) {
  const { spec, value, onChange, path, label, errors, enabled } = props;
  if (spec.type === "variant") return <Variant {...props} />;
  if (spec.type === "object") return <ObjectField {...props} />;
  if (spec.type === "array") return <ArrayField {...props} />;
  if (spec.enumValues !== null) return <Choice {...props} />;
  if (spec.type === "boolean") {
    return (
      <div>
        <Switch label={label} checked={value === true} disabled={!enabled} onCheckedChange={onChange} />
        {errors[path] ? (
          <p role="alert" className="text-xs text-error">
            {errors[path]}
          </p>
        ) : null}
      </div>
    );
  }
  if (spec.type === "null") {
    return (
      <div>
        <p className="mb-1 text-sm">{label}</p>
        <p className="font-mono text-sm">null</p>
        <Hint spec={spec} error={errors[path]} />
      </div>
    );
  }
  return <ValueField {...props} />;
}

/** The argument form for a tool's input schema. Port of `McpSchemaForm`. */
export function SchemaForm({ spec, value, onChange, errors, enabled }: Props) {
  return (
    <Field spec={spec} value={value} onChange={onChange} path="$" label="Arguments" errors={errors} enabled={enabled} />
  );
}
