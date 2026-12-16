import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { databaseModel } from "../../../model/databases.js";
import { askKeyModel, semantizerModelId, getDatabaseAnalysis, readDatabaseSchema, addProposedKeysToSchema, aiForeignKeyPrefix, getDeclaredKeyMultiplicities } from "./databaseAnalysis.js";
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
const eventsPromptPath = join(currentDirectory, "prompts/events_proposal.md");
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
function attachEventSupports(eventClasses, answeredEvents, columnsByTable, classTables) {
    const tablesHeldByClasses = new Set();
    Object.values(classTables).forEach(function (classTablesOfSource) {
        classTablesOfSource.forEach((table) => tablesHeldByClasses.add(table));
    });
    const writtenTablesByEvent = {};
    const claimCountByTable = {};
    eventClasses.forEach(function (eventClass) {
        const answeredEvent = answeredEvents.find((candidateEvent) => readText(candidateEvent?.label).toLowerCase() == eventClass.label.toLowerCase());
        const writtenTables = (Array.isArray(answeredEvent?.tables) ? answeredEvent.tables : []).map((tableName) => String(tableName || "").trim());
        const existingTables = writtenTables.filter((tableName) => Object.hasOwn(columnsByTable, tableName));
        writtenTablesByEvent[eventClass.label] = existingTables;
        existingTables.forEach((tableName) => (claimCountByTable[tableName] = (claimCountByTable[tableName] || 0) + 1));
        const writtenColumns = Array.isArray(answeredEvent?.columns) ? answeredEvent.columns : [];
        const columns = [];
        writtenColumns.forEach(function (tableColumn) {
            const trimmedTableColumn = String(tableColumn || "").trim();
            const [tableName, columnName] = trimmedTableColumn.split(".");
            const isClassColumn = tablesHeldByClasses.has(tableName) && (columnsByTable[tableName] || []).some((column) => column.column_name == columnName);
            if (isClassColumn) {
                columns.push(tableName + "." + columnName);
            }
        });
        eventClass.columns = columns;
        const answeredJoins = Array.isArray(answeredEvent?.joins) ? answeredEvent.joins : [];
        const joins = answeredJoins.map(readText);
        eventClass.joins = joins.filter(Boolean);
    });
    eventClasses.forEach(function (eventClass) {
        const existingTables = writtenTablesByEvent[eventClass.label];
        const tables = existingTables.filter((tableName) => claimCountByTable[tableName] == 1);
        const contestedTables = existingTables.filter((tableName) => claimCountByTable[tableName] > 1);
        if (tables.length > 0) {
            eventClass.tables = tables;
            delete eventClass.columns;
        } else {
            delete eventClass.tables;
        }
        if (!eventClass.tables && eventClass.columns.length == 0) {
            delete eventClass.columns;
            eventClass.hasNoData = true;
        }
        if (contestedTables.length > 0) {
            eventClass.contestedTables = contestedTables;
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

function getNewLink(linkId, fromClass, toClass, viaEvent) {
    const link = {
        id: linkId,
        fromClass: fromClass,
        toClass: toClass,
        viaEvent: viaEvent,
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
// association takes the foreign keys among its columns. viaEvent names the association entry, removed with it
function computeLinks(schema, decidedSemantizer, eventsView) {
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
    eventsView.eventClasses.forEach(function (eventClass) {
        if (eventClass.tables) {
            associationMainTables.add(eventClass.tables[0]);
        }
        (eventClass.tables || []).forEach(function (table) {
            associationTables.add(table);
            classCountByTable[table] = (classCountByTable[table] || 0) + 1;
        });
    });
    Object.values(eventsView.classTables).forEach(function (tables) {
        tables.forEach((table) => (classCountByTable[table] = (classCountByTable[table] || 0) + 1));
    });
    // a class with no table of its own, as a work center listed with the equipment and location tables naming it in a
    // column, is only named in their rows: main table of none
    const classesWithOwnTable = new Set();
    Object.entries(eventsView.classTables).forEach(function ([classLabel, tables]) {
        if (tables.some((table) => classCountByTable[table] == 1)) {
            classesWithOwnTable.add(classLabel);
        }
    });
    Object.entries(eventsView.classTables).forEach(function ([classLabel, tables]) {
        tables.forEach(function (table, tableIndex) {
            const isMainTable = tableIndex == 0 && classesWithOwnTable.has(classLabel) && !associationMainTables.has(table);
            addTableClass(table, { label: classLabel, eventLabel: null }, isMainTable);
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
    const implicitEventByColumn = {};
    eventsView.eventClasses.forEach(function (eventClass) {
        const eventTableClass = { label: getDecidedClassLabel(eventClass, eventsView), eventLabel: eventClass.label };
        (eventClass.tables || []).forEach((table, tableIndex) => addTableClass(table, eventTableClass, tableIndex == 0));
        (eventClass.columns || []).forEach((tableColumn) => (implicitEventByColumn[tableColumn] = eventTableClass));
    });
    // a key names a row, so the class whose main table it is; each class of a table main for none
    const getRowClasses = function (table) {
        const rowClasses = mainClassesByTable[table] || classesByTable[table] || [];
        return rowClasses;
    };
    const multiplicitiesByForeignKey = getDeclaredKeyMultiplicities(schema);
    const links = [];
    getForeignKeyGroups(schema, decidedSemantizer).forEach(function (keyGroup) {
        const implicitEvent = implicitEventByColumn[keyGroup.table + "." + keyGroup.columns[0]];
        const fromClasses = implicitEvent ? [implicitEvent] : getRowClasses(keyGroup.table);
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
                const link = getNewLink(linkId, fromClass.label, toClass.label, fromClass.eventLabel || toClass.eventLabel);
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
    eventsView.eventClasses.forEach(function (eventClass) {
        const columnsByEventTable = {};
        (eventClass.columns || []).forEach(function (tableColumn) {
            const tableName = tableColumn.split(".")[0];
            columnsByEventTable[tableName] = (columnsByEventTable[tableName] || []).concat([tableColumn]);
        });
        // an association read in several tables of one class gives one link per table
        const isEventInSeveralTables = Object.keys(columnsByEventTable).length > 1;
        Object.entries(columnsByEventTable).forEach(function ([tableName, rowColumns]) {
            getRowClasses(tableName).forEach(function (rowClass) {
                const eventLinkId = eventClass.label + "->" + rowClass.label + (isEventInSeveralTables ? " (" + tableName + ")" : "");
                const link = getNewLink(eventLinkId, getDecidedClassLabel(eventClass, eventsView), rowClass.label, eventClass.label);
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
                const link = getNewLink(table + " row " + mainClass.label + "->" + otherClass.label, mainClass.label, otherClass.label, mainClass.eventLabel || otherClass.eventLabel);
                link.sameRowTable = table;
                links.push(link);
            });
        });
    });
    return links;
}

// a link the view names by class labels as the semantizer stores it: its classes and its event by id, without the id
// computeLinks gave it, its own given when stored
function toStoredLink(link, classIds) {
    const { id: _computedId, fromClass, toClass, viaEvent, decision: _decision, ...linkFields } = link;
    const storedLink = {
        ...linkFields,
        fromClassId: classIds.classIdByLabel[fromClass],
        toClassId: classIds.classIdByLabel[toClass],
        viaEventId: viaEvent ? classIds.eventIdByLabel[viaEvent] : null,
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
// upperClassesByClass the IRI of each, with the superclass label an option assuming it names, null once decided.
// isIgnoringLinkChoices: a superclass the user chose in step 4 is a trial, the class counts as not decided
function describeClassAnchors(stepViews, isIgnoringLinkChoices) {
    const anchorTexts = {};
    const upperClassesByClass = {};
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
                upperClassesByClass[classLabel] = [{ classIri: classification.classId, superClass: null }];
                return;
            }
            const isTrialChoiceIgnored = isIgnoringLinkChoices && entry.decision && entry.decision.isChosenInLinks;
            const chosenParent = entry.decision && !isTrialChoiceIgnored ? findParentOption(classification.parentOptions, entry.decision.superClassId) : null;
            if (chosenParent) {
                anchorTexts[classLabel] = classLabel + " subClassOf " + chosenParent.parentLabel;
                upperClassesByClass[classLabel] = [{ classIri: chosenParent.parentId, superClass: null }];
            } else if (classification.parentOptions.length > 0) {
                const optionTexts = classification.parentOptions.map((parentOption) => parentOption.parentLabel + " " + parentOption.probability + "%");
                anchorTexts[classLabel] = classLabel + " not decided, subClassOf one of: " + optionTexts.join(", ");
                upperClassesByClass[classLabel] = classification.parentOptions.map((parentOption) => ({ classIri: parentOption.parentId, superClass: parentOption.parentLabel }));
            }
        });
    });
    return { anchorTexts, upperClassesByClass };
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
    const allowedByLink = linkAlternatives.map(function (alternatives) {
        const allowedByAssumption = {};
        alternatives.forEach(function (alternative) {
            allowedByAssumption[getAssumptionKey(alternative.assumptions)] = getAlternativeProperties(alternative, fittingPropertiesByClassPair);
        });
        return allowedByAssumption;
    });
    // the properties fitting each pair of superclasses, by "fromIri toIri", each way: a link proposed again once a
    // superclass is decided checks its options against the pair
    const fittingByLink = classPairKeysByLink.map(function (linkClassPairKeys) {
        const linkFittingProperties = {};
        linkClassPairKeys.forEach((classPairKey) => (linkFittingProperties[classPairKey] = fittingPropertiesByClassPair[classPairKey]));
        return linkFittingProperties;
    });
    return { linkAlternatives, allowedByLink, fittingByLink };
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
        const linkLine = "Link " + (linkIndex + 1) + ": " + link.fromClass + " -> " + link.toClass + (link.viaEvent ? ", participation in " + link.viaEvent : "") + ", " + describeLinkEvidence(link);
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
// 2, then the event, process and association classes of the business joining them, explicit or implicit, read and
// classified as the classes of steps 1 and 2; an undecided class is given with its alternatives
async function generateEventProposals(source, databaseId, userInfo, tellStep) {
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
    const eventsPrompt =
        readFileSync(eventsPromptPath, "utf8") +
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
    const eventsAnswer = await askKeyModel(eventsPrompt);
    if (eventsAnswer.error) {
        return { error: eventsAnswer.error };
    }
    const classTables = readClassTables(eventsAnswer.answer?.classTables, columnsByTable, masterDataView, coreReferenceDataView);
    const answeredEvents = Array.isArray(eventsAnswer.answer?.eventClasses) ? eventsAnswer.answer.eventClasses : [];
    const eventClasses = await readProposedItems(answeredEvents, connection, databaseModel.getClientDriver(database.driver), columnsByTable, getProposalPhaseStep(tellStep, 2));
    attachEventSupports(eventClasses, answeredEvents, columnsByTable, classTables);
    const tablesByClassId = {};
    [masterDataView, coreReferenceDataView].forEach(function (stepView) {
        getStepItems(stepView).forEach(function (entry) {
            const entryTables = classTables[getDecidedClassLabel(entry, stepView)];
            if (entryTables) {
                tablesByClassId[entry.id] = entryTables;
            }
        });
    });
    const eventsProposal = { items: eventClasses, classificationByClass: {}, tablesByClassId: tablesByClassId, model: semantizerModelId, proposedAt: new Date().toISOString() };
    if (eventClasses.length > 0) {
        await layOutReadings(eventClasses, domain, connection, databaseModel.getClientDriver(database.driver), getProposalPhaseStep(tellStep, 3));
        const decidedClasses = describedMasterData.decidedClasses.concat(describedCoreReferenceData.decidedClasses);
        const classified = await classifyClasses(source, domain, eventClasses, decidedClasses, preparedSource, getProposalPhaseStep(tellStep, 4));
        if (classified.error) {
            return { error: classified.error };
        }
        eventsProposal.classificationByClass = classified.classificationByLabel;
    }
    const proposedAgain = await saveStepProposedAgain(source, databaseId, "events", eventsProposal, schema);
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
    const eventsView = decidedSemantizer.events;
    if (!eventsView) {
        return { error: "the associations of this database are not proposed" };
    }
    const preparedSource = await getPreparedSource(source);
    if (!preparedSource) {
        return { error: getNotPreparedError(source) };
    }
    const { schema } = await readDatabaseSchema(source, databaseId, userInfo);
    const classStepViewList = [classStepViews.masterData, classStepViews.coreReferenceData, eventsView];
    const links = computeLinks(schema, decidedSemantizer, eventsView);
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

// both ends decided, some property fitting their two superclasses and no option among them, in its way; a pair the
// proposal did not read, a superclass decided since, counts as no option. A proposal made before the pairs were kept is
// left as is
function hasNoFittingOption(link, upperClassesByClass) {
    if (!link.fittingPropertiesByClassPair) {
        return false;
    }
    const fromUpperClasses = upperClassesByClass[link.fromClass] || [];
    const toUpperClasses = upperClassesByClass[link.toClass] || [];
    const isFromDecided = fromUpperClasses.length == 1 && !fromUpperClasses[0].superClass;
    const isToDecided = toUpperClasses.length == 1 && !toUpperClasses[0].superClass;
    if (!isFromDecided || !isToDecided) {
        return false;
    }
    const fromIri = fromUpperClasses[0].classIri;
    const toIri = toUpperClasses[0].classIri;
    const forwardProperties = link.fittingPropertiesByClassPair[fromIri + " " + toIri];
    const inverseProperties = link.fittingPropertiesByClassPair[toIri + " " + fromIri];
    const isPairRead = Boolean(forwardProperties) && Boolean(inverseProperties);
    // nothing fits the pair: the model can only answer none
    if (isPairRead && forwardProperties.length == 0 && inverseProperties.length == 0) {
        return false;
    }
    const hasFittingOption = isPairRead && link.propertyOptions.some((option) => (option.inverse ? inverseProperties : forwardProperties).includes(option.propertyIri));
    const hasNoFittingOption = !hasFittingOption;
    return hasNoFittingOption;
}

// null or { error }: once the superclass of a class is decided, its links left without an option fitting their two
// superclasses are proposed again by the model, the others keep theirs; written in the stored semantizer
async function proposeLinksLeftWithoutOption(semantizer, decidedClassLabel, preparedSource, source, userContext) {
    const decidedSemantizer = getDecidedSemantizer(semantizer);
    if (!decidedSemantizer.links || !decidedSemantizer.events) {
        return null;
    }
    const classAnchors = describeClassAnchors([decidedSemantizer.masterData, decidedSemantizer.coreReferenceData, decidedSemantizer.events]);
    // a relation added by hand keeps the options of its user, the model proposes on its own relations only
    const linksWithoutOption = decidedSemantizer.links.links.filter(
        (link) => !link.isUserAddition && !link.decision && (link.fromClass == decidedClassLabel || link.toClass == decidedClassLabel) && hasNoFittingOption(link, classAnchors.upperClassesByClass),
    );
    if (linksWithoutOption.length == 0) {
        return null;
    }
    // a superclass chosen in step 4 is a trial: the options of the other superclasses stay, the new ones assume the chosen one
    const trialAssumption = getTrialAssumption(decidedSemantizer, decidedClassLabel, classAnchors);
    const keptOptionsByLink = linksWithoutOption.map(function (link) {
        if (!trialAssumption) {
            return [];
        }
        const otherSuperClassOptions = link.propertyOptions.filter((option) =>
            getOptionAssumptions(option).some((assumption) => assumption.class == decidedClassLabel && assumption.superClass != trialAssumption.superClass),
        );
        return otherSuperClassOptions;
    });
    // a change by hand has no progress line to tell
    const ignoreStep = function () {};
    const propertiesError = await proposeLinkProperties(linksWithoutOption, classAnchors, decidedSemantizer.masterData.domain, preparedSource, source, userContext, ignoreStep);
    if (propertiesError) {
        return propertiesError;
    }
    if (trialAssumption) {
        linksWithoutOption.forEach(function (link, linkIndex) {
            link.propertyOptions.forEach(function (option) {
                option.assumes = getOptionAssumptions(option).concat([trialAssumption]);
            });
            link.propertyOptions = link.propertyOptions.concat(keptOptionsByLink[linkIndex]);
        });
    }
    const classIdByLabel = getClassIds(decidedSemantizer).classIdByLabel;
    linksWithoutOption.forEach(function (link) {
        const storedLink = semantizer.aiProposals.links.items.find((candidateLink) => candidateLink.id == link.id);
        // the options the user added stay in his decision
        const addedOptionIds = getIds(storedLink.decision?.addedPropertyOptions);
        const proposedOptions = link.propertyOptions.filter((option) => !addedOptionIds.includes(option.id));
        const storedOptions = proposedOptions.map((option) => toStoredLinkOption(option, classIdByLabel));
        assignIds(storedOptions, "o", getIds(storedLink.propertyOptions));
        storedLink.propertyOptions = storedOptions;
        storedLink.fittingPropertiesByClassPair = link.fittingPropertiesByClassPair;
        storedLink.hasNoAllowedProperty = link.hasNoAllowedProperty;
        storedLink.cardinality = link.cardinality;
        storedLink.inverseCardinality = link.inverseCardinality;
    });
    return null;
}

// { class, superClass } of a superclass the user chose in step 4, null for a decision taken on the card of the class
function getTrialAssumption(decidedSemantizer, classLabel, classAnchors) {
    const classStepViews = [decidedSemantizer.masterData, decidedSemantizer.coreReferenceData, decidedSemantizer.events];
    let trialAssumption = null;
    classStepViews.forEach(function (stepView) {
        (stepView ? getStepItems(stepView) : []).forEach(function (entry) {
            const isTrialChoice = getDecidedClassLabel(entry, stepView) == classLabel && entry.decision && entry.decision.isChosenInLinks;
            if (!isTrialChoice) {
                return;
            }
            const chosenIri = classAnchors.upperClassesByClass[classLabel]?.[0]?.classIri;
            const openUpperClasses = describeClassAnchors([stepView], true).upperClassesByClass[classLabel] || [];
            const chosenUpperClass = openUpperClasses.find((upperClass) => upperClass.classIri == chosenIri);
            if (chosenUpperClass) {
                trialAssumption = { class: classLabel, superClass: chosenUpperClass.superClass };
            }
        });
    });
    return trialAssumption;
}

function getOptionAssumptions(option) {
    if (!option.assumes) {
        return [];
    }
    const optionAssumptions = Array.isArray(option.assumes) ? option.assumes : [option.assumes];
    return optionAssumptions;
}

export {
    generateEventProposals,
    generateLinkProposals,
    getClassStepViews,
    toStoredLink,
    toStoredLinkOption,
    getLinkIdentityKey,
    describeClassAnchors,
    computeLinks,
    readAllowedLinkProperties,
    isLinkOptionAllowed,
    proposeLinksLeftWithoutOption,
};
