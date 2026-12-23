import { classSteps, getClassIds, assignIds, getClassStepViewList } from "../semantizerState.js";
import { readStepInputs } from "./stepProposals.js";
import { computeRelations, toStoredRelation } from "../relations/relationJoins.js";
import { proposeRelationProperties, describeClassAnchors } from "../relations/relationCombinations.js";
import { semantizerModelId } from "../semantizerModel.js";
import { saveStepProposedAgain } from "./stepProposalSave.js";

// { semantizerState, droppedRelationsText } or { error }, step 4 of the workflow: the relations between the classes of steps 1
// to 3 along the keys of the database, each with the properties of the upper ontologies, per alternative of a class
// still undecided
async function generateRelationProposals(source, databaseId, userInfo, userSources, tellStep) {
    const stepInputs = await readStepInputs(source, databaseId, userInfo, classSteps);
    if (stepInputs.error) {
        return stepInputs;
    }
    const { semantizerState, preparedSource, databaseSchema } = stepInputs;
    const schema = databaseSchema.schema;
    const classStepViewList = getClassStepViewList(semantizerState);
    const relations = computeRelations(schema, semantizerState, semantizerState.orchestrations);
    const userContext = { user: userInfo, userSources: userSources };
    const propertiesError = await proposeRelationProperties(
        relations,
        describeClassAnchors(classStepViewList, true),
        semantizerState.masterData.domain,
        preparedSource,
        source,
        userContext,
        tellStep,
    );
    if (propertiesError) {
        return propertiesError;
    }
    const classIds = getClassIds(semantizerState);
    const storedRelations = relations.map((relation) => toStoredRelation(relation, classIds));
    storedRelations.forEach((storedRelation) => assignIds(storedRelation.propertyOptions, "o"));
    const relationsProposal = { items: storedRelations, model: semantizerModelId, proposedAt: new Date().toISOString() };
    const proposedAgain = await saveStepProposedAgain(source, databaseId, "relations", relationsProposal, schema);
    return proposedAgain;
}

export { generateRelationProposals };
