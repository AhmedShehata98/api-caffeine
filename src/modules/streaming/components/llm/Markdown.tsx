import { Copy } from "lucide-react";
import { memo, type ComponentProps, type MouseEvent } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import { copyText } from "../../../../components/copy";
import { IconButton } from "../../../../components/IconButton";
import { showFailure } from "../../../../components/toast/toast";
import { openExternal } from "../../../../lib/ipc/links";

/** A link never moves the app away: it opens in the system browser. */
function Link({ href, children }: { href: string | undefined; children: React.ReactNode }) {
  const open = (event: MouseEvent) => {
    event.preventDefault();
    if (!href) return;
    void openExternal(href).then((result) => {
      if (!result.ok) showFailure(result.failure);
    });
  };
  return (
    <a href={href} title={href} className="text-primary underline underline-offset-2" onClick={open} onAuxClick={open}>
      {children}
    </a>
  );
}

const textOf = (node: unknown): string => {
  const { value, children } = node as { value?: string; children?: unknown[] };
  return value ?? children?.map(textOf).join("") ?? "";
};

function CodeBlock({ node, children }: ComponentProps<"pre"> & { node?: unknown }) {
  return (
    <div className="relative">
      <pre className="overflow-x-auto rounded-2xl bg-stream-well p-4 pr-14 font-mono text-sm leading-6">{children}</pre>
      <div className="absolute top-2 right-2">
        <IconButton icon={Copy} label="Copy code" size="dense" onClick={() => void copyText(textOf(node).replace(/\n$/, ""), "Code copied")} />
      </div>
    </div>
  );
}

const components: Components = {
  a: ({ href, children }) => <Link href={href}>{children}</Link>,
  // Never loaded: a remote image would tell its server that the answer was read.
  img: ({ src, alt }) => <Link href={typeof src === "string" ? src : undefined}>{alt || "Image"}</Link>,
  pre: CodeBlock,
  table: ({ children }) => (
    <div className="overflow-x-auto" tabIndex={0} role="group" aria-label="Table">
      <table className="border-collapse text-sm">{children}</table>
    </div>
  ),
  th: ({ children }) => <th className="border border-outline-variant bg-stream-raise px-3 py-1.5 text-left">{children}</th>,
  td: ({ children }) => <td className="border border-outline-variant px-3 py-1.5">{children}</td>,
  h1: ({ children }) => <h3 className="font-headline text-2xl">{children}</h3>,
  h2: ({ children }) => <h3 className="font-headline text-xl">{children}</h3>,
  h3: ({ children }) => <h4 className="text-title-m font-semibold">{children}</h4>,
  h4: ({ children }) => <h5 className="text-title-s font-semibold">{children}</h5>,
  ul: ({ children }) => <ul className="list-disc pl-6">{children}</ul>,
  ol: ({ children, start }) => (
    <ol className="list-decimal pl-6" start={start}>
      {children}
    </ol>
  ),
  blockquote: ({ children }) => <blockquote className="border-l-2 border-outline-variant pl-3 text-on-surface-variant">{children}</blockquote>,
  hr: () => <hr className="border-outline-variant" />,
};

/** An answer laid out. HTML in it is left out. */
export default memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-3 text-base leading-7 wrap-break-word [&_:not(pre)>code]:rounded-md [&_:not(pre)>code]:bg-stream-raise [&_:not(pre)>code]:px-1.5 [&_:not(pre)>code]:font-mono [&_:not(pre)>code]:text-[0.875em]">
      <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
});
