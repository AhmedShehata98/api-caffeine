import anthropic from "../../../../assets/providers/anthropic.svg";
import azure from "../../../../assets/providers/azure.svg";
import bedrock from "../../../../assets/providers/bedrock.svg";
import deepseek from "../../../../assets/providers/deepseek.svg";
import gemini from "../../../../assets/providers/gemini.svg";
import groq from "../../../../assets/providers/groq.svg";
import lmstudio from "../../../../assets/providers/lmstudio.svg";
import mistral from "../../../../assets/providers/mistral.svg";
import ollama from "../../../../assets/providers/ollama.svg";
import openai from "../../../../assets/providers/openai.svg";
import openrouter from "../../../../assets/providers/openrouter.svg";
import xai from "../../../../assets/providers/xai.svg";
import type { LlmProvider, LlmProviderId } from "../../constants/llmProviders";

/** `tinted` logos have one colour and take the theme's; the others bring their own. */
const logos: Partial<Record<LlmProviderId, { src: string; tinted?: boolean }>> = {
  openai: { src: openai, tinted: true },
  anthropic: { src: anthropic, tinted: true },
  gemini: { src: gemini },
  bedrock: { src: bedrock },
  azure: { src: azure },
  openrouter: { src: openrouter, tinted: true },
  groq: { src: groq, tinted: true },
  deepseek: { src: deepseek },
  xai: { src: xai, tinted: true },
  mistral: { src: mistral },
  ollama: { src: ollama, tinted: true },
  lmstudio: { src: lmstudio, tinted: true },
};

/** The provider's logo beside its name, or its initial when there is none. */
export function ProviderLogo({ provider }: { provider: LlmProvider }) {
  const logo = logos[provider.id];
  return (
    <span aria-hidden className="flex size-11 shrink-0 items-center justify-center rounded-full bg-stream-top text-on-surface">
      {!logo ? (
        <span className="font-headline text-xl">{provider.name.charAt(0)}</span>
      ) : logo.tinted ? (
        <span
          data-logo={provider.id}
          className="size-6 bg-current mask-contain mask-center mask-no-repeat"
          style={{ maskImage: `url("${logo.src}")` }}
        />
      ) : (
        <img data-logo={provider.id} src={logo.src} alt="" className="size-6" />
      )}
    </span>
  );
}
