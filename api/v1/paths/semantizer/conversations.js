import { findUserSource } from "../../../../bin/user.js";
import { conversationIdRegex, listVersionConversations, saveConversation } from "../../../../bin/AI/conversations.js";
import { semantizerConversationKind } from "../../../../bin/semantizer/chat/semantizerChat.js";

export default function () {
    let operations = {
        GET,
        POST,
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
            res.status(500).json({ error: error.message });
        }
    }

    async function POST(req, res, _next) {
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
            res.status(500).json({ error: error.message });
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

    POST.apiDoc = {
        security: [{ restrictAdmin: [] }],
        summary: "Save a Semantizer chat conversation",
        description: "Creates or replaces the conversation of that id about the database.",
        operationId: "postSemantizerConversation",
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
                                messages: { type: "array", items: { type: "object" }, description: "The conversation as the chat route takes it." },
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
