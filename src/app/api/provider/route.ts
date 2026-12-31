import { NextResponse } from "next/server";
import { selectedProvider } from "@/lib/analysis-provider-config";

export const runtime = "nodejs";

export async function GET() {
  const provider = selectedProvider();
  if (provider !== "groq" && provider !== "gemini") {
    return NextResponse.json({ error: { code: "invalid_provider", message: "The AI provider is not configured correctly." } }, { status: 500 });
  }
  return NextResponse.json({ provider }, { headers: { "Cache-Control": "no-store" } });
}
