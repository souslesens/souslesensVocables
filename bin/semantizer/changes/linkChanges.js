import { runReadOnlyQuery } from "../../databases/dbConnector.js";
import { getTermSource } from "../sourcePreparation.js";
import { getClassLabels, getClassIds, isKept, getNextId, userIdPrefix, getIds, isUserMade, getUserId, getClassStepViewList } from "../semantizerView.js";
import { databaseModel } from "../../../model/databases.js";
import { readText } from "../../AI/llm/modelAnswer.js";
import { readTableNames, readColumnNames, getUserAdditionList, findStoredItem, setChoice, clearChoice, getItemDecision, removeItem } from "./entryChanges.js";
import { toStoredLink, getLinkIdentityKey, toStoredLinkOption } from "../links/linkComputation.js";
import { describeClassAnchors, readAllowedLinkProperties, isLinkOptionAllowed } from "../links/linkProperties.js";
import { getTermIri } from "../../AI/ontologyText/ontologyModelReading.js";

// the distinct key values a link added by the user is checked on, enough to tell a key from a coincidence within the
// timeout of an evidence query
const keyCheckSampleSize = 1000;
// a double quote inside a quoted Postgres name is written twice
const doubleQuoteRegex = /"/g;

// the class label of each class of steps 1 to 3, by lower case label, as the links name them
function getLinkClassLabels(decidedSemantizer) {
    const classLabelByLowerCase = {};
    const classLabels = Object.values(getClassLabels(decidedSemantizer).classLabelById);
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

// { summary, entryLabel } of a link the user adds between two classes of steps 1 to 3, or { error }: on a foreign key whose
// values are found in the referenced table, or on a row of a table holding both classes; its property is added after
async function addLink(semantizer, decidedSemantizer, changeInput, databaseSchema) {
    const classLabelByLowerCase = getLinkClassLabels(decidedSemantizer);
    const fromClass = classLabelByLowerCase[readText(changeInput.fromClass).toLowerCase()];
    const toClass = classLabelByLowerCase[readText(changeInput.toClass).toLowerCase()];
    if (!fromClass || !toClass) {
        return { error: "name two classes of steps 1 to 3: " + Object.values(classLabelByLowerCase).join(", ") };
    }
    const columnsByTable = databaseSchema.columnsByTable;
    const link = {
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
        link.sameRowTable = rowTable.tables[0];
        evidenceText = "both in one row of " + link.sameRowTable;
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
        link.foreignKey = { table: table, columns: keyColumns.columns, referencedTable: referencedTable, referencedColumns: referencedColumns.columns, foundInData: true };
        const checked = await checkForeignKeyInData(databaseSchema, link.foreignKey);
        if (checked.error) {
            return { error: checked.error };
        }
        evidenceText = table + "." + keyColumns.columns.join(", ") + " matches " + referencedTable + "." + referencedColumns.columns.join(", ") + ", " + checked.matchedText;
    }
    const storedLink = toStoredLink(link, getClassIds(decidedSemantizer));
    const proposedLinks = semantizer.aiProposals.links.items.filter(isKept);
    const userLinks = getUserAdditionList(semantizer, "links");
    const sameLink = proposedLinks.concat(userLinks).find((otherLink) => getLinkIdentityKey(otherLink) == getLinkIdentityKey(storedLink));
    if (sameLink) {
        return { error: "the relation " + sameLink.id + " already joins these classes on this key" };
    }
    storedLink.id = getNextId(userIdPrefix + "l", getIds(userLinks));
    storedLink.decision = { retained: null };
    userLinks.push(storedLink);
    const summary = "relation " + fromClass + " -> " + toClass + " added: " + evidenceText;
    return { summary, entryLabel: storedLink.id };
}

// one link of the links step by its id, null when none
function findProposedLink(linksView, linkId) {
    const proposedLinks = linksView.links || [];
    const link = proposedLinks.find((proposedLink) => proposedLink.id == linkId);
    return link || null;
}

// { option } of one of the options of a link, by the IRI the input names or by the label; null when none
function findLinkOption(link, optionReference) {
    const lowerCaseOptionReference = String(optionReference || "").toLowerCase();
    return link.propertyOptions.find((option) => option.propertyIri == optionReference || String(option.propertyLabel).toLowerCase() == lowerCaseOptionReference) || null;
}

// { assumptions } the combination of superclasses the property may carry the link under, by the domain and range of the
// upper ontologies, empty when the link touches no undecided class, or { error }: an option the user or the chat adds
// follows the rule of the model
async function readAllowedAssumption(decidedSemantizer, link, propertyIri, isInverse, preparedSource, source, userContext) {
    const classStepViews = getClassStepViewList(decidedSemantizer);
    const classAnchors = describeClassAnchors(classStepViews);
    const { linkAlternatives, allowedByLink } = await readAllowedLinkProperties([link], classAnchors.upperClassesByClass, preparedSource, source, userContext);
    const allowedAlternative = linkAlternatives[0].find((alternative) => isLinkOptionAllowed(allowedByLink[0], propertyIri, isInverse, alternative.assumptions));
    if (!allowedAlternative) {
        const wayText = isInverse ? link.toClass + " to " + link.fromClass : link.fromClass + " to " + link.toClass;
        return { error: "the domain and range of " + propertyIri + " do not fit a relation from " + wayText + " under the superclasses of these classes" };
    }
    return { assumptions: allowedAlternative.assumptions };
}

// { summary, entryLabel } of one change on one link of step 4, or { error }; the link is found in the view, the change
// written on the stored link: in its decision for a link of the AI, in place for a link the user added.
// allowedAssumptions are the superclasses an added option holds under, read by readAllowedAssumption
function changeProposalLink(preparedSource, semantizer, decidedSemantizer, changeName, changeInput, allowedAssumptions) {
    const linkId = readText(changeInput.link);
    const link = linkId ? findProposedLink(decidedSemantizer.links, linkId) : null;
    if (!link) {
        return { error: "no relation " + JSON.stringify(linkId) + " in the links proposals, name its id" };
    }
    const isUserAddition = Boolean(link.isUserAddition);
    const storedLink = findStoredItem(semantizer.aiProposals.links.items, semantizer.userAdditions.links, link);
    let summary = null;
    if (changeName == "apply_link_decision") {
        const option = findLinkOption(link, changeInput.property);
        if (!option) {
            return { error: "no property " + JSON.stringify(changeInput.property) + " among the options of " + link.id };
        }
        setChoice(storedLink, isUserAddition, { propertyIri: option.propertyIri }, isUserMade(option));
        summary = "relation " + link.fromClass + " -> " + link.toClass + " decided: " + option.propertyLabel;
    } else if (changeName == "undo_link_decision") {
        if (!link.decision) {
            return { error: "the relation " + link.id + " is not decided" };
        }
        clearChoice(storedLink, isUserAddition);
        summary = "relation " + link.fromClass + " -> " + link.toClass + " not decided";
    } else if (changeName == "add_link_property_option") {
        const propertyIri = getTermIri(readText(changeInput.propertyIri), preparedSource.modelPrefixes);
        const propertySource = propertyIri && getTermSource(preparedSource, "properties", propertyIri);
        if (!propertySource) {
            return { error: JSON.stringify(changeInput.propertyIri) + " is no property of the upper ontologies, search them with search_upper_ontologies" };
        }
        if (findLinkOption(link, propertyIri)) {
            return { error: preparedSource.ontologyModels[propertySource].properties[propertyIri].label + " is already an option of " + link.id };
        }
        const addedOption = {
            id: getUserId([link.propertyOptions]),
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
        const storedOption = toStoredLinkOption(addedOption, getClassIds(decidedSemantizer).classIdByLabel);
        if (isUserAddition) {
            storedLink.propertyOptions.push(storedOption);
        } else {
            const decision = getItemDecision(storedLink);
            decision.addedPropertyOptions = (decision.addedPropertyOptions || []).concat([storedOption]);
        }
        const assumptionTexts = allowedAssumptions.map((assumption) => assumption.class + " is a " + assumption.superClass);
        const assumptionText = assumptionTexts.length > 0 ? ", if " + assumptionTexts.join(" and ") : "";
        summary = "property " + addedOption.propertyLabel + " added to the relation " + link.id + assumptionText;
    } else if (changeName == "remove_link_property_option") {
        const removedOption = findLinkOption(link, changeInput.property);
        if (!removedOption) {
            return { error: "no property " + JSON.stringify(changeInput.property) + " among the options of " + link.id };
        }
        const userOptions = isUserAddition ? storedLink.propertyOptions : getItemDecision(storedLink).addedPropertyOptions || [];
        removeItem(userOptions, removedOption.id, function () {
            storedLink.decision.removedPropertyOptionIds = (storedLink.decision.removedPropertyOptionIds || []).concat([removedOption.id]);
        });
        if (link.decision?.propertyIri == removedOption.propertyIri) {
            clearChoice(storedLink, isUserAddition);
        }
        summary = "property removed from the relation " + link.id;
    } else if (changeName == "remove_link") {
        // the links computed again from the tables find one of the AI by its classes and its key, deleted
        removeItem(semantizer.userAdditions.links || [], storedLink.id, function () {
            clearChoice(storedLink, false);
            getItemDecision(storedLink).status = "deleted";
        });
        summary = "relation " + link.id + " removed";
    }
    return { summary, entryLabel: linkId };
}

export { getLinkClassLabels, addLink, findProposedLink, readAllowedAssumption, changeProposalLink };
