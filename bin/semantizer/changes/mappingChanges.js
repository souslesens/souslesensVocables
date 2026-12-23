import { readMappingOption, uriTypes, readAvailableProperties, toStoredMappingOption } from "../steps/mapping.js";
import { readText } from "../../AI/llm/modelAnswer.js";
import { getClassIds, getDecidedSemantizer, getUserId, isUserMade } from "../decidedSemantizer.js";

const mappingChangeNames = ["apply_class_mapping", "undo_class_mapping"];

// the option a column choice names in the view: one already there by optionId, or one given by the user, checked as an
// option of the model is; { columnMapping, unmappedColumn, option, optionId } or { error }
function readColumnChoice(classMapping, columnChoice, propertyByIri) {
    const columnMapping = classMapping.columnMappings.find((candidateMapping) => candidateMapping.columns.join(", ") == columnChoice.columns);
    if (!columnChoice.option) {
        const isOptionFound = columnMapping && columnMapping.options.some((option) => option.id == columnChoice.optionId);
        if (!isOptionFound) {
            const noOptionError = "no option " + columnChoice.optionId + " for the columns " + JSON.stringify(columnChoice.columns) + " of " + classMapping.classLabel;
            return { error: noOptionError };
        }
        return { columnMapping: columnMapping, optionId: columnChoice.optionId };
    }
    // a column the model left out can be mapped by the user
    const unmappedColumn = columnMapping ? null : classMapping.unmappedColumns.find((candidateColumn) => candidateColumn.column == columnChoice.columns);
    if (!columnMapping && !unmappedColumn) {
        const noColumnError = JSON.stringify(columnChoice.columns) + ": no column of " + classMapping.table;
        return { error: noColumnError };
    }
    const evidences = columnMapping ? columnMapping.evidences : [unmappedColumn.evidence];
    const option = readMappingOption(columnChoice.option, classMapping, evidences, propertyByIri);
    // an option of the user is valid or refused, never kept with a problem as one of the model is
    if (option.problem) {
        return { error: columnChoice.columns + ": " + option.problem };
    }
    if (option.kind == "newProperty" && !option.newPropertyName) {
        return { error: "name the new property" };
    }
    option.probability = null;
    option.detail = "chosen by the user";
    return { columnMapping: columnMapping, unmappedColumn: unmappedColumn, option: option };
}

// a class mapping applied with the instance and the option chosen for each column on its card, or undone; { summary,
// entryLabel } or { error }. The class mapping is found in the view, the change written in the decision of the stored one:
// the options and the columns the user mapped there too, gone with an undo
async function changeProposalMapping(semantizer, mappingView, changeName, changeInput, preparedSource, userContext) {
    const classLabel = readText(changeInput.classLabel);
    const classMapping = mappingView.classMappings.find((candidateMapping) => candidateMapping.classLabel == classLabel);
    if (!classMapping) {
        const noClassError = "no class " + JSON.stringify(classLabel) + " in the mapping proposals, name it as they do";
        return { error: noClassError };
    }
    const storedMapping = semantizer.aiProposals.mapping.classMappings.find((candidateMapping) => candidateMapping.classId == classMapping.classId);
    if (changeName == "undo_class_mapping") {
        if (!classMapping.decision) {
            const notAppliedError = "the mapping of " + classLabel + " is not applied";
            return { error: notAppliedError };
        }
        delete storedMapping.decision;
        const undoneSummary = "mapping of " + classLabel + " undone";
        return { summary: undoneSummary, entryLabel: classLabel };
    }
    const instance = changeInput.instance || classMapping.instance;
    if (!instance) {
        const noInstanceError = "the model gave no mapping for " + classLabel + ": give the instance";
        return { error: noInstanceError };
    }
    const mappedColumns = classMapping.columnMappings.flatMap((columnMapping) => columnMapping.columns);
    const unmappedColumnNames = classMapping.unmappedColumns.map((unmappedColumn) => unmappedColumn.column);
    const tableColumns = mappedColumns.concat(unmappedColumnNames);
    const identifierColumns = Array.isArray(instance.identifierColumns) ? instance.identifierColumns : [];
    const namedColumns = identifierColumns.concat(instance.labelColumn ? [instance.labelColumn] : []);
    const unknownColumns = namedColumns.filter((column) => !tableColumns.includes(column));
    if (unknownColumns.length > 0) {
        const unknownColumnsError = unknownColumns.join(", ") + ": no column of " + classMapping.table;
        return { error: unknownColumnsError };
    }
    if (!uriTypes.includes(instance.uriType)) {
        const uriTypeError = "the uriType is one of " + uriTypes.join(", ");
        return { error: uriTypeError };
    }
    const columnChoices = Array.isArray(changeInput.columnChoices) ? changeInput.columnChoices : [];
    const choiceColumns = columnChoices.map((columnChoice) => columnChoice.columns);
    const repeatedColumns = choiceColumns.find((columns, choiceIndex) => choiceColumns.indexOf(columns) != choiceIndex);
    if (repeatedColumns) {
        const repeatedChoiceError = "one choice per column: " + repeatedColumns + " is given twice";
        return { error: repeatedChoiceError };
    }
    const hasUserProperty = columnChoices.some((columnChoice) => columnChoice.option?.kind == "existingProperty");
    const propertyByIri = hasUserProperty ? await readAvailableProperties(preparedSource, userContext) : {};
    // every choice read before any is written: one wrong choice leaves the mapping as it was
    const readChoices = columnChoices.map((columnChoice) => readColumnChoice(classMapping, columnChoice, propertyByIri));
    const wrongChoice = readChoices.find((readChoice) => readChoice.error);
    if (wrongChoice) {
        return { error: wrongChoice.error };
    }
    const classIdByLabel = getClassIds(getDecidedSemantizer(semantizer)).classIdByLabel;
    const decision = storedMapping.decision || {};
    const addedColumnOptions = decision.addedColumnOptions || {};
    const addedColumnMappings = decision.addedColumnMappings || [];
    const optionIdByColumns = { ...decision.retained?.optionIdByColumns };
    readChoices.forEach(function (readChoice) {
        let columnMapping = readChoice.columnMapping;
        if (readChoice.unmappedColumn) {
            columnMapping = { columns: [readChoice.unmappedColumn.column], reason: "", options: [], unmappedReason: readChoice.unmappedColumn.reason };
            addedColumnMappings.push(columnMapping);
        }
        const columnsKey = columnMapping.columns.join(", ");
        let optionId = readChoice.optionId;
        if (readChoice.option) {
            // the same choice made again takes the option it added before
            const optionFields = ["kind", "propertyIri", "newPropertyName", "onClass", "range", "dateFormat"];
            const sameOption = columnMapping.options.find((existingOption) => optionFields.every((optionField) => existingOption[optionField] == readChoice.option[optionField]));
            optionId = sameOption ? sameOption.id : getUserId([columnMapping.options]);
            const storedOption = toStoredMappingOption({ id: optionId, ...readChoice.option }, classIdByLabel);
            if (!sameOption && readChoice.unmappedColumn) {
                columnMapping.options.push(storedOption);
            } else if (!sameOption) {
                addedColumnOptions[columnsKey] = (addedColumnOptions[columnsKey] || []).concat([storedOption]);
            }
        }
        optionIdByColumns[columnsKey] = optionId;
    });
    const chosenOptionIds = Object.values(optionIdByColumns);
    const isUserChoice = chosenOptionIds.some((chosenOptionId) => isUserMade({ id: chosenOptionId }));
    storedMapping.decision = {
        status: isUserChoice ? "replaced" : "retained",
        retained: {
            instance: {
                identifierColumns: identifierColumns,
                uriType: instance.uriType,
                prefixURI: readText(instance.prefixURI),
                suffixURI: readText(instance.suffixURI),
                labelColumn: instance.labelColumn || null,
            },
            optionIdByColumns: optionIdByColumns,
        },
    };
    if (Object.keys(addedColumnOptions).length > 0) {
        storedMapping.decision.addedColumnOptions = addedColumnOptions;
    }
    if (addedColumnMappings.length > 0) {
        storedMapping.decision.addedColumnMappings = addedColumnMappings;
    }
    const appliedSummary = "mapping of " + classLabel + " applied";
    return { summary: appliedSummary, entryLabel: classLabel };
}

export { mappingChangeNames, changeProposalMapping };
