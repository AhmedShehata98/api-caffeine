const colors: Record<string, string> = {
  GET: "text-method-get",
  POST: "text-method-post",
  PUT: "text-method-put",
  PATCH: "text-method-patch",
  DELETE: "text-method-delete",
};

/** HTTP method in its colour, fixed width so rows line up. HEAD, OPTIONS and the rest share one colour. */
export function MethodPill({ method }: { method: string }) {
  const color = colors[method.toUpperCase()] ?? "text-method-other";
  return (
    <span
      className={`inline-block w-[52px] shrink-0 truncate rounded-tag bg-current/15 py-0.5 text-center font-mono text-[11px] font-bold ${color}`}
    >
      {method.toUpperCase()}
    </span>
  );
}
