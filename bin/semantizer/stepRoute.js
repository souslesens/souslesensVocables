import SocketManager from "../socketManager.js";
import { findUserSource } from "../AI/ontologyFromDb/ontology/ontologyRuns.js";
import { databaseAnalysisChannel } from "./database/databaseAnalysis.js";
import { describeExecutionError } from "../errorText.js";

// the POST operation of a step route of Semantizer, the routes differing only by the step proposed and their doc:
// stepRoute: {
//   routeName,          the last segment of the route, for the log
//   stepLabel,          leads each step text told on the socket of the page
//   generateProposals,  async (source, databaseId, foundSource, tellStep) => { decidedSemantizer, droppedLinksText } or { error }
//   summary, description, operationId, conflictDescription   the Swagger doc of the route
// }
function getSemantizerStepOperations(stepRoute) {
    async function POST(req, res, _next) {
        try {
            const { source, databaseId, clientSocketId } = req.body;
            const found = await findUserSource(req, source);
            if (found.error) {
                return res.status(found.status).json({ error: found.error });
            }
            // the page shows the steps as it shows those of the database analysis
            const tellStep = function (stepText) {
                SocketManager.message(clientSocketId, databaseAnalysisChannel, { databaseId: databaseId, message: stepRoute.stepLabel + ": " + stepText });
            };
            const generated = await stepRoute.generateProposals(source, databaseId, found, tellStep);
            if (generated.error) {
                return res.status(409).json({ error: generated.error });
            }
            res.status(200).json({ decidedSemantizer: generated.decidedSemantizer, droppedLinksText: generated.droppedLinksText });
        } catch (error) {
            console.error("semantizer/" + stepRoute.routeName + " route error:", error);
            res.status(error.status || 500).json({ error: describeExecutionError(error) });
        }
    }

    POST.apiDoc = {
        security: [{ restrictQuota: [], restrictLoggedUser: [] }],
        summary: stepRoute.summary,
        description: stepRoute.description,
        operationId: stepRoute.operationId,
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
            409: { description: stepRoute.conflictDescription },
        },
        tags: ["AI"],
    };

    const operations = { POST };
    return operations;
}

export { getSemantizerStepOperations };
