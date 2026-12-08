import { mkdir, writeFile } from "fs/promises";
import { basename, join } from "path";
import { readSchemaFile } from "../../../../../bin/AI/ontologyFromDb/schemaFile.js";
import { findUserSource } from "../../../../../bin/AI/ontologyFromDb/ontology/ontologyRuns.js";
import { readDatabaseSchema, schemaFileDirectory } from "../../../../../bin/AI/aiMappingModeler/keyDetection.js";
import { describeExecutionError } from "../../../../../bin/errorText.js";

const sqlFileExtensionRegex = /\.sql$/i;
// the mapping names a schema file as a database: the suffix keeps its id apart from the id of any database
const schemaFileIdSuffix = "_schemaFile";

export default function () {
    let operations = {
        GET,
        POST,
    };

    async function GET(req, res, _next) {
        try {
            const found = await findUserSource(req, req.query.source);
            if (found.error) {
                return res.status(found.status).json({ error: found.error });
            }
            const { columnsByTable } = await readDatabaseSchema(req.query.source, req.query.databaseId, found.userInfo);
            const columnTypesByTable = {};
            for (const [tableName, tableColumns] of Object.entries(columnsByTable)) {
                columnTypesByTable[tableName] = {};
                tableColumns.forEach((tableColumn) => {
                    columnTypesByTable[tableName][tableColumn.column_name] = tableColumn.data_type;
                });
            }
            res.status(200).json(columnTypesByTable);
        } catch (error) {
            console.error(error);
            res.status(500).json({ error: describeExecutionError(error) });
        }
    }

    GET.apiDoc = {
        security: [{ restrictLoggedUser: [] }],
        summary: "Read the columns of a SQL schema file of MappingModeler+",
        description: "The columns per table of the schema file the mapping of the source names under databaseId, with their types, as GET /databases/model with withTypes gives them for a database.",
        operationId: "readAiMappingSchemaFileColumns",
        parameters: [
            { name: "source", in: "query", type: "string", required: true },
            { name: "databaseId", in: "query", type: "string", required: true, description: "the id the mapping gives the schema file" },
        ],
        responses: {
            200: { description: "{ table: { column: type } }" },
        },
        tags: ["AI"],
    };

    async function POST(req, res, _next) {
        try {
            const found = await findUserSource(req, req.body.source);
            if (found.error) {
                return res.status(found.status).json({ error: found.error });
            }
            const schemaFileText = String(req.body.text || "");
            const schemaFileContent = readSchemaFile(schemaFileText);
            if (schemaFileContent.error) {
                return res.status(400).json({ error: schemaFileContent.error });
            }
            const schemaName = basename(String(req.body.fileName || "")).replace(sqlFileExtensionRegex, "");
            const schemaFileName = schemaName + ".sql";
            const sourceDirectory = join(schemaFileDirectory, basename(req.body.source));
            await mkdir(sourceDirectory, { recursive: true });
            await writeFile(join(sourceDirectory, schemaFileName), schemaFileText);
            res.status(200).json({ id: schemaName + schemaFileIdSuffix, name: req.body.fileName, schemaFile: schemaFileName });
        } catch (error) {
            console.error(error);
            res.status(500).json({ error: describeExecutionError(error) });
        }
    }

    POST.apiDoc = {
        security: [{ restrictLoggedUser: [] }],
        summary: "Save a SQL schema file for MappingModeler+",
        description:
            "POST the source, the name and the text of a plain SQL dump of a Postgres schema. The file is read, then saved in data/schemaFile/<source>/, " +
            "where the steps of MappingModeler+ read its tables, columns, keys and comments in place of a database: they read no row. " +
            "The page then adds { name, schemaFile } under the returned id to the databaseSources of the mapping.",
        operationId: "saveAiMappingSchemaFile",
        parameters: [
            {
                name: "body",
                in: "body",
                required: true,
                schema: {
                    type: "object",
                    required: ["source", "fileName", "text"],
                    properties: {
                        source: { type: "string" },
                        fileName: { type: "string" },
                        text: { type: "string", description: "the SQL of the file, as pg_dump --schema-only writes it in the format Plain" },
                    },
                },
            },
        ],
        responses: {
            200: { description: "{ id, name, schemaFile }: the id of the schema file in the mapping, its name and the file saved" },
            400: { description: "The file cannot be read: a binary dump, a statement the parser does not read, or no table in the public schema." },
        },
        tags: ["AI"],
    };

    return operations;
}
