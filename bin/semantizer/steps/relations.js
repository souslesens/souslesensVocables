import { getClassStepViews, getClassIds, assignIds, getClassStepViewList } from "../semantizerView.js";
import { readDecidedSemantizer } from "../database/databaseAnalysis.js";
import { getPreparedSource } from "../sourcePreparation.js";
import { readDatabaseSchema } from "../../AI/databaseReading/databaseSchema.js";
import { computeRelations, toStoredRelation } from "../relations/relationComputation.js";
import { proposeRelationProperties, describeClassAnchors } from "../relations/relationProperties.js";
import { semantizerModelId } from "../semantizerModel.js";
import { saveStepProposedAgain } from "./stepProposalSave.js";

// { decidedSemantizer, droppedRelationsText } or { error }, step 4 of the workflow: the relations between the classes of steps 1
// to 3 along the keys of the database, each with the properties of the upper ontologies, per alternative of a class
// still undecided
async function generateRelationProposals(source, databaseId, userInfo, userSources, tellStep) {
    const decidedSemantizer = await readDecidedSemantizer(source, databaseId);
    const classStepViews = getClassStepViews(decidedSemantizer);
    if (classStepViews.error) {
        return classStepViews;
    }
    const orchestrationsView = decidedSemantizer.orchestrations;
    if (!orchestrationsView) {
        return { error: "the associations of this database are not proposed" };
    }
    const prepared = await getPreparedSource(source);
    if (prepared.error) {
        return { error: prepared.error };
    }
    const preparedSource = prepared.preparedSource;
    const { schema } = await readDatabaseSchema(source, databaseId, userInfo);
    const classStepViewList = getClassStepViewList(decidedSemantizer);
    const relations = computeRelations(schema, decidedSemantizer, orchestrationsView);
    const userContext = { user: userInfo, userSources: userSources };
    const propertiesError = await proposeRelationProperties(relations, describeClassAnchors(classStepViewList, true), classStepViews.masterData.domain, preparedSource, source, userContext, tellStep);
    if (propertiesError) {
        return propertiesError;
    }
    const classIds = getClassIds(decidedSemantizer);
    const storedRelations = relations.map((relation) => toStoredRelation(relation, classIds));
    storedRelations.forEach((storedRelation) => assignIds(storedRelation.propertyOptions, "o"));
    const relationsProposal = { items: storedRelations, model: semantizerModelId, proposedAt: new Date().toISOString() };
    const proposedAgain = await saveStepProposedAgain(source, databaseId, "relations", relationsProposal, schema);
    return proposedAgain;
}

export { generateRelationProposals };
