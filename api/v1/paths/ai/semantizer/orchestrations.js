import { generateOrchestrationProposals } from "../../../../../bin/AI/aiMappingModeler/linksProposal.js";
import { getSemantizerStepOperations } from "../../../../../bin/AI/aiMappingModeler/semantizerStepRoute.js";

export default function () {
    return getSemantizerStepOperations({
        routeName: "orchestrations",
        stepLabel: "Orchestration classes",
        generateProposals: (source, databaseId, found, tellStep) => generateOrchestrationProposals(source, databaseId, found.userInfo, tellStep),
        summary: "Propose the orchestration classes joining the classes of a database, step 3 of Semantizer",
        description:
            "The model names the tables holding each class of steps 1 and 2, then the orchestration classes of the business joining them (events, processes, relationships), " +
            "held by tables or implicit in columns, read and classified as the classes of steps 1 and 2. An undecided class is given with its alternatives. Written in the mapping as semantizer.aiProposals.orchestrations, in place of the classes proposed before and their decisions; the classes the user added stay.",
        operationId: "semantizerOrchestrations",
        conflictDescription: "The master data or the core reference data are not proposed, the ontologies are not prepared, or the model failed.",
    });
}
