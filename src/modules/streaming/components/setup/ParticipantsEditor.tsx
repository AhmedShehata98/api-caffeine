import { Trash2, UserPlus } from "lucide-react";

import { smallTextButtonClass } from "../../../../components/buttons";
import { IconButton } from "../../../../components/IconButton";
import { TextField } from "../../../../components/TextField";
import { KeyValueTable, type SecretColumn } from "../../../requests/requests";
import {
  isSecretVariable,
  maxParticipants,
  participantKey,
  participantName,
  type ConnectionDraft,
  type Participant,
} from "../../services/models";
import { PersonMark } from "../traffic/PersonMark";

interface Props {
  draft: ConnectionDraft;
  missing: string[];
  onChange: (change: (draft: ConnectionDraft) => ConnectionDraft) => void;
}

/** The users of a test, each with the variables that are only theirs. */
export function ParticipantsEditor({ draft, missing, onChange }: Props) {
  const { participants } = draft;

  const change = (id: string, next: Partial<Participant>) =>
    onChange((d) => ({ ...d, participants: d.participants.map((p) => (p.id === id ? { ...p, ...next } : p)) }));

  const secretsOf = ({ id }: Participant): SecretColumn => ({
    isSecret: (row) => row.key.trim() !== "" && isSecretVariable(id, row.key, draft.secretKeys),
    isLocked: (row) => isSecretVariable(id, row.key, []),
    isMissing: (row) => row.value === "" && missing.includes(participantKey(id, row.key)),
    onToggle: (row, secret) =>
      onChange((d) => {
        const key = participantKey(id, row.key);
        const rest = d.secretKeys.filter((k) => k !== key);
        return { ...d, secretKeys: secret ? [...rest, key] : rest };
      }),
  });

  /** A renamed secret variable stays secret. */
  const setVariables = (participant: Participant, variables: Participant["variables"]) =>
    onChange((d) => {
      const before = participant.variables;
      const renamed = variables.length === before.length ? variables : [];
      const carried = renamed.flatMap((row, i) => {
        const old = before[i];
        const kept = old && old.key !== row.key && d.secretKeys.includes(participantKey(participant.id, old.key));
        return kept ? [participantKey(participant.id, row.key)] : [];
      });
      return {
        ...d,
        secretKeys: [...new Set([...d.secretKeys, ...carried])],
        participants: d.participants.map((p) => (p.id === participant.id ? { ...p, variables } : p)),
      };
    });

  const add = () =>
    onChange((d) => ({
      ...d,
      participants: [...d.participants, { id: crypto.randomUUID(), name: `User ${d.participants.length + 1}`, variables: [] }],
    }));

  return (
    <div className="flex flex-col gap-3 p-3">
      <p className="text-xs text-on-surface-variant">
        Each participant opens a connection of its own. A variable set here wins over the environment.
      </p>
      {participants.map((participant, index) => {
        const name = participantName(participant, index);
        return (
          <fieldset key={participant.id} className="flex flex-col gap-1 rounded-card border border-outline-variant p-2">
            <legend className="sr-only">{name}</legend>
            <div className="flex items-end gap-2">
              <span className="flex h-9 items-center">
                <PersonMark index={index} />
              </span>
              <div className="min-w-0 flex-1">
                <TextField
                  label={`Name of participant ${index + 1}`}
                  value={participant.name}
                  onChange={(e) => change(participant.id, { name: e.target.value })}
                />
              </div>
              <IconButton
                icon={Trash2}
                label={`Remove ${name}`}
                onClick={() => onChange((d) => ({ ...d, participants: d.participants.filter((p) => p.id !== participant.id) }))}
              />
            </div>
            <KeyValueTable
              label={`Variables of ${name}`}
              items={participant.variables}
              onChange={(variables) => setVariables(participant, variables)}
              secrets={secretsOf(participant)}
            />
          </fieldset>
        );
      })}
      {participants.length < maxParticipants ? (
        <div>
          <button type="button" className={smallTextButtonClass} onClick={add}>
            <UserPlus size={16} aria-hidden /> Add participant
          </button>
        </div>
      ) : (
        <p className="text-xs text-on-surface-variant">Four is the limit.</p>
      )}
    </div>
  );
}
