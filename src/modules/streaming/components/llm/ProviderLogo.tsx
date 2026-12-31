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

/**
 * The provider's logo beside its name, or its initial when there is none. `small` is the
 * size of an icon inside a field, without the round backing.
 */
export function ProviderLogo({ provider, small = false }: { provider: LlmProvider; small?: boolean }) {
  const logo = logos[provider.id];
  const size = small ? "size-5" : "size-6";
  return (
    <span
      aria-hidden
      className={`flex shrink-0 items-center justify-center text-on-surface ${small ? "size-5" : "size-11 rounded-full bg-stream-top"}`}
    >
      {!logo ? (
        <span className={`font-headline ${small ? "text-base" : "text-xl"}`}>{provider.name.charAt(0)}</span>
      ) : logo.tinted ? (
        <span
          data-logo={provider.id}
          className={`${size} bg-current mask-contain mask-center mask-no-repeat`}
          style={{ maskImage: `url("${logo.src}")` }}
        />
      ) : (
        <img data-logo={provider.id} src={logo.src} alt="" className={size} />
      )}
    </span>
  );
}
