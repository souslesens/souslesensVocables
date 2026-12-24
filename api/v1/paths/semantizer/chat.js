import { findUserSource } from "../../../../bin/user.js";
import { answerChat, semantizerConversationKind } from "../../../../bin/semantizer/chat/semantizerChat.js";
import { keptToolResultCount } from "../../../../bin/AI/agent/agentLoop.js";
import { conversationIdRegex, listVersionConversations, saveConversation } from "../../../../bin/AI/conversations.js";
import { describeExecutionError } from "../../../../bin/errorText.js";

// one JSON event per line, the headers sent with the first one
function sendProgress(res, progressEvent) {
    if (!res.headersSent) {
        res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
        res.flushHeaders();
    }
    res.write(JSON.stringify(progressEvent) + "\n");
}

export default function () {
    let operations = {
        POST,
        GET,
        PUT,
    };

    async function POST(req, res, _next) {
        // a closed page stops the loop at the next turn, no model call is paid for nobody
        let isRequestClosed = false;
        const modelAbortController = new AbortController();
        res.on("close", function () {
            isRequestClosed = true;
            modelAbortController.abort();
        });
        try {
            const found = await findUserSource(req, req.body.source);
            if (found.error) {
                return res.status(found.status).json({ error: found.error });
            }
            const userContext = { user: found.userInfo, userSources: found.userSources };
            const answered = await answerChat(
                req.body,
                userContext,
                (progressEvent) => sendProgress(res, progressEvent),
                () => isRequestClosed,
                modelAbortController.signal,
            );
            if (answered.error) {
                return res.status(answered.status).json({ error: answered.error, isSourceNotPrepared: answered.isSourceNotPrepared });
            }
            if (answered.answerText === null) {
                return;
            }
            sendProgress(res, { type: "answer", text: answered.answerText, toolTurns: answered.toolTurns });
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
            sendProgress(res, { type: "error", error: describeExecutionError(error) });
            res.end();
        }
    }

    POST.apiDoc = {
        security: [{ restrictQuota: [], restrictLoggedUser: [] }],
        summary: "Answer the questions of the user of Semantizer about the proposals of its steps and the data of the database",
        description:
            "POST the source, the database opened, what the user has open on the screen and the conversation. The model sees the proposals of every step of the database, " +
            "the screen and the schema with its keys, and reads the data with read-only SELECTs. Answers one JSON event per line: " +
            "textDelta, toolCall, toolResult, resultTable { purpose, sql, columns, rows } for each query read, proposalChange { summary, step, semantizerState } for each change of the proposals the user asked for, " +
            "then answer { text, toolTurns } or error { error }. toolTurns are the tool calls and results of the answer, to put in the conversation before its text: " +
            "the next question sends them back, and the model reads the last " +
            keptToolResultCount +
            " tool results whole.",
        operationId: "postSemantizerChat",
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
                        screen: { type: "object", description: "what the user has open: the database, the step, the card of an entity and the choices on it" },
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
        tags: ["Semantizer"],
    };

    async function GET(req, res, _next) {
        try {
            const found = await findUserSource(req, req.query.source);
            if (found.error) {
                return res.status(found.status).json({ error: found.error });
            }
            const conversations = await listVersionConversations(req.query.source, semantizerConversationKind, req.query.databaseId);
            res.status(200).json({ conversations: conversations });
        } catch (error) {
            console.error(error);
            res.status(error.status || 500).json({ error: describeExecutionError(error) });
        }
    }

    GET.apiDoc = {
        security: [{ restrictAdmin: [] }],
        summary: "List the Semantizer chat conversations about a database",
        description: "Lists the conversations of the Semantizer chat saved for a source under `data/semanticVirtualDB/conversations/<source>/` about one database, last updated first.",
        operationId: "getSemantizerConversations",
        parameters: [
            { name: "source", in: "query", type: "string", required: true, description: "Source whose conversations are read." },
            { name: "databaseId", in: "query", type: "string", required: true, description: "Database the conversations are about." },
        ],
        responses: {
            200: { description: "{ conversations: [{ conversationId, kind, versionNames, messages, updatedAt }] }, versionNames holding the database id" },
            404: { description: "The source is unknown to the user." },
        },
        tags: ["Semantizer"],
    };

    async function PUT(req, res, _next) {
        try {
            const found = await findUserSource(req, req.body.source);
            if (found.error) {
                return res.status(found.status).json({ error: found.error });
            }
            const conversation = req.body.conversation;
            if (!conversationIdRegex.test(conversation.conversationId)) {
                return res.status(400).json({ error: "conversationId must be 8 to 64 lowercase letters, digits or dashes" });
            }
            await saveConversation(req.body.source, {
                conversationId: conversation.conversationId,
                kind: semantizerConversationKind,
                versionNames: [req.body.databaseId],
                messages: conversation.messages,
                updatedAt: new Date().toISOString(),
            });
            res.status(200).json({ saved: conversation.conversationId });
        } catch (error) {
            console.error(error);
            res.status(error.status || 500).json({ error: describeExecutionError(error) });
        }
    }

    PUT.apiDoc = {
        security: [{ restrictAdmin: [] }],
        summary: "Save a Semantizer chat conversation",
        description: "Creates or replaces the conversation of that id about the database.",
        operationId: "putSemantizerConversation",
        parameters: [
            {
                name: "body",
                in: "body",
                required: true,
                schema: {
                    type: "object",
                    required: ["source", "databaseId", "conversation"],
                    properties: {
                        source: { type: "string" },
                        databaseId: { type: "string" },
                        conversation: {
                            type: "object",
                            required: ["conversationId", "messages"],
                            properties: {
                                conversationId: { type: "string", description: "Chosen by the page at the first message: 8 to 64 lowercase letters, digits or dashes." },
                                messages: { type: "array", items: { type: "object" }, description: "The conversation as POST takes it." },
                            },
                        },
                    },
                },
            },
        ],
        responses: {
            200: { description: "{ saved: conversationId }" },
            400: { description: "A malformed conversation." },
            404: { description: "The source is unknown to the user." },
        },
        tags: ["Semantizer"],
    };

    return operations;
}
