import { join, dirname, basename } from "path";
import { fileURLToPath } from "url";
import { readFile } from "fs/promises";
import { readMappingModelerFile } from "../../mappingModelerFile.js";
import { readSchemaFile } from "../../databases/schemaFile.js";
import { databaseModel } from "../../../model/databases.js";
import { getSchemaDescription } from "../../databases/dbConnector.js";
import { indexSchemaColumns } from "./databaseReading.js";

// per source, the SQL schema files its mapping reads in place of a database, as data/CSV holds its CSV files
const schemaFileDirectory = join(dirname(fileURLToPath(import.meta.url)), "../../../data/schemaFile");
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

export { schemaFileDirectory, readDatabaseSchema };
