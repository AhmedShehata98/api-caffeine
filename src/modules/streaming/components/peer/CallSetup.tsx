import { Switch } from "../../../../components/Switch";
import { SelectField } from "../../../../components/TextField";
import {
  callSummary,
  directions,
  frameRates,
  sizeLabel,
  videoCodecs,
  videoSizes,
  type CallSettings,
} from "../../services/call/settings";
import { SetupSection } from "../setup/SetupSection";

interface Props {
  settings: CallSettings;
  onChange: (change: Partial<CallSettings>) => void;
}

/** "Camera and sound" of the setup list (UI_UX_SPEC.md S14). */
export function CallSetup({ settings, onChange }: Props) {
  return (
    <SetupSection title="Camera and sound" value={callSummary(settings)}>
      <div className="flex flex-col gap-3 p-3">
        <p className="text-xs text-on-surface-variant">Used from the next call. The chosen devices stay on this computer.</p>
        <Choice
          label="Picture size"
          value={settings.size}
          options={videoSizes.map((value) => ({ value, label: sizeLabel(value) }))}
          onChange={(size) => onChange({ size })}
        />
        <Choice
          label="Pictures a second"
          value={settings.frameRate}
          options={frameRates.map((value) => ({ value, label: String(value) }))}
          onChange={(frameRate) => onChange({ frameRate })}
        />
        <Choice
          label="Video codec"
          value={settings.codec}
          options={videoCodecs.map((value) => ({ value, label: value === "auto" ? "The peers' choice" : value }))}
          onChange={(codec) => onChange({ codec })}
        />
        <Choice
          label="Direction"
          value={settings.direction}
          options={directions}
          onChange={(direction) => onChange({ direction })}
        />
        <Switch label="Clock in the test picture" checked={settings.clock} onCheckedChange={(clock) => onChange({ clock })} />
        <Switch
          label="Echo removal"
          checked={settings.echoCancellation}
          onCheckedChange={(echoCancellation) => onChange({ echoCancellation })}
        />
        <Switch
          label="Noise reduction"
          checked={settings.noiseSuppression}
          onCheckedChange={(noiseSuppression) => onChange({ noiseSuppression })}
        />
        <Switch
          label="Level the volume"
          checked={settings.autoGainControl}
          onCheckedChange={(autoGainControl) => onChange({ autoGainControl })}
        />
      </div>
    </SetupSection>
  );
}

function Choice<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <SelectField
      label={label}
      value={value}
      onChange={(event) => {
        const next = options.find((o) => String(o.value) === event.target.value);
        if (next) onChange(next.value);
      }}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </SelectField>
  );
}
