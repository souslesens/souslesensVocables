import { addProposedKeysToSchema, aiForeignKeyPrefix, getForeignKeyId, getDeclaredKeyMultiplicities, readTableNames, readColumnNames } from "../database/databaseStructure.js";
import { getSemantizerState, getDecidedClassLabel, getClassLabels, getClassIds, isKept, getNextId, getIds, assignIds, getTableOfColumn } from "../semantizerState.js";
import { runReadOnlyQuery } from "../../databases/dbConnector.js";
import { databaseModel } from "../../../model/databases.js";
import { readText } from "../../AI/llm/modelAnswer.js";
import { getQualifiedColumnName } from "../../AI/databaseReading/databaseReading.js";
import { userIdPrefix, getUserAdditionList } from "../semantizer.js";

// the foreign keys of the schema and of the AI keys, one group per constraint so that a composite key stays one relation
function getForeignKeyGroups(schema, proposedKeys) {
    const { schema: schemaWithProposedKeys } = addProposedKeysToSchema(schema, proposedKeys);
    const keyGroups = {};
    schemaWithProposedKeys.foreignKeys.forEach(function (keyColumn) {
        const groupKey = getForeignKeyId(keyColumn.table_name, keyColumn.constraint_name);
        if (!keyGroups[groupKey]) {
            keyGroups[groupKey] = {
                table: keyColumn.table_name,
                constraintName: keyColumn.constraint_name,
                isFoundInData: String(keyColumn.constraint_name || "").startsWith(aiForeignKeyPrefix),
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
    const foreignKeyGroups = Object.values(keyGroups);
    return foreignKeyGroups;
}

function getNewRelation(relationId, fromClass, toClass, viaOrchestration) {
    const relation = {
        id: relationId,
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
    return relation;
}

function addTableClass(tableClassIndex, table, tableClass, isMainTable) {
    tableClassIndex.classesByTable[table] = (tableClassIndex.classesByTable[table] || []).concat([tableClass]);
    if (isMainTable) {
        tableClassIndex.mainClassesByTable[table] = (tableClassIndex.mainClassesByTable[table] || []).concat([tableClass]);
    }
}

// the classes read in each table, { label, orchestrationLabel }: classesByTable every class listing the table,
// mainClassesByTable those whose objects are its rows; implicitOrchestrationByColumn the implicit orchestration class
// read in each table.column
function getTableClasses(orchestrationsView) {
    const tableClassIndex = { classesByTable: {}, mainClassesByTable: {}, implicitOrchestrationByColumn: {} };
    // the rows of the main table of an orchestration class are its objects: a class of steps 1 and 2 listing it first is
    // only named in them, and has no main table
    const orchestrationMainTables = new Set();
    const orchestrationTables = new Set();
    const classCountByTable = {};
    orchestrationsView.entities.forEach(function (orchestrationClass) {
        if (orchestrationClass.tables) {
            orchestrationMainTables.add(orchestrationClass.tables[0]);
        }
        (orchestrationClass.tables || []).forEach(function (table) {
            orchestrationTables.add(table);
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
            const isMainTable = tableIndex == 0 && classesWithOwnTable.has(classLabel) && !orchestrationMainTables.has(table);
            addTableClass(tableClassIndex, table, { label: classLabel, orchestrationLabel: null }, isMainTable);
        });
    });
    // a table no such class lists first, as a navigator export listed last by the functional location, goes to the
    // classes with a table of their own listing it; one listed by none of them stays to all its classes
    Object.entries(tableClassIndex.classesByTable).forEach(function ([table, classesOfTable]) {
        if (tableClassIndex.mainClassesByTable[table] || orchestrationTables.has(table)) {
            return;
        }
        const ownerClasses = classesOfTable.filter((tableClass) => classesWithOwnTable.has(tableClass.label));
        if (ownerClasses.length > 0) {
            tableClassIndex.mainClassesByTable[table] = ownerClasses;
        }
    });
    orchestrationsView.entities.forEach(function (orchestrationClass) {
        const orchestrationTableClass = { label: getDecidedClassLabel(orchestrationClass, orchestrationsView), orchestrationLabel: orchestrationClass.label };
        (orchestrationClass.tables || []).forEach((table, tableIndex) => addTableClass(tableClassIndex, table, orchestrationTableClass, tableIndex == 0));
        (orchestrationClass.columns || []).forEach((tableColumn) => (tableClassIndex.implicitOrchestrationByColumn[tableColumn] = orchestrationTableClass));
    });
    return tableClassIndex;
}

// a key names a row, so the class whose main table it is; each class of a table main for none
function getRowClasses(tableClassIndex, table) {
    const rowClasses = tableClassIndex.mainClassesByTable[table] || tableClassIndex.classesByTable[table] || [];
    return rowClasses;
}

// one relation per foreign key between the classes of its two tables; an implicit orchestration class takes the foreign
// keys among its columns
function getForeignKeyRelations(schema, semantizerState, tableClassIndex) {
    const multiplicitiesByForeignKey = getDeclaredKeyMultiplicities(schema);
    const keyRelations = [];
    getForeignKeyGroups(schema, semantizerState).forEach(function (keyGroup) {
        const implicitOrchestration = tableClassIndex.implicitOrchestrationByColumn[getQualifiedColumnName(keyGroup.table, keyGroup.columns[0])];
        const fromClasses = implicitOrchestration ? [implicitOrchestration] : getRowClasses(tableClassIndex, keyGroup.table);
        const toClasses = getRowClasses(tableClassIndex, keyGroup.referencedTable);
        const isSharedKey = fromClasses.length > 1 || toClasses.length > 1;
        const foreignKeyId = keyGroup.table + ".(" + keyGroup.columns.join(", ") + ")->" + keyGroup.referencedTable + ".(" + keyGroup.referencedColumns.join(", ") + ")";
        fromClasses.forEach(function (fromClass) {
            toClasses.forEach(function (toClass) {
                // two tables of one class, as a customer and the person row it extends: the key joins the class to
                // itself, no relation; a table pointing at itself stays one, as an employee and its manager
                if (fromClass.label == toClass.label && keyGroup.table != keyGroup.referencedTable) {
                    return;
                }
                const relationId = isSharedKey ? foreignKeyId + " " + fromClass.label + "->" + toClass.label : foreignKeyId;
                const relation = getNewRelation(relationId, fromClass.label, toClass.label, fromClass.orchestrationLabel || toClass.orchestrationLabel);
                relation.foreignKey = {
                    table: keyGroup.table,
                    columns: keyGroup.columns,
                    referencedTable: keyGroup.referencedTable,
                    referencedColumns: keyGroup.referencedColumns,
                    isFoundInData: keyGroup.isFoundInData,
                    multiplicities: multiplicitiesByForeignKey[getForeignKeyId(keyGroup.table, keyGroup.constraintName)] || null,
                };
                keyRelations.push(relation);
            });
        });
    });
    return keyRelations;
}

// one relation from an implicit orchestration class to each class of the row holding its columns
function getImplicitOrchestrationRelations(orchestrationsView, tableClassIndex) {
    const implicitOrchestrationRelations = [];
    orchestrationsView.entities.forEach(function (orchestrationClass) {
        const columnsByOrchestrationTable = {};
        (orchestrationClass.columns || []).forEach(function (tableColumn) {
            const tableName = getTableOfColumn(tableColumn);
            columnsByOrchestrationTable[tableName] = (columnsByOrchestrationTable[tableName] || []).concat([tableColumn]);
        });
        // an orchestration class read in several tables of one class gives one relation per table
        const isOrchestrationInSeveralTables = Object.keys(columnsByOrchestrationTable).length > 1;
        Object.entries(columnsByOrchestrationTable).forEach(function ([tableName, rowColumns]) {
            getRowClasses(tableClassIndex, tableName).forEach(function (rowClass) {
                const orchestrationRelationId = orchestrationClass.label + "->" + rowClass.label + (isOrchestrationInSeveralTables ? " (" + tableName + ")" : "");
                const relation = getNewRelation(orchestrationRelationId, getDecidedClassLabel(orchestrationClass, orchestrationsView), rowClass.label, orchestrationClass.label);
                relation.rowColumns = rowColumns;
                implicitOrchestrationRelations.push(relation);
            });
        });
    });
    return implicitOrchestrationRelations;
}

// the other classes of a table hang on its main class through the row, unless a key of the table joins them already
function getSameRowRelations(tableClassIndex, keyRelations) {
    const keyJoinedPairs = new Set();
    keyRelations.forEach((keyRelation) => keyJoinedPairs.add(keyRelation.foreignKey.table + "|" + keyRelation.fromClass + "|" + keyRelation.toClass));
    const sameRowRelations = [];
    Object.entries(tableClassIndex.mainClassesByTable).forEach(function ([table, mainClasses]) {
        const otherClasses = tableClassIndex.classesByTable[table].filter((tableClass) => !mainClasses.some((mainClass) => mainClass.label == tableClass.label));
        mainClasses.forEach(function (mainClass) {
            otherClasses.forEach(function (otherClass) {
                if (keyJoinedPairs.has(table + "|" + mainClass.label + "|" + otherClass.label)) {
                    return;
                }
                const relation = getNewRelation(
                    table + " row " + mainClass.label + "->" + otherClass.label,
                    mainClass.label,
                    otherClass.label,
                    mainClass.orchestrationLabel || otherClass.orchestrationLabel,
                );
                relation.sameRowTable = table;
                sameRowRelations.push(relation);
            });
        });
    });
    return sameRowRelations;
}

// the relations between the classes of steps 1 to 3, each named by its class labels as every class. viaOrchestration
// names the orchestration class entity, removed with it
function computeRelations(schema, semantizerState) {
    const orchestrationsView = semantizerState.orchestrations;
    const tableClassIndex = getTableClasses(orchestrationsView);
    const keyRelations = getForeignKeyRelations(schema, semantizerState, tableClassIndex);
    const implicitOrchestrationRelations = getImplicitOrchestrationRelations(orchestrationsView, tableClassIndex);
    const sameRowRelations = getSameRowRelations(tableClassIndex, keyRelations);
    const relations = keyRelations.concat(implicitOrchestrationRelations, sameRowRelations);
    return relations;
}

// a relation the view names by class labels as the semantizer stores it: its classes and its orchestration class by id,
// without the id computeRelations gave it, its own given when stored
function toStoredRelation(relation, classIds) {
    const { id: _computedId, fromClass, toClass, viaOrchestration, decision: _decision, ...relationFields } = relation;
    const storedRelation = {
        ...relationFields,
        fromClassId: classIds.classIdByLabel[fromClass],
        toClassId: classIds.classIdByLabel[toClass],
        viaOrchestrationId: viaOrchestration ? classIds.orchestrationIdByLabel[viaOrchestration] : null,
        propertyOptions: relation.propertyOptions.map((option) => toStoredRelationOption(option, classIds.classIdByLabel)),
    };
    return storedRelation;
}

function toStoredRelationOption(option, classIdByLabel) {
    if (!option.assumes) {
        return option;
    }
    const assumptions = getOptionAssumptions(option).map((assumption) => ({ classId: classIdByLabel[assumption.class], superClass: assumption.superClass }));
    const storedOption = { ...option, assumes: assumptions };
    return storedOption;
}

// what a stored relation is whatever its id: its two classes and the key, row or columns carrying it
function getRelationIdentityKey(storedRelation) {
    const foreignKey = storedRelation.foreignKey;
    const keyText = foreignKey ? foreignKey.table + "." + foreignKey.columns.join(",") + "->" + foreignKey.referencedTable + "." + foreignKey.referencedColumns.join(",") : "";
    const carrierText = storedRelation.sameRowTable || keyText || (storedRelation.rowColumns || []).join(",");
    const relationIdentityKey = storedRelation.fromClassId + "|" + storedRelation.toClassId + "|" + carrierText;
    return relationIdentityKey;
}

// what carries a relation in the database, in one line
function describeRelationEvidence(relation) {
    if (relation.sameRowTable) {
        return "both in one row of " + relation.sameRowTable;
    }
    if (relation.rowColumns) {
        return "columns " + relation.rowColumns.join(", ") + " of the row of " + relation.toClass;
    }
    const foreignKey = relation.foreignKey;
    const columnMatches = foreignKey.columns.map((column, columnIndex) => foreignKey.table + "." + column + " matches " + foreignKey.referencedTable + "." + foreignKey.referencedColumns[columnIndex]);
    const evidenceText = columnMatches.join(", ") + (foreignKey.isFoundInData ? " (found in the data)" : " (declared foreign key)");
    return evidenceText;
}

function getOptionAssumptions(option) {
    if (!option.assumes) {
        return [];
    }
    const optionAssumptions = Array.isArray(option.assumes) ? option.assumes : [option.assumes];
    return optionAssumptions;
}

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

// { summary, entityLabel } of a relation the user adds between two classes of steps 1 to 3, or { error }: on a foreign key whose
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
        evidenceText = describeRelationEvidence(relation);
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
        relation.foreignKey = { table: table, columns: keyColumns.columns, referencedTable: referencedTable, referencedColumns: referencedColumns.columns, isFoundInData: true };
        const checked = await checkForeignKeyInData(databaseSchema, relation.foreignKey);
        if (checked.error) {
            return { error: checked.error };
        }
        evidenceText = table + "." + keyColumns.columns.join(", ") + " matches " + referencedTable + "." + referencedColumns.columns.join(", ") + ", " + checked.matchedText;
    }
    const storedRelation = toStoredRelation(relation, getClassIds(semantizerState));
    const proposedRelations = semantizer.aiProposals.relations.items.filter(isKept);
    const userRelations = getUserAdditionList(semantizer, "relations");
    const existingRelations = proposedRelations.concat(userRelations);
    const relationIdentityKey = getRelationIdentityKey(storedRelation);
    const sameRelation = existingRelations.find((existingRelation) => getRelationIdentityKey(existingRelation) == relationIdentityKey);
    if (sameRelation) {
        return { error: "the relation " + sameRelation.id + " already joins these classes on this key" };
    }
    storedRelation.id = getNextId(userIdPrefix + "l", getIds(userRelations));
    storedRelation.decision = { retained: null };
    userRelations.push(storedRelation);
    const summary = "relation " + fromClass + " -> " + toClass + " added: " + evidenceText;
    return { summary, entityLabel: storedRelation.id };
}

// the relations of step 4 follow a change of the tables or of the classes: a relation computed again keeps its id, its options
// and its decision, a relation gone with its table or its class leaves, a relation the user added stays and the same relation of the
// AI is left out; the text says what changed, null before the relations and the orchestration classes are proposed
function recomputeRelations(semantizer, schema) {
    const relationsProposal = semantizer.aiProposals.relations;
    if (!relationsProposal || !semantizer.aiProposals.orchestrations) {
        return null;
    }
    const semantizerState = getSemantizerState(semantizer);
    const classIds = getClassIds(semantizerState);
    const computedRelations = computeRelations(schema, semantizerState);
    const storedComputedRelations = computedRelations.map((computedRelation) => toStoredRelation(computedRelation, classIds));
    const relationByIdentity = {};
    relationsProposal.items.forEach((relation) => (relationByIdentity[getRelationIdentityKey(relation)] = relation));
    const userIdentities = (semantizer.userAdditions.relations || []).map(getRelationIdentityKey);
    const proposedComputedRelations = storedComputedRelations.filter((computedRelation) => !userIdentities.includes(getRelationIdentityKey(computedRelation)));
    const keptRelations = proposedComputedRelations.map(function (computedRelation) {
        const keptRelation = relationByIdentity[getRelationIdentityKey(computedRelation)];
        if (!keptRelation) {
            assignIds(computedRelation.propertyOptions, "o");
            return computedRelation;
        }
        // the schema may have changed since the proposal
        if (keptRelation.foreignKey && computedRelation.foreignKey) {
            keptRelation.foreignKey.multiplicities = computedRelation.foreignKey.multiplicities;
        }
        return keptRelation;
    });
    const keptIds = getIds(keptRelations);
    const addedRelations = keptRelations.filter((relation) => !relation.id);
    const removedRelations = relationsProposal.items.filter((relation) => isKept(relation) && !keptIds.includes(relation.id));
    assignIds(keptRelations, "l", getIds(relationsProposal.items));
    relationsProposal.items = keptRelations;
    const relationsText = "relations of step 4: " + addedRelations.length + " added, without property yet, " + removedRelations.length + " removed";
    return relationsText;
}

export { computeRelations, recomputeRelations, toStoredRelation, toStoredRelationOption, getRelationIdentityKey, describeRelationEvidence, getOptionAssumptions, getRelationClassLabels, addRelation };
