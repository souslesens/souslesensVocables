import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { readMappingModelerFile, updateMappingModelerFile } from "../mappingModelerFile.js";
import { hasProposedKeys, getSemantizerState, findByLabel, getStepEntities, getDecidedClassLabel, getIds } from "./semantizerState.js";
import { getDatabaseAnalysis, analysesByDatabaseId } from "./database/databaseAnalysis.js";
import { readText } from "../AI/llm/modelAnswer.js";
import { getPreparedSource } from "../AI/sourcePreparation.js";
import { readDatabaseSchema } from "../AI/databaseReading/databaseSchema.js";
import { getTermIri } from "../AI/ontologyText/ontologyModelReading.js";
import { changeProposalMapping } from "./steps/mapping.js";
import { getRelationClassLabels, addRelation, recomputeRelations } from "./relations/relationJoins.js";
import { findProposedRelation, readAllowedAssumption, changeProposalRelation, getRelationsToProposeAgain, proposeRelationsAgain } from "./relations/relationCombinations.js";
import { addLocalClass, changeProposalEntity } from "./classes/classClassification.js";
import { addEntity, changeEntityTables } from "./classes/classStepProposal.js";

// the semantizer of a database and its steps: their lists, the model and the prompts they ask, the semantizer stored in
// the mapping and every change of it (see docs/docs/developpement/codedoc/semantizer.md)

// the steps by their key in aiProposals, userAdditions and the decided view, in their order
const proposalSteps = ["masterData", "coreReferenceData", "orchestrations", "relations", "mapping"];
// the steps whose items are classes, in their order
const classSteps = ["masterData", "coreReferenceData", "orchestrations"];
const classIdPrefixByStep = { masterData: "m", coreReferenceData: "i", orchestrations: "e" };
// what the user made, in a list of the AI or of his own
const userIdPrefix = "u";

// OpenRouter id, fixed here: the page does not choose the model; as good as Claude Opus 5.5 on the pazflor keys, for a
// third of its price
const semantizerModelId = "openai/gpt-6.1-sol";
const semantizerReasoningEffort = "medium";

// the prompts of the steps, read by their file name; a block several prompts share is a file of shared/, written in them as
// {prompt:database_description}
const promptsDirectory = join(dirname(fileURLToPath(import.meta.url)), "prompts");
const sharedPromptsDirectory = join(promptsDirectory, "shared");
const sharedPromptPlaceholderRegex = /\{prompt:([a-z_]+)\}/g;

// per database, the last change of its semantizer: the next one reads the semantizer once this one is written
const semantizerChangesByDatabaseId = {};

function getEmptySemantizer() {
    const emptySemantizer = { computed: {}, aiProposals: {}, userAdditions: {}, changeLog: [] };
    return emptySemantizer;
}

// a probability the model or the user gives an option, from 0 to 100, anything else read as 0
function readPercentage(givenValue) {
    const givenPercentage = Number(givenValue) || 0;
    const percentage = Math.min(100, Math.max(0, givenPercentage));
    return percentage;
}

// the text of prompts/<promptName>.md, the shared blocks it names written in their place
function readSemantizerPrompt(promptName) {
    const promptText = readFileSync(join(promptsDirectory, promptName + ".md"), "utf8");
    const resolvedPrompt = promptText.replace(sharedPromptPlaceholderRegex, function (placeholder, sharedPromptName) {
        const sharedPromptText = readFileSync(join(sharedPromptsDirectory, sharedPromptName + ".md"), "utf8");
        return sharedPromptText.trimEnd();
    });
    return resolvedPrompt;
}

// what the AI proposed and the user decided on the database, written in options.config.databaseSources[databaseId].semantizer;
// null when the mapping was never saved or holds none
async function readSavedSemantizer(source, databaseId) {
    const mapping = await readMappingModelerFile(source);
    const databaseSource = mapping?.options?.config?.databaseSources?.[databaseId];
    const savedSemantizer = databaseSource?.semantizer || null;
    return savedSemantizer;
}

// written whole on the mapping read right before; a mapping never saved, or one whose config does not list the database
// yet, gets nothing; undefined clears the semantizer
function writeMappingSemantizer(source, databaseId, semantizer) {
    const mappingUpdate = updateMappingModelerFile(source, function (mapping) {
        const databaseSource = mapping?.options?.config?.databaseSources?.[databaseId];
        if (!databaseSource) {
            return false;
        }
        databaseSource.semantizer = semantizer ? structuredClone(semantizer) : undefined;
        return true;
    });
    return mappingUpdate;
}

// every change of the semantizer of a database goes through here, one at a time, so that a change never saves over one
// written after its reading. changeSemantizer(semantizer) changes the semantizer in place and returns its result; null or
// { error } leaves the file as it is
function changeMappingSemantizer(source, databaseId, changeSemantizer) {
    // a failed change was told to its caller, the next one still runs
    const previousChange = (semantizerChangesByDatabaseId[databaseId] || Promise.resolve()).catch(function () {});
    const change = previousChange.then(async function () {
        const savedSemantizer = await readSavedSemantizer(source, databaseId);
        // keys found before the mapping listed the database are only in the analysis
        const analysisSemantizer = analysesByDatabaseId[databaseId]?.semantizer || null;
        const semantizer = hasProposedKeys(savedSemantizer) ? savedSemantizer : analysisSemantizer;
        const changeResult = await changeSemantizer(semantizer);
        if (changeResult && !changeResult.error) {
            await writeMappingSemantizer(source, databaseId, semantizer);
        }
        return changeResult;
    });
    semantizerChangesByDatabaseId[databaseId] = change;
    return change;
}

// the semantizer of the database with its decisions applied, null before its keys; read through the analysis, which
// holds the keys found before the mapping listed the database
async function readSemantizerState(source, databaseId) {
    const databaseAnalysis = await getDatabaseAnalysis(source, databaseId);
    const semantizerState = getSemantizerState(databaseAnalysis.semantizer);
    return semantizerState;
}

// every change of a proposal, from a card or from the chat: changeProposal hands it to the file of its domain, which
// writes it on the stored item with the helpers after it

// the changes of each kind of proposal: the entities of steps 1 to 3, the relations of step 4, the class mappings of step 6
const changeNamesByKind = {
    entities: [
        "apply_decision",
        "undo_decision",
        "add_superclass_option",
        "remove_superclass_option",
        "update_class",
        "add_reading",
        "remove_reading",
        "remove_entity",
        "add_local_class",
        "add_entity",
        "set_entity_tables",
        "split_entity",
    ],
    relations: ["apply_relation_decision", "undo_relation_decision", "add_relation_property_option", "remove_relation_property_option", "remove_relation", "add_relation"],
    mapping: ["apply_class_mapping", "undo_class_mapping"],
};
// the changes reading the tables of the database
const databaseChangeNames = ["add_entity", "set_entity_tables", "add_relation"];

// the changes made to the proposal of a workflow step when the user asks, an entity changed, a relation changed, or
// a local class added, logged with what the user asked, the rationale of the model and the queries it read before, so
// that the next steps and the chat read why each choice was made; { summary, step, semantizerState } once written in
// the mapping, or { error }.
// userContext { user, userSources, clientSocketId } opens the database for the changes reading its tables, clientSocketId
// told when the relations of a decided class are proposed again
async function changeProposal(source, databaseId, changeName, changeInput, chatEvidence, userContext) {
    const rationale = readText(changeInput.rationale);
    if (!rationale) {
        return { error: "give the rationale of the change" };
    }
    const step = changeInput.step;
    if (!proposalSteps.includes(step)) {
        return { error: "name the step of the proposal to change, one of " + proposalSteps.join(", ") };
    }
    // an unknown change is told by the entity changes
    const proposalKinds = Object.keys(changeNamesByKind);
    const changedProposalKind = proposalKinds.find((proposalKind) => changeNamesByKind[proposalKind].includes(changeName)) || "entities";
    const stepProposalKind = step == "relations" || step == "mapping" ? step : "entities";
    if (changedProposalKind != stepProposalKind) {
        const changedTexts = { entities: "the entities of steps 1 to 3", relations: "the relations of step 4", mapping: "the class mappings of step 6" };
        const wrongStepError = changeName + " changes " + changedTexts[changedProposalKind] + ", not the " + step;
        return { error: wrongStepError };
    }
    const prepared = await getPreparedSource(source);
    if (prepared.error) {
        return { error: prepared.error };
    }
    const preparedSource = prepared.preparedSource;
    const databaseSchema = databaseChangeNames.includes(changeName) ? await readDatabaseSchema(source, databaseId, userContext.user) : null;
    const appliedChange = await changeMappingSemantizer(source, databaseId, async function (semantizer) {
        const semantizerState = getSemantizerState(semantizer);
        const stepView = semantizerState?.[step];
        if (!stepView) {
            return { error: "no " + step + " proposal for this database yet" };
        }
        const newLabel = readText(changeInput.newLabel);
        if (changeName == "update_class" && newLabel) {
            const renamedEntity = findByLabel(getStepEntities(stepView), changeInput.entity);
            const ownClassLabel = renamedEntity ? getDecidedClassLabel(renamedEntity, stepView).toLowerCase() : null;
            const heldClassLabel = getRelationClassLabels(semantizerState)[newLabel.toLowerCase()];
            if (heldClassLabel && heldClassLabel.toLowerCase() != ownClassLabel) {
                return { error: heldClassLabel + " is already the class of another entity, give another label" };
            }
        }
        let changed = null;
        if (changeName == "add_relation") {
            changed = await addRelation(semantizer, semantizerState, changeInput, databaseSchema);
        } else if (changeName == "add_relation_property_option") {
            const relation = findProposedRelation(stepView, readText(changeInput.relation));
            const propertyIri = getTermIri(readText(changeInput.propertyIri), preparedSource.modelPrefixes);
            const allowedAssumption =
                relation && propertyIri ? await readAllowedAssumption(semantizerState, relation, propertyIri, Boolean(changeInput.inverse), preparedSource, source, userContext) : { assumptions: [] };
            changed = allowedAssumption.error ? allowedAssumption : changeProposalRelation(preparedSource, semantizer, semantizerState, changeName, changeInput, allowedAssumption.assumptions);
        } else if (changedProposalKind == "relations") {
            changed = changeProposalRelation(preparedSource, semantizer, semantizerState, changeName, changeInput, []);
        } else if (changedProposalKind == "mapping") {
            changed = await changeProposalMapping(semantizer, stepView, changeName, changeInput, preparedSource, userContext);
        } else if (changeName == "add_local_class") {
            // a local class belongs to the ontology, to no entity of the step
            changed = addLocalClass(preparedSource, semantizer, step, stepView, source, changeInput);
        } else if (changeName == "add_entity") {
            changed = addEntity(preparedSource, semantizer, step, stepView, source, changeInput, databaseSchema.columnsByTable);
        } else if (changeName == "set_entity_tables") {
            changed = changeEntityTables(semantizer, step, stepView, changeInput, databaseSchema.columnsByTable);
        } else {
            changed = changeProposalEntity(preparedSource, semantizer, step, stepView, source, changeName, changeInput);
        }
        if (changed.error) {
            return { error: changed.error };
        }
        let decidedClassLabel = null;
        let relationIdsToProposeAgain = [];
        if (changeName == "apply_decision" && !changeInput.isLeftToRelations) {
            const changedSemantizerState = getSemantizerState(semantizer);
            const changedStepView = changedSemantizerState[step];
            const decidedEntity = findByLabel(getStepEntities(changedStepView), changed.entityLabel);
            decidedClassLabel = decidedEntity ? getDecidedClassLabel(decidedEntity, changedStepView) : null;
            relationIdsToProposeAgain = decidedClassLabel ? getIds(getRelationsToProposeAgain(changedSemantizerState, decidedClassLabel)) : [];
            if (relationIdsToProposeAgain.length > 0) {
                changed.summary += "; the AI proposes again the " + relationIdsToProposeAgain.length + " relations of " + decidedClassLabel + " proposed under other superclasses";
            }
        }
        const isTablesChange = changeName == "set_entity_tables" || changeName == "add_entity";
        const relationsText = isTablesChange ? recomputeRelations(semantizer, databaseSchema.schema) : null;
        if (relationsText) {
            changed.summary += "; " + relationsText;
        }
        semantizer.changeLog.push({
            step: step,
            change: changeName,
            entity: changed.entityLabel,
            summary: changed.summary,
            userRequest: chatEvidence.userRequest,
            rationale: rationale,
            queries: chatEvidence.queries,
            at: new Date().toISOString(),
        });
        return { summary: changed.summary, semantizerState: getSemantizerState(semantizer), decidedClassLabel, relationIdsToProposeAgain };
    });
    if (appliedChange.error) {
        return { error: appliedChange.error };
    }
    // not awaited: the decision answers at once, the page is told on its socket
    if (appliedChange.relationIdsToProposeAgain.length > 0) {
        proposeRelationsAgain(source, databaseId, appliedChange.decidedClassLabel, appliedChange.relationIdsToProposeAgain, userContext);
    }
    return { summary: appliedChange.summary, step, semantizerState: appliedChange.semantizerState };
}

// a list of userAdditions, made on its first item
function getUserAdditionList(semantizer, listName) {
    if (!semantizer.userAdditions[listName]) {
        semantizer.userAdditions[listName] = [];
    }
    return semantizer.userAdditions[listName];
}

// the item of the AI or the user addition a view entity or relation comes from, as stored
function findStoredItem(proposedItems, userItems, viewItem) {
    const storedItems = viewItem.isUserAddition ? userItems || [] : proposedItems;
    const storedItem = storedItems.find((candidateItem) => candidateItem.id == viewItem.id);
    return storedItem;
}

// the decision of an item of the AI, made on its first change
function getItemDecision(proposedItem) {
    if (!proposedItem.decision) {
        proposedItem.decision = {};
    }
    return proposedItem.decision;
}

// what the user chose for an entity or a relation: on an item of the AI with its status, replaced when what is chosen is his
function setChoice(storedItem, isUserAddition, retained, isUserChoice) {
    if (isUserAddition) {
        storedItem.decision = { retained: retained };
        return;
    }
    const decision = getItemDecision(storedItem);
    decision.status = isUserChoice ? "replaced" : "retained";
    decision.retained = retained;
}

function clearChoice(storedItem, isUserAddition) {
    if (isUserAddition) {
        storedItem.decision = { retained: null };
        return;
    }
    if (!storedItem.decision) {
        return;
    }
    delete storedItem.decision.status;
    delete storedItem.decision.retained;
    // no decision left is a pending item, as one never decided
    if (Object.keys(storedItem.decision).length == 0) {
        delete storedItem.decision;
    }
}

// an item the user made leaves its list; one of the AI, found in no list of the user, stays in the proposal and
// markRemoved marks it in its decision
function removeItem(userItems, removedItemId, markRemoved) {
    const userItem = userItems.find((candidateItem) => candidateItem.id == removedItemId);
    if (!userItem) {
        markRemoved();
        return;
    }
    userItems.splice(userItems.indexOf(userItem), 1);
}

export {
    classSteps,
    classIdPrefixByStep,
    userIdPrefix,
    semantizerModelId,
    semantizerReasoningEffort,
    getEmptySemantizer,
    readPercentage,
    readSemantizerPrompt,
    readSavedSemantizer,
    readSemantizerState,
    writeMappingSemantizer,
    changeMappingSemantizer,
    getUserAdditionList,
    findStoredItem,
    getItemDecision,
    setChoice,
    clearChoice,
    removeItem,
    changeNamesByKind,
    changeProposal,
};
