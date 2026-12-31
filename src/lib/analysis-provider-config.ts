export function selectedProvider(): string {
  return process.env.AI_PROVIDER?.trim().toLowerCase() || "groq";
}
