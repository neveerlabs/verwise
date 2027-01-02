export class OpenAICompatibleAdapter {
  constructor(baseUrl, apiKey, model) {
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.apiKey = apiKey;
    this.model = model;
  }

  async complete({ system, user }) {
    const headers = { "content-type": "application/json" };
    if (this.apiKey) headers.authorization = `Bearer ${this.apiKey}`;
    const send = async (includeResponseFormat) => {
      const body = {
        model: this.model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      };
      const supportsResponseFormat = includeResponseFormat
        && !/reasoner|thinking/i.test(this.model);
      if (supportsResponseFormat) body.response_format = { type: "json_object" };

      return fetch(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(120_000),
      });
    };

    let response;
    try {
      response = await send(true);
      if (!response.ok && response.status === 400 && /reasoner|thinking/i.test(this.model)) {
        response = await send(false);
      } else if (!response.ok && response.status === 400) {
        const errorText = await response.clone().text();
        if (/response_format|json_object/i.test(errorText)) response = await send(false);
      }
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
    return data.choices?.[0]?.message?.content;
  }
}
