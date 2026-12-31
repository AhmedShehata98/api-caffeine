import { Code2, MessageCircle, ScrollText } from "lucide-react";

const starters = [
  { icon: MessageCircle, title: "A short answer", prompt: "In two sentences, what is a server-sent event?" },
  { icon: ScrollText, title: "A long stream", prompt: "Tell the story of an HTTP request from the browser to the server and back, in six paragraphs." },
  { icon: Code2, title: "A table and code", prompt: "Compare three ways to stream data to a web app in a table, then show a small TypeScript example of one." },
];

/** Where a chat starts: a few questions that each show something. */
export function EmptyChat({ onPick }: { onPick: (prompt: string) => void }) {
  return (
    <div className="mx-auto flex min-h-full w-full max-w-[66ch] flex-col justify-end gap-5 px-5 pt-8 pb-4">
      <h2 className="font-headline text-[2.25rem] leading-11 tracking-tight text-balance">What would you like to ask?</h2>
      <ul className="flex flex-col gap-0.5">
        {starters.map(({ icon: Icon, title, prompt }) => (
          <li key={title} className="flex [&:first-child>*]:rounded-t-2xl [&:last-child>*]:rounded-b-2xl">
            <button
              type="button"
              className="state-layer flex w-full items-center gap-4 rounded-sm bg-stream-raise px-4 py-3 text-left transition-[border-radius] hover:rounded-3xl!"
              onClick={() => onPick(prompt)}
            >
              <Icon size={20} aria-hidden className="shrink-0 text-primary" />
              <span className="min-w-0">
                <span className="block text-title-s font-semibold">{title}</span>
                <span className="block truncate text-sm text-on-surface-variant">{prompt}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
