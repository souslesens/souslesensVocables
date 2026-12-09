import Ask from "../../../../bin/ask.js";
import userManager from "../../../../bin/user.js";

export default function () {
    async function GET(req, res, _next) {
        try {
            const userInfo = await userManager.getUser(req.user);
            const { sourceLabel } = req.query;

            Ask.getKnowledgeModelGraph(userInfo.user, sourceLabel, function (err, graph) {
                if (err) {
                    return res.status(500).json({ message: "" + err });
                }
                return res.status(200).json(graph);
            });
        } catch (err) {
            return res.status(500).json({ message: "" + err });
        }
    }

    GET.apiDoc = {
        summary: "What is this source about",
        description:
            "The main concepts of a source and their relations, as a `{nodes, edges}` graph small enough to be read whole. " +
            "Use it to see what a source models before querying it. " +
            "Read from `data/graphs/<source>_whiteBoard.json`. When that file does not exist, the server runs the Relations button of Lineage on an empty whiteboard and saves the result there for the next calls.",
        operationId: "askKnowledgeModelGraph",
        "x-mcp": {
            tools: [
                {
                    name: "sls_knowledge_model_graph",
                    access: "read",
                    description:
                        "The map of a source: its main concepts and the relations between them, as a `{nodes, edges}` graph small enough to read whole. " +
                        "Call it first when you do not know a source yet, before searching labels or writing SPARQL: it shows what the source is about and hands you real class URIs. " +
                        "It holds the top classes of the source and the classes their OWL restrictions link them to, not the whole class hierarchy: at most 300 top classes and 1000 restrictions in each direction. " +
                        "The first call on a source can take a few seconds, the next ones read the saved graph, which does not follow later changes of the source. " +
                        "A graph without edges means the source declares no restriction on its top classes, as a source holding mostly instances does: use sls_kgquery_model there.",
                    params: {
                        sourceLabel: { type: "string", required: true, description: "Source whose model graph to read." },
                    },
                    query: { sourceLabel: "{sourceLabel}" },
                },
            ],
        },
        parameters: [{ name: "sourceLabel", in: "query", type: "string", required: true, description: "Source name. Example: `ISO-14224-IOF`." }],
        responses: {
            200: {
                description: "Top concepts of the source and the relations between them.",
                schema: {
                    type: "object",
                    properties: {
                        nodes: {
                            type: "array",
                            description: "One entry per class, the top classes and the ones their restrictions link them to, carrying the `data` payload stored on the whiteboard node.",
                            items: {
                                type: "object",
                                additionalProperties: true,
                                description: "Whiteboard node payload. `id` and `label` are always present, the other keys depend on what the tool that saved the whiteboard stored.",
                            },
                        },
                        edges: {
                            type: "array",
                            description: "One entry per relation, carrying the whiteboard edge `data` payload plus the URIs it links.",
                            items: {
                                type: "object",
                                additionalProperties: true,
                                properties: {
                                    from: { type: "string", description: "URI of the source node." },
                                    to: { type: "string", description: "URI of the target node." },
                                    propertyId: { type: "string", description: "URI of the property carrying the relation." },
                                    propertyLabel: { type: "string" },
                                },
                            },
                        },
                    },
                    example: {
                        nodes: [{ id: "http://standards.iso.org/iso/14224/Equipment", label: "Equipment" }],
                        edges: [
                            {
                                from: "http://standards.iso.org/iso/14224/Equipment",
                                to: "http://standards.iso.org/iso/14224/FailureMode",
                                propertyId: "https://spec.industrialontologies.org/ontology/core/Core/hasOccurrence",
                                propertyLabel: "has occurrence",
                            },
                        ],
                    },
                },
            },
            400: {
                description: "A required query parameter is missing.",
                schema: { type: "object", properties: { message: { type: "string" } } },
            },
            500: {
                description: "Source unknown or not allowed, saved graph that could not be parsed, or triple store error.",
                schema: { type: "object", properties: { message: { type: "string" } } },
            },
        },
        security: [{ restrictLoggedUser: [] }],
        tags: ["Ask"],
    };

    return { GET };
}
