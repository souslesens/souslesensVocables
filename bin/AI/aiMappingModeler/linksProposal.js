import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { databaseModel } from "../../../model/databases.js";
import SocketManager from "../../socketManager.js";
import { describeExecutionError } from "../../errorText.js";
import {
    askKeyModel,
    semantizerModelId,
    getDatabaseAnalysis,
    changeMappingSemantizer,
    readDatabaseSchema,
    addProposedKeysToSchema,
    aiForeignKeyPrefix,
    getDeclaredKeyMultiplicities,
    databaseAnalysisChannel,
} from "./databaseAnalysis.js";
import {
    getProposalPhaseStep,
    saveStepProposedAgain,
    describeDecidedMasterData,
    describeDatabaseForProposals,
    layOutReadings,
    readProposedItems,
    classifyClasses,
    findByLabel,
    findParentOption,
    getPropertySource,
} from "./masterData.js";
import { getPreparedSource, getNotPreparedError } from "./sourcePreparation.js";
import { getTermIri } from "../ontologyFromDb/mappings/mappingAnswer.js";
import { readFittingPropertiesByClassPair } from "./columnRestrictionSuggestion.js";
import { getDecidedSemantizer, getDecidedClassLabel, getDecidedReading, getClassIds, getIds, assignIds, getStepItems } from "./semantizerView.js";

const currentDirectory = dirname(fileURLToPath(import.meta.url));
const orchestrationsPromptPath = join(currentDirectory, "prompts/orchestrations_proposal.md");
const linkPropertiesPromptPath = join(currentDirectory, "prompts/link_properties.md");
// per combination of superclasses the ends of a link may take
const maxPropertyOptions = 3;
// about 1.4 s each, measured on sully: 145 combinations in 203 s; beyond about 4 minutes, the user decides superclasses first
const maxLinkCombinations = 180;
const maxClassesToDecideShown = 5;

// the tables holding each class of steps 1 and 2, one object per class label, { label: [tables] }: those the entries
// were proposed with, then those the model names for the entries of a proposal saved without them
function readClassTables(answeredClassTables, columnsByTable, masterDataView, coreReferenceDataView) {
    const classTables = {};
    const stepEntries = [];
    [masterDataView, coreReferenceDataView].forEach((stepView) => getStepItems(stepView).forEach((entry) => stepEntries.push({ entry: entry, stepView: stepView })));
    stepEntries.forEach(function (stepEntry) {
        const classLabel = getDecidedClassLabel(stepEntry.entry, stepEntry.stepView);
        const existingTables = classTables[classLabel] || [];
        const entryTables = stepEntry.entry.tables || [];
        classTables[classLabel] = existingTables.concat(entryTables.filter((table) => !existingTables.includes(table)));
    });
    (Array.isArray(answeredClassTables) ? answeredClassTables : []).forEach(function (answeredClassTable) {
        const found = stepEntries.find((stepEntry) => findByLabel([stepEntry.entry], readText(answeredClassTable?.class)));
        if (!found) {
            return;
        }
        const classLabel = getDecidedClassLabel(found.entry, found.stepView);
        const answeredTables = Array.isArray(answeredClassTable.tables) ? answeredClassTable.tables : [];
        const trimmedTables = answeredTables.map((tableName) => String(tableName).trim());
        const tables = trimmedTables.filter((tableName) => Object.hasOwn(columnsByTable, tableName));
        const existingTables = classTables[classLabel] || [];
        classTables[classLabel] = existingTables.concat(tables.filter((table) => !existingTables.includes(table)));
    });
    // a class without tables takes part in no link
    Object.keys(classTables).forEach(function (classLabel) {
        if (classTables[classLabel].length == 0) {
            delete classTables[classLabel];
        }
    });
    return classTables;
}

// the tables and columns carrying each class of step 3: an explicit one keeps the existing tables, one listed for a class
// of steps 1 and 2 included; a table two associations claim goes to neither and is named in contestedTables; an implicit
// one keeps the columns of a table of a class. A class carried by nothing stays, marked hasNoData, with no link
function attachOrchestrationSupports(orchestrationClasses, answeredOrchestrations, columnsByTable, classTables) {
    const tablesHeldByClasses = new Set();
    Object.values(classTables).forEach(function (classTablesOfSource) {
        classTablesOfSource.forEach((table) => tablesHeldByClasses.add(table));
    });
    const writtenTablesByOrchestration = {};
    const claimCountByTable = {};
    orchestrationClasses.forEach(function (orchestrationClass) {
        const answeredOrchestration = answeredOrchestrations.find((candidateOrchestration) => readText(candidateOrchestration?.label).toLowerCase() == orchestrationClass.label.toLowerCase());
        const writtenTables = (Array.isArray(answeredOrchestration?.tables) ? answeredOrchestration.tables : []).map((tableName) => String(tableName || "").trim());
        const existingTables = writtenTables.filter((tableName) => Object.hasOwn(columnsByTable, tableName));
        writtenTablesByOrchestration[orchestrationClass.label] = existingTables;
        existingTables.forEach((tableName) => (claimCountByTable[tableName] = (claimCountByTable[tableName] || 0) + 1));
        const writtenColumns = Array.isArray(answeredOrchestration?.columns) ? answeredOrchestration.columns : [];
        const columns = [];
        writtenColumns.forEach(function (tableColumn) {
            const trimmedTableColumn = String(tableColumn || "").trim();
            const [tableName, columnName] = trimmedTableColumn.split(".");
            const isClassColumn = tablesHeldByClasses.has(tableName) && (columnsByTable[tableName] || []).some((column) => column.column_name == columnName);
            if (isClassColumn) {
                columns.push(tableName + "." + columnName);
            }
        });
        orchestrationClass.columns = columns;
        const answeredJoins = Array.isArray(answeredOrchestration?.joins) ? answeredOrchestration.joins : [];
        const joins = answeredJoins.map(readText);
        orchestrationClass.joins = joins.filter(Boolean);
    });
    orchestrationClasses.forEach(function (orchestrationClass) {
        const existingTables = writtenTablesByOrchestration[orchestrationClass.label];
        const tables = existingTables.filter((tableName) => claimCountByTable[tableName] == 1);
        const contestedTables = existingTables.filter((tableName) => claimCountByTable[tableName] > 1);
        if (tables.length > 0) {
            orchestrationClass.tables = tables;
            delete orchestrationClass.columns;
        } else {
            delete orchestrationClass.tables;
        }
        if (!orchestrationClass.tables && orchestrationClass.columns.length == 0) {
            delete orchestrationClass.columns;
            orchestrationClass.hasNoData = true;
        }
        if (contestedTables.length > 0) {
            orchestrationClass.contestedTables = contestedTables;
        }
    });
}

// the foreign keys of the schema and of the AI keys, one group per constraint so that a composite key stays one link
function getForeignKeyGroups(schema, proposedKeys) {
    const { schema: schemaWithProposedKeys } = addProposedKeysToSchema(schema, proposedKeys);
    const keyGroups = {};
    schemaWithProposedKeys.foreignKeys.forEach(function (keyColumn) {
        const groupKey = keyColumn.table_name + "|" + keyColumn.constraint_name;
        if (!keyGroups[groupKey]) {
            keyGroups[groupKey] = {
                table: keyColumn.table_name,
                constraintName: keyColumn.constraint_name,
                foundInData: String(keyColumn.constraint_name || "").startsWith(aiForeignKeyPrefix),
                columns: [],
                referencedTable: keyColumn.referenced_table,
                referencedColumns: [],
            };
        }
        const keyGroup = keyGroups[groupKey];
        if (!keyGroup.columns.includes(keyColumn.column_name)) {
            keyGroup.columns.push(keyColumn.column_name);
        }
        const referencedColumn = String(keyColumn.referenced_column || "");
        if (referencedColumn && !keyGroup.referencedColumns.includes(referencedColumn)) {
            keyGroup.referencedColumns.push(referencedColumn);
        }
    });
    return Object.values(keyGroups);
}

function getNewLink(linkId, fromClass, toClass, viaOrchestration) {
    const link = {
        id: linkId,
        fromClass: fromClass,
        toClass: toClass,
        viaOrchestration: viaOrchestration,
        foreignKey: null,
        rowColumns: null,
        sameRowTable: null,
        propertyOptions: [],
        hasNoAllowedProperty: false,
        cardinality: "",
        inverseCardinality: "",
        reason: "",
        decision: null,
    };
    return link;
}

// one link per foreign key between the classes of its tables, named by the class label as every class. An implicit
// association takes the foreign keys among its columns. viaOrchestration names the orchestration class entry, removed
// with it
function computeLinks(schema, decidedSemantizer, orchestrationsView) {
    const classesByTable = {};
    const mainClassesByTable = {};
    const addTableClass = function (table, tableClass, isMainTable) {
        classesByTable[table] = (classesByTable[table] || []).concat([tableClass]);
        if (isMainTable) {
            mainClassesByTable[table] = (mainClassesByTable[table] || []).concat([tableClass]);
        }
    };
    // the rows of the main table of an association are associations: a class of steps 1 and 2 listing it first is only
    // named in them, and has no main table
    const associationMainTables = new Set();
    const associationTables = new Set();
    const classCountByTable = {};
    orchestrationsView.orchestrationClasses.forEach(function (orchestrationClass) {
        if (orchestrationClass.tables) {
            associationMainTables.add(orchestrationClass.tables[0]);
        }
        (orchestrationClass.tables || []).forEach(function (table) {
            associationTables.add(table);
            classCountByTable[table] = (classCountByTable[table] || 0) + 1;
        });
    });
    Object.values(orchestrationsView.classTables).forEach(function (tables) {
        tables.forEach((table) => (classCountByTable[table] = (classCountByTable[table] || 0) + 1));
    });
    // a class with no table of its own, as a work center listed with the equipment and location tables naming it in a
    // column, is only named in their rows: main table of none
    const classesWithOwnTable = new Set();
    Object.entries(orchestrationsView.classTables).forEach(function ([classLabel, tables]) {
        if (tables.some((table) => classCountByTable[table] == 1)) {
            classesWithOwnTable.add(classLabel);
        }
    });
    Object.entries(orchestrationsView.classTables).forEach(function ([classLabel, tables]) {
        tables.forEach(function (table, tableIndex) {
            const isMainTable = tableIndex == 0 && classesWithOwnTable.has(classLabel) && !associationMainTables.has(table);
            addTableClass(table, { label: classLabel, orchestrationLabel: null }, isMainTable);
        });
    });
    // a table no such class lists first, as a navigator export listed last by the functional location, goes to the
    // classes with a table of their own listing it; one listed by none of them stays to all its classes
    Object.entries(classesByTable).forEach(function ([table, tableClasses]) {
        if (mainClassesByTable[table] || associationTables.has(table)) {
            return;
        }
        const ownerClasses = tableClasses.filter((tableClass) => classesWithOwnTable.has(tableClass.label));
        if (ownerClasses.length > 0) {
            mainClassesByTable[table] = ownerClasses;
        }
    });
    const implicitOrchestrationByColumn = {};
    orchestrationsView.orchestrationClasses.forEach(function (orchestrationClass) {
        const orchestrationTableClass = { label: getDecidedClassLabel(orchestrationClass, orchestrationsView), orchestrationLabel: orchestrationClass.label };
        (orchestrationClass.tables || []).forEach((table, tableIndex) => addTableClass(table, orchestrationTableClass, tableIndex == 0));
        (orchestrationClass.columns || []).forEach((tableColumn) => (implicitOrchestrationByColumn[tableColumn] = orchestrationTableClass));
    });
    // a key names a row, so the class whose main table it is; each class of a table main for none
    const getRowClasses = function (table) {
        const rowClasses = mainClassesByTable[table] || classesByTable[table] || [];
        return rowClasses;
    };
    const multiplicitiesByForeignKey = getDeclaredKeyMultiplicities(schema);
    const links = [];
    getForeignKeyGroups(schema, decidedSemantizer).forEach(function (keyGroup) {
        const implicitOrchestration = implicitOrchestrationByColumn[keyGroup.table + "." + keyGroup.columns[0]];
        const fromClasses = implicitOrchestration ? [implicitOrchestration] : getRowClasses(keyGroup.table);
        const toClasses = getRowClasses(keyGroup.referencedTable);
        const isSharedKey = fromClasses.length > 1 || toClasses.length > 1;
        const foreignKeyId = keyGroup.table + ".(" + keyGroup.columns.join(", ") + ")->" + keyGroup.referencedTable + ".(" + keyGroup.referencedColumns.join(", ") + ")";
        fromClasses.forEach(function (fromClass) {
            toClasses.forEach(function (toClass) {
                // two tables of one class, as a customer and the person row it extends: the key joins the class to
                // itself, no link; a table pointing at itself stays one, as an employee and its manager
                if (fromClass.label == toClass.label && keyGroup.table != keyGroup.referencedTable) {
                    return;
                }
                const linkId = isSharedKey ? foreignKeyId + " " + fromClass.label + "->" + toClass.label : foreignKeyId;
                const link = getNewLink(linkId, fromClass.label, toClass.label, fromClass.orchestrationLabel || toClass.orchestrationLabel);
                link.foreignKey = {
                    table: keyGroup.table,
                    columns: keyGroup.columns,
                    referencedTable: keyGroup.referencedTable,
                    referencedColumns: keyGroup.referencedColumns,
                    foundInData: keyGroup.foundInData,
                    multiplicities: multiplicitiesByForeignKey[keyGroup.table + "|" + keyGroup.constraintName] || null,
                };
                links.push(link);
            });
        });
    });
    orchestrationsView.orchestrationClasses.forEach(function (orchestrationClass) {
        const columnsByOrchestrationTable = {};
        (orchestrationClass.columns || []).forEach(function (tableColumn) {
            const tableName = tableColumn.split(".")[0];
            columnsByOrchestrationTable[tableName] = (columnsByOrchestrationTable[tableName] || []).concat([tableColumn]);
        });
        // an association read in several tables of one class gives one link per table
        const isOrchestrationInSeveralTables = Object.keys(columnsByOrchestrationTable).length > 1;
        Object.entries(columnsByOrchestrationTable).forEach(function ([tableName, rowColumns]) {
            getRowClasses(tableName).forEach(function (rowClass) {
                const orchestrationLinkId = orchestrationClass.label + "->" + rowClass.label + (isOrchestrationInSeveralTables ? " (" + tableName + ")" : "");
                const link = getNewLink(orchestrationLinkId, getDecidedClassLabel(orchestrationClass, orchestrationsView), rowClass.label, orchestrationClass.label);
                link.rowColumns = rowColumns;
                links.push(link);
            });
        });
    });
    // the other classes of a table hang on its main class through the row, unless a key of the table joins them already
    const keyJoinedPairs = new Set();
    links.forEach(function (link) {
        if (link.foreignKey) {
            keyJoinedPairs.add(link.foreignKey.table + "|" + link.fromClass + "|" + link.toClass);
        }
    });
    Object.entries(mainClassesByTable).forEach(function ([table, mainClasses]) {
        const otherClasses = classesByTable[table].filter((tableClass) => !mainClasses.some((mainClass) => mainClass.label == tableClass.label));
        mainClasses.forEach(function (mainClass) {
            otherClasses.forEach(function (otherClass) {
                if (keyJoinedPairs.has(table + "|" + mainClass.label + "|" + otherClass.label)) {
                    return;
                }
                const link = getNewLink(table + " row " + mainClass.label + "->" + otherClass.label, mainClass.label, otherClass.label, mainClass.orchestrationLabel || otherClass.orchestrationLabel);
                link.sameRowTable = table;
                links.push(link);
            });
        });
    });
    return links;
}

// a link the view names by class labels as the semantizer stores it: its classes and its orchestration class by id,
// without the id computeLinks gave it, its own given when stored
function toStoredLink(link, classIds) {
    const { id: _computedId, fromClass, toClass, viaOrchestration, decision: _decision, ...linkFields } = link;
    const storedLink = {
        ...linkFields,
        fromClassId: classIds.classIdByLabel[fromClass],
        toClassId: classIds.classIdByLabel[toClass],
        viaOrchestrationId: viaOrchestration ? classIds.orchestrationIdByLabel[viaOrchestration] : null,
        propertyOptions: link.propertyOptions.map((option) => toStoredLinkOption(option, classIds.classIdByLabel)),
    };
    return storedLink;
}

function toStoredLinkOption(option, classIdByLabel) {
    if (!option.assumes) {
        return option;
    }
    const assumptions = getOptionAssumptions(option).map((assumption) => ({ classId: classIdByLabel[assumption.class], superClass: assumption.superClass }));
    const storedOption = { ...option, assumes: assumptions };
    return storedOption;
}

// what a stored link is whatever its id: its two classes and the key, row or columns carrying it
function getLinkIdentityKey(storedLink) {
    const foreignKey = storedLink.foreignKey;
    const keyText = foreignKey ? foreignKey.table + "." + foreignKey.columns.join(",") + "->" + foreignKey.referencedTable + "." + foreignKey.referencedColumns.join(",") : "";
    const carrierText = storedLink.sameRowTable || keyText || (storedLink.rowColumns || []).join(",");
    const linkIdentityKey = storedLink.fromClassId + "|" + storedLink.toClassId + "|" + carrierText;
    return linkIdentityKey;
}

// what carries a link in the database, in one line
function describeLinkEvidence(link) {
    if (link.sameRowTable) {
        return "both in one row of " + link.sameRowTable;
    }
    if (link.rowColumns) {
        return "columns " + link.rowColumns.join(", ") + " of the row of " + link.toClass;
    }
    const foreignKey = link.foreignKey;
    const columnMatches = foreignKey.columns.map((column, columnIndex) => foreignKey.table + "." + column + " matches " + foreignKey.referencedTable + "." + foreignKey.referencedColumns[columnIndex]);
    const evidenceText = columnMatches.join(", ") + (foreignKey.foundInData ? " (found in the data)" : " (declared foreign key)");
    return evidenceText;
}

// the object properties only of the upper ontology model text, keeping its prefixes
function getObjectPropertiesText(modelText) {
    const textBlocks = String(modelText || "").split("\n## ");
    const propertiesTextBlocks = [];
    textBlocks.forEach(function (textBlock, blockIndex) {
        if (blockIndex == 0) {
            return;
        }
        const propertiesStart = textBlock.indexOf("### Object properties");
        if (propertiesStart > -1) {
            propertiesTextBlocks.push("## " + textBlock.slice(propertiesStart));
        }
    });
    return propertiesTextBlocks.join("\n");
}

// what each class is under, by class label: anchorTexts its decided superclass, or every superclass it may still take;
// upperClassesByClass, local classes included, the IRI of the nearest upper ontology class of each, with the superclass
// label an option assuming it names, null once decided.
// isIgnoringLinkChoices: a superclass the user chose in step 4 is a trial, the class counts as not decided
function describeClassAnchors(stepViews, isIgnoringLinkChoices) {
    const anchorTexts = {};
    const superClassesByClass = {};
    stepViews.forEach(function (stepView) {
        getStepItems(stepView).forEach(function (entry) {
            const classLabel = getDecidedClassLabel(entry, stepView);
            if (classLabel in anchorTexts) {
                return;
            }
            const reading = getDecidedReading(entry);
            if (!reading) {
                return;
            }
            const classification = stepView.classificationByClass?.[reading.classKey];
            if (!classification || classification.classKind == "unclassified") {
                return;
            }
            if (classification.classKind == "existingClass") {
                anchorTexts[classLabel] = classLabel + " is the upper class " + classification.classLabel;
                superClassesByClass[classLabel] = [{ classIri: classification.classId, superClass: null }];
                return;
            }
            const isTrialChoiceIgnored = isIgnoringLinkChoices && entry.decision && entry.decision.isChosenInLinks;
            const chosenParent = entry.decision && !isTrialChoiceIgnored ? findParentOption(classification.parentOptions, entry.decision.superClassId) : null;
            if (chosenParent) {
                anchorTexts[classLabel] = classLabel + " subClassOf " + chosenParent.parentLabel;
                superClassesByClass[classLabel] = [{ classIri: chosenParent.parentId, superClass: null }];
            } else if (classification.parentOptions.length > 0) {
                const optionTexts = classification.parentOptions.map((parentOption) => parentOption.parentLabel + " " + parentOption.probability + "%");
                anchorTexts[classLabel] = classLabel + " not decided, subClassOf one of: " + optionTexts.join(", ");
                superClassesByClass[classLabel] = classification.parentOptions.map((parentOption) => ({ classIri: parentOption.parentId, superClass: parentOption.parentLabel }));
            }
        });
    });
    // a class of the plan wins over a local class of the same label, whatever their steps
    stepViews.forEach(function (stepView) {
        (stepView.localClasses || []).forEach(function (localClass) {
            if (!(localClass.label in superClassesByClass)) {
                superClassesByClass[localClass.label] = [{ classIri: localClass.superClassId, superClass: null }];
            }
        });
    });
    const upperClassesByClass = {};
    Object.entries(superClassesByClass).forEach(function ([classLabel, superClasses]) {
        const upperClasses = superClasses.map((superClass) => ({ classIri: getUpperClassIri(superClass.classIri, superClassesByClass), superClass: superClass.superClass }));
        upperClassesByClass[classLabel] = upperClasses;
    });
    return { anchorTexts, upperClassesByClass };
}

// a superclass named by its label, a class of the plan or a local class, climbs to the nearest class of the upper
// ontologies, as the client getClassOrSuperClassIriInSource does; a cycle stops on the label it comes back to
function getUpperClassIri(superClassIri, superClassesByClass) {
    const walkedClasses = [];
    let currentClass = superClassIri;
    while (!walkedClasses.includes(currentClass)) {
        const superClasses = superClassesByClass[currentClass] || [];
        const isDecided = superClasses.length == 1 && !superClasses[0].superClass;
        if (!isDecided) {
            break;
        }
        walkedClasses.push(currentClass);
        currentClass = superClasses[0].classIri;
    }
    return currentClass;
}

// the combinations a link is proposed under, as link_properties.md asks: one per pair of superclasses its two ends may
// still take, each with the superclasses it assumes, those of the undecided ends; a link from a class to itself takes
// the same superclass at both ends
function getLinkAlternatives(link, upperClassesByClass) {
    const fromUpperClasses = upperClassesByClass[link.fromClass] || [];
    const toUpperClasses = upperClassesByClass[link.toClass] || [];
    const isLinkToItself = link.fromClass == link.toClass;
    const linkAlternatives = [];
    fromUpperClasses.forEach(function (fromUpperClass) {
        const toUpperClassesOfPair = isLinkToItself ? [fromUpperClass] : toUpperClasses;
        toUpperClassesOfPair.forEach(function (toUpperClass) {
            const assumptions = [];
            if (fromUpperClass.superClass) {
                assumptions.push({ class: link.fromClass, superClass: fromUpperClass.superClass });
            }
            if (toUpperClass.superClass && !isLinkToItself) {
                assumptions.push({ class: link.toClass, superClass: toUpperClass.superClass });
            }
            linkAlternatives.push({ assumptions: assumptions, fromIris: [fromUpperClass.classIri], toIris: [toUpperClass.classIri] });
        });
    });
    // an end with no upper class: nothing is allowed, the model reads it
    if (linkAlternatives.length == 0) {
        linkAlternatives.push({ assumptions: [], fromIris: [], toIris: [] });
    }
    return linkAlternatives;
}

function getAssumptionKey(assumptions) {
    const assumptionTexts = assumptions.map((assumption) => assumption.class + "|" + assumption.superClass);
    const assumptionKey = assumptionTexts.join(" & ");
    return assumptionKey;
}

// per link, the properties whose domain and range fit its two classes by assumption key, each way: what a property
// option of the link may be, proposed by the model, the chat or the user
async function readAllowedLinkProperties(links, upperClassesByClass, preparedSource, source, userContext) {
    const linkAlternatives = links.map((link) => getLinkAlternatives(link, upperClassesByClass));
    const classPairs = [];
    const classPairKeysByLink = linkAlternatives.map(function (alternatives) {
        const linkClassPairKeys = [];
        alternatives.forEach(function (alternative) {
            alternative.fromIris.forEach(function (fromIri) {
                alternative.toIris.forEach(function (toIri) {
                    classPairs.push({ fromClass: fromIri, toClass: toIri }, { fromClass: toIri, toClass: fromIri });
                    linkClassPairKeys.push(fromIri + " " + toIri, toIri + " " + fromIri);
                });
            });
        });
        return linkClassPairKeys;
    });
    const fittingPropertiesByClassPair = await readFittingPropertiesByClassPair(source, classPairs, preparedSource, userContext);
    const allowedByLink = linkAlternatives.map((alternatives) => getAllowedByAssumption(alternatives, fittingPropertiesByClassPair));
    // the properties fitting each pair of superclasses, by "fromIri toIri", each way: a link proposed again once a
    // superclass is decided checks its options against the pair
    const fittingByLink = classPairKeysByLink.map(function (linkClassPairKeys) {
        const linkFittingProperties = {};
        linkClassPairKeys.forEach((classPairKey) => (linkFittingProperties[classPairKey] = fittingPropertiesByClassPair[classPairKey]));
        return linkFittingProperties;
    });
    return { linkAlternatives, allowedByLink, fittingByLink };
}

// the properties fitting each alternative of a link by its assumption key, each way
function getAllowedByAssumption(alternatives, fittingPropertiesByClassPair) {
    const allowedByAssumption = {};
    alternatives.forEach(function (alternative) {
        allowedByAssumption[getAssumptionKey(alternative.assumptions)] = getAlternativeProperties(alternative, fittingPropertiesByClassPair);
    });
    return allowedByAssumption;
}

// whether a property may carry a link, its way and under the combination of superclasses the option assumes, from
// allowedByLink of the link
function isLinkOptionAllowed(allowedByAssumption, propertyIri, isInverse, assumptions) {
    const allowedProperties = allowedByAssumption[getAssumptionKey(assumptions)];
    const allowedWayProperties = allowedProperties ? (isInverse ? allowedProperties.inverseProperties : allowedProperties.forwardProperties) : null;
    const isAllowed = Boolean(allowedWayProperties) && allowedWayProperties.has(propertyIri);
    return isAllowed;
}

// the properties whose domain and range fit an alternative of a link, each way: forward from its FROM class to its TO
// class, inverse the other way
function getAlternativeProperties(alternative, fittingPropertiesByClassPair) {
    const forwardProperties = new Set();
    const inverseProperties = new Set();
    alternative.fromIris.forEach(function (fromIri) {
        alternative.toIris.forEach(function (toIri) {
            (fittingPropertiesByClassPair[fromIri + " " + toIri] || []).forEach((propertyIri) => forwardProperties.add(propertyIri));
            (fittingPropertiesByClassPair[toIri + " " + fromIri] || []).forEach((propertyIri) => inverseProperties.add(propertyIri));
        });
    });
    return { forwardProperties, inverseProperties };
}

// the options of the links: each link keeps the options the model named among the properties allowed for it, under the
// combination of superclasses the option names by its number, in the order the model wrote them, at most
// maxPropertyOptions per combination; the cardinality is read from the answer too
function readPropertyOptions(links, answeredLinks, preparedSource, linkAlternatives, allowedByLink) {
    const answeredByLinkIndex = {};
    let droppedOptionCount = 0;
    (Array.isArray(answeredLinks) ? answeredLinks : []).forEach(function (answeredLink) {
        if (answeredLink && answeredLink.link > 0) {
            answeredByLinkIndex[answeredLink.link] = answeredLink;
        }
    });
    links.forEach(function (link, linkIndex) {
        const answeredLink = answeredByLinkIndex[linkIndex + 1] || {};
        const options = [];
        const optionCountByAssumption = {};
        (Array.isArray(answeredLink.options) ? answeredLink.options : []).forEach(function (option) {
            const propertyIri = getTermIri(readText(option.property), preparedSource.modelPrefixes);
            const propertySource = propertyIri ? getPropertySource(preparedSource, propertyIri) : null;
            const property = propertySource ? preparedSource.ontologyModels[propertySource].properties[propertyIri] : null;
            if (!propertySource || !property) {
                return;
            }
            const alternative = linkAlternatives[linkIndex][Number(option.combination) - 1];
            if (!alternative) {
                return;
            }
            const assumptionKey = getAssumptionKey(alternative.assumptions);
            if (!isLinkOptionAllowed(allowedByLink[linkIndex], propertyIri, Boolean(option.inverse), alternative.assumptions)) {
                droppedOptionCount++;
                return;
            }
            optionCountByAssumption[assumptionKey] = (optionCountByAssumption[assumptionKey] || 0) + 1;
            if (optionCountByAssumption[assumptionKey] > maxPropertyOptions) {
                return;
            }
            const propertyOption = {
                propertyIri: propertyIri,
                propertyLabel: property.label || propertyIri,
                propertySource: propertySource,
                reason: readText(option.reason),
                probability: Math.min(100, Math.max(0, Number(option.probability) || 0)),
                inverse: Boolean(option.inverse),
            };
            if (alternative.assumptions.length > 0) {
                propertyOption.assumes = alternative.assumptions;
            }
            options.push(propertyOption);
        });
        link.propertyOptions = options;
        // the schema gives the multiplicities of a declared foreign key
        if (link.foreignKey && link.foreignKey.multiplicities) {
            return;
        }
        const answeredCardinality = readText(answeredLink.cardinality).toLowerCase();
        const answeredInverseCardinality = readText(answeredLink.inverseCardinality).toLowerCase();
        // a link proposed again keeps its cardinality when the answer gives none
        link.cardinality = cardinalityWords.includes(answeredCardinality) ? answeredCardinality : link.cardinality;
        link.inverseCardinality = cardinalityWords.includes(answeredInverseCardinality) ? answeredInverseCardinality : link.inverseCardinality;
    });
    return droppedOptionCount;
}

// the words link_properties.md asks for a cardinality
const cardinalityWords = ["one", "several"];

function readText(value) {
    const text = typeof value == "string" ? value.trim() : "";
    return text;
}

// the classes whose superclass to decide first when the links make too many combinations, by the number of combinations
// their links make, most first
function getClassesMakingCombinations(links, linkAlternatives) {
    const combinationCountByClass = {};
    links.forEach(function (link, linkIndex) {
        const alternatives = linkAlternatives[linkIndex];
        const assumedClasses = new Set();
        alternatives.forEach((alternative) => alternative.assumptions.forEach((assumption) => assumedClasses.add(assumption.class)));
        assumedClasses.forEach((assumedClass) => (combinationCountByClass[assumedClass] = (combinationCountByClass[assumedClass] || 0) + alternatives.length));
    });
    const classesMakingCombinations = Object.keys(combinationCountByClass);
    classesMakingCombinations.sort((classA, classB) => combinationCountByClass[classB] - combinationCountByClass[classA] || classA.localeCompare(classB));
    return classesMakingCombinations;
}

// the property options of every link, by the object properties of the upper ontologies, for each combination of the
// superclasses its ends may still take
async function proposeLinkProperties(links, classAnchors, domain, preparedSource, source, userContext, tellStep) {
    if (links.length == 0) {
        return null;
    }
    // counted before the upper ontologies are read, so that a refused proposal reads nothing
    const countedAlternatives = links.map((link) => getLinkAlternatives(link, classAnchors.upperClassesByClass));
    const combinationCount = countedAlternatives.reduce((count, alternatives) => count + alternatives.length, 0);
    if (combinationCount > maxLinkCombinations) {
        const classesToDecide = getClassesMakingCombinations(links, countedAlternatives);
        const classesToDecideShown = classesToDecide.slice(0, maxClassesToDecideShown);
        const tooManyCombinationsError =
            "the links make " +
            combinationCount +
            " combinations of superclasses, more than " +
            maxLinkCombinations +
            " the model answers in a few minutes: decide the superclass of some classes first, those making the most combinations are " +
            classesToDecideShown.join(", ");
        return { error: tooManyCombinationsError };
    }
    // a property is proposed only when its domain and range fit both classes: the model chooses among them
    tellStep("the properties whose domain and range fit each link are read in the upper ontologies");
    const { linkAlternatives, allowedByLink, fittingByLink } = await readAllowedLinkProperties(links, classAnchors.upperClassesByClass, preparedSource, source, userContext);
    links.forEach((link, linkIndex) => (link.fittingPropertiesByClassPair = fittingByLink[linkIndex]));
    const getPropertyText = function (propertyIri) {
        const propertySource = getPropertySource(preparedSource, propertyIri);
        const property = propertySource ? preparedSource.ontologyModels[propertySource].properties[propertyIri] : null;
        const propertyText = (property?.label || propertyIri) + " <" + propertyIri + ">";
        return propertyText;
    };
    const linkLines = links.map(function (link, linkIndex) {
        const linkLine =
            "Link " +
            (linkIndex + 1) +
            ": " +
            link.fromClass +
            " -> " +
            link.toClass +
            (link.viaOrchestration ? ", participation in " + link.viaOrchestration : "") +
            ", " +
            describeLinkEvidence(link);
        const anchorLines = [classAnchors.anchorTexts[link.fromClass], classAnchors.anchorTexts[link.toClass]].filter(Boolean);
        linkAlternatives[linkIndex].forEach(function (alternative, alternativeIndex) {
            const allowedProperties = allowedByLink[linkIndex][getAssumptionKey(alternative.assumptions)];
            const forwardTexts = Array.from(allowedProperties.forwardProperties).map(getPropertyText);
            const inverseTexts = Array.from(allowedProperties.inverseProperties).map(getPropertyText);
            const assumptionTexts = alternative.assumptions.map((assumption) => assumption.class + " is a " + assumption.superClass);
            const combinationText = "combination " + (alternativeIndex + 1) + (assumptionTexts.length > 0 ? ", if " + assumptionTexts.join(" and ") : "") + ", ";
            anchorLines.push(combinationText + "allowed: " + (forwardTexts.join(", ") || "none") + "; allowed with inverse true: " + (inverseTexts.join(", ") || "none"));
        });
        const indentedAnchorLines = anchorLines.map((anchorLine) => "\n  " + anchorLine);
        const anchoredLinkLine = linkLine + indentedAnchorLines.join("");
        return anchoredLinkLine;
    });
    links.forEach(function (link, linkIndex) {
        const allowedAlternatives = Object.values(allowedByLink[linkIndex]);
        const hasBothUpperClasses = Boolean(classAnchors.upperClassesByClass[link.fromClass]) && Boolean(classAnchors.upperClassesByClass[link.toClass]);
        link.hasNoAllowedProperty =
            hasBothUpperClasses && allowedAlternatives.every((allowedProperties) => allowedProperties.forwardProperties.size == 0 && allowedProperties.inverseProperties.size == 0);
    });
    const propertiesText = getObjectPropertiesText(preparedSource.modelText);
    const linkPropertiesPrompt =
        readFileSync(linkPropertiesPromptPath, "utf8") +
        "\n\n# Upper ontologies, most abstract first\n\n" +
        propertiesText +
        "\n\n# Domain\n\n" +
        domain +
        "\n\n# Links\n\n" +
        linkLines.join("\n\n") +
        "\n";
    tellStep("the model proposes the properties of the upper ontologies for the links, about a minute");
    const answer = await askKeyModel(linkPropertiesPrompt);
    if (answer.error) {
        return { error: answer.error };
    }
    const droppedOptionCount = readPropertyOptions(links, answer.answer?.links, preparedSource, linkAlternatives, allowedByLink);
    tellStep(droppedOptionCount + " options outside the properties allowed by domain and range dropped");
    return null;
}

// { masterData, coreReferenceData } or { error }: the views of steps 1 and 2 the next steps are built from
function getClassStepViews(decidedSemantizer) {
    if (!decidedSemantizer?.masterData) {
        return { error: "the master data of this database are not proposed" };
    }
    if (!decidedSemantizer.coreReferenceData) {
        return { error: "the core reference data of this database are not proposed" };
    }
    return { masterData: decidedSemantizer.masterData, coreReferenceData: decidedSemantizer.coreReferenceData };
}

// { decidedSemantizer, droppedLinksText } or { error }, step 3 of the workflow: the tables of the classes of steps 1 and
// 2, then the orchestration classes of the business joining them (events, processes, relationships), explicit or
// implicit, read and classified as the classes of steps 1 and 2; an undecided class is given with its alternatives
async function generateOrchestrationProposals(source, databaseId, userInfo, tellStep) {
    const decidedSemantizer = getDecidedSemantizer((await getDatabaseAnalysis(source, databaseId)).semantizer);
    const classStepViews = getClassStepViews(decidedSemantizer);
    if (classStepViews.error) {
        return classStepViews;
    }
    const { masterData: masterDataView, coreReferenceData: coreReferenceDataView } = classStepViews;
    const describedMasterData = describeDecidedMasterData(masterDataView);
    const describedCoreReferenceData = describeDecidedMasterData(coreReferenceDataView);
    const preparedSource = await getPreparedSource(source);
    if (!preparedSource) {
        return { error: getNotPreparedError(source) };
    }
    const { database, connection, schema, columnsByTable } = await readDatabaseSchema(source, databaseId, userInfo);
    const domain = masterDataView.domain;
    const changeLogLines = describedMasterData.changeLogLines.concat(describedCoreReferenceData.changeLogLines);
    const orchestrationsPrompt =
        readFileSync(orchestrationsPromptPath, "utf8") +
        "\n\n# Domain\n\n" +
        domain +
        "\n\n# Master data\n\n" +
        describedMasterData.decidedLines.join("\n") +
        "\n\n# Core reference data\n\n" +
        describedCoreReferenceData.decidedLines.join("\n") +
        "\n\n# Why the user decided them\n\n" +
        (changeLogLines.length > 0 ? changeLogLines.join("\n") : "decided on the cards, no discussion") +
        "\n\n# Database\n\n" +
        describeDatabaseForProposals(database, schema, columnsByTable, decidedSemantizer);
    getProposalPhaseStep(tellStep, 1)("the model names the tables of the classes and the associations, about a minute");
    const orchestrationsAnswer = await askKeyModel(orchestrationsPrompt);
    if (orchestrationsAnswer.error) {
        return { error: orchestrationsAnswer.error };
    }
    const classTables = readClassTables(orchestrationsAnswer.answer?.classTables, columnsByTable, masterDataView, coreReferenceDataView);
    const answeredOrchestrations = Array.isArray(orchestrationsAnswer.answer?.orchestrationClasses) ? orchestrationsAnswer.answer.orchestrationClasses : [];
    const orchestrationClasses = await readProposedItems(answeredOrchestrations, connection, databaseModel.getClientDriver(database.driver), columnsByTable, getProposalPhaseStep(tellStep, 2));
    attachOrchestrationSupports(orchestrationClasses, answeredOrchestrations, columnsByTable, classTables);
    const tablesByClassId = {};
    [masterDataView, coreReferenceDataView].forEach(function (stepView) {
        getStepItems(stepView).forEach(function (entry) {
            const entryTables = classTables[getDecidedClassLabel(entry, stepView)];
            if (entryTables) {
                tablesByClassId[entry.id] = entryTables;
            }
        });
    });
    const orchestrationsProposal = { items: orchestrationClasses, classificationByClass: {}, tablesByClassId: tablesByClassId, model: semantizerModelId, proposedAt: new Date().toISOString() };
    if (orchestrationClasses.length > 0) {
        await layOutReadings(orchestrationClasses, domain, connection, databaseModel.getClientDriver(database.driver), getProposalPhaseStep(tellStep, 3));
        const decidedClasses = describedMasterData.decidedClasses.concat(describedCoreReferenceData.decidedClasses);
        const classified = await classifyClasses(source, domain, orchestrationClasses, decidedClasses, preparedSource, getProposalPhaseStep(tellStep, 4));
        if (classified.error) {
            return { error: classified.error };
        }
        orchestrationsProposal.classificationByClass = classified.classificationByLabel;
    }
    const proposedAgain = await saveStepProposedAgain(source, databaseId, "orchestrations", orchestrationsProposal, schema);
    return proposedAgain;
}

// { decidedSemantizer, droppedLinksText } or { error }, step 4 of the workflow: the links between the classes of steps 1
// to 3 along the keys of the database, each with the properties of the upper ontologies, per alternative of a class
// still undecided
async function generateLinkProposals(source, databaseId, userInfo, userSources, tellStep) {
    const decidedSemantizer = getDecidedSemantizer((await getDatabaseAnalysis(source, databaseId)).semantizer);
    const classStepViews = getClassStepViews(decidedSemantizer);
    if (classStepViews.error) {
        return classStepViews;
    }
    const orchestrationsView = decidedSemantizer.orchestrations;
    if (!orchestrationsView) {
        return { error: "the associations of this database are not proposed" };
    }
    const preparedSource = await getPreparedSource(source);
    if (!preparedSource) {
        return { error: getNotPreparedError(source) };
    }
    const { schema } = await readDatabaseSchema(source, databaseId, userInfo);
    const classStepViewList = [classStepViews.masterData, classStepViews.coreReferenceData, orchestrationsView];
    const links = computeLinks(schema, decidedSemantizer, orchestrationsView);
    const userContext = { user: userInfo, userSources: userSources };
    const propertiesError = await proposeLinkProperties(links, describeClassAnchors(classStepViewList, true), classStepViews.masterData.domain, preparedSource, source, userContext, tellStep);
    if (propertiesError) {
        return propertiesError;
    }
    const classIds = getClassIds(decidedSemantizer);
    const storedLinks = links.map((link) => toStoredLink(link, classIds));
    storedLinks.forEach((storedLink) => assignIds(storedLink.propertyOptions, "o"));
    const linksProposal = { items: storedLinks, model: semantizerModelId, proposedAt: new Date().toISOString() };
    const proposedAgain = await saveStepProposedAgain(source, databaseId, "links", linksProposal, schema);
    return proposedAgain;
}

// the relations of the AI touching a decided class whose options were not proposed under its superclass, its own or one
// the user chose, with every superclass the other end may take. A relation added by hand keeps the options of its user
function getLinksToProposeAgain(decidedSemantizer, classLabel) {
    if (!decidedSemantizer.links || !decidedSemantizer.orchestrations) {
        return [];
    }
    const upperClassesByClass = describeClassAnchors([decidedSemantizer.masterData, decidedSemantizer.coreReferenceData, decidedSemantizer.orchestrations]).upperClassesByClass;
    const upperClasses = upperClassesByClass[classLabel] || [];
    const isDecided = upperClasses.length == 1 && !upperClasses[0].superClass;
    if (!isDecided) {
        return [];
    }
    const linksToProposeAgain = decidedSemantizer.links.links.filter(
        (link) => !link.isUserAddition && (link.fromClass == classLabel || link.toClass == classLabel) && !isProposedUnder(link, classLabel, upperClasses[0].classIri, upperClassesByClass),
    );
    return linksToProposeAgain;
}

// fittingPropertiesByClassPair keeps both ways of each pair the proposal read, "fromIri toIri" and "toIri fromIri"
function isProposedUnder(link, classLabel, classIri, upperClassesByClass) {
    const otherClass = link.fromClass == classLabel ? link.toClass : link.fromClass;
    const otherUpperClasses = upperClassesByClass[otherClass] || [];
    const fittingPropertiesByClassPair = link.fittingPropertiesByClassPair || {};
    const isProposed = otherUpperClasses.every((otherUpperClass) => Boolean(fittingPropertiesByClassPair[classIri + " " + otherUpperClass.classIri]));
    return isProposed;
}

// run once the decision of the class is saved, its page told on the socket when done: the model proposes again the
// relations of linkIds, their options replaced, the choice and the options of the user kept. Never rejects
async function proposeLinksAgain(source, databaseId, classLabel, linkIds, userContext) {
    let proposedAgain = null;
    try {
        proposedAgain = await proposeAndWriteLinksAgain(source, databaseId, classLabel, linkIds, userContext);
    } catch (error) {
        console.error("semantizer: relations of " + classLabel + " not proposed again:", error);
        proposedAgain = { error: describeExecutionError(error) };
    }
    if (!proposedAgain) {
        return;
    }
    const linksProposedAgainText = proposedAgain.error ? "the relations of " + classLabel + " were not proposed again: " + proposedAgain.error : proposedAgain.summary;
    SocketManager.message(userContext.clientSocketId, databaseAnalysisChannel, { databaseId: databaseId, linksProposedAgainText: linksProposedAgainText });
}

// { summary } once written and logged in the changeLog, { error }, or null when every relation changed during the call to
// the model: the change made then proposes them again if needed
async function proposeAndWriteLinksAgain(source, databaseId, classLabel, linkIds, userContext) {
    const decidedSemantizer = getDecidedSemantizer((await getDatabaseAnalysis(source, databaseId)).semantizer);
    const links = decidedSemantizer.links.links.filter((link) => linkIds.includes(link.id));
    const preparedSource = await getPreparedSource(source);
    if (!preparedSource) {
        return { error: getNotPreparedError(source) };
    }
    const classAnchors = describeClassAnchors([decidedSemantizer.masterData, decidedSemantizer.coreReferenceData, decidedSemantizer.orchestrations]);
    console.log("semantizer: relations of " + classLabel + " sent to the model again: " + linkIds.join(", "));
    // nothing waits on the progress lines of a change by hand
    const propertiesError = await proposeLinkProperties(links, classAnchors, decidedSemantizer.masterData.domain, preparedSource, source, userContext, function () {});
    if (propertiesError) {
        return propertiesError;
    }
    // read again: the user went on deciding during the call to the model
    const proposedAgain = await changeMappingSemantizer(source, databaseId, function (semantizer) {
        const currentDecidedSemantizer = getDecidedSemantizer(semantizer);
        if (currentDecidedSemantizer.links?.proposedAt != decidedSemantizer.links.proposedAt) {
            return null;
        }
        const currentUpperClassesByClass = describeClassAnchors([
            currentDecidedSemantizer.masterData,
            currentDecidedSemantizer.coreReferenceData,
            currentDecidedSemantizer.orchestrations,
        ]).upperClassesByClass;
        // a relation whose end took another superclass meanwhile was proposed on superclasses gone
        const unchangedLinks = links.filter((link) =>
            [link.fromClass, link.toClass].every((linkClass) => JSON.stringify(currentUpperClassesByClass[linkClass]) == JSON.stringify(classAnchors.upperClassesByClass[linkClass])),
        );
        if (unchangedLinks.length == 0) {
            return null;
        }
        const keptChoiceTexts = writeLinkOptionsProposedAgain(semantizer, unchangedLinks, getClassIds(currentDecidedSemantizer).classIdByLabel, currentUpperClassesByClass);
        const keptChoicesText = keptChoiceTexts.length > 0 ? "; " + keptChoiceTexts.join("; ") : "";
        const unchangedLinkIds = getIds(unchangedLinks);
        const summary = unchangedLinks.length + " relations of " + classLabel + " proposed again by the AI: " + unchangedLinkIds.join(", ") + keptChoicesText;
        semantizer.changeLog.push({
            step: "links",
            change: "propose_links_again",
            entry: classLabel,
            summary: summary,
            userRequest: null,
            rationale: "a superclass the AI did not propose was chosen for " + classLabel,
            queries: [],
            at: new Date().toISOString(),
        });
        return { summary };
    });
    return proposedAgain;
}

// the options proposed again in place of those of the stored relations; a relation chosen on a property no longer proposed
// keeps that option, named in the texts returned, its choice to review when the property does not fit its superclasses
function writeLinkOptionsProposedAgain(semantizer, links, classIdByLabel, upperClassesByClass) {
    const keptChoiceTexts = [];
    links.forEach(function (link) {
        const storedLink = semantizer.aiProposals.links.items.find((candidateLink) => candidateLink.id == link.id);
        // removed during the call to the model
        if (!storedLink || storedLink.decision?.status == "deleted") {
            return;
        }
        const storedOptions = link.propertyOptions.map((option) => toStoredLinkOption(option, classIdByLabel));
        assignIds(storedOptions, "o", getIds(storedLink.propertyOptions));
        const chosenPropertyIri = storedLink.decision?.retained?.propertyIri;
        const remainingOptions = storedOptions.concat(storedLink.decision?.addedPropertyOptions || []);
        const isChoiceRemaining = !chosenPropertyIri || remainingOptions.some((option) => option.propertyIri == chosenPropertyIri);
        if (chosenPropertyIri) {
            delete storedLink.decision.retained.isToReview;
        }
        // removing an option clears the choice made on it: the chosen option is among the stored ones
        if (!isChoiceRemaining) {
            const chosenOption = storedLink.propertyOptions.find((option) => option.propertyIri == chosenPropertyIri);
            const keptChoice = readKeptChosenOption(chosenOption, link, upperClassesByClass, classIdByLabel);
            storedOptions.push(keptChoice.keptOption);
            if (!keptChoice.isFitting) {
                storedLink.decision.retained.isToReview = true;
            }
            keptChoiceTexts.push(link.id + " keeps its chosen property " + chosenOption.propertyLabel + ", the AI no longer proposes it");
        }
        storedLink.propertyOptions = storedOptions;
        storedLink.fittingPropertiesByClassPair = link.fittingPropertiesByClassPair;
        storedLink.hasNoAllowedProperty = link.hasNoAllowedProperty;
        storedLink.cardinality = link.cardinality;
        storedLink.inverseCardinality = link.inverseCardinality;
    });
    return keptChoiceTexts;
}

// the chosen option no longer proposed, its assumptions on the ends decided since dropped; isFitting when its property fits
// the superclasses of its ends the model was just given
function readKeptChosenOption(chosenOption, link, upperClassesByClass, classIdByLabel) {
    const undecidedClasses = [link.fromClass, link.toClass].filter((linkClass) => (upperClassesByClass[linkClass] || []).some((upperClass) => upperClass.superClass));
    const keptAssumptions = [];
    getOptionAssumptions(chosenOption).forEach(function (assumption) {
        const assumedClass = undecidedClasses.find((undecidedClass) => classIdByLabel[undecidedClass] == assumption.classId);
        if (assumedClass) {
            keptAssumptions.push({ class: assumedClass, superClass: assumption.superClass });
        }
    });
    const allowedByAssumption = getAllowedByAssumption(getLinkAlternatives(link, upperClassesByClass), link.fittingPropertiesByClassPair);
    const isFitting = isLinkOptionAllowed(allowedByAssumption, chosenOption.propertyIri, Boolean(chosenOption.inverse), keptAssumptions);
    const { assumes: _chosenAssumptions, ...keptOption } = chosenOption;
    if (keptAssumptions.length > 0) {
        keptOption.assumes = keptAssumptions;
    }
    const storedKeptOption = toStoredLinkOption(keptOption, classIdByLabel);
    return { keptOption: storedKeptOption, isFitting };
}

function getOptionAssumptions(option) {
    if (!option.assumes) {
        return [];
    }
    const optionAssumptions = Array.isArray(option.assumes) ? option.assumes : [option.assumes];
    return optionAssumptions;
}

export {
    generateOrchestrationProposals,
    generateLinkProposals,
    getClassStepViews,
    toStoredLink,
    toStoredLinkOption,
    getLinkIdentityKey,
    describeClassAnchors,
    computeLinks,
    readAllowedLinkProperties,
    isLinkOptionAllowed,
    getLinksToProposeAgain,
    proposeLinksAgain,
};
