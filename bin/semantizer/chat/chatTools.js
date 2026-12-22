import { getDatabaseAnalysis } from "../database/databaseAnalysis.js";
import { getDecidedSemantizer } from "../semantizerView.js";
import { describeClassAnchors, readAllowedLinkProperties } from "../links/linkProperties.js";
import { getModelLabel } from "../../AI/ontologyText/ontologyModelReading.js";
import { getReadingToolOutcome } from "../../AI/agent/readingTools.js";

const superClassOptionInputs = {
    superClassIri: { type: "string", description: "IRI of a class of the upper ontologies, found with search_upper_ontologies, or label of a local class added with add_local_class." },
    definition: { type: "string", description: "Definition of that superclass, from the upper ontology." },
    probability: { type: "number", description: "0 to 100, how likely the data make it." },
    impact: { type: "string", description: "What choosing it changes in the ontology." },
};
// one tool for every change, so that the agent does not carry a tool per change; made only when the user asks, the prompt says so
const changeProposalTool = {
    name: "change_proposal",
    description:
        "Change a proposal of Semantizer as the user asks: the master data of step 1, the core reference data of step 2, the orchestration classes of step 3, the links of step 4 or the class mappings of step 6. Saved in the mapping and drawn at once. The change names what to do:\n" +
        "- apply_decision: decide an entry, the reading chosen and, for a new class, the superclass chosen among its options (superClass).\n" +
        "- undo_decision: its reading and superclass become open again, and an upper class taken as the class gives back the classes proposed before.\n" +
        "- add_superclass_option: add a class of the upper ontologies, or a local class, as superclass option of the class (superClassIri, definition, probability, impact).\n" +
        "- add_local_class: add a local class of the ontology the user needs above entries, as a client above reseller and individual customer, no entry named " +
        "(newLabel, definition, superClassIri its own superclass); then add it as superclass option of each entry and decide it.\n" +
        "- remove_superclass_option: remove an option (superClass); a decision on it is undone.\n" +
        "- update_class: rename the class (newLabel), change its definition (definition), or take a class of the upper ontologies as the class itself (existingClassIri). " +
        "A renamed imported class becomes a local class without superclass options.\n" +
        "- add_reading: add a reading of what one row denotes (newLabel, rowIs, inData, askBusiness, definition of its class, superClassOptions).\n" +
        "- remove_reading: remove a reading with its class; a decision on it is undone.\n" +
        "- remove_entry: remove the entry with its readings and classes.\n" +
        "- add_entry: add a class (steps 1 and 2) or an orchestration class (step 3) the AI missed (newLabel, definition, tables holding its rows, the main one first, superClassOptions), " +
        "after reading the tables in the data; it is decided as any entry.\n" +
        "- set_entry_tables: change the tables holding the rows of an entry (entry, tables, the main one first); a table whose rows are other things, only naming the class in a column, is not one of them; " +
        "the links of step 4 are computed again from the tables.\n" +
        "On step 4 every change names its link by its id:\n" +
        "- apply_link_decision: decide the link (link), choosing one of its propertyOptions (property = its propertyIri); the decision shows on the link in the graph.\n" +
        "- undo_link_decision: an undecided link (link).\n" +
        "- add_link_property_option: add a property of the upper ontologies to the options of the link (link, propertyIri, definition, probability, inverse), " +
        "chosen among those allowed_properties_between, called first, lists for its two classes.\n" +
        "- remove_link_property_option: remove one of its options (link, property); the decision on it, if any, is undone.\n" +
        "- remove_link: remove the link from the proposals (link).\n" +
        "- add_link: add a link between two classes of steps 1 to 3 (fromClass, toClass), on a foreign key (table, columns, referencedTable, referencedColumns) whose values are checked in the data, " +
        "or on a row of a table holding both classes (sameRowTable); then add its property with add_link_property_option.\n" +
        "On step 6 every change names its class by classLabel, as in the mapping proposals:\n" +
        "- apply_class_mapping: apply the mapping of the class: its instance (identifierColumns, uriType, prefixURI, labelColumn) and, per column entry, the option chosen (columnChoices).\n" +
        "- undo_class_mapping: the mapping of the class and the choices of its columns are open again.",
    input_schema: {
        type: "object",
        properties: {
            change: {
                type: "string",
                enum: [
                    "apply_decision",
                    "undo_decision",
                    "add_superclass_option",
                    "remove_superclass_option",
                    "update_class",
                    "add_reading",
                    "remove_reading",
                    "remove_entry",
                    "add_local_class",
                    "apply_link_decision",
                    "undo_link_decision",
                    "add_link_property_option",
                    "remove_link_property_option",
                    "remove_link",
                    "add_entry",
                    "set_entry_tables",
                    "add_link",
                    "apply_class_mapping",
                    "undo_class_mapping",
                ],
            },
            rationale: {
                type: "string",
                description:
                    "Why this change, in one or two sentences: what the user asked and the facts that support it, citing the numbers read in the data. Logged with the change for the next steps.",
            },
            step: {
                type: "string",
                enum: ["masterData", "coreReferenceData", "orchestrations", "links", "mapping"],
                description: "The step whose proposals change, the step the user has open when left out.",
            },
            entry: {
                type: "string",
                description:
                    "Label of the master data, of the core reference data, of the orchestration class or, on step 4, of the link, as in the proposals; every change but add_local_class, add_entry and add_link names one.",
            },
            link: { type: "string", description: "The id of the link the change acts on, on step 4. Copy it from the links proposals the user sees." },
            property: { type: "string", description: "On step 4, the propertyIri or the label of the option of the link the change acts on." },
            propertyIri: { type: "string", description: "On step 4, the IRI of the property added to the link, one allowed_properties_between lists." },
            inverse: { type: "boolean", description: "On step 4, when the property holds from the other class to the link's one." },
            tables: { type: "array", items: { type: "string" }, description: "On steps 1 to 3, the tables holding the rows of the entry, as the database names them, the main one first." },
            fromClass: { type: "string", description: "On step 4, add_link: the class the link goes from, as the links name it." },
            toClass: { type: "string", description: "On step 4, add_link: the class the link goes to." },
            table: { type: "string", description: "On step 4, add_link: the table of the foreign key columns." },
            columns: { type: "array", items: { type: "string" }, description: "On step 4, add_link: the foreign key columns of table." },
            referencedTable: { type: "string", description: "On step 4, add_link: the table the key points at." },
            referencedColumns: { type: "array", items: { type: "string" }, description: "On step 4, add_link: the columns of referencedTable the key points at, in the order of columns." },
            sameRowTable: { type: "string", description: "On step 4, add_link: the table whose rows hold both classes, instead of a foreign key." },
            classLabel: { type: "string", description: "On step 6, the class whose mapping changes, as in the mapping proposals." },
            instance: {
                type: "object",
                description: "On step 6, how one row gives one instance; the one proposed when left out.",
                properties: {
                    identifierColumns: { type: "array", items: { type: "string" } },
                    uriType: { type: "string", enum: ["fromLabel", "blankNode", "randomIdentifier"] },
                    prefixURI: { type: "string" },
                    labelColumn: { type: "string" },
                },
            },
            columnChoices: {
                type: "array",
                description: "On step 6, the option chosen per column entry: columns as the entry joins them with a comma and a space, optionId the id of the option in options.",
                items: { type: "object", properties: { columns: { type: "string" }, optionId: { type: "string" } }, required: ["columns", "optionId"] },
            },
            reading: { type: "string", description: "Label of one of its readings; leave it out when it has a single one." },
            superClass: { type: "string", description: "Label or IRI of one of the superclass options." },
            ...superClassOptionInputs,
            definition: { type: "string", description: "Definition of the class, or of the superclass added by add_superclass_option." },
            newLabel: { type: "string", description: "New label of the class, or label of the reading added." },
            existingClassIri: { type: "string", description: "IRI of a class of the upper ontologies that is the class itself." },
            rowIs: { type: "string", description: "What one row is under the reading added." },
            inData: { type: "string", description: "What in the data points to the reading added." },
            askBusiness: { type: "string", description: "The question that settles the reading added." },
            superClassOptions: { type: "array", items: { type: "object", properties: superClassOptionInputs, required: ["superClassIri", "definition", "probability", "impact"] } },
        },
        required: ["change", "rationale"],
    },
};
const allowedPropertiesBetweenTool = {
    name: "allowed_properties_between",
    description:
        "The object properties of the upper ontologies whose domain and range fit two classes or their ancestors, both ways: inverse when the property goes from toClass to fromClass. " +
        "A class whose superclass is not decided is tested under each of its superclass options: onlyUnder lists the combinations a property fits under, absent when it fits under all. " +
        "A property with neither domain nor range fits any classes and is not listed.",
    input_schema: {
        type: "object",
        properties: {
            fromClass: { type: "string", description: "A class of steps 1 to 3 as the proposals name it, or the IRI of a class of the upper ontologies." },
            toClass: { type: "string", description: "The other class, named the same way." },
        },
        required: ["fromClass", "toClass"],
    },
};

// { superClassCombinations, properties } the properties fitting the two classes of toolInput each way, under each
// combination of superclass options their undecided classes may take, or { error }
async function readAllowedPropertiesBetween(source, databaseId, toolInput, preparedSource, userContext) {
    // read again: a change made earlier in the answer may have decided a superclass
    const databaseAnalysis = await getDatabaseAnalysis(source, databaseId);
    const decidedSemantizer = getDecidedSemantizer(databaseAnalysis.semantizer);
    const classStepViews = [decidedSemantizer.masterData, decidedSemantizer.coreReferenceData, decidedSemantizer.orchestrations].filter((classStepView) => classStepView);
    const upperClassesByClass = describeClassAnchors(classStepViews).upperClassesByClass;
    const classLabels = Object.keys(upperClassesByClass);
    const linkUpperClassesByClass = {};
    const linkClasses = [];
    for (const classReference of [String(toolInput.fromClass || ""), String(toolInput.toClass || "")]) {
        const lowerCaseClassReference = classReference.toLowerCase();
        const classLabel = classLabels.find((candidateClassLabel) => candidateClassLabel.toLowerCase() == lowerCaseClassReference);
        const linkClass = classLabel || classReference;
        const upperClasses = classLabel ? upperClassesByClass[classLabel] : [{ classIri: classReference, superClass: null }];
        for (const upperClass of upperClasses) {
            const isUpperOntologyClass = preparedSource.checkedOntologies.some((ontology) => preparedSource.ontologyModels[ontology]?.classes?.[upperClass.classIri]);
            if (!isUpperOntologyClass) {
                const superClassText = upperClass.superClass ? " under its superclass option " + upperClass.superClass : "";
                const notUpperClassError =
                    JSON.stringify(classReference) + superClassText + " leads to no class of the upper ontologies: name a class of steps 1 to 3, a local class or the IRI of an upper class";
                return { error: notUpperClassError };
            }
        }
        linkUpperClassesByClass[linkClass] = upperClasses;
        linkClasses.push(linkClass);
    }
    const link = { fromClass: linkClasses[0], toClass: linkClasses[1] };
    const { linkAlternatives, fittingByLink } = await readAllowedLinkProperties([link], linkUpperClassesByClass, preparedSource, source, userContext);
    const superClassCombinations = linkAlternatives[0].map(function (alternative) {
        const assumptionTexts = alternative.assumptions.map((assumption) => assumption.class + " subClassOf " + assumption.superClass);
        const superClassCombination = assumptionTexts.join(", ");
        return superClassCombination;
    });
    const fittingByPropertyKey = {};
    linkAlternatives[0].forEach(function (alternative, alternativeIndex) {
        const fromIri = alternative.fromIris[0];
        const toIri = alternative.toIris[0];
        const ways = [{ classPairKey: fromIri + " " + toIri, inverse: false }];
        // a class linked to itself: the other way lists the same properties
        if (link.fromClass != link.toClass) {
            ways.push({ classPairKey: toIri + " " + fromIri, inverse: true });
        }
        ways.forEach(function (way) {
            fittingByLink[0][way.classPairKey].forEach(function (propertyIri) {
                const propertyKey = propertyIri + " " + way.inverse;
                if (!fittingByPropertyKey[propertyKey]) {
                    const propertyLabel = getModelLabel(propertyIri, preparedSource.checkedOntologies, preparedSource.ontologyModels);
                    fittingByPropertyKey[propertyKey] = { property: { propertyIri: propertyIri, propertyLabel: propertyLabel, inverse: way.inverse }, superClassCombinations: [] };
                }
                fittingByPropertyKey[propertyKey].superClassCombinations.push(superClassCombinations[alternativeIndex]);
            });
        });
    });
    const properties = Object.values(fittingByPropertyKey).map(function (fitting) {
        // fitting under every combination, or between two decided classes, it holds whatever is decided
        if (fitting.superClassCombinations.length < superClassCombinations.length) {
            fitting.property.onlyUnder = fitting.superClassCombinations;
        }
        return fitting.property;
    });
    const testedCombinations = superClassCombinations.filter((superClassCombination) => superClassCombination);
    return { superClassCombinations: testedCombinations, properties: properties };
}

function getToolOutcome(toolName, toolResult) {
    if (toolResult.error) {
        return "failed: " + toolResult.error;
    }
    if (toolName == "run_sql") {
        return toolResult.rows.length + " rows";
    }
    if (toolName == "allowed_properties_between") {
        return toolResult.properties.length + " properties";
    }
    const toolOutcome = getReadingToolOutcome(toolName, toolResult) ?? toolResult.summary;
    return toolOutcome;
}

export { changeProposalTool, allowedPropertiesBetweenTool, readAllowedPropertiesBetween, getToolOutcome };
