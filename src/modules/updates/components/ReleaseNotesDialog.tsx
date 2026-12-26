import { ExternalLink, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";

import { openExternal } from "../../../lib/ipc/links";
import { clearReleaseNotes, pendingReleaseNotes, type ReleaseNotes } from "../../../lib/ipc/releaseNotes";
import { Dialog, filledButtonClass, textButtonClass } from "../../../components/dialog/Dialog";
import { showFailure } from "../../../components/toast/toast";
import { useDialogValue } from "../../../components/dialog/useDialogValue";
import { parseNotes, type Inline } from "../services/notes";

const releasesUrl = "https://github.com/AhmedShehata98/api-caffeine/releases/tag/";

async function openLink(url: string) {
  const result = await openExternal(url);
  if (!result.ok) showFailure(result.failure);
}

function InlineText({ content }: { content: Inline[] }) {
  return content.map((part, index) => {
    // The text never changes, so the position is a stable key.
    const key = `${index}-${part.kind}`;
    if (part.kind === "bold") return <strong key={key}>{part.text}</strong>;
    if (part.kind === "code") {
      return (
        <code key={key} className="rounded-tag bg-surface-highest px-1 font-mono text-xs text-on-surface">
          {part.text}
        </code>
      );
    }
    if (part.kind === "link") {
      return (
        <button key={key} type="button" className="text-primary underline" onClick={() => void openLink(part.url)}>
          {part.text}
        </button>
      );
    }
    return part.text;
  });
}

/** What changed, once, on the first start after an update. Closing it is what marks it as read. */
export function ReleaseNotesDialog() {
  const [found, setFound] = useState<ReleaseNotes | null>(null);
  const release = useDialogValue(found);
  useEffect(() => {
    let current = true;
    void pendingReleaseNotes().then((notes) => {
      if (current) setFound(notes);
    });
    return () => {
      current = false;
    };
  }, []);
  if (release === null) return null;

  const close = async () => {
    setFound(null);
    const cleared = await clearReleaseNotes();
    if (!cleared.ok) showFailure(cleared.failure);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) void close();
      }}
      title={`What's new in v${release.version}`}
      icon={<Sparkles size={22} />}
      description="API Caffeine was updated."
      width={560}
      actions={
        <>
          <button
            type="button"
            className={textButtonClass}
            onClick={() => void openLink(`${releasesUrl}v${release.version}`)}
          >
            View on GitHub
            <ExternalLink size={18} aria-hidden />
          </button>
          <button type="button" autoFocus className={filledButtonClass} onClick={() => void close()}>
            Got it
          </button>
        </>
      }
    >
      <div
        role="region"
        aria-label="Release notes"
        tabIndex={0}
        className="max-h-[min(360px,45vh)] space-y-3 overflow-y-auto pr-2 text-sm text-on-surface-variant -outline-offset-2 focus-visible:-outline-offset-2"
      >
        {parseNotes(release.notes).map((block, index) => {
          const key = `${index}-${block.kind}`;
          if (block.kind === "list") {
            return (
              <ul key={key} className="list-disc space-y-2 pl-5">
                {block.items.map((item, at) => (
                  <li key={`${at}-item`}>
                    <InlineText content={item} />
                  </li>
                ))}
              </ul>
            );
          }
          return block.kind === "heading" ? (
            <h3 key={key} className="text-title-m text-on-surface">
              <InlineText content={block.content} />
            </h3>
          ) : (
            <p key={key}>
              <InlineText content={block.content} />
            </p>
          );
        })}
      </div>
    </Dialog>
  );
}
