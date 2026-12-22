import { findUserSource } from "../../../../../bin/user.js";
import { answerChat } from "../../../../../bin/semantizer/chat/semantizerChat.js";
import { keptToolResultCount } from "../../../../../bin/AI/agent/agentLoop.js";
import { describeExecutionError } from "../../../../../bin/errorText.js";

export default function () {
    let operations = {
        POST,
    };

    async function POST(req, res, _next) {
        // a closed page stops the loop at the next turn, no model call is paid for nobody
        let isRequestClosed = false;
        const modelAbortController = new AbortController();
        res.on("close", function () {
            isRequestClosed = true;
            modelAbortController.abort();
        });
        function sendProgress(progressEvent) {
            if (!res.headersSent) {
                res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
                res.flushHeaders();
            }
            res.write(JSON.stringify(progressEvent) + "\n");
        }

        try {
            const found = await findUserSource(req, req.body.source);
            if (found.error) {
                return res.status(found.status).json({ error: found.error });
            }
            const userContext = { user: found.userInfo, userSources: found.userSources };
            const answered = await answerChat(req.body, userContext, sendProgress, () => isRequestClosed, modelAbortController.signal);
            if (answered.error) {
                return res.status(answered.status).json({ error: answered.error, isSourceNotPrepared: answered.isSourceNotPrepared });
            }
            if (answered.answerText === null) {
                return;
            }
            sendProgress({ type: "answer", text: answered.answerText, toolTurns: answered.toolTurns });
            res.end();
        } catch (error) {
            // the page stopped the answer: the model call under way was aborted on purpose
            if (isRequestClosed) {
                return;
            }
            console.error("semantizer/chat route error:", error);
            if (!res.headersSent) {
                return res.status(error.status || 500).json({ error: describeExecutionError(error) });
            }
            sendProgress({ type: "error", error: describeExecutionError(error) });
            res.end();
        }
    }

    POST.apiDoc = {
        security: [{ restrictQuota: [], restrictLoggedUser: [] }],
        summary: "Answer the questions of the user of Semantizer about the proposals of its steps and the data of the database",
        description:
            "POST the source, the database opened, what the user has open on the screen and the conversation. The model sees the proposals of every step of the database, " +
            "the screen and the schema with its keys, and reads the data with read-only SELECTs. Answers one JSON event per line: " +
            "textDelta, toolCall, toolResult, resultTable { purpose, sql, columns, rows } for each query read, proposalChange { summary, step, decidedSemantizer } for each change of the proposals the user asked for, " +
            "then answer { text, toolTurns } or error { error }. toolTurns are the tool calls and results of the answer, to put in the conversation before its text: " +
            "the next question sends them back, and the model reads the last " +
            keptToolResultCount +
            " tool results whole.",
        operationId: "semantizerChat",
        parameters: [
            {
                name: "body",
                in: "body",
                required: true,
                schema: {
                    type: "object",
                    required: ["source", "databaseId", "messages"],
                    properties: {
                        source: { type: "string" },
                        databaseId: { type: "string" },
                        clientSocketId: {
                            type: "string",
                            description: "the socket of the page, told on the aiDatabaseAnalysis channel once the relations of a class decided by the chat are proposed again",
                        },
                        screen: { type: "object", description: "what the user has open: the database, the step, the card of an entry and the choices on it" },
                        messages: {
                            type: "array",
                            items: {
                                type: "object",
                                properties: {
                                    role: { type: "string", enum: ["user", "assistant"] },
                                    content: { description: "The text of a turn, or the content blocks of a tool turn as the answer event gave them" },
                                },
                                required: ["role", "content"],
                            },
                        },
                    },
                },
            },
        ],
        responses: {
            200: { description: "One JSON event per line, the last one answer or error." },
            404: { description: "The source is unknown to the user." },
            409: {
                description: "The master data of the database are not proposed yet, or the ontologies of the source are not prepared since the server started: { error, isSourceNotPrepared: true }.",
            },
        },
        tags: ["AI"],
    };

    return operations;
}
