export class GeminiAdapter {
  constructor(apiKey, model) {
    this.apiKey = apiKey;
    this.model = model;
  }

  async complete({ system, user }) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent?key=${encodeURIComponent(this.apiKey)}`;
    let response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
          generationConfig: { responseMimeType: "application/json" },
        }),
        signal: AbortSignal.timeout(120_000),
      });
    } catch (error) {
      if (error.name === "TimeoutError" || error.name === "AbortError") {
        throw new Error("AI request timed out after 120 seconds");
      }
      throw error;
    }
    if (!response.ok) {
      const error = new Error(`AI request failed (${response.status}): ${await response.text()}`);
      error.status = response.status;
      error.retryAfter = response.headers.get("retry-after");
      throw error;
    }
    const data = await response.json();
    return data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("");
  }
}
