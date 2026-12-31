import { ArrowUp, ImagePlus, Square, X } from "lucide-react";
import { useRef, type Ref } from "react";

import { IconButton } from "../../../../components/IconButton";
import { Tooltip } from "../../../../components/Tooltip";
import { dataUrl, type PendingImage } from "../../services/llm/image";

interface Props {
  text: string;
  answering: boolean;
  /** Why nothing can be sent yet, or `null`. */
  blocked: string | null;
  onText: (text: string) => void;
  images: PendingImage[];
  onAttach: (files: File[]) => void;
  onDetach: (key: string) => void;
  onSend: () => void;
  onStop: () => void;
  ref?: Ref<HTMLTextAreaElement>;
}

const actionClass =
  "state-layer flex size-14 shrink-0 items-center justify-center bg-primary text-on-primary [--state-color:var(--c-scrim)] transition-[border-radius,background-color] duration-300 disabled:bg-on-surface/12 disabled:text-on-surface/38 motion-reduce:transition-none";

/** The floating toolbar the question is written in. Send is the screen's one main action. */
export function Composer({ text, images, answering, blocked, onText, onAttach, onDetach, onSend, onStop, ref }: Props) {
  const picker = useRef<HTMLInputElement>(null);
  const empty = text.trim() === "" && images.length === 0;
  const label = answering ? "Stop (Esc)" : (blocked ?? "Send (Enter)");
  return (
    <div className="mx-auto w-full max-w-[72ch] shrink-0 px-4 pb-4">
      <div className="rounded-[1.75rem] border border-input-border bg-stream-raise p-2 shadow-level-2 focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-primary">
        {images.length === 0 ? null : (
          <ul aria-label="Attached images" className="flex flex-wrap gap-2 px-2 pb-2">
            {images.map((image) => (
              <li key={image.key} className="flex items-center gap-2 rounded-2xl bg-stream-top py-1 pr-1 pl-1">
                <img src={dataUrl(image)} alt="" className="size-10 rounded-xl object-cover" />
                <span className="min-w-0 text-xs">
                  <span className="block max-w-40 truncate">{image.name}</span>
                  <span className="text-on-surface-variant">
                    {Math.max(1, Math.round(image.size / 1024))} KB{image.resized ? " · Resized" : ""}
                  </span>
                </span>
                <IconButton icon={X} label={`Remove ${image.name}`} tooltip="Remove" size="dense" onClick={() => onDetach(image.key)} />
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-end gap-2">
        <input
          ref={picker}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          multiple
          hidden
          onChange={(e) => {
            onAttach([...(e.target.files ?? [])]);
            // Choosing the same file again must still be a change.
            e.target.value = "";
          }}
        />
        <div className="flex h-14 items-center">
          <IconButton icon={ImagePlus} label="Attach images" tooltip="Attach images" onClick={() => picker.current?.click()} />
        </div>
        <textarea
          ref={ref}
          aria-label="Message"
          rows={1}
          className="field-sizing-content max-h-48 min-h-14 min-w-0 flex-1 resize-none bg-transparent py-4 text-base outline-none placeholder:text-on-surface-variant"
          placeholder={blocked ?? "Ask something…"}
          value={text}
          onChange={(e) => onText(e.target.value)}
          onPaste={(event) => {
            const files = [...event.clipboardData.files];
            if (files.length === 0) return;
            event.preventDefault();
            onAttach(files);
          }}
          onKeyDown={(event) => {
            // Enter also accepts what an input method is composing.
            if (event.key !== "Enter" || event.shiftKey || event.ctrlKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (!answering && !empty && blocked === null) onSend();
          }}
        />
        <Tooltip text={label}>
          <button
            type="button"
            aria-label={answering ? "Stop" : "Send"}
            className={`${actionClass} ${answering ? "rounded-2xl" : "rounded-[1.75rem]"}`}
            disabled={!answering && (empty || blocked !== null)}
            onClick={answering ? onStop : onSend}
          >
            {answering ? <Square size={20} aria-hidden fill="currentColor" /> : <ArrowUp size={24} aria-hidden />}
          </button>
        </Tooltip>
        </div>
      </div>
    </div>
  );
}
