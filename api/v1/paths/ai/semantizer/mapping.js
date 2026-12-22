import { generateMappingProposals } from "../../../../../bin/AI/aiMappingModeler/mappingProposal.js";
import { getSemantizerStepOperations } from "../../../../../bin/AI/aiMappingModeler/semantizerStepRoute.js";

export default function () {
    return getSemantizerStepOperations({
        routeName: "mapping",
        stepLabel: "Mapping",
        generateProposals: (source, databaseId, found, tellStep) => generateMappingProposals(source, databaseId, found.userInfo, found.userSources, tellStep),
        summary: "Propose the mapping of the classes of a database, step 6 of Semantizer",
        description:
            "For each class of steps 1 to 3, how one row of its main table gives one instance (identifier, URI, label), then what each column becomes: an existing or new " +
            "datatype property on a resource of the row, one subclass or one individual per value, an implicit class, " +
            "or left unmapped with its reason, each option with its probability and what the data shows of the column. Written in the mapping as semantizer.aiProposals.mapping, the evidences of the columns as semantizer.computed.columnEvidences.",
        operationId: "semantizerMapping",
        conflictDescription: "The classes of steps 1 to 3 are not proposed, or the ontologies are not prepared.",
    });
}
