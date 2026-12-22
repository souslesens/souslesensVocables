import { generateRelationProposals } from "../../../../../bin/semantizer/steps/relations.js";
import { getSemantizerStepOperations } from "../../../../../bin/semantizer/stepRoute.js";

export default function () {
    return getSemantizerStepOperations({
        routeName: "relations",
        stepLabel: "Relations",
        generateProposals: (source, databaseId, found, tellStep) => generateRelationProposals(source, databaseId, found.userInfo, found.userSources, tellStep),
        summary: "Propose the relations between the classes of a database, step 4 of Semantizer",
        description:
            "One relation per foreign key between the tables of the classes of steps 1 to 3, and per row carrying an implicit orchestration class, each with the object properties " +
            "of the upper ontologies proposed for it; a relation touching an undecided class gets options per combination of the superclasses its two classes may take. Written in the mapping as semantizer.aiProposals.relations, in place of the relations proposed before and their decisions; the relations the user added stay.",
        operationId: "semantizerRelations",
        conflictDescription: "The classes of steps 1 to 3 are not proposed, the ontologies are not prepared, or the model failed.",
    });
}
