import { getUpperOntologyClassesText, getUpperOntologyModelText } from "../AI/ontologyText/upperOntologyModel.js";
import { getImportedOntologies } from "../AI/ontologyText/ontologyModelReading.js";
import { callVocablesFunction } from "../remoteCodeRunner.js";
import { readDatabaseSchema } from "./database/databaseSchema.js";

// per source, as a promise: a step asked during the preparation waits for its end
const preparedSources = {};

async function readDatabaseSchemas(source, databaseIds, userInfo) {
    const schemasByDatabaseId = {};
    const databaseErrors = {};
    for (const databaseId of databaseIds) {
        try {
            const { database, schema } = await readDatabaseSchema(source, databaseId, userInfo);
            schemasByDatabaseId[databaseId] = { database: database, schema: schema };
        } catch (databaseError) {
            databaseErrors[databaseId] = databaseError.message;
        }
    }
    return { schemasByDatabaseId, databaseErrors };
}

// the classes alone for the classifications, the whole model with its object properties for the links; the allowed
// properties are checked against every imported ontology, the ones too big for the prompt included
async function buildPreparedSource(source, upperOntologies, databaseIds, userContext) {
    const upperOntologyClasses = await getUpperOntologyClassesText(upperOntologies, userContext);
    const upperOntologyModel = await getUpperOntologyModelText(upperOntologies, userContext);
    const checkedOntologies = getImportedOntologies(userContext.userSources[source].imports || [], userContext.userSources);
    const ontologyModels = await callVocablesFunction("OntologyModels", "registerSourcesModel", [checkedOntologies, {}], userContext);
    const databaseSchemas = await readDatabaseSchemas(source, databaseIds, userContext.user);
    const preparedSource = {
        checkedOntologies: checkedOntologies,
        classesText: upperOntologyClasses.text,
        specificFirstClassesText: upperOntologyClasses.specificFirstText,
        classPrefixes: upperOntologyClasses.prefixes,
        classLabelByIri: upperOntologyClasses.classLabelByIri,
        modelText: upperOntologyModel.text,
        modelPrefixes: upperOntologyModel.prefixes,
        ontologyModels: ontologyModels,
        ...databaseSchemas,
    };
    return preparedSource;
}

function prepareSource(source, upperOntologies, databaseIds, userContext) {
    const preparedSource = buildPreparedSource(source, upperOntologies, databaseIds, userContext);
    preparedSources[source] = preparedSource;
    // a failed preparation is reported to its caller and must not answer the clicks that follow
    preparedSource.catch(function () {
        if (preparedSources[source] === preparedSource) {
            delete preparedSources[source];
        }
    });
    return preparedSource;
}

// { preparedSource }, or { error } when the source was never prepared, or its preparation failed
async function getPreparedSource(source) {
    const preparedSource = await preparedSources[source];
    if (!preparedSource) {
        const notPreparedError = "the ontologies of " + source + " are not prepared, open the tool again";
        return { error: notPreparedError };
    }
    return { preparedSource: preparedSource };
}

// the first upper ontology of the source holding the term, null when none does; termKind "classes" or "properties", as the
// ontology models key their terms
function getTermSource(preparedSource, termKind, termIri) {
    const termSource = preparedSource.checkedOntologies.find((ontology) => preparedSource.ontologyModels[ontology]?.[termKind]?.[termIri]);
    return termSource || null;
}

export { prepareSource, getPreparedSource, getTermSource };
