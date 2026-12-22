import { generateLinkProposals } from "../../../../../bin/AI/aiMappingModeler/linksProposal.js";
import { getSemantizerStepOperations } from "../../../../../bin/AI/aiMappingModeler/semantizerStepRoute.js";

export default function () {
    return getSemantizerStepOperations({
        routeName: "links",
        stepLabel: "Links",
        generateProposals: (source, databaseId, found, tellStep) => generateLinkProposals(source, databaseId, found.userInfo, found.userSources, tellStep),
        summary: "Propose the links between the classes of a database, step 4 of Semantizer",
        description:
            "One link per foreign key between the tables of the classes of steps 1 to 3, and per row carrying an implicit orchestration class, each with the object properties " +
            "of the upper ontologies proposed for it; a link touching an undecided class gets options per combination of the superclasses its two classes may take. Written in the mapping as semantizer.aiProposals.links, in place of the links proposed before and their decisions; the links the user added stay.",
        operationId: "semantizerLinks",
        conflictDescription: "The classes of steps 1 to 3 are not proposed, the ontologies are not prepared, or the model failed.",
    });
}
