import { describeDatabase } from "../databaseReading/databaseDescription.js";
import { getTermIri } from "../ontologyText/ontologyModelReading.js";
import { getEnrichedOntologyModel } from "../../enrichedOntologyModel.js";
import { databaseModel } from "../../../model/databases.js";
import { getSchemaDescription } from "../../databases/dbConnector.js";

const maxSearchResults = 30;

const searchUpperOntologiesTool = {
    name: "search_upper_ontologies",
    description:
        "Find classes and object properties of the upper ontologies imported by the source whose label or IRI contains a text, case ignored. " +
        "Answers at most " +
        maxSearchResults +
        " terms with their source, kind, label and first definition, and isTruncated when more matched.",
    input_schema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
};

const getUpperOntologyTermsTool = {
    name: "get_upper_ontology_terms",
    description:
        "Read terms of the upper ontologies by IRI, or by prefixed name when the inputs list prefixes: for a class its definitions, examples, superclass and axioms in Manchester syntax, " +
        "for an object property its definitions, domain, range, inverse and superproperty.",
    input_schema: { type: "object", properties: { iris: { type: "array", items: { type: "string" } } }, required: ["iris"] },
};

const describeDatabaseTablesTool = {
    name: "describe_database_tables",
    description:
        "Read tables of the database the version was built from, as the generation read them: comments, row count, columns with their type, nullability, distinct and null counts, primary and foreign keys, sample rows. A version built from a schema file has no count nor sample.",
    input_schema: { type: "object", properties: { tables: { type: "array", items: { type: "string" } } }, required: ["tables"] },
};

// the schema is read live once, unless the caller already read it or the run saved its schema file; the samples and profiles are those the runs saved in databaseMeasures
function getDatabaseTablesDescriber(userInfo, savedRun, databaseMeasures, knownDatabaseSchema) {
    const schemaFileDatabase = savedRun.schemaFile ? { database: { database: savedRun.database, driver: "postgres" }, schema: savedRun.schemaFile.schema } : null;
    let databaseSchema = knownDatabaseSchema ?? schemaFileDatabase;
    return async function describeDatabaseTables(toolInput) {
        if (!databaseSchema) {
            // the first runs saved the name of their database only
            const allDatabases = await databaseModel.getAllDatabases();
            const runDatabase = allDatabases.find((database) => database.id == savedRun.databaseId || database.database == savedRun.database);
            if (!runDatabase) {
                return { error: "the database " + savedRun.database + " is no longer configured" };
            }
            const connection = await databaseModel.getUserConnection(userInfo.user, runDatabase.id);
            databaseSchema = { database: runDatabase, schema: await getSchemaDescription(connection, runDatabase.driver) };
        }
        const requestedTables = toolInput.tables || [];
        const columnsByTable = {};
        databaseSchema.schema.columns.forEach(function (column) {
            if (!requestedTables.includes(column.table_name)) {
                return;
            }
            if (!columnsByTable[column.table_name]) {
                columnsByTable[column.table_name] = [];
            }
            columnsByTable[column.table_name].push(column);
        });
        const describedTables = Object.keys(columnsByTable);
        const tableInspections = {};
        describedTables.forEach(function (tableName) {
            tableInspections[tableName] = databaseMeasures.inspectionsByTable[tableName] || { sampleError: "not read by the runs on this database" };
        });
        return {
            describedTables: describedTables,
            unknownTables: requestedTables.filter((tableName) => !columnsByTable[tableName]),
            description: describeDatabase(databaseSchema.database, databaseSchema.schema, columnsByTable, tableInspections),
        };
    };
}

// the enriched models of the upper ontologies, read on the first call; a term imported by several is read in the first, the most abstract
function getUpperOntologyReaders(upperOntologies, userContext, prefixes) {
    let upperOntologyModels = null;
    async function getUpperOntologyModels() {
        if (!upperOntologyModels) {
            upperOntologyModels = [];
            for (const upperOntology of upperOntologies) {
                upperOntologyModels.push({ source: upperOntology, model: await getEnrichedOntologyModel(upperOntology, userContext) });
            }
        }
        return upperOntologyModels;
    }

    async function searchUpperOntologies(toolInput) {
        const searchedText = String(toolInput.text).toLowerCase();
        const matchingTerms = [];
        for (const { source: upperOntology, model } of await getUpperOntologyModels()) {
            const termsByKind = { class: model.classes, objectProperty: model.properties };
            for (const [termKind, termsByIri] of Object.entries(termsByKind)) {
                for (const [termIri, term] of Object.entries(termsByIri)) {
                    const lowerCaseIri = termIri.toLowerCase();
                    const lowerCaseLabel = String(term.label).toLowerCase();
                    if (!lowerCaseIri.includes(searchedText) && !lowerCaseLabel.includes(searchedText)) {
                        continue;
                    }
                    if (matchingTerms.length == maxSearchResults) {
                        return { terms: matchingTerms, isTruncated: true };
                    }
                    matchingTerms.push({ source: upperOntology, kind: termKind, iri: termIri, label: term.label, definition: term.definitions[0] ?? null });
                }
            }
        }
        return { terms: matchingTerms, isTruncated: false };
    }

    async function getUpperOntologyTerms(toolInput) {
        const termsByReference = {};
        const loadedModels = await getUpperOntologyModels();
        for (const termReference of toolInput.iris || []) {
            termsByReference[termReference] = "not in the upper ontologies of the source";
            const termIri = getTermIri(termReference, prefixes);
            for (const { source: upperOntology, model } of loadedModels) {
                const ontologyClass = model.classes[termIri];
                const property = model.properties[termIri];
                if (ontologyClass) {
                    termsByReference[termReference] = { source: upperOntology, kind: "class", ...ontologyClass };
                    break;
                }
                if (property) {
                    const constraint = model.constraints[termIri] || {};
                    termsByReference[termReference] = { source: upperOntology, kind: "objectProperty", ...property, domain: constraint.domain ?? null, range: constraint.range ?? null };
                    break;
                }
            }
        }
        return termsByReference;
    }

    return { search_upper_ontologies: searchUpperOntologies, get_upper_ontology_terms: getUpperOntologyTerms };
}

// the line the page writes under a reading tool, null for a tool of the route
function getReadingToolOutcome(toolName, toolResult) {
    if (toolResult.error) {
        return "failed: " + toolResult.error;
    }
    if (toolName == "search_upper_ontologies") {
        return toolResult.terms.length + " terms" + (toolResult.isTruncated ? ", more matched" : "");
    }
    if (toolName == "get_upper_ontology_terms") {
        return Object.keys(toolResult).length + " terms read";
    }
    if (toolName == "describe_database_tables") {
        return toolResult.describedTables.length + " tables described" + (toolResult.unknownTables.length > 0 ? ", unknown: " + toolResult.unknownTables.join(", ") : "");
    }
    return null;
}

export { searchUpperOntologiesTool, getUpperOntologyTermsTool, describeDatabaseTablesTool, getUpperOntologyReaders, getDatabaseTablesDescriber, getReadingToolOutcome };
