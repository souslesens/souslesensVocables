import { findUserSource } from "../../../../../bin/user.js";
import { changeProposal } from "../../../../../bin/semantizer/changes/changeProposal.js";
import { describeExecutionError } from "../../../../../bin/errorText.js";

export default function () {
    let operations = {
        POST,
    };

    // the changes the chat makes with change_proposal, made by the user on a card: same names, same inputs, same log
    async function POST(req, res, _next) {
        try {
            const { source, databaseId, change, changeInput, clientSocketId } = req.body;
            const found = await findUserSource(req, source);
            if (found.error) {
                return res.status(found.status).json({ error: found.error });
            }
            const cardInput = changeInput || {};
            cardInput.rationale = "changed by the user on the card";
            const changed = await changeProposal(
                source,
                databaseId,
                change,
                cardInput,
                { userRequest: null, queries: [] },
                {
                    user: found.userInfo,
                    userSources: found.userSources,
                    clientSocketId: clientSocketId,
                },
            );
            if (changed.error) {
                return res.status(409).json({ error: changed.error });
            }
            res.status(200).json({ summary: changed.summary, step: changed.step, decidedSemantizer: changed.decidedSemantizer });
        } catch (error) {
            console.error("semantizer/proposalChange route error:", error);
            res.status(error.status || 500).json({ error: describeExecutionError(error) });
        }
    }

    POST.apiDoc = {
        security: [{ restrictLoggedUser: [] }],
        summary: "Change a proposal of Semantizer from a card, as the change_proposal tool of the chat does",
        description:
            "Removes or renames an entry, takes another class of the upper ontologies, undoes a decision, and the same on the relations. The change is logged in the changeLog of the semantizer and written in the mapping.",
        operationId: "semantizerProposalChange",
        parameters: [
            {
                name: "body",
                in: "body",
                required: true,
                schema: {
                    type: "object",
                    required: ["source", "databaseId", "change"],
                    properties: {
                        source: { type: "string" },
                        databaseId: { type: "string" },
                        change: {
                            type: "string",
                            description: "a change name of the change_proposal tool: remove_entry, update_class, undo_decision, add_superclass_option, undo_relation_decision...",
                        },
                        clientSocketId: {
                            type: "string",
                            description:
                                "the socket of the page, told on the aiDatabaseAnalysis channel once the relations of a class decided on a superclass the AI did not propose are proposed again",
                        },
                        changeInput: {
                            type: "object",
                            description: "the inputs of the change_proposal tool, step included: entry, reading, newLabel, existingClassIri, superClassIri, relation, propertyIri...",
                        },
                    },
                },
            },
        ],
        responses: {
            200: {
                description: "{ summary, step, decidedSemantizer }: the step changed, by its key in the decided semantizer, and the semantizer of the database as decided once the change is saved",
            },
            404: { description: "The source is unknown to the user." },
            409: { description: "The change does not apply to the proposals, its message says why." },
        },
        tags: ["AI"],
    };

    return operations;
}
