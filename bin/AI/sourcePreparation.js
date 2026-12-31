import { getUpperOntologyClassesText, getUpperOntologyModelText } from "./ontologyModelText.js";
import { getImportedOntologies } from "./ontologyText/ontologyModelReading.js";
import { callVocablesFunction } from "../remoteCodeRunner.js";
import { readDatabaseSchema } from "./databaseReading/databaseSchema.js";
import { describeExecutionError } from "../errorText.js";

// per source, as a promise: a request asked during the preparation waits for its end
const preparedSources = {};
// per source, why its last preparation failed
const preparationErrors = {};

async function readDatabaseSchemas(source, databaseIds, userInfo) {
    const schemasByDatabaseId = {};
    const databaseErrors = {};
    for (const databaseId of databaseIds) {
        try {
            const { database, schema } = await readDatabaseSchema(source, databaseId, userInfo);
            schemasByDatabaseId[databaseId] = { database: database, schema: schema };
        } catch (databaseError) {
            databaseErrors[databaseId] = describeExecutionError(databaseError);
        }
    }
    return { schemasByDatabaseId, databaseErrors };
}

// the classes alone for the class answers, the whole model with its object properties for the property answers; the
// allowed properties are checked against every imported ontology, the ones too big for the prompt included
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
    delete preparationErrors[source];
    // a failed preparation is reported to its caller and must not answer the clicks that follow
    preparedSource.catch(function (preparationError) {
        if (preparedSources[source] === preparedSource) {
            delete preparedSources[source];
            preparationErrors[source] = describeExecutionError(preparationError);
        }
    });
    return preparedSource;
}

// a preparation still running counts, without waiting for its end
function isSourcePrepared(source) {
    const isPrepared = Boolean(preparedSources[source]);
    return isPrepared;
}

function getNotPreparedError(source) {
    if (preparationErrors[source]) {
        const failedPreparationError = "the ontologies of " + source + " could not be prepared: " + preparationErrors[source];
        return failedPreparationError;
    }
    const notPreparedError = "the ontologies of " + source + " are not prepared, open the tool again";
    return notPreparedError;
}

// null when the source was never prepared, or its preparation failed
async function readPreparedSource(source) {
    const preparedSource = await preparedSources[source];
    return preparedSource || null;
}

// { preparedSource }, or { error } when the source was never prepared, or its preparation failed
async function getPreparedSource(source) {
    const preparedSource = await readPreparedSource(source);
    if (!preparedSource) {
        return { error: getNotPreparedError(source) };
    }
    return { preparedSource: preparedSource };
}

// the first upper ontology of the source holding the term, null when none does; termKind "classes" or "properties", as the
// ontology models key their terms
function getTermSource(preparedSource, termKind, termIri) {
    const termSource = preparedSource.checkedOntologies.find((ontology) => preparedSource.ontologyModels[ontology]?.[termKind]?.[termIri]);
    return termSource || null;
}

export { prepareSource, isSourcePrepared, getNotPreparedError, readPreparedSource, getPreparedSource, getTermSource };
