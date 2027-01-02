export class AnthropicAdapter {
  constructor(apiKey, model) {
    this.apiKey = apiKey;
    this.model = model;
  }

  async complete({ system, user }) {
    let response;
    try {
      response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": this.apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: this.model,
          system,
          messages: [{ role: "user", content: user }],
          max_tokens: 2048,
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
    return data.content?.map((block) => block.text ?? "").join("");
  }
}
