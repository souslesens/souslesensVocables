import userManager from "../../../../bin/user.js";
import { sourceModel } from "../../../../model/sources.js";
import { getUpperOntologyClassesText } from "../../../../bin/AI/ontologyFromDb/upperOntologyModel.js";
import { getImportedOntologies } from "../../../../bin/AI/ontologyFromDb/ontology/restrictionCheck.js";

export default function () {
    let operations = {
        GET,
    };

    async function GET(req, res, _next) {
        try {
            const userInfo = await userManager.getUser(req.user);
            const userSources = await sourceModel.getUserSources(userInfo.user);
            const source = userSources[req.query.source];
            if (!source) {
                return res.status(404).json({ error: req.query.source + " not found" });
            }
            const importedOntologies = getImportedOntologies(source.imports || [], userSources);
            // an import without graph has no ontology model to write
            const upperOntologies = importedOntologies.filter((importedOntology) => userSources[importedOntology].graphUri);
            const upperOntologyClasses = await getUpperOntologyClassesText(upperOntologies, { user: userInfo, userSources: userSources });
            res.status(200).json({ upperOntologies: upperOntologies, classesText: upperOntologyClasses.text });
        } catch (error) {
            console.error(error);
            res.status(500).json({ error: error.message || String(error) });
        }
    }

    GET.apiDoc = {
        security: [{ restrictLoggedUser: [] }],
        summary: "The classes of every ontology a source imports, as the text MappingModeler+ gives its model",
        description:
            "Reads the imports of `source`, transitively, and writes the classes of each one with their definitions, examples and axioms, " +
            "IRIs as prefixed names whose prefixes head the text. Built from the enriched ontology models, cached in the server process.",
        operationId: "getUpperOntologyClasses",
        "x-mcp": {
            tools: [
                {
                    name: "sls_upper_ontology_classes",
                    access: "read",
                    description:
                        "Every class of the ontologies a source imports (upper ontologies such as BFO or IOF), with its definition, examples and axioms, in one call. " +
                        "Call it to choose an upper class for classes of the source, instead of searching labels: the whole list is small enough to read. " +
                        "IRIs are prefixed names, the prefixes they use head the text: expand them to full URIs before passing them to another tool.",
                    params: {
                        sourceLabel: { type: "string", required: true, description: "Source whose imports to read." },
                    },
                    query: { source: "{sourceLabel}" },
                },
            ],
        },
        parameters: [{ name: "source", in: "query", type: "string", required: true, description: "Source name. Example: `sully_table_schema_ea`." }],
        responses: {
            200: {
                description: "The imported ontologies, in the order their classes are written, and the classes text.",
                schema: {
                    type: "object",
                    properties: {
                        upperOntologies: { type: "array", items: { type: "string" } },
                        classesText: { type: "string" },
                    },
                },
            },
            404: { description: "Unknown source." },
        },
        tags: ["Ontology"],
    };

    return operations;
}
