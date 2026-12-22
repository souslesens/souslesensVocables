import SocketManager from "../../../../../bin/socketManager.js";
import { findUserSource } from "../../../../../bin/AI/ontologyFromDb/ontology/ontologyRuns.js";
import { databaseAnalysisChannel } from "../../../../../bin/AI/aiMappingModeler/databaseAnalysis.js";
import { generateLinkProposals } from "../../../../../bin/AI/aiMappingModeler/linksProposal.js";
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
                SocketManager.message(clientSocketId, databaseAnalysisChannel, { databaseId: databaseId, message: "Links: " + stepText });
            };
            const generated = await generateLinkProposals(source, databaseId, found.userInfo, found.userSources, tellStep);
            if (generated.error) {
                return res.status(409).json({ error: generated.error });
            }
            res.status(200).json({ decidedSemantizer: generated.decidedSemantizer, droppedLinksText: generated.droppedLinksText });
        } catch (error) {
            console.error("semantizer/links route error:", error);
            res.status(error.status || 500).json({ error: describeExecutionError(error) });
        }
    }

    POST.apiDoc = {
        security: [{ restrictQuota: [], restrictLoggedUser: [] }],
        summary: "Propose the links between the classes of a database, step 4 of Semantizer",
        description:
            "One link per foreign key between the tables of the classes of steps 1 to 3, and per row carrying an implicit orchestration class, each with the object properties " +
            "of the upper ontologies proposed for it; a link touching an undecided class gets options per combination of the superclasses its two classes may take. Written in the mapping as semantizer.aiProposals.links, in place of the links proposed before and their decisions; the links the user added stay.",
        operationId: "semantizerLinks",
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
            409: { description: "The classes of steps 1 to 3 are not proposed, the ontologies are not prepared, or the model failed." },
        },
        tags: ["AI"],
    };

    return operations;
}
