import { readPreparedSource, getNotPreparedError } from "../AI/sourcePreparation.js";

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

export { getPreparedSource, getTermSource };
