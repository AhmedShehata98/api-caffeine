import { Copy, Download } from "lucide-react";
import { useEffect, useState } from "react";

import {
  prepareMcpPreview,
  saveMcpResource,
  type McpResourceContents,
  type McpResourcePreview,
} from "../../../lib/ipc/mcp";
import type { Failure } from "../../../lib/failure";
import { CodeView } from "../../../components/CodeView";
import { textButtonClass } from "../../../components/dialog/Dialog";
import { copyText } from "../../../components/copy";
import { cut } from "../services/toolForm";

const shownLimit = 256 * 1024;

interface Props {
  contents: McpResourceContents;
  /** Shown instead of the URI. */
  label?: string;
}

/** The preview of one piece of content. The content it was made for is kept with it. */
interface Prepared {
  for: McpResourceContents;
  result: { preview: McpResourcePreview } | { failure: Failure };
}

/** Content the user opened: text, an image, or the size of binary data. Port of `McpResourceContentView`. */
export function ResourceContentView({ contents, label }: Props) {
  const [made, setMade] = useState<Prepared | null>(null);
  const [expandedFor, setExpandedFor] = useState<McpResourceContents | null>(null);
  const [saving, setSaving] = useState(false);
  /** What the last save said, for the content it was made for. */
  const [saved, setSaved] = useState<{ for: McpResourceContents; message: string } | null>(null);
  const [brokenImage, setBrokenImage] = useState<McpResourceContents | null>(null);

  useEffect(() => {
    let current = true;
    void prepareMcpPreview(contents).then((result) => {
      if (current)
        setMade({ for: contents, result: result.ok ? { preview: result.value } : { failure: result.failure } });
    });
    return () => {
      current = false;
    };
  }, [contents]);

  const save = async () => {
    setSaving(true);
    setSaved(null);
    const result = await saveMcpResource(contents);
    setSaving(false);
    const message = result.ok ? (result.value ? "Resource saved." : null) : result.failure.message;
    if (message !== null) setSaved({ for: contents, message });
  };

  const prepared = made?.for === contents ? made.result : null;
  const expanded = expandedFor === contents;
  const preview = prepared !== null && "preview" in prepared ? prepared.preview : null;
  const text = preview?.text ?? null;
  const shown = text === null ? "" : expanded ? text : cut(text, shownLimit);

  return (
    <div className="space-y-2">
      <p className="truncate text-title-s">{label ?? contents.uri}</p>
      <p className="truncate text-xs text-on-surface-variant">{contents.mimeType ?? "Unknown MIME type"}</p>
      {prepared === null ? <p className="text-sm text-on-surface-variant">Preparing…</p> : null}
      {prepared !== null && "failure" in prepared ? (
        <p role="alert" className="text-sm text-error">
          Could not prepare this resource.
        </p>
      ) : null}
      {preview?.notice ? <p className="text-sm">{preview.notice}</p> : null}
      {preview?.byteLength != null ? <p className="text-sm">Binary resource · {preview.byteLength} bytes</p> : null}
      {preview?.byteLength != null ? (
        <button type="button" className={textButtonClass} disabled={saving} onClick={() => void save()}>
          <Download size={16} aria-hidden /> {saving ? "Saving resource…" : "Save resource"}
        </button>
      ) : null}
      {saved?.for === contents ? (
        <p role="status" className="text-sm">
          {saved.message}
        </p>
      ) : null}
      {preview?.image && contents.blob !== null && brokenImage !== contents ? (
        <img
          onError={() => setBrokenImage(contents)}
          alt="Image resource preview"
          className="max-h-60 max-w-full object-contain"
          src={`data:${(contents.mimeType ?? "").split(";")[0]?.trim() ?? ""};base64,${contents.blob}`}
        />
      ) : null}
      {preview?.image && brokenImage === contents ? (
        <p className="text-sm">Could not display this image. You can still save the original resource.</p>
      ) : null}
      {text !== null ? (
        <>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={textButtonClass}
              onClick={() => void copyText(contents.text ?? "", "Resource text copied")}
            >
              <Copy size={16} aria-hidden /> Copy resource text
            </button>
            {shown.length < text.length ? (
              <button type="button" className={textButtonClass} onClick={() => setExpandedFor(contents)}>
                Load full content
              </button>
            ) : null}
          </div>
          <div className="h-60">
            <CodeView value={shown} readOnly language={preview?.json ? "json" : null} label="Resource content" />
          </div>
        </>
      ) : null}
    </div>
  );
}
