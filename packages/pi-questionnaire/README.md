# pi-questionnaire

Internal, reusable JavaScript library for Pi extensions; not a standalone Pi extension. Call `registerQuestionnaireTool(pi)` in an extension to register the `questionnaire` tool. It owns the tool schema, execution, and dialog handling. Its underlying `askQuestion(ctx, { question, options?, otherLabel? }, signal?)` function asks one question using Pi's `select` and `input` dialogs, including RPC. With options, users can also enter free text. With no options, it asks for text directly. The result is `{ status: "answered", answer, source: "option" | "text" }`, `{ status: "cancelled" }`, or `{ status: "unavailable" }` when there is no UI. Empty input counts as cancellation. Pass a localized `otherLabel` where appropriate.

Consumers must include the module in their own distribution. The AGENTS.md builder declares it as a local development dependency and bundles its code into the extension at build time; it does not require this sibling directory at runtime. The library itself performs no file writes or network requests. Answers are returned to the calling extension; Pi may persist tool results in session history.

Run `npm test` in this directory.
