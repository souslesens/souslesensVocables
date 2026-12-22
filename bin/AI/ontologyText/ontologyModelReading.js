import { callVocablesFunction } from "../../remoteCodeRunner.js";

// the buckets getAllowedPropertiesBetweenNodes sorts the compatible properties into
const allowedPropertyBuckets = ["both", "domain", "range", "noConstraints"];

// a property without domain nor range is allowed everywhere: offered as a fix, it would hide the relationship instead of naming it
const fittingPropertyBuckets = ["both", "domain", "range"];

const localNameRegex = /[^/#]+$/;

// the upper ontologies and, from one to the next, the sources they import: IOF brings BFO even when only IOF is given
function getImportedOntologies(upperOntologies, userSources) {
    const importedOntologies = [];
    const pendingOntologies = [...upperOntologies];
    while (pendingOntologies.length > 0) {
        const ontology = pendingOntologies.shift();
        if (importedOntologies.includes(ontology) || !userSources[ontology]) {
            continue;
        }
        importedOntologies.push(ontology);
        pendingOntologies.push(...(userSources[ontology].imports || []));
    }
    return importedOntologies;
}

// the properties getAllowedPropertiesBetweenNodes allows from one class to another, and among them, sorted, those whose domain or range fit
async function getPairProperties(checkSource, fromClass, toClass, userContext) {
    const allowed = await callVocablesFunction("OntologyModels", "getAllowedPropertiesBetweenNodes", [checkSource, [fromClass], [toClass], { keepSuperClasses: true }], userContext);
    const allowedProperties = new Set();
    const fittingProperties = [];
    allowedPropertyBuckets.forEach(function (bucket) {
        const bucketProperties = Object.keys(allowed.constraints[bucket] || {});
        bucketProperties.forEach((propertyIri) => allowedProperties.add(propertyIri));
        if (fittingPropertyBuckets.includes(bucket)) {
            fittingProperties.push(...bucketProperties);
        }
    });
    const pairProperties = { allowedProperties: allowedProperties, fittingProperties: fittingProperties.sort() };
    return pairProperties;
}

// the label of a term in the given ontology models, else its local name
function getModelLabel(iri, checkedOntologies, ontologyModels) {
    for (const ontology of checkedOntologies) {
        const ontologyModel = ontologyModels[ontology] || {};
        const ontologyTerm = ontologyModel.classes?.[iri] || ontologyModel.properties?.[iri];
        if (ontologyTerm) {
            return ontologyTerm.label;
        }
    }
    return iri.match(localNameRegex)[0];
}

const absoluteIriRegex = /^https?:\/\//;

const prefixedNameRegex = /^([A-Za-z][\w-]*):(\S+)$/;

// a term named as the prompt writes it, a prefixed name of its prefixes, or a full IRI; null for anything else
function getTermIri(termReference, prefixes) {
    const reference = String(termReference || "");
    if (absoluteIriRegex.test(reference)) {
        return reference;
    }
    const prefixedNameMatch = reference.match(prefixedNameRegex);
    const namespace = prefixedNameMatch && Object.hasOwn(prefixes, prefixedNameMatch[1]) ? prefixes[prefixedNameMatch[1]] : null;
    return namespace ? namespace + prefixedNameMatch[2] : null;
}

export { absoluteIriRegex, getImportedOntologies, getPairProperties, getModelLabel, getTermIri };
