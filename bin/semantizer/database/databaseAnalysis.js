import { readDatabaseSchema } from "../../AI/databaseReading/databaseSchema.js";
import { readDatabaseSamples, suggestTableGroups, detectDatabaseKeys } from "./keyDetection.js";
import { getDecidedSemantizer, hasProposedKeys } from "../semantizerView.js";
import { generateMasterDataProposals } from "../steps/masterData.js";
import { getPreparedSource } from "../sourcePreparation.js";
import { readSavedSemantizer, changeMappingSemantizer, writeMappingSemantizer, analysesByDatabaseId } from "../semantizerStore.js";
import SocketManager from "../../socketManager.js";

// the socket channel of the steps, read by socketIoProxy.js
const databaseAnalysisChannel = "aiDatabaseAnalysis";
// what a step proposed on demand says of a step it builds on that is not proposed yet
const stepEntriesTextByStep = { masterData: "the master data", coreReferenceData: "the core reference data", orchestrations: "the associations" };

function hasEveryAiStep(semantizer) {
    const isComplete = Boolean(semantizer.aiProposals.tableGroups && semantizer.aiProposals.masterData);
    return isComplete;
}

// the steps a semantizer saved before them misses, null when none of them got an answer: the groups read the samples, the
// master data read the groups
async function completeSavedSemantizer(source, databaseId, userInfo, savedSemantizer, tellStep) {
    const completedSemantizer = structuredClone(savedSemantizer);
    const aiProposals = completedSemantizer.aiProposals;
    let isCompleted = false;
    const databaseReading = aiProposals.tableGroups ? await readDatabaseSchema(source, databaseId, userInfo) : await readDatabaseSamples(source, databaseId, userInfo, tellStep);
    const { database, connection, schema, columnsByTable, tableInspections } = databaseReading;
    if (!aiProposals.tableGroups) {
        const tableGroups = await suggestTableGroups(database, schema, columnsByTable, tableInspections, getDecidedSemantizer(completedSemantizer), tellStep);
        if (!tableGroups) {
            return null;
        }
        aiProposals.tableGroups = tableGroups;
        isCompleted = true;
    }
    const masterDataProposal = await generateMasterDataProposals(source, database, connection, schema, columnsByTable, getDecidedSemantizer(completedSemantizer), tellStep);
    if (masterDataProposal) {
        aiProposals.masterData = masterDataProposal;
        isCompleted = true;
    }
    const completedOrNull = isCompleted ? completedSemantizer : null;
    return completedOrNull;
}

function getAiStepsText(semantizer) {
    const aiProposals = semantizer.aiProposals;
    const tableGroupsText = aiProposals.tableGroups ? aiProposals.tableGroups.length + " definition or computed tables" : "tables not grouped";
    const masterDataText = aiProposals.masterData ? aiProposals.masterData.items.length + " master data" : "master data not proposed";
    const aiStepsText = tableGroupsText + ", " + masterDataText;
    return aiStepsText;
}

// { semantizer } or { error }: the semantizer a mapping already holds, completed by the steps added after its keys were
// found, otherwise an analysis whose semantizer goes in the mapping
async function findDatabaseKeys(source, databaseId, userInfo, tellStep, analysis) {
    const savedSemantizer = await readSavedSemantizer(source, databaseId);
    const hasSavedKeys = hasProposedKeys(savedSemantizer);
    if (hasSavedKeys && hasEveryAiStep(savedSemantizer)) {
        return { semantizer: savedSemantizer };
    }
    if (hasSavedKeys) {
        analysis.semantizer = savedSemantizer;
        let completedSemantizer = null;
        try {
            completedSemantizer = await completeSavedSemantizer(source, databaseId, userInfo, savedSemantizer, tellStep);
        } catch (completionError) {
            console.warn("[semantizer/databaseAnalysis] " + databaseId + ": the AI steps after the keys failed: " + completionError.message);
        }
        if (!completedSemantizer) {
            tellStep("Saved AI keys not completed: " + getAiStepsText(savedSemantizer));
            return { semantizer: savedSemantizer };
        }
        tellStep("Database analysis 6/6: saving in the mapping");
        // added to the semantizer read again: it holds the decisions taken while the steps ran, and a step proposed again meanwhile
        const completedChange = await changeMappingSemantizer(source, databaseId, function (semantizer) {
            semantizer.aiProposals.tableGroups = semantizer.aiProposals.tableGroups || completedSemantizer.aiProposals.tableGroups;
            semantizer.aiProposals.masterData = semantizer.aiProposals.masterData || completedSemantizer.aiProposals.masterData;
            return { semantizer: semantizer };
        });
        tellStep("Saved AI keys completed: " + getAiStepsText(completedChange.semantizer));
        return completedChange;
    }
    const detected = await detectDatabaseKeys(source, databaseId, userInfo, tellStep);
    if (!detected.semantizer) {
        return detected;
    }
    tellStep("Database analysis 6/6: saving in the mapping");
    // null: written here, nothing to write after
    await changeMappingSemantizer(source, databaseId, async function () {
        await writeMappingSemantizer(source, databaseId, detected.semantizer);
        return null;
    });
    const { primaryKeys, tablesWithoutIdentifier, foreignKeys } = detected.semantizer.aiProposals;
    tellStep("AI keys found: " + primaryKeys.length + " PK, " + tablesWithoutIdentifier.length + " tables without identifier, " + foreignKeys.length + " FK, " + getAiStepsText(detected.semantizer));
    return detected;
}

// once per database and server start, whether a page still waits for the keys or not; a failed analysis is not run again
// before the server restarts, its error is told to the pages
function startDatabaseAnalysis(source, databaseId, userInfo) {
    if (analysesByDatabaseId[databaseId]) {
        return;
    }
    // registered before the first await: a page opening meanwhile joins this analysis instead of paying for another one
    const analysis = { isRunning: true, semantizer: null, error: null, clientSocketIds: new Set(), lastStepText: null };
    analysesByDatabaseId[databaseId] = analysis;
    const tellStep = function (stepText) {
        analysis.lastStepText = stepText;
        analysis.clientSocketIds.forEach((clientSocketId) => SocketManager.message(clientSocketId, databaseAnalysisChannel, { databaseId: databaseId, message: stepText }));
    };
    findDatabaseKeys(source, databaseId, userInfo, tellStep, analysis)
        .then(function (foundKeys) {
            analysis.semantizer = foundKeys.semantizer || null;
            analysis.error = foundKeys.error || null;
        })
        .catch(function (analysisError) {
            analysis.error = analysisError.message;
        })
        .finally(function () {
            analysis.isRunning = false;
            if (analysis.error) {
                console.warn("[semantizer/databaseAnalysis] " + databaseId + ": " + analysis.error);
            }
            // the pages read the keys once, instead of polling
            analysis.clientSocketIds.forEach((clientSocketId) => SocketManager.message(clientSocketId, databaseAnalysisChannel, { databaseId: databaseId, isFinished: true }));
        });
}

// a page joining during a long step, as the call deciding the keys, gets that step at once
function followDatabaseAnalysis(databaseId, clientSocketId) {
    const analysis = analysesByDatabaseId[databaseId];
    if (!analysis || !analysis.isRunning || !clientSocketId || analysis.clientSocketIds.has(clientSocketId)) {
        return;
    }
    analysis.clientSocketIds.add(clientSocketId);
    if (analysis.lastStepText) {
        SocketManager.message(clientSocketId, databaseAnalysisChannel, { databaseId: databaseId, message: analysis.lastStepText });
    }
}

// { status: "done" | "running" | "failed" | "none", semantizer, error }, semantizer as stored, null before its keys; keys
// missing from the mapping of the source, never written for this source or its database, are written in it
async function getDatabaseAnalysis(source, databaseId) {
    let savedSemantizer = null;
    try {
        savedSemantizer = await readSavedSemantizer(source, databaseId);
    } catch (readError) {
        const mappingReadError = "the mapping of " + source + " could not be read: " + readError.message;
        return { status: "failed", semantizer: null, error: mappingReadError };
    }
    if (!hasProposedKeys(savedSemantizer)) {
        savedSemantizer = null;
    }
    if (savedSemantizer && hasEveryAiStep(savedSemantizer)) {
        return { status: "done", semantizer: savedSemantizer };
    }
    const analysis = analysesByDatabaseId[databaseId];
    // saved keys missing a step: it was never asked, or is asked now, or failed
    const savedAnalysis = { status: "done", semantizer: savedSemantizer };
    if (!analysis) {
        const notStartedAnalysis = savedSemantizer ? savedAnalysis : { status: "none", semantizer: null };
        return notStartedAnalysis;
    }
    if (analysis.isRunning) {
        return { status: "running", semantizer: savedSemantizer };
    }
    // the mapping holds the changes made since the analysis ended, its copy does not
    if (savedSemantizer) {
        return savedAnalysis;
    }
    if (analysis.error) {
        return { status: "failed", semantizer: null, error: analysis.error };
    }
    // the analysis ended before the mapping listed the database: its semantizer is written as it is
    const writtenSemantizer = await changeMappingSemantizer(source, databaseId, (semantizer) => semantizer);
    return { status: "done", semantizer: writtenSemantizer };
}

// the semantizer of the database with its decisions applied, null before its keys
async function readDecidedSemantizer(source, databaseId) {
    const databaseAnalysis = await getDatabaseAnalysis(source, databaseId);
    const decidedSemantizer = getDecidedSemantizer(databaseAnalysis.semantizer);
    return decidedSemantizer;
}

// { decidedSemantizer, preparedSource, databaseSchema } or { error }: what a step proposed on demand reads first, once the
// steps it builds on, requiredSteps, are proposed
async function readStepInputs(source, databaseId, userInfo, requiredSteps) {
    const decidedSemantizer = await readDecidedSemantizer(source, databaseId);
    const missingStep = requiredSteps.find((requiredStep) => !decidedSemantizer?.[requiredStep]);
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

// { error } while the keys are being detected; otherwise the keys and every AI step on them leave the mapping and the
// server, so that the next opening of the database detects them again from scratch
async function clearDatabaseAnalysis(source, databaseId) {
    const analysis = analysesByDatabaseId[databaseId];
    if (analysis && analysis.isRunning) {
        return { error: "the AI is reading this database, delete when it is done" };
    }
    delete analysesByDatabaseId[databaseId];
    // null: written here, nothing to write after
    await changeMappingSemantizer(source, databaseId, async function () {
        await writeMappingSemantizer(source, databaseId, undefined);
        return null;
    });
    return {};
}

export { databaseAnalysisChannel, startDatabaseAnalysis, followDatabaseAnalysis, getDatabaseAnalysis, readDecidedSemantizer, readStepInputs, clearDatabaseAnalysis };
