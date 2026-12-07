import Ask from "../../../../bin/ask.js";
import userManager from "../../../../bin/user.js";

export default function () {
    async function GET(req, res, _next) {
        try {
            const userInfo = await userManager.getUser(req.user);
            const { sourceLabel, uri } = req.query;

            Ask.getUriClassesInfos(userInfo.user, sourceLabel, uri, function (err, uriInfosMap) {
                if (err) {
                    return res.status(500).json({ message: "" + err });
                }
                return res.status(200).json(uriInfosMap);
            });
        } catch (err) {
            return res.status(500).json({ message: "" + err });
        }
    }

    GET.apiDoc = {
        summary: "What do these URIs mean in this source",
        description:
            "Full description of classes given by their URIs: their label, super classes, predicates and relations, keyed by class URI. " +
            "Same answer as `/ask/termClassesInfos`, starting from URIs instead of a term. " +
            "Combines a label and super class query, a predicate query and a restriction query in one call.",
        operationId: "askUriClassesInfos",
        "x-mcp": {
            tools: [
                {
                    name: "sls_uri_infos",
                    access: "read",
                    description:
                        "Understands classes given by their URIs: the label, the super classes, the predicates and the relations the restrictions declare of each, keyed by class URI. " +
                        "Pass the classes you need together, up to " +
                        Ask.uriClassesInfosMaxUris +
                        " per call, rather than one call per class. " +
                        "Takes URIs only: from plain words, use sls_term_infos, which returns the same description for every class matching the words, so never call this one on a URI sls_term_infos already described. " +
                        "Reads the graph of the source alone, not its imports.",
                    params: {
                        sourceLabel: { type: "string", required: true, description: "Source to look in." },
                        uris: { type: "string[]", required: true, description: "URIs of the classes to describe, all in the source named by sourceLabel." },
                    },
                    query: { sourceLabel: "{sourceLabel}", uri: "{uris}" },
                },
            ],
        },
        parameters: [
            { name: "sourceLabel", in: "query", type: "string", required: true, description: "Source name. Example: `ISO-14224-IOF`." },
            {
                name: "uri",
                in: "query",
                type: "array",
                items: { type: "string" },
                collectionFormat: "multi",
                required: true,
                description:
                    "URI of a class to describe, repeated to describe several classes in one call, up to " +
                    Ask.uriClassesInfosMaxUris +
                    ". Example: `http://datalenergies.total.com/resource/tsf/iso-14224-iof/FailureMode`.",
            },
        ],
        responses: {
            200: {
                description: "Map `class URI → description of that class`, one key per requested URI. Its fields are empty when the URI is absent from the source graph.",
                schema: {
                    type: "object",
                    description: "The keys are the requested URIs.",
                    additionalProperties: {
                        type: "object",
                        properties: {
                            id: { type: "string", description: "Class URI." },
                            label: { type: "string", description: "rdfs:label of the class, the first in alphabetical order when it has several. Null when it has none." },
                            ancestors: { type: "array", items: { type: "string", description: "Super class URI." }, description: "Every named super class, direct or not, in no particular order." },
                            predicates: {
                                type: "array",
                                description: "Direct triples having the class as subject, restrictions excluded.",
                                items: {
                                    type: "object",
                                    properties: {
                                        predicate: { type: "string" },
                                        predicateLabel: { type: "string", description: "Falls back to the predicate URI when the predicate has no label." },
                                        object: { type: "string" },
                                        objectLabel: { type: "string", description: "Falls back to the object URI when the object has no label." },
                                    },
                                },
                            },
                            relations: {
                                type: "array",
                                description: "Relations coming from the OWL restrictions of the class and of its super classes.",
                                items: {
                                    type: "object",
                                    properties: {
                                        predicate: { type: "string", description: "URI of the property carried by `owl:onProperty`." },
                                        predicateLabel: { type: "string" },
                                        object: { type: "string", description: "URI of the class reached through `owl:someValuesFrom`, `owl:allValuesFrom` or `owl:hasValue`." },
                                        objectLabel: { type: "string" },
                                    },
                                },
                            },
                        },
                    },
                    example: {
                        "http://datalenergies.total.com/resource/tsf/iso-14224-iof/FailureMode": {
                            id: "http://datalenergies.total.com/resource/tsf/iso-14224-iof/FailureMode",
                            label: "FailureMode",
                            ancestors: ["https://spec.industrialontologies.org/ontology/construct/MaterialState"],
                            predicates: [
                                {
                                    predicate: "http://www.w3.org/1999/02/22-rdf-syntax-ns#type",
                                    predicateLabel: "type",
                                    object: "http://www.w3.org/2002/07/owl#Class",
                                    objectLabel: "Class",
                                },
                                {
                                    predicate: "http://www.w3.org/2000/01/rdf-schema#label",
                                    predicateLabel: "label",
                                    object: "FailureMode",
                                    objectLabel: "FailureMode",
                                },
                                {
                                    predicate: "http://www.w3.org/2000/01/rdf-schema#isDefinedBy",
                                    predicateLabel: "isDefinedBy",
                                    object: "manner in which failure occurs",
                                    objectLabel: "manner in which failure occurs",
                                },
                            ],
                            relations: [
                                {
                                    predicate: "http://purl.obolibrary.org/obo/BFO_0000066",
                                    predicateLabel: "BFO_0000066",
                                    object: "http://datalenergies.total.com/resource/tsf/iso-14224-iof/EquipmentClass-6",
                                    objectLabel: "EquipmentClass-6",
                                },
                            ],
                        },
                    },
                },
            },
            400: {
                description: "A required query parameter is missing.",
                schema: { type: "object", properties: { message: { type: "string" } } },
            },
            500: {
                description: "`uri` holds a character an IRI cannot contain, or the SPARQL endpoint returned an error.",
                schema: { type: "object", properties: { message: { type: "string" } } },
            },
        },
        security: [{ restrictLoggedUser: [] }],
        tags: ["Ask"],
    };

    return { GET };
}
