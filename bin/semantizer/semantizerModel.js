import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { modelMaxOutputTokens, createMessage, getAnswerText, getCutAnswerError, readJsonAnswer } from "../AI/llm/modelAnswer.js";

// the prompts of the steps, read by their file name; a block several prompts share is a file of shared/, written in them as
// {prompt:database_description}
const promptsDirectory = join(dirname(fileURLToPath(import.meta.url)), "prompts");
const sharedPromptsDirectory = join(promptsDirectory, "shared");
const sharedPromptPlaceholderRegex = /\{prompt:([a-z_]+)\}/g;
// OpenRouter id, fixed here: the page does not choose the model; as good as Claude Opus 5.5 on the pazflor keys, for a
// third of its price
const semantizerModelId = "openai/gpt-6.1-sol";
const semantizerReasoningEffort = "medium";

// { answer } or { error }: the JSON answer of the model the analysis relies on
async function askSemantizerModel(prompt) {
    const messageParams = { messages: [{ role: "user", content: prompt }], model: semantizerModelId, maxTokens: modelMaxOutputTokens, reasoningEffort: semantizerReasoningEffort };
    let completion;
    try {
        completion = await createMessage(messageParams);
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

// the text of prompts/<promptName>.md, the shared blocks it names written in their place
function readSemantizerPrompt(promptName) {
    const promptText = readFileSync(join(promptsDirectory, promptName + ".md"), "utf8");
    const resolvedPrompt = promptText.replace(sharedPromptPlaceholderRegex, function (placeholder, sharedPromptName) {
        const sharedPromptText = readFileSync(join(sharedPromptsDirectory, sharedPromptName + ".md"), "utf8");
        return sharedPromptText.trimEnd();
    });
    return resolvedPrompt;
}

export { semantizerModelId, semantizerReasoningEffort, askSemantizerModel, readSemantizerPrompt };
