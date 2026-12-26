import { useQuery } from "@tanstack/react-query";

import { sampleResponseFields, type ResponseField } from "../../../lib/ipc/pipelines";
import { unwrap } from "../../../lib/query";

/** Fields of the latest run's response. A cut preview is not offered. */
export function useSampleFields(preview: { text: string; truncated: boolean } | null | undefined): ResponseField[] {
  const text = preview && !preview.truncated ? preview.text : null;
  const fields = useQuery<ResponseField[]>({
    queryKey: ["sample-fields", text],
    queryFn: () => unwrap(sampleResponseFields(text ?? "")),
    enabled: text !== null,
    gcTime: 0,
  });
  return fields.data ?? [];
}
