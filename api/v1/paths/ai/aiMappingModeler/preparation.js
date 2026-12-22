import { findUserSource } from "../../../../../bin/user.js";
import { prepareSource } from "../../../../../bin/AI/aiMappingModeler/sourcePreparation.js";
import { prepareSource as prepareSemantizerSource } from "../../../../../bin/semantizer/sourcePreparation.js";
import { startDatabaseAnalysis, followDatabaseAnalysis } from "../../../../../bin/semantizer/database/databaseAnalysis.js";
import { describeExecutionError } from "../../../../../bin/errorText.js";

export default function () {
    let operations = {
        POST,
    };

    async function POST(req, res, _next) {
        try {
            const source = req.body.source;
            const upperOntologies = req.body.upperOntologies || [];
            const databaseIds = req.body.databaseIds || [];
            const found = await findUserSource(req, source);
            if (found.error) {
                return res.status(found.status).json({ error: found.error });
            }
            const unknownSources = upperOntologies.filter((upperOntology) => !found.userSources[upperOntology]);
            if (unknownSources.length > 0) {
                return res.status(404).json({ error: "sources not found: " + unknownSources.join(", ") });
            }
            databaseIds.forEach(function (databaseId) {
                startDatabaseAnalysis(source, databaseId, found.userInfo);
                followDatabaseAnalysis(databaseId, req.body.clientSocketId);
            });
            const userContext = { user: found.userInfo, userSources: found.userSources };
            // the analysis started above proposes the master data on the ontologies Semantizer prepares, apart from these
            const [preparedSource] = await Promise.all([prepareSource(source, upperOntologies, databaseIds, userContext), prepareSemantizerSource(source, upperOntologies, databaseIds, userContext)]);
            res.status(200).json({ databaseErrors: preparedSource.databaseErrors });
        } catch (error) {
            console.error(error);
            res.status(500).json({ error: describeExecutionError(error) });
        }
    }

    POST.apiDoc = {
        security: [{ restrictAdmin: [] }],
        summary: "Prepare the column class suggestions of a source",
        description:
            "Reads the classes of the upper ontologies and the schemas of the databases once, when the AI Mapping Modeler opens, " +
            "so that a suggestion pays only the call to the model. POST a source, its upper ontologies, most abstract first, and its database ids. " +
            "For a database whose keys the mapping of the source holds no analysis of yet, starts in the background, once, the analysis that finds the primary and foreign keys its schema does not declare; " +
            "GET /ai/semantizer/proposals tells when it ends.",
        operationId: "prepareColumnClassSuggestion",
        parameters: [
            {
                name: "body",
                in: "body",
                required: true,
                schema: {
                    type: "object",
                    required: ["source"],
                    properties: {
                        source: { type: "string" },
                        upperOntologies: { type: "array", items: { type: "string" } },
                        databaseIds: { type: "array", items: { type: "string" } },
                        clientSocketId: { type: "string", description: "the socket of the page, told each step of the analysis on the aiDatabaseAnalysis channel" },
                    },
                },
            },
        ],
        responses: {
            200: { description: "{ databaseErrors }, the databases whose schema could not be read" },
            404: { description: "The source or an upper ontology is unknown to the user." },
        },
        tags: ["AI"],
    };

    return operations;
}
