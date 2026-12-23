import { runReadOnlyQuery } from "../../databases/dbConnector.js";
import { getTermSource } from "../../AI/sourcePreparation.js";
import { getClassLabels, getClassIds, isKept, getNextId, getIds, isUserMade, getUserId, getClassStepViewList } from "../semantizerState.js";
import { databaseModel } from "../../../model/databases.js";
import { readText } from "../../AI/llm/modelAnswer.js";
import { readTableNames, readColumnNames, getUserAdditionList, findStoredItem, setChoice, clearChoice, getItemDecision, removeItem } from "./classChanges.js";
import { toStoredRelation, getRelationIdentityKey, toStoredRelationOption } from "../relations/relationJoins.js";
import { describeClassAnchors, readAllowedRelationProperties, isRelationOptionAllowed } from "../relations/relationCombinations.js";
import { getTermIri } from "../../AI/ontologyText/ontologyModelReading.js";
import { userIdPrefix } from "../semantizer.js";

// the distinct key values a relation added by the user is checked on, enough to tell a key from a coincidence within the
// timeout of an evidence query
const keyCheckSampleSize = 1000;
// a double quote inside a quoted Postgres name is written twice
const doubleQuoteRegex = /"/g;

// the class label of each class of steps 1 to 3, by lower case label, as the relations name them
function getRelationClassLabels(semantizerState) {
    const classLabelByLowerCase = {};
    const classLabels = Object.values(getClassLabels(semantizerState).classLabelById);
    classLabels.forEach((classLabel) => (classLabelByLowerCase[classLabel.toLowerCase()] = classLabel));
    return classLabelByLowerCase;
}

// the whole name quoted, a dot or a space included: knex ?? would split it at a dot
function quotePostgresName(name) {
    const quotedName = '"' + name.replace(doubleQuoteRegex, '""') + '"';
    return quotedName;
}

// { matchedText } of the distinct values of a foreign key found in the referenced table, on a sample, or { error } when
// none is; a query the database stops leaves the key unchecked rather than refused
async function checkForeignKeyInData(databaseSchema, foreignKey) {
    // one text value per key, a composite key joined by a separator no value is compared with
    const keyValueTexts = foreignKey.columns.map((column) => quotePostgresName(column) + "::text");
    const referencedKeyValueTexts = foreignKey.referencedColumns.map((column) => quotePostgresName(column) + "::text");
    const sql =
        "SELECT COUNT(*) AS sampled_values, COUNT(referenced.key_value) AS found_values FROM (SELECT DISTINCT " +
        keyValueTexts.join(" || '|' || ") +
        " AS key_value FROM " +
        quotePostgresName(foreignKey.table) +
        " WHERE " +
        quotePostgresName(foreignKey.columns[0]) +
        " IS NOT NULL ORDER BY key_value LIMIT " +
        keyCheckSampleSize +
        ") AS keyed LEFT JOIN (SELECT DISTINCT " +
        referencedKeyValueTexts.join(" || '|' || ") +
        " AS key_value FROM " +
        quotePostgresName(foreignKey.referencedTable) +
        ") AS referenced ON keyed.key_value = referenced.key_value";
    const clientDriver = databaseModel.getClientDriver(databaseSchema.database.driver);
    const evidence = await runReadOnlyQuery(databaseSchema.connection, clientDriver, sql);
    if (evidence.error) {
        return { matchedText: "not checked in the data: " + evidence.error };
    }
    const [sampledValues, foundValues] = evidence.rows[0];
    if (Number(foundValues) == 0) {
        return { error: "no value of " + foreignKey.table + "." + foreignKey.columns.join(", ") + " is found in " + foreignKey.referencedTable + ", the key joins nothing" };
    }
    const matchedText = foundValues + " of " + sampledValues + " distinct values found in " + foreignKey.referencedTable;
    return { matchedText };
}

// { summary, entryLabel } of a relation the user adds between two classes of steps 1 to 3, or { error }: on a foreign key whose
// values are found in the referenced table, or on a row of a table holding both classes; its property is added after
async function addRelation(semantizer, semantizerState, changeInput, databaseSchema) {
    const classLabelByLowerCase = getRelationClassLabels(semantizerState);
    const fromClass = classLabelByLowerCase[readText(changeInput.fromClass).toLowerCase()];
    const toClass = classLabelByLowerCase[readText(changeInput.toClass).toLowerCase()];
    if (!fromClass || !toClass) {
        return { error: "name two classes of steps 1 to 3: " + Object.values(classLabelByLowerCase).join(", ") };
    }
    const columnsByTable = databaseSchema.columnsByTable;
    const relation = {
        fromClass: fromClass,
        toClass: toClass,
        viaOrchestration: null,
        foreignKey: null,
        rowColumns: null,
        sameRowTable: null,
        propertyOptions: [],
        cardinality: "",
        inverseCardinality: "",
        reason: readText(changeInput.rationale),
    };
    let evidenceText = null;
    if (readText(changeInput.sameRowTable)) {
        const rowTable = readTableNames([changeInput.sameRowTable], columnsByTable);
        if (rowTable.error) {
            return { error: rowTable.error };
        }
        relation.sameRowTable = rowTable.tables[0];
        evidenceText = "both in one row of " + relation.sameRowTable;
    } else {
        const keyTables = readTableNames([changeInput.table, changeInput.referencedTable], columnsByTable);
        if (keyTables.error) {
            return { error: keyTables.error };
        }
        const [table, referencedTable] = keyTables.tables.length == 2 ? keyTables.tables : [keyTables.tables[0], keyTables.tables[0]];
        const keyColumns = readColumnNames(table, changeInput.columns, columnsByTable);
        const referencedColumns = readColumnNames(referencedTable, changeInput.referencedColumns, columnsByTable);
        const columnsError = keyColumns.error || referencedColumns.error;
        if (columnsError) {
            return { error: columnsError };
        }
        if (keyColumns.columns.length != referencedColumns.columns.length) {
            return { error: "the key names as many columns as the referenced columns" };
        }
        relation.foreignKey = { table: table, columns: keyColumns.columns, referencedTable: referencedTable, referencedColumns: referencedColumns.columns, foundInData: true };
        const checked = await checkForeignKeyInData(databaseSchema, relation.foreignKey);
        if (checked.error) {
            return { error: checked.error };
        }
        evidenceText = table + "." + keyColumns.columns.join(", ") + " matches " + referencedTable + "." + referencedColumns.columns.join(", ") + ", " + checked.matchedText;
    }
    const storedRelation = toStoredRelation(relation, getClassIds(semantizerState));
    const proposedRelations = semantizer.aiProposals.relations.items.filter(isKept);
    const userRelations = getUserAdditionList(semantizer, "relations");
    const sameRelation = proposedRelations.concat(userRelations).find((otherRelation) => getRelationIdentityKey(otherRelation) == getRelationIdentityKey(storedRelation));
    if (sameRelation) {
        return { error: "the relation " + sameRelation.id + " already joins these classes on this key" };
    }
    storedRelation.id = getNextId(userIdPrefix + "l", getIds(userRelations));
    storedRelation.decision = { retained: null };
    userRelations.push(storedRelation);
    const summary = "relation " + fromClass + " -> " + toClass + " added: " + evidenceText;
    return { summary, entryLabel: storedRelation.id };
}

// one relation of the relations step by its id, null when none
function findProposedRelation(relationsView, relationId) {
    const proposedRelations = relationsView.relations || [];
    const relation = proposedRelations.find((proposedRelation) => proposedRelation.id == relationId);
    return relation || null;
}

// { option } of one of the options of a relation, by the IRI the input names or by the label; null when none
function findRelationOption(relation, optionReference) {
    const lowerCaseOptionReference = String(optionReference || "").toLowerCase();
    return relation.propertyOptions.find((option) => option.propertyIri == optionReference || String(option.propertyLabel).toLowerCase() == lowerCaseOptionReference) || null;
}

// { assumptions } the combination of superclasses the property may carry the relation under, by the domain and range of the
// upper ontologies, empty when the relation touches no undecided class, or { error }: an option the user or the chat adds
// follows the rule of the model
async function readAllowedAssumption(semantizerState, relation, propertyIri, isInverse, preparedSource, source, userContext) {
    const classStepViews = getClassStepViewList(semantizerState);
    const classAnchors = describeClassAnchors(classStepViews);
    const { relationAlternatives, allowedByRelation } = await readAllowedRelationProperties([relation], classAnchors.upperClassesByClass, preparedSource, source, userContext);
    const allowedAlternative = relationAlternatives[0].find((alternative) => isRelationOptionAllowed(allowedByRelation[0], propertyIri, isInverse, alternative.assumptions));
    if (!allowedAlternative) {
        const wayText = isInverse ? relation.toClass + " to " + relation.fromClass : relation.fromClass + " to " + relation.toClass;
        return { error: "the domain and range of " + propertyIri + " do not fit a relation from " + wayText + " under the superclasses of these classes" };
    }
    return { assumptions: allowedAlternative.assumptions };
}

// { summary, entryLabel } of one change on one relation of step 4, or { error }; the relation is found in the view, the change
// written on the stored relation: in its decision for a relation of the AI, in place for a relation the user added.
// allowedAssumptions are the superclasses an added option holds under, read by readAllowedAssumption
function changeProposalRelation(preparedSource, semantizer, semantizerState, changeName, changeInput, allowedAssumptions) {
    const relationId = readText(changeInput.relation);
    const relation = relationId ? findProposedRelation(semantizerState.relations, relationId) : null;
    if (!relation) {
        return { error: "no relation " + JSON.stringify(relationId) + " in the relations proposals, name its id" };
    }
    const isUserAddition = Boolean(relation.isUserAddition);
    const storedRelation = findStoredItem(semantizer.aiProposals.relations.items, semantizer.userAdditions.relations, relation);
    let summary = null;
    if (changeName == "apply_relation_decision") {
        const option = findRelationOption(relation, changeInput.property);
        if (!option) {
            return { error: "no property " + JSON.stringify(changeInput.property) + " among the options of " + relation.id };
        }
        setChoice(storedRelation, isUserAddition, { propertyIri: option.propertyIri }, isUserMade(option));
        summary = "relation " + relation.fromClass + " -> " + relation.toClass + " decided: " + option.propertyLabel;
    } else if (changeName == "undo_relation_decision") {
        if (!relation.decision) {
            return { error: "the relation " + relation.id + " is not decided" };
        }
        clearChoice(storedRelation, isUserAddition);
        summary = "relation " + relation.fromClass + " -> " + relation.toClass + " not decided";
    } else if (changeName == "add_relation_property_option") {
        const propertyIri = getTermIri(readText(changeInput.propertyIri), preparedSource.modelPrefixes);
        const propertySource = propertyIri && getTermSource(preparedSource, "properties", propertyIri);
        if (!propertySource) {
            return { error: JSON.stringify(changeInput.propertyIri) + " is no property of the upper ontologies, search them with search_upper_ontologies" };
        }
        if (findRelationOption(relation, propertyIri)) {
            return { error: preparedSource.ontologyModels[propertySource].properties[propertyIri].label + " is already an option of " + relation.id };
        }
        const addedOption = {
            id: getUserId([relation.propertyOptions]),
            propertyIri: propertyIri,
            propertyLabel: preparedSource.ontologyModels[propertySource].properties[propertyIri].label,
            propertySource: propertySource,
            definition: readText(changeInput.definition),
            probability: Math.min(100, Math.max(0, Number(changeInput.probability) || 0)),
            inverse: Boolean(changeInput.inverse),
        };
        if (allowedAssumptions.length > 0) {
            addedOption.assumes = allowedAssumptions;
        }
        const storedOption = toStoredRelationOption(addedOption, getClassIds(semantizerState).classIdByLabel);
        if (isUserAddition) {
            storedRelation.propertyOptions.push(storedOption);
        } else {
            const decision = getItemDecision(storedRelation);
            decision.addedPropertyOptions = (decision.addedPropertyOptions || []).concat([storedOption]);
        }
        const assumptionTexts = allowedAssumptions.map((assumption) => assumption.class + " is a " + assumption.superClass);
        const assumptionText = assumptionTexts.length > 0 ? ", if " + assumptionTexts.join(" and ") : "";
        summary = "property " + addedOption.propertyLabel + " added to the relation " + relation.id + assumptionText;
    } else if (changeName == "remove_relation_property_option") {
        const removedOption = findRelationOption(relation, changeInput.property);
        if (!removedOption) {
            return { error: "no property " + JSON.stringify(changeInput.property) + " among the options of " + relation.id };
        }
        const userOptions = isUserAddition ? storedRelation.propertyOptions : getItemDecision(storedRelation).addedPropertyOptions || [];
        removeItem(userOptions, removedOption.id, function () {
            storedRelation.decision.removedPropertyOptionIds = (storedRelation.decision.removedPropertyOptionIds || []).concat([removedOption.id]);
        });
        if (relation.decision?.propertyIri == removedOption.propertyIri) {
            clearChoice(storedRelation, isUserAddition);
        }
        summary = "property removed from the relation " + relation.id;
    } else if (changeName == "remove_relation") {
        // the relations computed again from the tables find one of the AI by its classes and its key, deleted
        removeItem(semantizer.userAdditions.relations || [], storedRelation.id, function () {
            clearChoice(storedRelation, false);
            getItemDecision(storedRelation).status = "deleted";
        });
        summary = "relation " + relation.id + " removed";
    }
    return { summary, entryLabel: relationId };
}

export { getRelationClassLabels, addRelation, findProposedRelation, readAllowedAssumption, changeProposalRelation };
