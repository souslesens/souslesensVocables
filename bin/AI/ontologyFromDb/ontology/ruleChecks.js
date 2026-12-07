import { callVocablesFunction } from "../../../remoteCodeRunner.js";
import { absoluteIriRegex } from "./ontologyAnswer.js";
import { getImportedOntologies } from "./restrictionCheck.js";

// the building rules of ontology_building_from_db.md that code can verify on an answer, each as one check:
// what a rule here holds against an answer is a fact. The rules that take a judgement are left to the reviewers of the harness

const existentialKind = "someValuesFrom";
const hasValueKind = "hasValue";
const lowerCamelCaseRegex = /^[a-z][A-Za-z0-9]*$/;
const hasPrefixRegex = /^has[A-Z]/;

// the checks made when a version is loaded in the draft, counted as one rule: see getRunProblems in ontologyRuns.js
const loadCheckRule = {
    rule: "draftLoad",
    sections: [13, 14, 16],
    description: "the answer is written as Turtle without problem, and each restriction fits the domain and range of its property in the upper ontologies",
};

// one pair of columns whatever their order
function getColumnPairKey(leftColumn, rightColumn) {
    const sortedColumns = [String(leftColumn), String(rightColumn)].sort();
    return sortedColumns.join("=");
}

function toList(answerField) {
    if (Array.isArray(answerField)) {
        return answerField;
    }
    if (answerField === undefined || answerField === null || answerField === "") {
        return [];
    }
    return [answerField];
}

// every column an answer names, with the term naming it
function getNamedColumns(ontologyAnswer) {
    const namedColumns = [];
    toList(ontologyAnswer.classes).forEach(function (ontologyClass) {
        const classColumns = [...toList(ontologyClass.sourceColumns), ...toList(ontologyClass.identifyingColumns)];
        classColumns.forEach((columnName) => namedColumns.push({ term: ontologyClass.label, column: columnName }));
        toList(ontologyClass.datatypeProperties).forEach(function (datatypeProperty) {
            toList(datatypeProperty.columns).forEach((columnName) => namedColumns.push({ term: datatypeProperty.label, column: columnName }));
        });
    });
    return namedColumns;
}

// the restrictions of an answer whose target is a local class, with the class carrying each
function getLocalRestrictions(ontologyAnswer, kindByLabel) {
    const localRestrictions = [];
    toList(ontologyAnswer.classes).forEach(function (ontologyClass) {
        toList(ontologyClass.restrictions).forEach(function (restriction) {
            if (kindByLabel[restriction.target] == "class") {
                localRestrictions.push({ classLabel: ontologyClass.label, restriction: restriction });
            }
        });
    });
    return localRestrictions;
}

// getViolations(ontologyAnswer, checkInputs, kindByLabel) answers one { terms, text } per breach of the rule
const answerRules = [
    {
        rule: "importedTermNotFound",
        sections: [5, 13],
        description: "every imported IRI used as a parent, a restriction property, a restriction target or an individual type exists in the upper ontologies, as a class or as an object property",
        getViolations: function (ontologyAnswer, checkInputs) {
            // an ontology too big for its model to hold every class cannot refute an IRI
            if (!checkInputs.isImportedModelComplete) {
                return [];
            }
            const violations = [];
            function checkIri(termLabel, iri, importedLabelByIri, expectedKind) {
                if (typeof iri == "string" && absoluteIriRegex.test(iri) && importedLabelByIri[iri] === undefined) {
                    violations.push({ terms: [termLabel], text: termLabel + " refers to " + iri + ", which is not " + expectedKind + " of the upper ontologies" });
                }
            }
            toList(ontologyAnswer.classes).forEach(function (ontologyClass) {
                toList(ontologyClass.parent).forEach((parent) => checkIri(ontologyClass.label, parent, checkInputs.importedClassLabelByIri, "a class"));
                toList(ontologyClass.restrictions).forEach(function (restriction) {
                    checkIri(ontologyClass.label, restriction.property, checkInputs.importedPropertyLabelByIri, "an object property");
                    if (restriction.kind != hasValueKind) {
                        checkIri(ontologyClass.label, restriction.target, checkInputs.importedClassLabelByIri, "a class");
                    }
                });
            });
            toList(ontologyAnswer.individuals).forEach((individual) => checkIri(individual.label, individual.type, checkInputs.importedClassLabelByIri, "a class"));
            return violations;
        },
    },
    {
        rule: "severalParents",
        sections: [6],
        description: "every local class has exactly one named direct superclass",
        getViolations: function (ontologyAnswer) {
            const violations = [];
            toList(ontologyAnswer.classes).forEach(function (ontologyClass) {
                const parents = toList(ontologyClass.parent);
                if (parents.length > 1) {
                    violations.push({ terms: [ontologyClass.label], text: ontologyClass.label + " has " + parents.length + " parents: " + parents.join(", ") });
                }
            });
            return violations;
        },
    },
    {
        rule: "wrongKindOfTerm",
        sections: [6, 16, 18],
        description: "a parent, a restriction target, an individual type and a group member are classes; the target of a hasValue restriction is an individual",
        getViolations: function (ontologyAnswer, checkInputs, kindByLabel) {
            const violations = [];
            // a label naming no local term is already held against the answer when its Turtle is written
            function checkKind(termLabel, reference, expectedKind, referenceRole) {
                const referenceKind = kindByLabel[reference];
                if (referenceKind !== undefined && referenceKind != expectedKind) {
                    violations.push({
                        terms: [termLabel, reference],
                        text: referenceRole + " of " + termLabel + " is " + reference + ", a " + referenceKind + " where a " + expectedKind + " is expected",
                    });
                }
            }
            toList(ontologyAnswer.classes).forEach(function (ontologyClass) {
                toList(ontologyClass.parent).forEach((parent) => checkKind(ontologyClass.label, parent, "class", "the parent"));
                toList(ontologyClass.restrictions).forEach(function (restriction) {
                    if (restriction.kind == hasValueKind) {
                        checkKind(ontologyClass.label, restriction.target, "individual", "the target of a hasValue restriction");
                    } else {
                        checkKind(ontologyClass.label, restriction.target, "class", "the target of a restriction");
                    }
                });
            });
            toList(ontologyAnswer.individuals).forEach((individual) => checkKind(individual.label, individual.type, "class", "the type"));
            toList(ontologyAnswer.groups).forEach(function (group) {
                toList(group.members).forEach((member) => checkKind(group.label, member, "class", "a member"));
            });
            return violations;
        },
    },
    {
        rule: "existentialSelfRestriction",
        sections: [12],
        description: "a class linked to itself takes a cardinality restriction, never an existential one",
        getViolations: function (ontologyAnswer) {
            const violations = [];
            toList(ontologyAnswer.classes).forEach(function (ontologyClass) {
                toList(ontologyClass.restrictions).forEach(function (restriction) {
                    if (restriction.target == ontologyClass.label && restriction.kind == existentialKind) {
                        violations.push({ terms: [ontologyClass.label], text: ontologyClass.label + " has a " + existentialKind + " restriction to itself through " + restriction.property });
                    }
                });
            });
            return violations;
        },
    },
    {
        rule: "severalRestrictionsBetweenPair",
        sections: [15],
        description: "at most one restriction links an unordered pair of local classes",
        getViolations: function (ontologyAnswer, checkInputs, kindByLabel) {
            const pairsByKey = {};
            getLocalRestrictions(ontologyAnswer, kindByLabel).forEach(function ({ classLabel, restriction }) {
                const pairLabels = [classLabel, restriction.target].sort();
                const pairKey = JSON.stringify(pairLabels);
                if (!pairsByKey[pairKey]) {
                    pairsByKey[pairKey] = { labels: pairLabels, restrictionTexts: [] };
                }
                pairsByKey[pairKey].restrictionTexts.push(classLabel + " " + restriction.kind + " " + restriction.property + " " + restriction.target);
            });
            const violations = [];
            Object.values(pairsByKey).forEach(function (pair) {
                if (pair.restrictionTexts.length > 1) {
                    violations.push({ terms: pair.labels, text: pair.restrictionTexts.length + " restrictions link " + pair.labels.join(" and ") + ": " + pair.restrictionTexts.join("; ") });
                }
            });
            return violations;
        },
    },
    {
        rule: "classLabelFormat",
        sections: [17],
        description: "a class label starts with a capital letter and holds no underscore",
        getViolations: function (ontologyAnswer) {
            const violations = [];
            toList(ontologyAnswer.classes).forEach(function (ontologyClass) {
                const classLabel = String(ontologyClass.label);
                const firstCharacter = classLabel.charAt(0);
                const startsWithLowerCase = firstCharacter != firstCharacter.toUpperCase();
                if (startsWithLowerCase || classLabel.includes("_")) {
                    violations.push({ terms: [classLabel], text: "the class label " + classLabel + " does not start with a capital letter, or holds an underscore" });
                }
            });
            return violations;
        },
    },
    {
        rule: "datatypePropertyNameFormat",
        sections: [17],
        description: "a local datatype property is named in lower camel case, without a prefix such as has",
        getViolations: function (ontologyAnswer) {
            const violations = [];
            toList(ontologyAnswer.classes).forEach(function (ontologyClass) {
                toList(ontologyClass.datatypeProperties).forEach(function (datatypeProperty) {
                    const propertyLabel = String(datatypeProperty.label);
                    // an imported one, named by its IRI, is held against the answer when its Turtle is written
                    if (absoluteIriRegex.test(propertyLabel)) {
                        return;
                    }
                    if (!lowerCamelCaseRegex.test(propertyLabel) || hasPrefixRegex.test(propertyLabel)) {
                        violations.push({
                            terms: [ontologyClass.label, propertyLabel],
                            text: "the datatype property " + propertyLabel + " of " + ontologyClass.label + " is not in lower camel case without prefix",
                        });
                    }
                });
            });
            return violations;
        },
    },
    {
        rule: "labelOfImportedTerm",
        sections: [17],
        description: "no local term shares the label of a class or an object property of the upper ontologies",
        getViolations: function (ontologyAnswer, checkInputs, kindByLabel) {
            const importedLabels = [...Object.values(checkInputs.importedClassLabelByIri), ...Object.values(checkInputs.importedPropertyLabelByIri)];
            const lowerCaseImportedLabels = new Set(importedLabels.map((importedLabel) => String(importedLabel).toLowerCase()));
            const violations = [];
            Object.keys(kindByLabel).forEach(function (localLabel) {
                if (lowerCaseImportedLabels.has(localLabel.toLowerCase())) {
                    violations.push({ terms: [localLabel], text: "the local " + kindByLabel[localLabel] + " " + localLabel + " has the label of a term of the upper ontologies" });
                }
            });
            return violations;
        },
    },
    {
        rule: "missingDefinition",
        sections: [17],
        description: "every local class has a definition",
        getViolations: function (ontologyAnswer) {
            const violations = [];
            toList(ontologyAnswer.classes).forEach(function (ontologyClass) {
                if (toList(ontologyClass.definition).length == 0) {
                    violations.push({ terms: [ontologyClass.label], text: ontologyClass.label + " has no definition" });
                }
            });
            return violations;
        },
    },
    {
        rule: "missingEvidence",
        sections: [3, 10],
        description: "every local class names the columns it is drawn from or that give evidence for it, and its interpretation status",
        getViolations: function (ontologyAnswer) {
            const violations = [];
            toList(ontologyAnswer.classes).forEach(function (ontologyClass) {
                const missingFields = [];
                if (toList(ontologyClass.sourceColumns).length == 0) {
                    missingFields.push("sourceColumns");
                }
                if (toList(ontologyClass.interpretationStatus).length == 0) {
                    missingFields.push("interpretationStatus");
                }
                if (missingFields.length > 0) {
                    violations.push({ terms: [ontologyClass.label], text: ontologyClass.label + " has no " + missingFields.join(" nor ") });
                }
            });
            return violations;
        },
    },
    {
        rule: "unknownColumn",
        sections: [17],
        description: "every column the answer names, as table.column, exists in the database",
        getViolations: function (ontologyAnswer, checkInputs) {
            const violations = [];
            getNamedColumns(ontologyAnswer).forEach(function (namedColumn) {
                if (!checkInputs.columnNames.has(namedColumn.column)) {
                    violations.push({ terms: [namedColumn.term], text: namedColumn.term + " names the column " + namedColumn.column + ", which the database does not hold" });
                }
            });
            return violations;
        },
    },
    {
        rule: "datatypePropertyWithoutColumn",
        sections: [23],
        description: "every local datatype property names the columns holding its value",
        getViolations: function (ontologyAnswer) {
            const violations = [];
            toList(ontologyAnswer.classes).forEach(function (ontologyClass) {
                toList(ontologyClass.datatypeProperties).forEach(function (datatypeProperty) {
                    if (toList(datatypeProperty.columns).length == 0) {
                        violations.push({
                            terms: [ontologyClass.label, datatypeProperty.label],
                            text: "the datatype property " + datatypeProperty.label + " of " + ontologyClass.label + " names no column",
                        });
                    }
                });
            });
            return violations;
        },
    },
    {
        rule: "emptyColumnKept",
        sections: [23],
        description: "a column without any value is left out: no datatype property is drawn from empty columns only",
        getViolations: function (ontologyAnswer, checkInputs) {
            const violations = [];
            toList(ontologyAnswer.classes).forEach(function (ontologyClass) {
                toList(ontologyClass.datatypeProperties).forEach(function (datatypeProperty) {
                    const propertyColumns = toList(datatypeProperty.columns);
                    // a column that was not profiled, as those of a schema file, is not known to be empty
                    const emptyColumns = propertyColumns.filter((columnName) => checkInputs.distinctCountByColumn[columnName] === 0);
                    if (propertyColumns.length > 0 && emptyColumns.length == propertyColumns.length) {
                        violations.push({
                            terms: [ontologyClass.label, datatypeProperty.label],
                            text: "the datatype property " + datatypeProperty.label + " of " + ontologyClass.label + " is drawn from empty columns only: " + emptyColumns.join(", "),
                        });
                    }
                });
            });
            return violations;
        },
    },
    {
        rule: "inferredLinkNotMeasured",
        sections: [2, 12],
        description: "a link inferred from shared values is one of the pairs of columns measured as sharing values",
        getViolations: function (ontologyAnswer, checkInputs) {
            const violations = [];
            toList(ontologyAnswer.report?.inferredLinks).forEach(function (inferredLink) {
                if (!checkInputs.sharingPairKeys.has(getColumnPairKey(inferredLink?.left, inferredLink?.right))) {
                    violations.push({ terms: [], text: "the report infers the link " + inferredLink?.left + " = " + inferredLink?.right + ", which no measured overlap supports" });
                }
            });
            return violations;
        },
    },
    {
        rule: "tableNeitherModeledNorReported",
        sections: [4, 20],
        description: "every table of the database is either a source of the ontology or named in its report",
        getViolations: function (ontologyAnswer, checkInputs) {
            const namedColumns = getNamedColumns(ontologyAnswer).map((namedColumn) => String(namedColumn.column));
            const reportText = JSON.stringify(ontologyAnswer.report ?? {});
            const violations = [];
            checkInputs.tableNames.forEach(function (tableName) {
                const isModeled = namedColumns.some((columnName) => columnName.startsWith(tableName + "."));
                if (!isModeled && !reportText.includes(tableName)) {
                    violations.push({ terms: [], text: "the table " + tableName + " is the source of no class nor datatype property, and the report does not name it" });
                }
            });
            return violations;
        },
    },
];

// what the rules read, from what the generation gathered: the columns of the database and their profiles, the pairs of columns measured as sharing values,
// and the terms of the upper ontologies and of the sources they import, from the models the restriction check reads too
async function getCheckInputs({ columnsByTable, tableInspections, sharingOverlaps, upperOntologies, userContext }) {
    const checkInputs = {
        columnNames: new Set(),
        tableNames: Object.keys(columnsByTable),
        distinctCountByColumn: {},
        sharingPairKeys: new Set(),
        importedClassLabelByIri: {},
        importedPropertyLabelByIri: {},
        isImportedModelComplete: true,
    };
    for (const [tableName, tableColumns] of Object.entries(columnsByTable)) {
        // a schema file gives no profile
        const columnProfiles = tableInspections[tableName]?.profile?.columnsByName ?? {};
        tableColumns.forEach(function (column) {
            const qualifiedName = tableName + "." + column.column_name;
            checkInputs.columnNames.add(qualifiedName);
            if (columnProfiles[column.column_name]) {
                checkInputs.distinctCountByColumn[qualifiedName] = columnProfiles[column.column_name].distinctCount;
            }
        });
    }
    sharingOverlaps.forEach((overlap) => checkInputs.sharingPairKeys.add(getColumnPairKey(overlap.left, overlap.right)));
    const importedOntologies = getImportedOntologies(upperOntologies, userContext.userSources);
    const ontologyModels = await callVocablesFunction("OntologyModels", "registerSourcesModel", [importedOntologies, {}], userContext);
    importedOntologies.forEach(function (importedOntology) {
        const importedModel = ontologyModels[importedOntology];
        // above that size OntologyModels does not load the classes: an IRI it lacks proves nothing
        if (!importedModel || importedModel.classesCount > globalThis.Config.ontologyModelMaxClasses) {
            checkInputs.isImportedModelComplete = false;
            return;
        }
        for (const [classIri, importedClass] of Object.entries(importedModel.classes || {})) {
            checkInputs.importedClassLabelByIri[classIri] = importedClass.label ?? classIri;
        }
        for (const [propertyIri, importedProperty] of Object.entries(importedModel.properties || {})) {
            checkInputs.importedPropertyLabelByIri[propertyIri] = importedProperty.label ?? propertyIri;
        }
    });
    return checkInputs;
}

// checkInputs: what getCheckInputs gathers. Answers what the rules hold against the answer, as { rule, terms, text }
function checkAnswerRules(ontologyAnswer, checkInputs) {
    const kindByLabel = {};
    toList(ontologyAnswer.classes).forEach(function (ontologyClass) {
        kindByLabel[ontologyClass.label] = "class";
        toList(ontologyClass.datatypeProperties).forEach(function (datatypeProperty) {
            kindByLabel[datatypeProperty.label] = "datatype property";
        });
    });
    toList(ontologyAnswer.individuals).forEach(function (individual) {
        kindByLabel[individual.label] = "individual";
    });
    toList(ontologyAnswer.groups).forEach(function (group) {
        kindByLabel[group.label] = "group";
    });

    const violations = [];
    answerRules.forEach(function (answerRule) {
        const ruleViolations = answerRule.getViolations(ontologyAnswer, checkInputs, kindByLabel);
        ruleViolations.forEach((ruleViolation) => violations.push({ rule: answerRule.rule, ...ruleViolation }));
    });
    return violations;
}

export { answerRules, loadCheckRule, getCheckInputs, checkAnswerRules };
