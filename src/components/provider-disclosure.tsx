"use client";

import { useEffect, useState } from "react";

export function ProviderDisclosure() {
  const [provider, setProvider] = useState("");
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/provider", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) {
          if (active) setUnavailable(true);
          return;
        }
        const data: unknown = await response.json();
        if (typeof data === "object" && data !== null && "provider" in data && (data.provider === "groq" || data.provider === "gemini")) {
          if (active) setProvider(data.provider === "groq" ? "Groq" : "Google Gemini");
        }
      })
      .catch(() => {
        if (active) setUnavailable(true);
      });
    return () => {
      active = false;
    };
  }, []);

  return <span aria-live="polite">{provider || (unavailable ? "the selected provider (could not be loaded)" : "the provider selected by this server")}</span>;
}
