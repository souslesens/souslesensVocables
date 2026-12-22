import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { modelMaxOutputTokens, createMessage, getAnswerText, getCutAnswerError, jsonBlockRegex } from "../AI/ontologyFromDb/ontology/ontologyAnswer.js";

// OpenRouter id, fixed here as in the suggestions: the page does not choose the model; as good as Claude Opus 5.5 on the
// pazflor keys, for a third of its price
// the prompts of the steps, read by their file name
const promptsDirectory = join(dirname(fileURLToPath(import.meta.url)), "prompts");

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

// { answer } or { error }: the JSON object of an answer, in a code fence or not
function readJsonAnswer(answerText) {
    const jsonBlockMatch = answerText.match(jsonBlockRegex);
    try {
        const answer = JSON.parse(jsonBlockMatch ? jsonBlockMatch[1] : answerText);
        return { answer: answer };
    } catch {
        return { error: "the model gave an unreadable answer" };
    }
}

function readText(value) {
    const text = typeof value == "string" ? value.trim() : "";
    return text;
}

export { semantizerModelId, askKeyModel, readJsonAnswer, promptsDirectory, readText };
