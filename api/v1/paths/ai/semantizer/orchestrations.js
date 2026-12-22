import SocketManager from "../../../../../bin/socketManager.js";
import { findUserSource } from "../../../../../bin/AI/ontologyFromDb/ontology/ontologyRuns.js";
import { databaseAnalysisChannel } from "../../../../../bin/AI/aiMappingModeler/databaseAnalysis.js";
import { generateOrchestrationProposals } from "../../../../../bin/AI/aiMappingModeler/linksProposal.js";
import { describeExecutionError } from "../../../../../bin/errorText.js";

export default function () {
    let operations = {
        POST,
    };

    async function POST(req, res, _next) {
        try {
            const { source, databaseId, clientSocketId } = req.body;
            const found = await findUserSource(req, source);
            if (found.error) {
                return res.status(found.status).json({ error: found.error });
            }
            // the page shows the steps as it shows those of the database analysis
            const tellStep = function (stepText) {
                SocketManager.message(clientSocketId, databaseAnalysisChannel, { databaseId: databaseId, message: "Orchestration classes: " + stepText });
            };
            const generated = await generateOrchestrationProposals(source, databaseId, found.userInfo, tellStep);
            if (generated.error) {
                return res.status(409).json({ error: generated.error });
            }
            res.status(200).json({ decidedSemantizer: generated.decidedSemantizer, droppedLinksText: generated.droppedLinksText });
        } catch (error) {
            console.error("semantizer/orchestrations route error:", error);
            res.status(error.status || 500).json({ error: describeExecutionError(error) });
        }
    }

    POST.apiDoc = {
        security: [{ restrictQuota: [], restrictLoggedUser: [] }],
        summary: "Propose the orchestration classes joining the classes of a database, step 3 of Semantizer",
        description:
            "The model names the tables holding each class of steps 1 and 2, then the orchestration classes of the business joining them (events, processes, relationships), " +
            "held by tables or implicit in columns, read and classified as the classes of steps 1 and 2. An undecided class is given with its alternatives. Written in the mapping as semantizer.aiProposals.orchestrations, in place of the classes proposed before and their decisions; the classes the user added stay.",
        operationId: "semantizerOrchestrations",
        parameters: [
            {
                name: "body",
                in: "body",
                required: true,
                schema: {
                    type: "object",
                    required: ["source", "databaseId"],
                    properties: {
                        source: { type: "string" },
                        databaseId: { type: "string" },
                        clientSocketId: { type: "string", description: "the socket of the page, told each step on the aiDatabaseAnalysis channel" },
                    },
                },
            },
        ],
        responses: {
            200: {
                description:
                    "{ decidedSemantizer: the semantizer of the database as decided, the shape of GET /ai/semantizer/proposals, droppedLinksText: the relations added by hand dropped with their class, empty when none }",
            },
            404: { description: "The source is unknown to the user." },
            409: { description: "The master data or the core reference data are not proposed, the ontologies are not prepared, or the model failed." },
        },
        tags: ["AI"],
    };

    return operations;
}
