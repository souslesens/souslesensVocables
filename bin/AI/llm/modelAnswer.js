import llmClient from "./llmClient.js";

// the most OpenRouter lets the Claude 5.5 models write, reasoning included: a run is never cut by a limit of ours
const modelMaxOutputTokens = 128000;

const jsonBlockRegex = /```json[ \t]*\r?\n([\s\S]*?)```/;

// llmClient.createMessage as a promise, its token usage added to the counter when one is given
function createMessage(messageParams, usageCounter) {
    return new Promise((resolve, reject) => {
        llmClient.createMessage(messageParams, function (error, completion) {
            if (error) {
                return reject(error);
            }
            if (usageCounter) {
                usageCounter.input_tokens += completion.usage?.input_tokens ?? 0;
                usageCounter.output_tokens += completion.usage?.output_tokens ?? 0;
            }
            resolve(completion);
        });
    });
}

// an answer stopped by the output limit, in words a reader of the page understands; null when the answer is whole
function getCutAnswerError(completion, answerText) {
    if (completion?.stop_reason != "max_tokens") {
        return null;
    }
    const outputTokens = completion.usage?.output_tokens ?? 0;
    if (!answerText) {
        return "the model spent its whole output limit (" + outputTokens + " tokens) reasoning and wrote no answer";
    }
    return "the model reached its output limit (" + outputTokens + " tokens) before finishing its answer, after " + answerText.length + " characters";
}

function getAnswerText(completion) {
    const textBlocks = completion ? completion.content.filter((block) => block.type == "text") : [];
    const answerTexts = textBlocks.map((block) => block.text);
    return answerTexts.join("\n");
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

// { answer } or { error }: the JSON answer of the model to a single prompt
async function askJsonAnswer(prompt, modelId, reasoningEffort) {
    const messageParams = { messages: [{ role: "user", content: prompt }], model: modelId, maxTokens: modelMaxOutputTokens, reasoningEffort: reasoningEffort };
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

// a text field of an answer, trimmed, empty when the model wrote no text there
function readText(value) {
    const text = typeof value == "string" ? value.trim() : "";
    return text;
}

export { modelMaxOutputTokens, jsonBlockRegex, createMessage, getCutAnswerError, getAnswerText, readJsonAnswer, askJsonAnswer, readText };
