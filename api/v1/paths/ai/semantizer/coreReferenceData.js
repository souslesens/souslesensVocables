import { generateCoreReferenceDataProposals } from "../../../../../bin/AI/aiMappingModeler/masterData.js";
import { getSemantizerStepOperations } from "../../../../../bin/AI/aiMappingModeler/semantizerStepRoute.js";

export default function () {
    return getSemantizerStepOperations({
        routeName: "coreReferenceData",
        stepLabel: "Core reference data",
        generateProposals: (source, databaseId, found, tellStep) => generateCoreReferenceDataProposals(source, databaseId, found.userInfo, tellStep),
        summary: "Propose the core reference data of the business around the master data of a database, step 2 of Semantizer",
        description:
            "The model reads the schema and the master data, an undecided one with its alternatives, keeps the classes the business revolves around, " +
            "reads what one of their rows denotes and classifies them under the upper ontologies, as step 1 does for the master data. Written in the mapping as semantizer.aiProposals.coreReferenceData, in place of the classes proposed before and their decisions; the classes the user added stay.",
        operationId: "semantizerCoreReferenceData",
        conflictDescription: "The master data are not proposed, the ontologies are not prepared, or the model failed.",
    });
}
