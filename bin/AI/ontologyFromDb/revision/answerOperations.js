// the set, remove and rename operations a model changes an ontology answer with, in the chatbot and in the harness

// a term of the answer is named by its label: these fields hold the label of another term
const termCollectionByKind = { class: "classes", individual: "individuals", group: "groups" };

// a label names one term whatever its kind: getAnswerTurtle reports two terms sharing one
function renameReferences(ontologyAnswer, oldLabel, newLabel) {
    const renamedLabel = (reference) => (reference == oldLabel ? newLabel : reference);
    (ontologyAnswer.classes || []).forEach(function (ontologyClass) {
        ontologyClass.parent = Array.isArray(ontologyClass.parent) ? ontologyClass.parent.map(renamedLabel) : renamedLabel(ontologyClass.parent);
        (ontologyClass.restrictions || []).forEach(function (restriction) {
            restriction.target = renamedLabel(restriction.target);
        });
    });
    (ontologyAnswer.individuals || []).forEach(function (individual) {
        individual.type = renamedLabel(individual.type);
    });
    (ontologyAnswer.groups || []).forEach(function (group) {
        group.members = (group.members || []).map(renamedLabel);
    });
}

// the operations on a copy of the answer; an operation that does not apply is reported, never skipped
function applyOperations(baseAnswer, operations) {
    const revisedAnswer = structuredClone(baseAnswer);
    const operationErrors = [];
    operations.forEach(function (operation, operationIndex) {
        const collectionName = termCollectionByKind[operation.kind];
        if (!collectionName) {
            operationErrors.push("operation " + operationIndex + ": unknown kind " + operation.kind);
            return;
        }
        if (!revisedAnswer[collectionName]) {
            revisedAnswer[collectionName] = [];
        }
        const terms = revisedAnswer[collectionName];
        const termIndex = terms.findIndex((term) => term.label == operation.label);
        if (operation.action == "set") {
            if (!operation.term || operation.term.label != operation.label) {
                operationErrors.push("operation " + operationIndex + ": set needs a term whose label is " + operation.label);
                return;
            }
            if (termIndex < 0) {
                terms.push(operation.term);
            } else {
                terms[termIndex] = operation.term;
            }
            return;
        }
        if (termIndex < 0) {
            operationErrors.push("operation " + operationIndex + ": no " + operation.kind + " labelled " + operation.label);
            return;
        }
        if (operation.action == "remove") {
            terms.splice(termIndex, 1);
            return;
        }
        if (operation.action != "rename" || !operation.newLabel) {
            operationErrors.push("operation " + operationIndex + ": " + operation.action + " is not set, remove nor rename with a newLabel");
            return;
        }
        terms[termIndex].label = operation.newLabel;
        renameReferences(revisedAnswer, operation.label, operation.newLabel);
    });
    return { revisedAnswer: revisedAnswer, operationErrors: operationErrors };
}

export { termCollectionByKind, applyOperations };
