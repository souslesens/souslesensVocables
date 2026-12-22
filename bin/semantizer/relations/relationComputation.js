import { addProposedKeysToSchema, aiForeignKeyPrefix, getDeclaredKeyMultiplicities } from "../database/databaseSchema.js";
import { getDecidedClassLabel } from "../semantizerView.js";

// the foreign keys of the schema and of the AI keys, one group per constraint so that a composite key stays one relation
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

// one relation per foreign key between the classes of its tables, named by the class label as every class. An implicit
// association takes the foreign keys among its columns. viaOrchestration names the orchestration class entry, removed
// with it
function computeRelations(schema, decidedSemantizer, orchestrationsView) {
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
    const relations = [];
    getForeignKeyGroups(schema, decidedSemantizer).forEach(function (keyGroup) {
        const implicitOrchestration = implicitOrchestrationByColumn[keyGroup.table + "." + keyGroup.columns[0]];
        const fromClasses = implicitOrchestration ? [implicitOrchestration] : getRowClasses(keyGroup.table);
        const toClasses = getRowClasses(keyGroup.referencedTable);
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
                    foundInData: keyGroup.foundInData,
                    multiplicities: multiplicitiesByForeignKey[keyGroup.table + "|" + keyGroup.constraintName] || null,
                };
                relations.push(relation);
            });
        });
    });
    orchestrationsView.orchestrationClasses.forEach(function (orchestrationClass) {
        const columnsByOrchestrationTable = {};
        (orchestrationClass.columns || []).forEach(function (tableColumn) {
            const tableName = tableColumn.split(".")[0];
            columnsByOrchestrationTable[tableName] = (columnsByOrchestrationTable[tableName] || []).concat([tableColumn]);
        });
        // an association read in several tables of one class gives one relation per table
        const isOrchestrationInSeveralTables = Object.keys(columnsByOrchestrationTable).length > 1;
        Object.entries(columnsByOrchestrationTable).forEach(function ([tableName, rowColumns]) {
            getRowClasses(tableName).forEach(function (rowClass) {
                const orchestrationRelationId = orchestrationClass.label + "->" + rowClass.label + (isOrchestrationInSeveralTables ? " (" + tableName + ")" : "");
                const relation = getNewRelation(orchestrationRelationId, getDecidedClassLabel(orchestrationClass, orchestrationsView), rowClass.label, orchestrationClass.label);
                relation.rowColumns = rowColumns;
                relations.push(relation);
            });
        });
    });
    // the other classes of a table hang on its main class through the row, unless a key of the table joins them already
    const keyJoinedPairs = new Set();
    relations.forEach(function (relation) {
        if (relation.foreignKey) {
            keyJoinedPairs.add(relation.foreignKey.table + "|" + relation.fromClass + "|" + relation.toClass);
        }
    });
    Object.entries(mainClassesByTable).forEach(function ([table, mainClasses]) {
        const otherClasses = classesByTable[table].filter((tableClass) => !mainClasses.some((mainClass) => mainClass.label == tableClass.label));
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
                relations.push(relation);
            });
        });
    });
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
    const evidenceText = columnMatches.join(", ") + (foreignKey.foundInData ? " (found in the data)" : " (declared foreign key)");
    return evidenceText;
}

function getOptionAssumptions(option) {
    if (!option.assumes) {
        return [];
    }
    const optionAssumptions = Array.isArray(option.assumes) ? option.assumes : [option.assumes];
    return optionAssumptions;
}

export { computeRelations, toStoredRelation, toStoredRelationOption, getRelationIdentityKey, describeRelationEvidence, getOptionAssumptions };
