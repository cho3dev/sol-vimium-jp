// The two models the AI panel can use: the one built into Chrome, and one the user runs themselves.
import { isLocalUrl, systemPrompt } from "./ai_core.js";

const sessionOptions = (language) => ({
  expectedInputs: [{ type: "text", languages: ["en", "ja"] }],
  expectedOutputs: [{ type: "text", languages: [language] }],
});

export const ChromeEngine = {
  budget: 3000,

  // One of "unavailable", "downloadable", "downloading" and "available".
  async availability(language) {
    if (!globalThis.LanguageModel) {
      return "unavailable";
    }
    try {
      return await LanguageModel.availability(sessionOptions(language));
    } catch {
      return "unavailable";
    }
  },

  // Chrome only downloads its model after the user has clicked or pressed a key.
  async download(language, onProgress) {
    const session = await LanguageModel.create({
      ...sessionOptions(language),
      monitor(m) {
        m.addEventListener("downloadprogress", (e) => onProgress(e.loaded));
      },
    });
    session.destroy();
  },

  async run(prompt, { language, schema, signal }) {
    const session = await LanguageModel.create({
      ...sessionOptions(language),
      initialPrompts: [{ role: "system", content: systemPrompt(language) }],
      signal,
    });
    try {
      return await session.prompt(prompt, { signal, ...(schema && { responseConstraint: schema }) });
    } finally {
      session.destroy();
    }
  },
};

export class LocalEngine {
  budget = 12000;

  constructor({ url, model }) {
    if (!isLocalUrl(url)) {
      throw new Error("not-local");
    }
    this.url = url.replace(/\/+$/, "") + "/chat/completions";
    this.model = model;
  }

  async run(prompt, { language, signal }) {
    const response = await fetch(this.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "omit",
      // A redirect could send the page's text somewhere else.
      redirect: "error",
      signal,
      body: JSON.stringify({
        model: this.model,
        temperature: 0.2,
        stream: false,
        messages: [
          { role: "system", content: systemPrompt(language) },
          { role: "user", content: prompt },
        ],
      }),
    });
    if (!response.ok) {
      throw new Error(`local-http-${response.status}`);
    }
    const text = (await response.json()).choices?.[0]?.message?.content;
    if (typeof text !== "string") {
      throw new Error("unreadable-answer");
    }
    // Some models think out loud first.
    return text.replace(/<think>[\s\S]*?<\/think>/g, "");
  }
}
