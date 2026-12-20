/** Ask one question using Pi's TUI or RPC dialogs. No UI or user cancellation is never an answer. */
export async function askQuestion(ctx, { question, options = [], otherLabel = "Other (free text)" }, signal) {
  if (!ctx.hasUI) return { status: "unavailable" };
  if (signal?.aborted) return { status: "cancelled" };
  if (!question?.trim() || options.some((option) => !option.trim()) || new Set(options).size !== options.length || options.includes(otherLabel)) {
    throw new Error("Question and options must be non-empty; options must be unique and differ from the free-text label.");
  }

  if (options.length) {
    const choice = await ctx.ui.select(question, [...options, otherLabel], { signal });
    if (signal?.aborted || choice === undefined) return { status: "cancelled" };
    if (choice !== otherLabel) {
      if (!options.includes(choice)) throw new Error("Unexpected selection returned by UI.");
      return { status: "answered", answer: choice, source: "option" };
    }
  }

  const answer = await ctx.ui.input(question, "", { signal });
  if (signal?.aborted || answer === undefined || !answer.trim()) return { status: "cancelled" };
  return { status: "answered", answer, source: "text" };
}

/** Register the reusable single-question tool with a Pi extension API. */
export function registerQuestionnaireTool(pi) {
  pi.registerTool({
    name: "questionnaire",
    label: "Questionnaire",
    description: "Ask one question. Options are optional; free text is always available. Cancellation is not an answer.",
    executionMode: "sequential",
    parameters: {
      type: "object",
      properties: {
        question: { type: "string", minLength: 1, description: "One concise question in the user's language" },
        options: { type: "array", items: { type: "string", minLength: 1 }, maxItems: 10, description: "Optional unique suggested answers" },
        otherLabel: { type: "string", minLength: 1, description: "Localized label for entering a different answer" },
      },
      required: ["question", "otherLabel"],
    },
    async execute(_id, params, signal, _onUpdate, ctx) {
      const result = await askQuestion(ctx, params, signal);
      return {
        content: [{ type: "text", text: JSON.stringify(result) }],
        details: result,
      };
    },
  });
}
