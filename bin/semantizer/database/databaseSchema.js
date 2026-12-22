import { join, dirname, basename } from "path";
import { fileURLToPath } from "url";
import { readMappingModelerFile } from "../../mappingModelerFile.js";
import { readFile } from "fs/promises";
import { readSchemaFile } from "../../databases/schemaFile.js";
import { databaseModel } from "../../../model/databases.js";
import { getSchemaDescription } from "../../databases/dbConnector.js";
import { indexSchemaColumns } from "../../AI/databaseReading/databaseReading.js";
import { describeDatabase } from "../../AI/databaseReading/databaseDescription.js";

// per source, the SQL schema files its mapping reads in place of a database, as data/CSV holds its CSV files
const schemaFileDirectory = join(dirname(fileURLToPath(import.meta.url)), "../../../data/schemaFile");
const aiForeignKeyPrefix = "found_in_the_data_";
// readSchemaFile reads the plain dumps of Postgres only
const schemaFileDriver = "postgres";

// the database, its connection and its schema, indexed by table; a SQL schema file the mapping names has no connection,
// every reading of the rows is then skipped
async function readDatabaseSchema(source, databaseId, userInfo) {
    // a page may ask the keys of a database without naming a source
    const mapping = source ? await readMappingModelerFile(source) : null;
    const schemaFileName = mapping?.options?.config?.databaseSources?.[databaseId]?.schemaFile;
    let database = { database: databaseId, driver: schemaFileDriver };
    let connection = null;
    let schema = null;
    if (schemaFileName) {
        const schemaFileText = await readFile(join(schemaFileDirectory, basename(source), basename(schemaFileName)), "utf8");
        schema = readSchemaFile(schemaFileText).schema;
    } else {
        database = await databaseModel.getDatabase(databaseId);
        connection = await databaseModel.getUserConnection(userInfo.user, databaseId);
        schema = await getSchemaDescription(connection, database.driver);
    }
    const { columnsByTable, columnsByQualifiedName } = indexSchemaColumns(schema);
    const databaseSchema = { database, connection, schema, columnsByTable, columnsByQualifiedName };
    return databaseSchema;
}

// the schema with the keys the AI found beside the declared ones, and the keys of the AI kept: { schema, proposedKeys };
// keys found before the schema declared them are left out. proposedKeys: { primaryKeys, foreignKeys, tablesWithoutIdentifier }
// as the decided semantizer gives them
function addProposedKeysToSchema(schema, proposedKeys) {
    const declaredKeyTables = schema.primaryKeys.map((keyColumn) => keyColumn.table_name);
    const declaredForeignKeyColumns = schema.foreignKeys.map((keyColumn) => keyColumn.table_name + "." + keyColumn.column_name);
    const undeclaredPrimaryKeys = proposedKeys.primaryKeys.filter((primaryKey) => !declaredKeyTables.includes(primaryKey.table));
    const undeclaredForeignKeys = proposedKeys.foreignKeys.filter((foreignKey) => !declaredForeignKeyColumns.includes(foreignKey.table + "." + foreignKey.column));
    const aiPrimaryKeys = [];
    undeclaredPrimaryKeys.forEach(function (primaryKey) {
        primaryKey.columns.forEach((columnName) => aiPrimaryKeys.push({ table_name: primaryKey.table, column_name: columnName }));
    });
    // describeDatabase groups the columns of a foreign key by its constraint name
    const aiForeignKeys = undeclaredForeignKeys.map((foreignKey) => ({
        constraint_name: aiForeignKeyPrefix + foreignKey.column,
        table_name: foreignKey.table,
        column_name: foreignKey.column,
        referenced_table: foreignKey.referencedTable,
        referenced_column: foreignKey.referencedColumn,
    }));
    const schemaWithProposedKeys = {
        ...schema,
        primaryKeys: schema.primaryKeys.concat(aiPrimaryKeys),
        foreignKeys: schema.foreignKeys.concat(aiForeignKeys),
    };
    // keys detected before the tables without identifier were told apart hold none
    const aiTablesWithoutIdentifier = proposedKeys.tablesWithoutIdentifier || [];
    const undeclaredTablesWithoutIdentifier = aiTablesWithoutIdentifier.filter((tableWithoutIdentifier) => !declaredKeyTables.includes(tableWithoutIdentifier.table));
    const keptProposedKeys = { primaryKeys: undeclaredPrimaryKeys, tablesWithoutIdentifier: undeclaredTablesWithoutIdentifier, foreignKeys: undeclaredForeignKeys };
    const schemaAndProposedKeys = { schema: schemaWithProposedKeys, proposedKeys: keptProposedKeys };
    return schemaAndProposedKeys;
}

// the database with the AI keys beside the declared ones, the tables pointing at each table and the tables without identifier;
// the schema alone when tableInspections is null
function describeKeyedDatabase(database, schema, columnsByTable, tableInspections, proposedKeys) {
    // describeDatabase reads an inspection per table, an empty one gives neither profile nor sample rows
    const describedInspections = tableInspections || {};
    if (!tableInspections) {
        Object.keys(columnsByTable).forEach((tableName) => (describedInspections[tableName] = {}));
    }
    const { schema: schemaWithProposedKeys, proposedKeys: keptProposedKeys } = addProposedKeysToSchema(schema, proposedKeys);
    const referencingTablesByTable = {};
    schemaWithProposedKeys.foreignKeys.forEach(function (keyColumn) {
        if (keyColumn.table_name == keyColumn.referenced_table) {
            return;
        }
        if (!referencingTablesByTable[keyColumn.referenced_table]) {
            referencingTablesByTable[keyColumn.referenced_table] = new Set();
        }
        referencingTablesByTable[keyColumn.referenced_table].add(keyColumn.table_name);
    });
    const referencingLines = Object.entries(referencingTablesByTable).map(([table, referencingTables]) => table + ": " + [...referencingTables].join(", "));
    const withoutIdentifierLines = keptProposedKeys.tablesWithoutIdentifier.map((tableWithoutIdentifier) => tableWithoutIdentifier.table + ": " + tableWithoutIdentifier.reason);
    const keyedDatabaseText =
        describeDatabase(database, schemaWithProposedKeys, columnsByTable, describedInspections) +
        "\n## Tables pointing at each table\n\n" +
        (referencingLines.length > 0 ? referencingLines.join("\n") : "none") +
        "\n\n## Tables where no column identifies the object\n\n" +
        (withoutIdentifierLines.length > 0 ? withoutIdentifierLines.join("\n") : "none") +
        "\n";
    return keyedDatabaseText;
}

// the schema with its AI keys, then the tables a first reading set apart, as the proposal prompts read them
function describeDatabaseForProposals(database, schema, columnsByTable, decidedSemantizer) {
    const tableGroupLines = decidedSemantizer.tableGroups.map((tableGroup) => tableGroup.table + ": " + tableGroup.group + ", " + tableGroup.reason);
    const databaseText =
        describeKeyedDatabase(database, schema, columnsByTable, null, decidedSemantizer) +
        "\n## Definition and computed tables\n\n" +
        (tableGroupLines.length > 0 ? tableGroupLines.join("\n") : "none") +
        "\n";
    return databaseText;
}

// the UML multiplicities of each declared foreign key, by "table|constraint", each written next to the table it counts.
// A row holds one value of the key, so one referenced row at most, none when a key column may be null. A referenced
// row may be named by any number of rows, by one at most when the key is the whole primary key of its table. The keys
// the AI found in the data hold none of these guarantees and get none
function getDeclaredKeyMultiplicities(schema) {
    const keyColumnsByForeignKey = {};
    schema.foreignKeys.forEach(function (keyColumn) {
        const foreignKeyId = keyColumn.table_name + "|" + keyColumn.constraint_name;
        keyColumnsByForeignKey[foreignKeyId] = (keyColumnsByForeignKey[foreignKeyId] || []).concat([keyColumn]);
    });
    const multiplicitiesByForeignKey = {};
    Object.entries(keyColumnsByForeignKey).forEach(function ([foreignKeyId, keyColumns]) {
        const table = keyColumns[0].table_name;
        const columnNames = keyColumns.map((keyColumn) => keyColumn.column_name);
        const tableColumns = schema.columns.filter((column) => column.table_name == table && columnNames.includes(column.column_name));
        const isKeyNullable = tableColumns.some((column) => column.is_nullable != "NO");
        const tablePrimaryKeyColumns = schema.primaryKeys.filter((primaryKey) => primaryKey.table_name == table);
        const isWholePrimaryKey = tablePrimaryKeyColumns.length == columnNames.length && tablePrimaryKeyColumns.every((primaryKey) => columnNames.includes(primaryKey.column_name));
        multiplicitiesByForeignKey[foreignKeyId] = { table: isWholePrimaryKey ? "0..1" : "0..*", referencedTable: isKeyNullable ? "0..1" : "1" };
    });
    return multiplicitiesByForeignKey;
}

export { schemaFileDirectory, aiForeignKeyPrefix, readDatabaseSchema, addProposedKeysToSchema, describeKeyedDatabase, describeDatabaseForProposals, getDeclaredKeyMultiplicities };
