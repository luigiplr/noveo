// Which lab made a model, from its id: a gateway's "vendor/model" prefix, else the model's name
// ("claude-…", "gpt-…", "gemini-…"). The model menu shows the lab's mark beside each model and
// groups a gateway's long list by lab. Pure, so a test can run it.

export type Lab = "anthropic" | "openai" | "google" | "meta" | "mistral" | "deepseek" | "xai" | "qwen" | "moonshot" | "perplexity" | "nvidia" | "other";

const LABEL: Record<Lab, string> = {
  anthropic: "Anthropic", openai: "OpenAI", google: "Google", meta: "Meta", mistral: "Mistral", deepseek: "DeepSeek",
  xai: "xAI", qwen: "Qwen", moonshot: "Moonshot", perplexity: "Perplexity", nvidia: "NVIDIA", other: "Other",
};

/** Labs in the order a gateway's list shows them: the ones people pick most first. */
export const LAB_ORDER: Lab[] = ["anthropic", "openai", "google", "xai", "meta", "mistral", "deepseek", "qwen", "moonshot", "perplexity", "nvidia", "other"];

const PREFIX: Record<string, Lab> = {
  anthropic: "anthropic", openai: "openai", google: "google", "meta-llama": "meta", meta: "meta", mistralai: "mistral", mistral: "mistral",
  deepseek: "deepseek", "deepseek-ai": "deepseek", "x-ai": "xai", xai: "xai", qwen: "qwen", alibaba: "qwen", moonshotai: "moonshot", moonshot: "moonshot",
  perplexity: "perplexity", nvidia: "nvidia",
};

const NAME: [RegExp, Lab][] = [
  [/claude|^(opus|sonnet|haiku|fable)\b/i, "anthropic"],
  [/^(gpt|o\d|chatgpt|codex)/i, "openai"],
  [/gemini|gemma/i, "google"],
  [/llama/i, "meta"],
  [/mistral|codestral|magistral|devstral|ministral/i, "mistral"],
  [/deepseek/i, "deepseek"],
  [/grok/i, "xai"],
  [/qwen|qwq/i, "qwen"],
  [/kimi/i, "moonshot"],
  [/sonar/i, "perplexity"],
  [/nemotron/i, "nvidia"],
];

export function labOf(id: string): Lab {
  const parts = id.split("/");
  const byPrefix = parts.length > 1 ? PREFIX[parts[0]!.toLowerCase()] : undefined;
  if (byPrefix) return byPrefix;
  const name = parts.at(-1) ?? id;
  return NAME.find(([re]) => re.test(name))?.[1] ?? "other";
}

export const labLabel = (lab: Lab) => LABEL[lab];
