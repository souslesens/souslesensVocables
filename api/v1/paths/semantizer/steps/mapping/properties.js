import { findUserSource } from "../../../../../../bin/user.js";
import { readAvailableProperties } from "../../../../../../bin/semantizer/steps/mapping.js";
import { getPreparedSource } from "../../../../../../bin/semantizer/sourcePreparation.js";
import { describeExecutionError } from "../../../../../../bin/errorText.js";

export default function () {
    let operations = {
        GET,
    };

    // the properties a column may take on the mapping card, the same the model was given in step 6
    async function GET(req, res, _next) {
        try {
            const source = req.query.source;
            const found = await findUserSource(req, source);
            if (found.error) {
                return res.status(found.status).json({ error: found.error });
            }
            const prepared = await getPreparedSource(source);
            if (prepared.error) {
                return res.status(409).json({ error: prepared.error });
            }
            const propertyByIri = await readAvailableProperties(prepared.preparedSource, { user: found.userInfo, userSources: found.userSources });
            res.status(200).json({ propertyByIri: propertyByIri });
        } catch (error) {
            console.error("semantizer/steps/mapping/properties route error:", error);
            res.status(error.status || 500).json({ error: describeExecutionError(error) });
        }
    }

    GET.apiDoc = {
        security: [{ restrictLoggedUser: [] }],
        summary: "The datatype and annotation properties a column may take in step 6 of Semantizer",
        description: "The non object properties of the ontologies the source imports and of the vocabularies of base, as the model of step 6 reads them.",
        operationId: "getSemantizerMappingProperties",
        parameters: [{ name: "source", in: "query", type: "string", required: true }],
        responses: {
            200: { description: "{ propertyByIri: { iri: { label, range, source } } }" },
            404: { description: "The source is unknown to the user." },
            409: { description: "The source is not prepared for Semantizer." },
        },
        tags: ["Semantizer"],
    };

    return operations;
}
