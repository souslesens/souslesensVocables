import { createHash } from "crypto";
import rdflib from "rdflib";
import { absoluteIriRegex } from "../../ontologyText/ontologyModelReading.js";
import Util from "../../../util.js";
import { wellKnownPrefixes } from "../../ontologyText/upperOntologyModel.js";

// the compact JSON answer the ontology prompts ask for, the calls that write it, and its Turtle
// OpenRouter ids, fixed here: the page does not choose the models
const ontologyModelId = "anthropic/claude-opus-5.5";
const ontologyReasoningEffort = "medium";
const restrictionKinds = ["someValuesFrom", "allValuesFrom", "hasValue", "qualifiedCardinality", "minQualifiedCardinality", "maxQualifiedCardinality"];
const cardinalityKinds = ["qualifiedCardinality", "minQualifiedCardinality", "maxQualifiedCardinality"];
const localAnnotationProperties = ["identifyingColumn", "sourceColumn", "interpretationStatus"];
// XSD local names the prompt allows as datatype property ranges
const datatypeRanges = ["string", "date", "dateTime", "decimal", "integer", "boolean"];
// the start of the IRIs SousLeSens writes in place of blank nodes, as <_:b123>
const anonymousNodePrefix = "_:b";
// the JSON block a saved answer holds, read back with jsonBlockRegex
function toJsonBlock(value) {
    const jsonBlock = "```json\n" + JSON.stringify(value, null, 2) + "\n```";
    return jsonBlock;
}

// the IRIs of the terms are built on baseUri, which may differ from the graph
// the local name of a term built from its label, as SousLeSens builds IRIs: the Turtle of a version and its mapping share it
function getLocalName(label) {
    return Util.formatStringForTriple(String(label), true);
}

function getTermNamespace(sourceConfig) {
    return sourceConfig.baseUri || sourceConfig.graphUri;
}

// one restriction of a class, found again from one reading of the graph to the next
function getRestrictionNodeKey(classIri, propertyIri, restrictionKind, targetIri, cardinality) {
    return [classIri, propertyIri, restrictionKind, targetIri, cardinality ?? ""].join(" ");
}

// the compact answer of the model as Turtle, local IRIs built from labels as SousLeSens builds them;
// what cannot be written is listed in problems rather than guessed.
// graphTerms: { iriByLabel, restrictionNodeByKey } of the graph the answer was read from, whose terms keep their IRIs
function getAnswerTurtle(ontologyAnswer, source, sourceConfig, termNamespace, upperOntologyGraphUris, graphTerms) {
    const rdf = rdflib.Namespace(wellKnownPrefixes.rdf);
    const rdfs = rdflib.Namespace(wellKnownPrefixes.rdfs);
    const owl = rdflib.Namespace(wellKnownPrefixes.owl);
    const xsd = rdflib.Namespace(wellKnownPrefixes.xsd);
    const skos = rdflib.Namespace(wellKnownPrefixes.skos);
    const local = rdflib.Namespace(termNamespace);
    const store = rdflib.graph();
    const problems = [];
    const classes = ontologyAnswer.classes || [];
    const individuals = ontologyAnswer.individuals || [];
    const groups = ontologyAnswer.groups || [];

    const localLabels = new Set();
    const labelsByLocalName = {};
    const datatypeProperties = classes.flatMap((ontologyClass) => ontologyClass.datatypeProperties || []);
    [...classes, ...individuals, ...groups, ...datatypeProperties].forEach(function (localTerm) {
        const localName = getLocalName(localTerm.label);
        if (labelsByLocalName[localName] !== undefined || localName == "") {
            problems.push("local terms sharing the IRI " + termNamespace + localName + ": " + labelsByLocalName[localName] + ", " + localTerm.label);
        }
        labelsByLocalName[localName] = localTerm.label;
        localLabels.add(localTerm.label);
    });
    function getTerm(reference) {
        if (absoluteIriRegex.test(reference)) {
            return rdflib.sym(reference);
        }
        if (!localLabels.has(reference)) {
            problems.push("reference to no local term: " + reference);
        }
        return graphTerms?.iriByLabel[reference] ? rdflib.sym(graphTerms.iriByLabel[reference]) : local(getLocalName(reference));
    }
    // as SousLeSens writes them, an IRI <_:b...> rather than a blank node: a delete reaches it by its name.
    // Derived from what it states: two writings of one restriction compare equal. The "r" keeps it from being all digits, which sparql_generic.js writes as a genuine blank node
    function getRestrictionNode(restrictionKey) {
        const existingNodeIri = graphTerms?.restrictionNodeByKey[restrictionKey];
        return rdflib.sym(existingNodeIri ?? anonymousNodePrefix + "r" + createHash("sha1").update(restrictionKey).digest("hex"));
    }
    function addTexts(subject, predicate, textOrTexts, language) {
        const texts = Array.isArray(textOrTexts) ? textOrTexts : [textOrTexts];
        const writtenTexts = texts.filter((text) => typeof text == "string" && text != "");
        writtenTexts.forEach((text) => store.add(subject, predicate, rdflib.literal(text, language)));
    }

    const ontology = rdflib.sym(sourceConfig.graphUri);
    store.add(ontology, rdf("type"), owl("Ontology"));
    store.add(ontology, rdfs("label"), rdflib.literal(source));
    addTexts(ontology, rdfs("comment"), ontologyAnswer.ontologyComment, "en");
    upperOntologyGraphUris.forEach((graphUri) => store.add(ontology, owl("imports"), rdflib.sym(graphUri)));
    localAnnotationProperties.forEach(function (annotationName) {
        store.add(local(annotationName), rdf("type"), owl("AnnotationProperty"));
        store.add(local(annotationName), rdfs("label"), rdflib.literal(annotationName, "en"));
    });

    classes.forEach(function (ontologyClass) {
        const classTerm = getTerm(ontologyClass.label);
        store.add(classTerm, rdf("type"), owl("Class"));
        store.add(classTerm, rdfs("label"), rdflib.literal(ontologyClass.label, "en"));
        // the model writes one parent, a class given a second one in the whiteboard comes back from its graph with a list
        const classParents = Array.isArray(ontologyClass.parent) ? ontologyClass.parent : [ontologyClass.parent];
        const namedParents = classParents.filter((parent) => parent);
        namedParents.forEach((parent) => store.add(classTerm, rdfs("subClassOf"), getTerm(parent)));
        if (namedParents.length == 0) {
            problems.push("class without parent: " + ontologyClass.label);
        }
        addTexts(classTerm, skos("definition"), ontologyClass.definition, "en");
        addTexts(classTerm, skos("altLabel"), ontologyClass.altLabels, "en");
        addTexts(classTerm, skos("notation"), ontologyClass.notation);
        addTexts(classTerm, local("identifyingColumn"), ontologyClass.identifyingColumns);
        addTexts(classTerm, local("sourceColumn"), ontologyClass.sourceColumns);
        addTexts(classTerm, local("interpretationStatus"), ontologyClass.interpretationStatus, "en");

        (ontologyClass.restrictions || []).forEach(function (restriction) {
            const isCardinality = cardinalityKinds.includes(restriction.kind);
            if (!restrictionKinds.includes(restriction.kind) || !restriction.property || !restriction.target || (isCardinality && !Number.isInteger(restriction.cardinality))) {
                problems.push("restriction not written on " + ontologyClass.label + ": " + JSON.stringify(restriction));
                return;
            }
            const propertyTerm = getTerm(restriction.property);
            const targetTerm = getTerm(restriction.target);
            const restrictionKey = getRestrictionNodeKey(classTerm.value, propertyTerm.value, restriction.kind, targetTerm.value, isCardinality ? restriction.cardinality : null);
            const restrictionNode = getRestrictionNode(restrictionKey);
            store.add(classTerm, rdfs("subClassOf"), restrictionNode);
            store.add(restrictionNode, rdf("type"), owl("Restriction"));
            store.add(restrictionNode, owl("onProperty"), propertyTerm);
            if (isCardinality) {
                store.add(restrictionNode, owl(restriction.kind), rdflib.literal(String(restriction.cardinality), xsd("nonNegativeInteger")));
                store.add(restrictionNode, owl("onClass"), targetTerm);
            } else {
                store.add(restrictionNode, owl(restriction.kind), targetTerm);
            }
        });

        (ontologyClass.datatypeProperties || []).forEach(function (datatypeProperty) {
            if (absoluteIriRegex.test(datatypeProperty.label)) {
                problems.push("imported datatype property not written on " + ontologyClass.label + ": " + datatypeProperty.label);
                return;
            }
            const propertyTerm = getTerm(datatypeProperty.label);
            const columnNames = (datatypeProperty.columns || []).map((qualifiedName) => qualifiedName.substring(qualifiedName.lastIndexOf(".") + 1));
            store.add(propertyTerm, rdf("type"), owl("DatatypeProperty"));
            store.add(propertyTerm, rdfs("label"), rdflib.literal(datatypeProperty.label, "en"));
            store.add(propertyTerm, rdfs("domain"), classTerm);
            if (datatypeRanges.includes(datatypeProperty.range)) {
                store.add(propertyTerm, rdfs("range"), xsd(datatypeProperty.range));
            } else {
                problems.push("range not written on " + datatypeProperty.label + ": " + datatypeProperty.range);
            }
            addTexts(propertyTerm, skos("notation"), [...new Set(columnNames)]);
            addTexts(propertyTerm, local("sourceColumn"), datatypeProperty.columns);
        });
    });

    individuals.forEach(function (individual) {
        const individualTerm = getTerm(individual.label);
        store.add(individualTerm, rdf("type"), owl("NamedIndividual"));
        store.add(individualTerm, rdf("type"), getTerm(individual.type));
        store.add(individualTerm, rdfs("label"), rdflib.literal(individual.label, "en"));
        addTexts(individualTerm, skos("notation"), individual.notation);
    });

    groups.forEach(function (group) {
        const groupTerm = getTerm(group.label);
        store.add(groupTerm, rdfs("label"), rdflib.literal(group.label, "en"));
        addTexts(groupTerm, skos("notation"), group.notation);
        (group.members || []).forEach((member) => store.add(groupTerm, rdfs("member"), getTerm(member)));
    });

    const prefixes = { ...wellKnownPrefixes };
    if (sourceConfig.prefix) {
        prefixes[sourceConfig.prefix] = termNamespace;
    }
    const serializer = rdflib.Serializer(store);
    serializer.setNamespaces(prefixes);
    return { turtle: serializer.statementsToN3(store.statements), problems: problems };
}

export {
    ontologyModelId,
    ontologyReasoningEffort,
    toJsonBlock,
    restrictionKinds,
    cardinalityKinds,
    localAnnotationProperties,
    datatypeRanges,
    getTermNamespace,
    getLocalName,
    anonymousNodePrefix,
    getRestrictionNodeKey,
    getAnswerTurtle,
};
