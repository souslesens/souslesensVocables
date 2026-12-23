import SocketManager from "../socketManager.js";
import { databaseAnalysisChannel } from "./database/databaseAnalysis.js";
import { readDecidedSemantizer } from "./semantizerStore.js";
import { getPreparedSource } from "./sourcePreparation.js";
import { readDatabaseSchema } from "../AI/databaseReading/databaseSchema.js";
import { readSemantizerPrompt } from "./semantizerModel.js";
import { describeDatabaseForProposals } from "./database/keyedDatabase.js";
import { describeDecidedClassStep, readClassStepProposal, classifyClassStepProposal } from "./classes/classStepProposal.js";
import { coreReferenceDataStep } from "./steps/coreReferenceData.js";
import { orchestrationsStep } from "./steps/orchestrations.js";
import { generateRelationProposals } from "./steps/relations.js";
import { generateMappingProposals } from "./steps/mapping.js";

// what a step proposed on demand says of a step it builds on that is not proposed yet
const stepEntriesTextByStep = { masterData: "the master data", coreReferenceData: "the core reference data", orchestrations: "the associations" };
// how the prompts of the next steps head the classes of a step
const classesHeadingByStep = { masterData: "Master data", coreReferenceData: "Core reference data" };

// { decidedSemantizer, preparedSource, databaseSchema } or { error }: what a step proposed on demand reads first, once the
// steps it builds on, previousSteps, are proposed
async function readStepInputs(source, databaseId, userInfo, previousSteps) {
    const decidedSemantizer = await readDecidedSemantizer(source, databaseId);
    const missingStep = previousSteps.find((previousStep) => !decidedSemantizer?.[previousStep]);
    if (missingStep) {
        return { error: stepEntriesTextByStep[missingStep] + " of this database are not proposed" };
    }
    const prepared = await getPreparedSource(source);
    if (prepared.error) {
        return { error: prepared.error };
    }
    const databaseSchema = await readDatabaseSchema(source, databaseId, userInfo);
    const stepInputs = { decidedSemantizer: decidedSemantizer, preparedSource: prepared.preparedSource, databaseSchema: databaseSchema };
    return stepInputs;
}

// { decidedSemantizer, droppedRelationsText } or { error }: a class step written in the mapping in place of the one proposed
// before, with its decisions. classStep { step, promptName, previousSteps, answeredListName, modelPhaseText,
// completeProposal }: the classes of previousSteps, an undecided one with its alternatives, and why the user decided them go
// in the prompt; completeProposal(answer, stepProposal, previousStepViews, columnsByTable) adds what the answer gives beside
// the classes
async function generateClassStepProposals(classStep, source, databaseId, userInfo, tellStep) {
    const stepInputs = await readStepInputs(source, databaseId, userInfo, classStep.previousSteps);
    if (stepInputs.error) {
        return stepInputs;
    }
    const { decidedSemantizer, preparedSource, databaseSchema } = stepInputs;
    const domain = decidedSemantizer.masterData.domain;
    const previousStepViews = [];
    let classesSectionsText = "";
    let changeLogLines = [];
    let decidedClasses = [];
    classStep.previousSteps.forEach(function (previousStep) {
        const previousStepView = decidedSemantizer[previousStep];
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
        describeDatabaseForProposals(databaseSchema.database, databaseSchema.schema, databaseSchema.columnsByTable, decidedSemantizer);
    const read = await readClassStepProposal(stepPrompt, classStep.modelPhaseText, classStep.answeredListName, databaseSchema, tellStep);
    if (read.error) {
        return { error: read.error };
    }
    if (classStep.completeProposal) {
        classStep.completeProposal(read.answer, read.stepProposal, previousStepViews, databaseSchema.columnsByTable);
    }
    const proposedAgain = await classifyClassStepProposal(classStep.step, read.stepProposal, domain, decidedClasses, source, databaseId, databaseSchema, preparedSource, tellStep);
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

// { decidedSemantizer, droppedRelationsText } or { error }; the page shows the steps as it shows those of the database analysis
async function generateStepProposals(step, source, databaseId, foundSource, clientSocketId) {
    const proposalGeneration = proposalGenerationsByStep[step];
    const generated = await proposalGeneration.generateProposals(source, databaseId, foundSource, function (stepText) {
        SocketManager.message(clientSocketId, databaseAnalysisChannel, { databaseId: databaseId, message: proposalGeneration.stepLabel + ": " + stepText });
    });
    return generated;
}

export { readStepInputs, proposalGenerationsByStep, generateStepProposals };
