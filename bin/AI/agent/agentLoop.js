import { createMessage, getCutAnswerError, getAnswerText } from "../llm/modelAnswer.js";

// a loop that never stops is the failure that costs money: a few reads, a proposal, a fix, the answer
const maxAgentTurns = 12;

// a turn writes an answer or a few operations, not a whole ontology as a generation does
const agentTurnMaxOutputTokens = 32000;

// the page is sent what the model writes at most every 200 ms, not one event per token
const writingFlushIntervalMs = 200;
// the last tool results go back to the model whole, an older one is replaced: a follow-up question reads the recent ones
const keptToolResultCount = 5;
const droppedToolResultText = "result dropped from the conversation, run the tool again if it is needed";

// the model calls tools until it answers in text; null when the page closed meanwhile, no turn is paid for nobody.
// The text of every turn is streamed as textDelta events, a turn calling tools included: the page decides what it shows.
// toolTurns, when given, receives the tool calls and results of this answer, for a caller that keeps them in its conversation
async function runAgentLoop({ system, conversation, tools, toolFunctionsByName, getToolOutcome, usage, sendProgress, isRequestClosed, abortSignal, model, reasoningEffort, toolTurns }) {
    const messages = conversation.map((message) => ({ role: message.role, content: Array.isArray(message.content) ? message.content : String(message.content) }));
    for (let agentTurn = 0; agentTurn < maxAgentTurns; agentTurn++) {
        if (isRequestClosed()) {
            return null;
        }
        let unsentText = "";
        let lastFlushMs = 0;
        const flushText = function () {
            if (unsentText) {
                sendProgress({ type: "textDelta", text: unsentText });
                unsentText = "";
            }
            lastFlushMs = Date.now();
        };
        const completion = await createMessage(
            {
                system: system,
                messages: messages,
                tools: tools,
                maxTokens: agentTurnMaxOutputTokens,
                model: model,
                reasoningEffort: reasoningEffort,
                // the system prompt is sent again unchanged at every turn
                isPromptCached: true,
                // a closed page stops the turn under way, not only the next one
                abortSignal: abortSignal,
                onTextDelta: function (textDelta) {
                    unsentText += textDelta;
                    if (Date.now() - lastFlushMs >= writingFlushIntervalMs) {
                        flushText();
                    }
                },
            },
            usage,
        );
        flushText();
        const turnText = getAnswerText(completion);
        const cutAnswerError = getCutAnswerError(completion, turnText);
        if (cutAnswerError) {
            throw new Error(cutAnswerError);
        }
        const toolUses = completion.content.filter((block) => block.type == "tool_use");
        if (toolUses.length == 0) {
            return turnText;
        }
        messages.push({ role: "assistant", content: completion.content });
        const toolResults = [];
        for (const toolUse of toolUses) {
            sendProgress({ type: "toolCall", id: toolUse.id, name: toolUse.name, input: toolUse.input });
            let toolResult;
            try {
                toolResult = await toolFunctionsByName[toolUse.name](toolUse.input);
            } catch (toolError) {
                toolResult = { error: toolError.message };
            }
            sendProgress({ type: "toolResult", id: toolUse.id, name: toolUse.name, outcome: getToolOutcome(toolUse.name, toolResult), isError: Boolean(toolResult.error) });
            toolResults.push({ type: "tool_result", tool_use_id: toolUse.id, content: JSON.stringify(toolResult) });
        }
        messages.push({ role: "user", content: toolResults });
        if (toolTurns) {
            // the thinking of a past turn is not sent back to the model
            const keptBlocks = completion.content.filter((block) => block.type == "text" || block.type == "tool_use");
            toolTurns.push({ role: "assistant", content: keptBlocks }, { role: "user", content: toolResults });
        }
    }
    throw new Error("the agent stopped after " + maxAgentTurns + " turns without answering");
}

// the conversation as the model reads it, the tool results older than the last keptToolResultCount replaced
function getConversationWithRecentToolResults(messages) {
    let toolResultCount = 0;
    messages.forEach(function (message) {
        if (Array.isArray(message.content)) {
            toolResultCount += message.content.filter((block) => block.type == "tool_result").length;
        }
    });
    const droppedToolResultCount = toolResultCount - keptToolResultCount;
    let toolResultsSeen = 0;
    const conversation = messages.map(function (message) {
        if (!Array.isArray(message.content)) {
            return message;
        }
        const content = message.content.map(function (block) {
            if (block.type != "tool_result") {
                return block;
            }
            toolResultsSeen++;
            if (toolResultsSeen > droppedToolResultCount) {
                return block;
            }
            const droppedBlock = { type: "tool_result", tool_use_id: block.tool_use_id, content: droppedToolResultText };
            return droppedBlock;
        });
        const compactedMessage = { role: message.role, content: content };
        return compactedMessage;
    });
    return conversation;
}

export { keptToolResultCount, runAgentLoop, getConversationWithRecentToolResults };
