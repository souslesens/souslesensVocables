import { getAnnotationsQuery, getEnrichedOntologyModel } from "../enrichedOntologyModel.js";
import { callVocablesFunction } from "../remoteCodeRunner.js";

const wellKnownPrefixes = {
    rdf: "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
    rdfs: "http://www.w3.org/2000/01/rdf-schema#",
    owl: "http://www.w3.org/2002/07/owl#",
    xsd: "http://www.w3.org/2001/XMLSchema#",
    skos: "http://www.w3.org/2004/02/skos/core#",
    obo: "http://purl.obolibrary.org/obo/",
};
const namespaceRegex = /^(.*[/#])([^/#]+)$/;
const lastNamespaceSegmentRegex = /([^/#]+)[/#]$/;
const nonPrefixCharacterRegex = /[^A-Za-z0-9_-]/g;
const prefixStartRegex = /^[A-Za-z]/;
// IRIs and anonymous nodes only, a definition may hold other angle brackets
const bracketedIriRegex = /<((?:https?|nodeID):[^>\s]+)>/g;
const indent = "    ";
const lineBreakRegex = /\s*[\r\n]+\s*/g;
const annotationLocalNameRegex = /[^/#]+$/;

// the prefixed name of an IRI, its namespace getting a prefix the first time it is met
function getPrefixedName(iri, prefixes, prefixesByNamespace, usedPrefixes) {
    const namespaceMatch = iri.match(namespaceRegex);
    if (!namespaceMatch) {
        return "<" + iri + ">";
    }
    const [, namespace, localName] = namespaceMatch;
    if (!prefixesByNamespace[namespace]) {
        const segmentMatch = namespace.match(lastNamespaceSegmentRegex);
        const namespaceSegment = segmentMatch ? segmentMatch[1] : "ns";
        let prefixName = namespaceSegment.replace(nonPrefixCharacterRegex, "_");
        if (!prefixStartRegex.test(prefixName)) {
            prefixName = "ns" + prefixName;
        }
        let uniquePrefixName = prefixName;
        for (let suffix = 2; prefixes[uniquePrefixName]; suffix++) {
            uniquePrefixName = prefixName + suffix;
        }
        prefixes[uniquePrefixName] = namespace;
        prefixesByNamespace[namespace] = uniquePrefixName;
    }
    usedPrefixes.add(prefixesByNamespace[namespace]);
    return prefixesByNamespace[namespace] + ":" + localName;
}

// one entry per term: IRI and label, then one line per value; IRIs are bracketed, inside Manchester expressions too
function getTermEntry(termIri, label, valuesByFieldLabel) {
    const entryLines = ["<" + termIri + ">" + (label ? ' "' + label + '"' : "")];
    for (const [fieldLabel, values] of valuesByFieldLabel) {
        values.forEach(function (value) {
            entryLines.push(indent + fieldLabel + ": " + value);
        });
    }
    return entryLines.join("\n");
}

function bracketIri(iri) {
    return iri ? ["<" + iri + ">"] : [];
}

// the bracketed IRIs of a model text as prefixed names, and the prefixes they use; a declared prefix named like a well-known one is not used
function getPrefixedModelText(modelText, declaredPrefixes) {
    const prefixes = { ...declaredPrefixes, ...wellKnownPrefixes };
    const prefixesByNamespace = {};
    for (const [prefixName, namespace] of Object.entries(prefixes)) {
        prefixesByNamespace[namespace] = prefixName;
    }
    const usedPrefixes = new Set();
    const prefixedModelText = modelText.replace(bracketedIriRegex, (bracketedIri, iri) => getPrefixedName(iri, prefixes, prefixesByNamespace, usedPrefixes));
    const usedPrefixLines = [];
    for (const prefixName of [...usedPrefixes].sort()) {
        usedPrefixLines.push(prefixName + ": <" + prefixes[prefixName] + ">");
    }
    return { text: "\nPrefixes:\n" + usedPrefixLines.join("\n") + "\n" + prefixedModelText, prefixes: prefixes };
}

function isPropertyOfType(ontologyModel, propertyIri, typeLocalName) {
    return Boolean(ontologyModel.propertyTypes?.[propertyIri]?.[wellKnownPrefixes.owl + typeLocalName]);
}

// nonObjectProperties also holds the annotation properties and the untyped ones
function getDatatypePropertyIris(ontologyModel) {
    const nonObjectPropertyIris = Object.keys(ontologyModel.nonObjectProperties || {});
    return nonObjectPropertyIris.filter((propertyIri) => isPropertyOfType(ontologyModel, propertyIri, "DatatypeProperty"));
}

// the values of the local annotation properties of a graph, by term then by annotation name, English or untagged
async function getLocalAnnotationValues(graphUri, localAnnotationIris, userContext) {
    const valuesByAnnotationByTerm = {};
    if (localAnnotationIris.length == 0) {
        return valuesByAnnotationByTerm;
    }
    const annotationRows = await callVocablesFunction("AxiomExtractor", "execQuery", [getAnnotationsQuery(graphUri, localAnnotationIris)], userContext);
    annotationRows.forEach(function (annotationRow) {
        const annotationName = annotationRow.predicate.match(annotationLocalNameRegex)[0];
        if (!valuesByAnnotationByTerm[annotationRow.term]) {
            valuesByAnnotationByTerm[annotationRow.term] = {};
        }
        const termValuesByAnnotation = valuesByAnnotationByTerm[annotationRow.term];
        if (!termValuesByAnnotation[annotationName]) {
            termValuesByAnnotation[annotationName] = [];
        }
        termValuesByAnnotation[annotationName].push(annotationRow.text.replace(lineBreakRegex, " "));
    });
    // the endpoint returns rows in no stable order, the prompt must not change between two runs
    for (const termValuesByAnnotation of Object.values(valuesByAnnotationByTerm)) {
        Object.values(termValuesByAnnotation).forEach((annotationValues) => annotationValues.sort());
    }
    return valuesByAnnotationByTerm;
}

// an expression the Manchester conversion left as an anonymous node
const anonymousNodeRegex = /<(?:_:|nodeID:)/;
const restrictionPartsRegex = /^([^()]+? (?:some|only|value|min \d+|max \d+|exactly \d+)) (.+)$/;
// a conjunction or a disjunction before the quantifier, whose fillers cannot be listed apart
const compoundRestrictionRegex = / and | or /;
const groupedFillersMaxCount = 10;
const sentenceEndRegex = /\.\s/;

function getReadableExpressions(expressions, compaction) {
    const readableExpressions = compaction.withoutAnonymousNodes ? expressions.filter((expression) => !anonymousNodeRegex.test(expression)) : expressions;
    return readableExpressions;
}

// each listed filler is a restriction of its own; sorted, the endpoint returns the axioms in no stable order
function getCompactedSubClassOf(subClassOfExpressions, compaction) {
    const readableExpressions = getReadableExpressions(subClassOfExpressions, compaction);
    if (!compaction.groupRestrictions) {
        return readableExpressions;
    }
    const fillersByRestriction = {};
    const compactedExpressions = [];
    for (const expression of readableExpressions) {
        const restrictionParts = expression.match(restrictionPartsRegex);
        if (!restrictionParts || compoundRestrictionRegex.test(restrictionParts[1])) {
            compactedExpressions.push(expression);
            continue;
        }
        const [, propertyAndQuantifier, filler] = restrictionParts;
        if (!fillersByRestriction[propertyAndQuantifier]) {
            fillersByRestriction[propertyAndQuantifier] = [];
        }
        fillersByRestriction[propertyAndQuantifier].push(filler);
    }
    for (const [propertyAndQuantifier, fillers] of Object.entries(fillersByRestriction)) {
        fillers.sort();
        const listedFillers = fillers.slice(0, groupedFillersMaxCount);
        const unlistedCount = fillers.length - listedFillers.length;
        const unlistedText = unlistedCount > 0 ? ", and " + unlistedCount + " more" : "";
        compactedExpressions.push(propertyAndQuantifier + " " + listedFillers.join(", ") + unlistedText);
    }
    return compactedExpressions;
}

function getCompactedDefinitions(definitions, compaction) {
    if (!compaction.definitionMaxLength) {
        return definitions;
    }
    const compactedDefinitions = definitions.map((definition) => {
        const sentenceEnd = definition.search(sentenceEndRegex);
        const firstSentence = sentenceEnd > -1 ? definition.slice(0, sentenceEnd + 1) : definition;
        const keptText = firstSentence.slice(0, compaction.definitionMaxLength);
        const compactedDefinition = keptText.length < definition.length ? keptText + "..." : keptText;
        return compactedDefinition;
    });
    return compactedDefinitions;
}

// read from the graph; each compaction option is off by default
async function getValidatedOntologyModelText(tboxSource, termNamespace, termPrefix, userContext, compaction = {}) {
    const enrichedModel = await getEnrichedOntologyModel(tboxSource, userContext);
    if (!enrichedModel) {
        return null;
    }
    const typedPropertyIris = Object.keys(enrichedModel.propertyTypes);
    const localAnnotationIris = typedPropertyIris.filter((propertyIri) => propertyIri.indexOf(termNamespace) == 0 && isPropertyOfType(enrichedModel, propertyIri, "AnnotationProperty"));
    const valuesByAnnotationByTerm = await getLocalAnnotationValues(enrichedModel.graphUri, localAnnotationIris, userContext);
    const getAnnotationFields = function (termIri) {
        const annotationFields = Object.entries(valuesByAnnotationByTerm[termIri] || {});
        return annotationFields.sort(([annotationName1], [annotationName2]) => annotationName1.localeCompare(annotationName2));
    };

    // the depth of a class counts its ancestors in the source, a class under an imported one is at depth 1
    const getClassDepth = (classIri) => {
        const sourceAncestors = enrichedModel.classes[classIri].parents.filter((parentIri) => enrichedModel.classes[parentIri]);
        return sourceAncestors.length + 1;
    };
    const allClassIris = Object.keys(enrichedModel.classes).sort();
    const writtenClassIris = compaction.maxDepth ? allClassIris.filter((classIri) => getClassDepth(classIri) <= compaction.maxDepth) : allClassIris;
    const unwrittenClassIris = compaction.maxDepth ? allClassIris.filter((classIri) => getClassDepth(classIri) > compaction.maxDepth) : [];
    const unwrittenDescendantCountByClass = {};
    for (const classIri of unwrittenClassIris) {
        const deepestWrittenAncestor = enrichedModel.classes[classIri].parents.find((parentIri) => enrichedModel.classes[parentIri] && getClassDepth(parentIri) == compaction.maxDepth);
        unwrittenDescendantCountByClass[deepestWrittenAncestor] = (unwrittenDescendantCountByClass[deepestWrittenAncestor] || 0) + 1;
    }

    const classEntries = [];
    for (const classIri of writtenClassIris) {
        const ontologyClass = enrichedModel.classes[classIri];
        const unwrittenDescendantCount = unwrittenDescendantCountByClass[classIri];
        classEntries.push(
            getTermEntry(classIri, ontologyClass.label, [
                ["Definition", getCompactedDefinitions(ontologyClass.definitions, compaction)],
                ["SubClassOf", getCompactedSubClassOf(ontologyClass.axioms.subClassOf, compaction)],
                ["Descendants not listed", unwrittenDescendantCount ? [String(unwrittenDescendantCount)] : []],
                ["EquivalentTo", getReadableExpressions(ontologyClass.axioms.equivalentTo, compaction)],
                ["DisjointWith", getReadableExpressions(ontologyClass.axioms.disjointWith, compaction)],
                ["DisjointUnionOf", getReadableExpressions(ontologyClass.axioms.disjointUnionOf, compaction)],
                ...getAnnotationFields(classIri),
            ]),
        );
    }
    const objectPropertyEntries = [];
    for (const propertyIri of Object.keys(enrichedModel.properties).sort()) {
        const property = enrichedModel.properties[propertyIri];
        const constraint = enrichedModel.constraints[propertyIri] || {};
        objectPropertyEntries.push(
            getTermEntry(propertyIri, property.label, [
                ["Definition", property.definitions],
                ["Domain", bracketIri(constraint.domain)],
                ["Range", bracketIri(constraint.range)],
                ["InverseOf", bracketIri(property.inverseProp)],
                ["SubPropertyOf", bracketIri(property.superProp)],
                ...getAnnotationFields(propertyIri),
            ]),
        );
    }
    const datatypePropertyIris = getDatatypePropertyIris(enrichedModel);
    const datatypePropertyEntries = [];
    for (const propertyIri of datatypePropertyIris.sort()) {
        const datatypeProperty = enrichedModel.nonObjectProperties[propertyIri];
        datatypePropertyEntries.push(
            getTermEntry(propertyIri, datatypeProperty.label, [["Domain", bracketIri(datatypeProperty.domain)], ["Range", bracketIri(datatypeProperty.range)], ...getAnnotationFields(propertyIri)]),
        );
    }
    const modelText =
        "\n## " +
        tboxSource +
        " (graph " +
        enrichedModel.graphUri +
        ")\n\n### Classes\n\n" +
        classEntries.join("\n") +
        "\n\n### Object properties\n\n" +
        objectPropertyEntries.join("\n") +
        "\n\n### Datatype properties\n\n" +
        datatypePropertyEntries.join("\n") +
        "\n";
    const classLabelByIri = {};
    for (const [classIri, ontologyClass] of Object.entries(enrichedModel.classes)) {
        classLabelByIri[classIri] = ontologyClass.label;
    }
    const prefixedModel = getPrefixedModelText(modelText, termPrefix ? { [termPrefix]: termNamespace } : {});
    return { text: prefixedModel.text, prefixes: prefixedModel.prefixes, classLabelByIri: classLabelByIri, datatypePropertyIris: datatypePropertyIris };
}

export { wellKnownPrefixes, getValidatedOntologyModelText };
