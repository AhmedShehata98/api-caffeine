import { ExternalLink } from "lucide-react";
import { useMemo, useState } from "react";

import { mcpResourceUriProblem, type McpContentBlock, type McpResourceContents } from "../../../lib/ipc/mcp";
import { textButtonClass } from "../../../components/dialog/Dialog";
import { useConnections } from "../store/connections";
import { ResourceContentView } from "./ResourceContentView";
import { useSessionWork } from "../store/sessionWork";
import { cut } from "../services/toolForm";

const textLimit = 4096;

/** What a block shows as a resource, or null for a link. Port of `resourceForMcpContent`. */
function asResource(block: McpContentBlock): McpResourceContents | null {
  if (block.type === "image" || block.type === "audio") {
    return { uri: `mcp-result:${block.type}`, mimeType: block.mimeType, text: null, blob: block.data };
  }
  if (block.type === "resource") return block.resource;
  if (block.type === "text") {
    return { uri: "mcp-result:text", mimeType: "text/plain", text: block.text, blob: null };
  }
  return null;
}

function TextContent({ block, text }: { block: McpContentBlock; text: string }) {
  const [full, setFull] = useState(false);
  const contents = useMemo(() => asResource(block), [block]);
  if (full && contents) return <ResourceContentView contents={contents} label="Text content" />;
  const shown = cut(text, textLimit);
  return (
    <div>
      <p className="whitespace-pre-wrap break-words select-text">{shown}</p>
      {shown.length < text.length ? (
        <button type="button" className={textButtonClass} onClick={() => setFull(true)}>
          Inspect full text
        </button>
      ) : null}
    </div>
  );
}

interface LinkProps {
  serverId: string;
  connection: number;
  block: Extract<McpContentBlock, { type: "resource_link" }>;
  onOpenResources?: () => void;
}

function ResourceLink({ serverId, connection, block, onOpenResources }: LinkProps) {
  const available = useConnections((s) => s.connections[serverId]?.capabilities?.includes("resources") === true);
  const [error, setError] = useState<string | null>(null);
  const open = async () => {
    const problem = await mcpResourceUriProblem(block.uri);
    if (!problem.ok || problem.value !== null) {
      setError("This resource link is not an absolute resolved URI.");
      return;
    }
    // The link becomes the URI to read; nothing is read until the user asks.
    useSessionWork.getState().patch(serverId, connection, {
      resourceUri: block.uri,
      template: { source: null, values: [] },
    });
    onOpenResources?.();
  };
  return (
    <div className="space-y-1 text-sm">
      <p className="truncate text-title-s">{block.title ?? block.name}</p>
      <p className="font-mono break-all select-text">{block.uri}</p>
      {block.mimeType ? <p className="truncate text-xs text-on-surface-variant">{block.mimeType}</p> : null}
      {block.description ? <p>{block.description}</p> : null}
      <button
        type="button"
        className={textButtonClass}
        disabled={!available || onOpenResources === undefined}
        onClick={() => void open()}
      >
        <ExternalLink size={16} aria-hidden /> Open in Resources
      </button>
      {available ? null : <p>This server does not advertise resource reads.</p>}
      {error ? (
        <p role="alert" className="text-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

interface Props {
  serverId: string;
  connection: number;
  block: McpContentBlock;
  /** Switches to the Resources view; unset hides nothing but disables the link. */
  onOpenResources?: () => void;
}

/** One content block of a tool or prompt result. Port of `McpContentBlockView`. */
export function ContentBlockView({ serverId, connection, block, onOpenResources }: Props) {
  const contents = useMemo(() => asResource(block), [block]);
  if (block.type === "resource_link") {
    return <ResourceLink serverId={serverId} connection={connection} block={block} onOpenResources={onOpenResources} />;
  }
  if (block.type === "text") return <TextContent block={block} text={block.text} />;
  if (!contents) return null;
  return (
    <ResourceContentView
      contents={contents}
      label={block.type === "image" ? "Image" : block.type === "audio" ? "Audio" : undefined}
    />
  );
}
