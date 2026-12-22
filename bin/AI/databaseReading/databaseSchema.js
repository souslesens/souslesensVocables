import { join, dirname, basename } from "path";
import { fileURLToPath } from "url";
import { readFile } from "fs/promises";
import { readMappingModelerFile } from "../../mappingModelerFile.js";
import { readSchemaFile } from "../../databases/schemaFile.js";
import { databaseModel } from "../../../model/databases.js";
import { getSchemaDescription } from "../../databases/dbConnector.js";

// per source, the SQL schema files its mapping reads in place of a database, as data/CSV holds its CSV files
const schemaFileDirectory = join(dirname(fileURLToPath(import.meta.url)), "../../../data/schemaFile");
// readSchemaFile reads the plain dumps of Postgres only
const schemaFileDriver = "postgres";

// { database, schema }: the schema of the database, or of the SQL schema file the mapping of the source names in its place
async function readDatabaseSchema(source, databaseId, userInfo) {
    const mapping = await readMappingModelerFile(source);
    const schemaFileName = mapping?.options?.config?.databaseSources?.[databaseId]?.schemaFile;
    let database = { database: databaseId, driver: schemaFileDriver };
    let schema = null;
    if (schemaFileName) {
        const schemaFileText = await readFile(join(schemaFileDirectory, basename(source), basename(schemaFileName)), "utf8");
        schema = readSchemaFile(schemaFileText).schema;
    } else {
        database = await databaseModel.getDatabase(databaseId);
        const connection = await databaseModel.getUserConnection(userInfo.user, databaseId);
        schema = await getSchemaDescription(connection, database.driver);
    }
    const databaseSchema = { database, schema };
    return databaseSchema;
}

export { readDatabaseSchema };
