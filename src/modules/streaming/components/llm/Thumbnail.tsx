import { useQuery } from "@tanstack/react-query";
import { ImageOff } from "lucide-react";

import { readChatImage, type LlmImage } from "../../../../lib/ipc/llm";
import { unwrap } from "../../../../lib/query";
import { useStreamDrafts } from "../../store/drafts";
import { dataUrl, toBase64 } from "../../services/llm/image";

/** An image of a question already asked, read from this device. */
export function Thumbnail({ connectionId, chatId, image }: { connectionId: string; chatId: string; image: LlmImage }) {
  const projectId = useStreamDrafts((s) => s.open[connectionId]?.projectId ?? "");
  const query = useQuery({
    queryKey: ["llmImage", chatId, image.id],
    staleTime: Infinity,
    queryFn: async () => toBase64(await unwrap(readChatImage({ projectId, connectionId }, chatId, image))),
  });
  if (!query.data) {
    return query.isError ? (
      <span className="flex items-center gap-2 text-xs text-on-surface-variant">
        <ImageOff size={16} aria-hidden /> {image.name} is missing
      </span>
    ) : (
      <span className="size-24 rounded-2xl bg-stream-raise" />
    );
  }
  return (
    <img
      src={dataUrl({ mediaType: image.mediaType, data: query.data })}
      alt={image.name}
      className="max-h-40 max-w-60 rounded-2xl object-contain"
    />
  );
}
