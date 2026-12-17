import { Reply, askQuestion } from "#questions.js";
import { defineTool } from "#tools/models.js";

const MAX_OPTIONS = 3;

const RESULTS: Record<Reply["via"], (text: string) => string> = {
  user: (text) => `User's answer: ${text}`,
  recommended: (text) => `The user accepted your recommended answer: ${text}`,
  auto: (text) => `Your recommended answer was accepted automatically: ${text}. The user wants you to carry on this way until the end of the turn, with no more questions.`,
};

export default defineTool({
  name: "question",
  description:
    "Asks the user one question and waits for the answer, which is returned as the result. Only you stop: other agents keep working. " +
    "Use it only when the answer changes what you will do and you cannot find it in the files, in the task or with other tools. " +
    "You must always propose the answer you recommend: the user can accept it with one click, pick another option or write their own. " +
    "Never use it to ask for confirmation of something already requested.",
  parameters: {
    properties: {
      text: { type: "string", description: "The question, short and self-contained: the user may not know what you are working on" },
      recommended: { type: "string", description: "The answer you would choose yourself, short and complete" },
      reason: { type: "string", description: "Why you recommend it, in a few words" },
      options: { type: "array", items: { type: "string" }, description: `Up to ${MAX_OPTIONS} other short answers, without the recommended one` },
    },
    required: ["text", "recommended"],
  },
  exec: async ({ text, recommended, reason, options }, { agentId, signal }) => {
    const clean = (value: unknown) => (typeof value === "string" ? value.trim() : "");
    if (!clean(text)) throw new Error("Missing question text");
    if (!clean(recommended)) throw new Error('Missing "recommended": call question again with the answer you recommend');

    const others = Array.isArray(options) ? options.map(clean).filter((o) => o && o !== clean(recommended)) : [];
    const reply = await askQuestion(
      agentId,
      {
        text: clean(text),
        recommended: clean(recommended),
        reason: clean(reason) || undefined,
        options: [...new Set(others)].slice(0, MAX_OPTIONS),
      },
      signal
    );
    return RESULTS[reply.via](reply.text);
  },
});
