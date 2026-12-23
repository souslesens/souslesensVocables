import SocketManager from "../socketManager.js";
import { databaseAnalysisChannel, readStepInputs } from "./database/databaseAnalysis.js";
import { readSemantizerPrompt } from "./semantizerModel.js";
import { describeDatabaseForProposals } from "./database/databaseSchema.js";
import { describeDecidedClassStep, readClassStepProposal, classifyClassStepProposal } from "./classes/classStepProposal.js";
import { coreReferenceDataStep } from "./steps/coreReferenceData.js";
import { orchestrationsStep } from "./steps/orchestrations.js";
import { generateRelationProposals } from "./steps/relations.js";
import { generateMappingProposals } from "./steps/mapping.js";

// how the prompts of the next steps head the classes of a step
const classesHeadingByStep = { masterData: "Master data", coreReferenceData: "Core reference data" };

// { decidedSemantizer, droppedRelationsText } or { error }: a class step written in the mapping in place of the one proposed
// before, with its decisions. classStep { step, promptName, decidedSteps, answeredListName, modelPhaseText, readAnswer }: the
// classes of decidedSteps, an undecided one with its alternatives, and why the user decided them go in the prompt;
// readAnswer(answer, stepProposal, decidedStepViews, columnsByTable) reads what the answer gives beside the classes
async function generateClassStepProposals(classStep, source, databaseId, userInfo, tellStep) {
    const stepInputs = await readStepInputs(source, databaseId, userInfo, classStep.decidedSteps);
    if (stepInputs.error) {
        return stepInputs;
    }
    const { decidedSemantizer, preparedSource, databaseSchema } = stepInputs;
    const domain = decidedSemantizer.masterData.domain;
    const decidedStepViews = classStep.decidedSteps.map((decidedStep) => decidedSemantizer[decidedStep]);
    const describedSteps = decidedStepViews.map(describeDecidedClassStep);
    const classesSectionTexts = classStep.decidedSteps.map((decidedStep, stepIndex) => "\n\n# " + classesHeadingByStep[decidedStep] + "\n\n" + describedSteps[stepIndex].decidedLines.join("\n"));
    const classesSectionsText = classesSectionTexts.join("");
    const changeLogLines = describedSteps.flatMap((describedStep) => describedStep.changeLogLines);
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
    if (classStep.readAnswer) {
        classStep.readAnswer(read.answer, read.stepProposal, decidedStepViews, databaseSchema.columnsByTable);
    }
    const decidedClasses = describedSteps.flatMap((describedStep) => describedStep.decidedClasses);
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

export { proposalGenerationsByStep, generateStepProposals };
