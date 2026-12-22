import SocketManager from "../socketManager.js";
import { databaseAnalysisChannel } from "./database/databaseAnalysis.js";
import { generateCoreReferenceDataProposals } from "./steps/coreReferenceData.js";
import { generateOrchestrationProposals } from "./steps/orchestrations.js";
import { generateRelationProposals } from "./steps/relations.js";
import { generateMappingProposals } from "./steps/mapping.js";

// the steps of Semantizer proposed on demand, by their key in the decided semantizer; stepLabel leads each step text told on the socket of the page
const proposalGenerationsByStep = {
    coreReferenceData: {
        stepLabel: "Core reference data",
        generateProposals: (source, databaseId, foundSource, tellStep) => generateCoreReferenceDataProposals(source, databaseId, foundSource.userInfo, tellStep),
    },
    orchestrations: {
        stepLabel: "Orchestration classes",
        generateProposals: (source, databaseId, foundSource, tellStep) => generateOrchestrationProposals(source, databaseId, foundSource.userInfo, tellStep),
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
