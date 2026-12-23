import SocketManager from "../../socketManager.js";
import { databaseAnalysisChannel } from "../database/databaseAnalysis.js";
import { readSemantizerState, readSemantizerPrompt, changeMappingSemantizer, classIdPrefixByStep, classSteps } from "../semantizer.js";
import { getSemantizerState, assignClassProposalIds, assignIds, getIds, getClassLabels } from "../semantizerState.js";
import { recomputeRelations } from "../relations/relationJoins.js";
import { getPreparedSource } from "../../AI/sourcePreparation.js";
import { readDatabaseSchema } from "../../AI/databaseReading/databaseSchema.js";
import { describeDatabaseForProposals } from "../database/databaseStructure.js";
import { describeDecidedClassStep, readClassStepProposal, classifyClassStepProposal } from "../classes/classStepProposal.js";
import { coreReferenceDataStep } from "./coreReferenceData.js";
import { orchestrationsStep } from "./orchestrations.js";
import { generateRelationProposals } from "./relations.js";
import { generateMappingProposals } from "./mapping.js";

// what a step proposed on demand says of a step it builds on that is not proposed yet
const stepEntitiesTextByStep = { masterData: "the master data", coreReferenceData: "the core reference data", orchestrations: "the orchestration classes" };
// how the prompts of the next steps head the classes of a step
const classesHeadingByStep = { masterData: "Master data", coreReferenceData: "Core reference data" };

// { semantizerState, preparedSource, databaseSchema } or { error }: what a step proposed on demand reads first, once the
// steps it builds on, previousSteps, are proposed
async function readStepInputs(source, databaseId, userInfo, previousSteps) {
    const semantizerState = await readSemantizerState(source, databaseId);
    const missingStep = previousSteps.find((previousStep) => !semantizerState?.[previousStep]);
    if (missingStep) {
        return { error: stepEntitiesTextByStep[missingStep] + " of this database are not proposed" };
    }
    const prepared = await getPreparedSource(source);
    if (prepared.error) {
        return { error: prepared.error };
    }
    const databaseSchema = await readDatabaseSchema(source, databaseId, userInfo);
    const stepInputs = { semantizerState: semantizerState, preparedSource: prepared.preparedSource, databaseSchema: databaseSchema };
    return stepInputs;
}

// { semantizerState, droppedRelationsText } or { error }: a class step written in the mapping in place of the one proposed
// before, with its decisions. classStep { step, promptName, previousSteps, answeredListName, modelPhaseText,
// completeProposal }: the classes of previousSteps, an undecided one with its alternatives, and why the user decided them go
// in the prompt; completeProposal(answer, stepProposal, previousStepViews, columnsByTable) adds what the answer gives beside
// the classes
async function generateClassStepProposals(classStep, source, databaseId, userInfo, tellStep) {
    const stepInputs = await readStepInputs(source, databaseId, userInfo, classStep.previousSteps);
    if (stepInputs.error) {
        return stepInputs;
    }
    const { semantizerState, preparedSource, databaseSchema } = stepInputs;
    const domain = semantizerState.masterData.domain;
    const previousStepViews = [];
    let classesSectionsText = "";
    let changeLogLines = [];
    let decidedClasses = [];
    classStep.previousSteps.forEach(function (previousStep) {
        const previousStepView = semantizerState[previousStep];
        const describedStep = describeDecidedClassStep(previousStepView);
        previousStepViews.push(previousStepView);
        classesSectionsText += "\n\n# " + classesHeadingByStep[previousStep] + "\n\n" + describedStep.decidedLines.join("\n");
        changeLogLines = changeLogLines.concat(describedStep.changeLogLines);
        decidedClasses = decidedClasses.concat(describedStep.decidedClasses);
    });
    const stepPrompt =
        readSemantizerPrompt(classStep.promptName) +
        "\n\n# Domain\n\n" +
        domain +
        classesSectionsText +
        "\n\n# Why the user decided them\n\n" +
        (changeLogLines.length > 0 ? changeLogLines.join("\n") : "decided on the cards, no discussion") +
        "\n\n# Database\n\n" +
        describeDatabaseForProposals(databaseSchema.database, databaseSchema.schema, databaseSchema.columnsByTable, semantizerState);
    const readProposal = await readClassStepProposal(stepPrompt, classStep.modelPhaseText, classStep.answeredListName, databaseSchema, tellStep);
    if (readProposal.error) {
        return { error: readProposal.error };
    }
    if (classStep.completeProposal) {
        classStep.completeProposal(readProposal.answer, readProposal.stepProposal, previousStepViews, databaseSchema.columnsByTable);
    }
    const proposedAgain = await classifyClassStepProposal(classStep.step, readProposal.stepProposal, domain, decidedClasses, source, databaseId, databaseSchema, preparedSource, tellStep);
    return proposedAgain;
}

// the steps of Semantizer proposed on demand, by their key in the decided semantizer; stepLabel leads each step text told on the socket of the page
const proposalGenerationsByStep = {
    coreReferenceData: {
        stepLabel: "Core reference data",
        generateProposals: (source, databaseId, foundSource, tellStep) => generateClassStepProposals(coreReferenceDataStep, source, databaseId, foundSource.userInfo, tellStep),
    },
    orchestrations: {
        stepLabel: "Orchestration classes",
        generateProposals: (source, databaseId, foundSource, tellStep) => generateClassStepProposals(orchestrationsStep, source, databaseId, foundSource.userInfo, tellStep),
    },
    relations: {
        stepLabel: "Relations",
        generateProposals: (source, databaseId, foundSource, tellStep) => generateRelationProposals(source, databaseId, foundSource.userInfo, foundSource.userSources, tellStep),
    },
    mapping: {
        stepLabel: "Mapping",
        generateProposals: (source, databaseId, foundSource, tellStep) => generateMappingProposals(source, databaseId, foundSource.userInfo, foundSource.userSources, tellStep),
    },
};

// { semantizerState, droppedRelationsText } or { error }; the page shows the steps as it shows those of the database analysis
async function generateStepProposals(step, source, databaseId, foundSource, clientSocketId) {
    const proposalGeneration = proposalGenerationsByStep[step];
    const generated = await proposalGeneration.generateProposals(source, databaseId, foundSource, function (stepText) {
        SocketManager.message(clientSocketId, databaseAnalysisChannel, { databaseId: databaseId, message: proposalGeneration.stepLabel + ": " + stepText });
    });
    return generated;
}

// { semantizerState, droppedRelationsText }: the proposal of a step written in place of the one before, read again right
// before so that the decisions taken while the model worked are kept; the decisions of the proposal replaced go with it,
// the user additions stay. computedFacts, by their key in computed, are what the code read for the proposal
async function saveStepProposedAgain(source, databaseId, step, stepProposal, schema, computedFacts) {
    const savedStep = await changeMappingSemantizer(source, databaseId, function (savedSemantizer) {
        if (!savedSemantizer) {
            return { error: "the keys of this database were deleted while the model worked" };
        }
        Object.entries(computedFacts || {}).forEach(([factKey, fact]) => (savedSemantizer.computed[factKey] = fact));
        const decidedBefore = getSemantizerState(savedSemantizer);
        if (step in classIdPrefixByStep) {
            assignClassProposalIds(step, stepProposal, savedSemantizer.aiProposals[step]);
        }
        if (step == "relations") {
            assignIds(stepProposal.items, "l", getIds(savedSemantizer.aiProposals.relations?.items));
        }
        savedSemantizer.aiProposals[step] = stepProposal;
        const droppedRelationsText = carryStepProposedAgain(savedSemantizer, step, schema, decidedBefore);
        return { semantizerState: getSemantizerState(savedSemantizer), droppedRelationsText };
    });
    return savedStep;
}

// the next steps keep up with a step proposed again: the relations the user added on a class gone leave, said in
// droppedRelationsText, the relations of the AI are computed again. decidedBefore is the view before the new proposal
function carryStepProposedAgain(semantizer, step, schema, decidedBefore) {
    const classLabelById = getClassLabels(getSemantizerState(semantizer)).classLabelById;
    const userRelations = semantizer.userAdditions.relations || [];
    const orphanRelations = userRelations.filter((relation) => !classLabelById[relation.fromClassId] || !classLabelById[relation.toClassId]);
    let droppedRelationsText = "";
    if (orphanRelations.length > 0) {
        const labelBeforeById = decidedBefore ? getClassLabels(decidedBefore).classLabelById : {};
        const orphanRelationTexts = orphanRelations.map(
            (relation) => (labelBeforeById[relation.fromClassId] || relation.fromClassId) + " -> " + (labelBeforeById[relation.toClassId] || relation.toClassId),
        );
        semantizer.userAdditions.relations = userRelations.filter((relation) => !orphanRelations.includes(relation));
        droppedRelationsText = "relations added by hand dropped, one of their classes is gone: " + orphanRelationTexts.join(", ");
    }
    if (classSteps.includes(step)) {
        recomputeRelations(semantizer, schema);
    }
    return droppedRelationsText;
}

export { readStepInputs, proposalGenerationsByStep, generateStepProposals, saveStepProposedAgain };
