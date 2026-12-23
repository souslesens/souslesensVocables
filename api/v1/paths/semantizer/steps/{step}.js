import { findUserSource } from "../../../../../bin/user.js";
import { proposalGenerationsByStep, generateStepProposals } from "../../../../../bin/semantizer/steps/stepProposals.js";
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
            const generated = await generateStepProposals(req.params.step, source, databaseId, found, clientSocketId);
            if (generated.error) {
                return res.status(409).json({ error: generated.error });
            }
            res.status(200).json({ decidedSemantizer: generated.decidedSemantizer, droppedRelationsText: generated.droppedRelationsText });
        } catch (error) {
            console.error("semantizer/steps/" + req.params.step + " route error:", error);
            res.status(error.status || 500).json({ error: describeExecutionError(error) });
        }
    }

    POST.apiDoc = {
        security: [{ restrictQuota: [], restrictLoggedUser: [] }],
        summary: "Propose the entries of one step of Semantizer on a database",
        description:
            "Each step is written in the mapping as semantizer.aiProposals.<step>. " +
            "coreReferenceData, step 2: the model reads the schema and the master data, an undecided one with its alternatives, keeps the classes the business revolves around, " +
            "reads what one of their rows denotes and classifies them under the upper ontologies, as step 1 does for the master data, in place of the classes proposed before and their decisions; the classes the user added stay. " +
            "orchestrations, step 3: the model names the tables holding each class of steps 1 and 2, then the orchestration classes of the business joining them (events, processes, relationships), " +
            "held by tables or implicit in columns, read and classified as the classes of steps 1 and 2. An undecided class is given with its alternatives. In place of the classes proposed before and their decisions; the classes the user added stay. " +
            "relations, step 4: one relation per foreign key between the tables of the classes of steps 1 to 3, and per row carrying an implicit orchestration class, each with the object properties " +
            "of the upper ontologies proposed for it; a relation touching an undecided class gets options per combination of the superclasses its two classes may take. In place of the relations proposed before and their decisions; the relations the user added stay. " +
            "mapping, step 6: for each class of steps 1 to 3, how one row of its main table gives one instance (identifier, URI, label), then what each column becomes: an existing or new " +
            "datatype property on a resource of the row, one subclass or one individual per value, an implicit class, " +
            "or left unmapped with its reason, each option with its probability and what the data shows of the column; the evidences of the columns go in semantizer.computed.columnEvidences.",
        operationId: "postSemantizerStep",
        parameters: [
            { in: "path", name: "step", type: "string", required: true, enum: Object.keys(proposalGenerationsByStep), description: "The step proposed, by its key in the decided semantizer." },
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
                    "{ decidedSemantizer: the semantizer of the database as decided, the shape of GET /semantizer/proposals, droppedRelationsText: the relations added by hand dropped with their class, empty when none }",
            },
            400: { description: "An unknown step." },
            404: { description: "The source is unknown to the user." },
            409: { description: "The steps before are not proposed, the ontologies are not prepared, or, for steps 2 to 4, the model failed." },
        },
        tags: ["Semantizer"],
    };

    return operations;
}
