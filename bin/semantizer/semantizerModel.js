import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { modelMaxOutputTokens, createMessage, getAnswerText, getCutAnswerError, readJsonAnswer } from "../AI/llm/modelAnswer.js";

// the prompts of the steps, read by their file name
const promptsDirectory = join(dirname(fileURLToPath(import.meta.url)), "prompts");
// OpenRouter id, fixed here as in the suggestions: the page does not choose the model; as good as Claude Opus 5.5 on the
// pazflor keys, for a third of its price
const semantizerModelId = "openai/gpt-6.1-sol";
const semantizerReasoningEffort = "medium";

// { answer } or { error }: the JSON answer of the model the analysis relies on
async function askKeyModel(prompt) {
    const messageParams = { messages: [{ role: "user", content: prompt }], model: semantizerModelId, maxTokens: modelMaxOutputTokens, reasoningEffort: semantizerReasoningEffort };
    let completion;
    try {
        completion = await createMessage(messageParams, { input_tokens: 0, output_tokens: 0 });
    } catch (callError) {
        return { error: "the model could not be called: " + callError.message };
    }
    const answerText = getAnswerText(completion);
    const cutAnswerError = getCutAnswerError(completion, answerText);
    if (cutAnswerError) {
        return { error: cutAnswerError };
    }
    const readAnswer = readJsonAnswer(answerText);
    return readAnswer;
}

export { semantizerModelId, semantizerReasoningEffort, askKeyModel, promptsDirectory };
