import { selectedProvider } from "@/lib/analysis-provider-config";

export function ProviderDisclosure() {
  const provider = selectedProvider();
  const label = provider === "groq"
    ? "Groq"
    : provider === "gemini"
      ? "Google Gemini"
      : "the selected provider (could not be loaded)";
  return <span>{label}</span>;
}
