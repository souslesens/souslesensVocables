import SocketManager from "../../../../../bin/socketManager.js";
import { findUserSource } from "../../../../../bin/AI/ontologyFromDb/ontology/ontologyRuns.js";
import { databaseAnalysisChannel } from "../../../../../bin/AI/aiMappingModeler/databaseAnalysis.js";
import { generateMappingProposals } from "../../../../../bin/AI/aiMappingModeler/mappingProposal.js";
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
                SocketManager.message(clientSocketId, databaseAnalysisChannel, { databaseId: databaseId, message: "Mapping: " + stepText });
            };
            const generated = await generateMappingProposals(source, databaseId, found.userInfo, found.userSources, tellStep);
            if (generated.error) {
                return res.status(409).json({ error: generated.error });
            }
            res.status(200).json({ decidedSemantizer: generated.decidedSemantizer, droppedLinksText: generated.droppedLinksText });
        } catch (error) {
            console.error("semantizer/mapping route error:", error);
            res.status(error.status || 500).json({ error: describeExecutionError(error) });
        }
    }

    POST.apiDoc = {
        security: [{ restrictQuota: [], restrictLoggedUser: [] }],
        summary: "Propose the mapping of the classes of a database, step 6 of Semantizer",
        description:
            "For each class of steps 1 to 3, how one row of its main table gives one instance (identifier, URI, label), then what each column becomes: an existing or new " +
            "datatype property on a resource of the row, one subclass or one individual per value, an implicit class, " +
            "or left unmapped with its reason, each option with its probability and what the data shows of the column. Written in the mapping as semantizer.aiProposals.mapping, the evidences of the columns as semantizer.computed.columnEvidences.",
        operationId: "semantizerMapping",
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
            409: { description: "The classes of steps 1 to 3 are not proposed, or the ontologies are not prepared." },
        },
        tags: ["AI"],
    };

    return operations;
}
