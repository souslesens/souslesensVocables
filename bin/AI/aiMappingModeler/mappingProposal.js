import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import async from "async";
import { databaseModel } from "../../../model/databases.js";
import { getColumnProfile, getRepeatedValueRows, getSampleData } from "../../databases/dbConnector.js";
import { callVocablesFunction } from "../../remoteCodeRunner.js";
import { askKeyModel, semantizerModelId, getDatabaseAnalysis, readDatabaseSchema } from "./databaseAnalysis.js";
import { getProposalPhaseStep, saveStepProposedAgain } from "./masterData.js";
import { getClassStepViews, describeClassAnchors } from "./linksProposal.js";
import { getDecidedSemantizer, getMappedClasses, getTableOfColumn, getClassIds, getUserId, assignIds, isUserMade } from "./semantizerView.js";
import { getPreparedSource, getNotPreparedError } from "./sourcePreparation.js";
import { getSampleTexts } from "../ontologyFromDb/databaseDescription.js";

const currentDirectory = dirname(fileURLToPath(import.meta.url));
const mappingPromptPath = join(currentDirectory, "prompts/mapping_proposal.md");
// a column holding at most this many distinct values shows its most frequent ones: a code list is read on them
const codeListValueLimit = 50;
const frequentValueCount = 6;
const sampleRowCount = 5;
const parallelModelCallCount = 3;
// the kinds of mapping a column may take, as prompts/mapping_proposal.md lists them
const mappingKinds = ["existingProperty", "newProperty", "subclassPerValue", "individualPerValue", "implicitClass", "unmapped", "other"];
const uriTypes = ["fromLabel", "blankNode", "randomIdentifier"];
const dateRanges = ["xsd:date", "xsd:dateTime"];
const sqlDateTypeRegex = /date|timestamp/;
const uriSchemeRegex = /^https?:\/\//;
const trailingUriSeparatorRegex = /[#/]$/;
// the phases of the progress bar: the properties, the columns, the model
const mappingPhaseCount = 3;
const mappingChangeNames = ["apply_class_mapping", "undo_class_mapping"];

function readText(value) {
    const text = typeof value == "string" ? value.trim() : "";
    return text;
}

// the other classes one row of the table gives: a class sharing the table, the target of a foreign key of the table, an
// association read in columns of the table; [{ classLabel, via }]
function getRowResources(mappedClass, mappedClasses, links) {
    const rowResources = [];
    const addRowResource = function (classLabel, via) {
        if (classLabel == mappedClass.classLabel || rowResources.some((rowResource) => rowResource.classLabel == classLabel)) {
            return;
        }
        rowResources.push({ classLabel: classLabel, via: via });
    };
    mappedClasses.forEach(function (otherClass) {
        if (otherClass.table == mappedClass.table || otherClass.otherTables.includes(mappedClass.table)) {
            addRowResource(otherClass.classLabel, "read in the same table");
        }
    });
    links.forEach(function (link) {
        if (link.foreignKey?.table == mappedClass.table && link.fromClass == mappedClass.classLabel) {
            addRowResource(link.toClass, "foreign key " + link.foreignKey.columns.join(", "));
        }
        if (link.rowColumns && getTableOfColumn(link.rowColumns[0]) == mappedClass.table) {
            addRowResource(link.fromClass, "association read in " + link.rowColumns.join(", "));
        }
    });
    return rowResources;
}

// per column of the table, what the data shows of it: { column, type, rowCount, filledCount, distinctCount,
// frequentValues: [{ value, rowCount }], sampleValues }; the column and its type alone, isSchemaOnly, for a SQL schema file
async function readColumnEvidence(connection, clientDriver, tableName, tableColumns) {
    if (!connection) {
        const schemaOnlyEvidences = tableColumns.map((tableColumn) => ({ column: tableColumn.column_name, type: tableColumn.data_type, isSchemaOnly: true, frequentValues: [], sampleValues: [] }));
        return schemaOnlyEvidences;
    }
    const columnNames = tableColumns.map((tableColumn) => tableColumn.column_name);
    const profile = await getColumnProfile(connection, clientDriver, tableName, columnNames);
    const sampleRows = await getSampleData(connection, tableName, sampleRowCount, clientDriver);
    const columnEvidences = [];
    for (const tableColumn of tableColumns) {
        const columnProfile = profile.columnsByName[tableColumn.column_name];
        const sampleTexts = getSampleTexts(
            sampleRows.map((sampleRow) => ({ [tableColumn.column_name]: sampleRow[tableColumn.column_name] })),
            [tableColumn],
        );
        let frequentValues = [];
        if (columnProfile.distinctCount > 0 && columnProfile.distinctCount <= codeListValueLimit) {
            const repeatedValueRows = await getRepeatedValueRows(connection, clientDriver, tableName, tableColumn.column_name, frequentValueCount, 1);
            frequentValues = repeatedValueRows.map((repeatedValue) => ({ value: repeatedValue.value, rowCount: repeatedValue.rowCount }));
        }
        columnEvidences.push({
            column: tableColumn.column_name,
            type: tableColumn.data_type,
            rowCount: profile.rowCount,
            filledCount: columnProfile.filledCount,
            distinctCount: columnProfile.distinctCount,
            frequentValues: frequentValues,
            sampleValues: sampleTexts.filter((sampleText) => sampleText != "NULL"),
        });
    }
    return columnEvidences;
}

function describeColumnEvidence(columnEvidence) {
    if (columnEvidence.isSchemaOnly) {
        return "- " + columnEvidence.column + " (" + columnEvidence.type + "): no rows read, the source is a SQL schema file";
    }
    const frequentTexts = columnEvidence.frequentValues.map((frequentValue) => JSON.stringify(frequentValue.value) + " " + frequentValue.rowCount);
    const columnText =
        "- " +
        columnEvidence.column +
        " (" +
        columnEvidence.type +
        "): " +
        columnEvidence.filledCount +
        " of " +
        columnEvidence.rowCount +
        " rows filled, " +
        columnEvidence.distinctCount +
        " distinct" +
        (frequentTexts.length > 0 ? "; most frequent: " + frequentTexts.join(", ") : "") +
        (columnEvidence.sampleValues.length > 0 ? "; samples: " + columnEvidence.sampleValues.join(" | ") : "");
    return columnText;
}

// the datatype and annotation properties of the imported ontologies and of the vocabularies of base, by IRI:
// { propertyIri: { label, range, source } }
async function readAvailableProperties(preparedSource, userContext) {
    // the runner of the vocables code holds the vocabularies of base, as app_config.js does for the client
    const basicVocabularySources = Object.keys(globalThis.Config?.basicVocabularies || {});
    const modelSources = preparedSource.checkedOntologies.concat(basicVocabularySources);
    const ontologyModels = await callVocablesFunction("OntologyModels", "registerSourcesModel", [modelSources, {}], userContext);
    const propertyByIri = {};
    modelSources.forEach(function (modelSource) {
        const nonObjectProperties = ontologyModels[modelSource]?.nonObjectProperties || {};
        for (const [propertyIri, nonObjectProperty] of Object.entries(nonObjectProperties)) {
            propertyByIri[propertyIri] = propertyByIri[propertyIri] || { label: nonObjectProperty.label || propertyIri, range: nonObjectProperty.range || null, source: modelSource };
        }
    });
    // a vocabulary lists the properties of the vocabularies it uses too: a property is named by the one of its namespace.
    // The graphUris of the vocabularies differ from their namespaces by the scheme and the last separator
    for (const [propertyIri, property] of Object.entries(propertyByIri)) {
        const iriWithoutScheme = propertyIri.replace(uriSchemeRegex, "");
        const namespaceSource = basicVocabularySources.find(function (vocabularySource) {
            const graphUri = globalThis.Config.basicVocabularies[vocabularySource].graphUri;
            const graphUriWithoutScheme = graphUri.replace(uriSchemeRegex, "");
            const namespace = graphUriWithoutScheme.replace(trailingUriSeparatorRegex, "");
            const separatorAfterNamespace = iriWithoutScheme.charAt(namespace.length);
            return iriWithoutScheme.startsWith(namespace) && (separatorAfterNamespace == "#" || separatorAfterNamespace == "/");
        });
        property.source = namespaceSource || property.source;
    }
    return propertyByIri;
}

// one option of the answer, checked against the columns, the classes of the row and the properties; what does not fit
// stays, named in problem
function readMappingOption(answeredOption, classMapping, columnEvidences, propertyByIri) {
    const kind = mappingKinds.includes(answeredOption?.kind) ? answeredOption.kind : "other";
    const onClass = readText(answeredOption?.onClass) || classMapping.classLabel;
    const option = {
        kind: kind,
        propertyIri: null,
        propertyLabel: null,
        propertySource: null,
        newPropertyName: null,
        onClass: onClass,
        range: null,
        dateFormat: null,
        detail: readText(answeredOption?.detail),
        probability: Math.min(100, Math.max(0, Number(answeredOption?.probability) || 0)),
        problem: null,
    };
    const rowResourceLabels = classMapping.rowResources.map((rowResource) => rowResource.classLabel);
    const rowClassLabels = [classMapping.classLabel].concat(rowResourceLabels);
    if (!rowClassLabels.includes(onClass)) {
        option.problem = onClass + " is no class of the row";
    }
    if (kind == "existingProperty") {
        const propertyIri = readText(answeredOption.propertyIri);
        const property = propertyByIri[propertyIri];
        if (!property) {
            option.problem = propertyIri + " is no property of the ontologies";
        }
        option.propertyIri = propertyIri;
        option.propertyLabel = property ? property.label : propertyIri;
        option.propertySource = property ? property.source : null;
    }
    if (kind == "newProperty") {
        option.newPropertyName = readText(answeredOption.newPropertyName);
    }
    if (kind == "existingProperty" || kind == "newProperty") {
        option.range = readText(answeredOption.range) || "xsd:string";
        option.dateFormat = readText(answeredOption.dateFormat) || null;
        const isTextColumn = columnEvidences.some((columnEvidence) => !sqlDateTypeRegex.test(columnEvidence.type));
        if (dateRanges.includes(option.range) && isTextColumn && !option.dateFormat) {
            option.problem = "a date held as text needs its dateFormat";
        }
    }
    return option;
}

// the answer of the model for one class, each column of the table given once: a column the answer forgets is left unmapped
function readClassMapping(answer, classMapping, columnEvidences, propertyByIri) {
    const columnNames = columnEvidences.map((columnEvidence) => columnEvidence.column);
    const evidenceByColumn = {};
    columnEvidences.forEach((columnEvidence) => (evidenceByColumn[columnEvidence.column] = columnEvidence));
    const answeredInstance = answer?.instance || {};
    const answeredIdentifiers = Array.isArray(answeredInstance.identifierColumns) ? answeredInstance.identifierColumns.map(readText) : [];
    const labelColumn = readText(answeredInstance.labelColumn);
    classMapping.instance = {
        identifierColumns: answeredIdentifiers.filter((column) => columnNames.includes(column)),
        uriType: uriTypes.includes(answeredInstance.uriType) ? answeredInstance.uriType : "fromLabel",
        prefixURI: readText(answeredInstance.prefixURI),
        labelColumn: columnNames.includes(labelColumn) ? labelColumn : null,
        reason: readText(answeredInstance.reason),
    };
    const givenColumns = new Set();
    const answeredColumns = Array.isArray(answer?.columns) ? answer.columns : [];
    answeredColumns.forEach(function (answeredColumn) {
        const answeredNames = Array.isArray(answeredColumn?.columns) ? answeredColumn.columns.map(readText) : [];
        const columns = answeredNames.filter((column) => columnNames.includes(column) && !givenColumns.has(column));
        const answeredOptions = Array.isArray(answeredColumn?.options) ? answeredColumn.options : [];
        if (columns.length == 0 || answeredOptions.length == 0) {
            return;
        }
        columns.forEach((column) => givenColumns.add(column));
        const evidences = columns.map((column) => evidenceByColumn[column]);
        const options = answeredOptions.map((answeredOption) => readMappingOption(answeredOption, classMapping, evidences, propertyByIri));
        // the evidences are kept once per table, in computed.columnEvidences
        classMapping.columnMappings.push({ columns: columns, reason: readText(answeredColumn.reason), options: options });
    });
    const answeredUnmapped = Array.isArray(answer?.unmapped) ? answer.unmapped : [];
    answeredUnmapped.forEach(function (unmappedColumn) {
        const column = readText(unmappedColumn?.column);
        if (!columnNames.includes(column) || givenColumns.has(column)) {
            return;
        }
        givenColumns.add(column);
        classMapping.unmappedColumns.push({ column: column, reason: readText(unmappedColumn.reason) });
    });
    columnNames.forEach(function (column) {
        if (!givenColumns.has(column)) {
            classMapping.unmappedColumns.push({ column: column, reason: "not answered by the model" });
        }
    });
}

async function proposeClassMapping(classMapping, classAnchorText, domain, columnEvidences, propertiesText, propertyByIri) {
    const rowResourceLines = classMapping.rowResources.map((rowResource) => "- " + rowResource.classLabel + ", " + rowResource.via);
    const mappingPrompt =
        readFileSync(mappingPromptPath, "utf8") +
        "\n\n# Domain\n\n" +
        domain +
        "\n\n# Class\n\n" +
        (classAnchorText || classMapping.classLabel) +
        "\n\n# Table\n\n" +
        classMapping.table +
        (classMapping.identifierColumns.length > 0 ? ", identifier " + classMapping.identifierColumns.join(", ") : ", no identifier found") +
        (classMapping.otherTables.length > 0 ? "; the class is also in " + classMapping.otherTables.join(", ") : "") +
        "\n\n# Resources of the row\n\n" +
        (rowResourceLines.length > 0 ? rowResourceLines.join("\n") : "none") +
        "\n\n# Columns\n\n" +
        columnEvidences.map(describeColumnEvidence).join("\n") +
        "\n\n# Properties available\n\n" +
        propertiesText +
        "\n";
    const answer = await askKeyModel(mappingPrompt);
    if (answer.error) {
        classMapping.error = answer.error;
        return;
    }
    readClassMapping(answer.answer, classMapping, columnEvidences, propertyByIri);
}

// a mapping option as stored: the class it is on by id, its label kept when it names no class of steps 1 to 3
function toStoredMappingOption(option, classIdByLabel) {
    const onClassId = classIdByLabel[option.onClass];
    if (!onClassId) {
        return option;
    }
    const { onClass: _onClass, ...optionFields } = option;
    const storedOption = { ...optionFields, onClassId: onClassId };
    return storedOption;
}

// a class mapping the view names by class labels as aiProposals.mapping stores it: its class and the classes of its row
// by id, its options with an id
function toStoredClassMapping(classMapping, classIdByLabel) {
    const { classLabel, ...mappingFields } = classMapping;
    const columnMappings = classMapping.columnMappings.map(function (columnMapping) {
        const options = columnMapping.options.map((option) => toStoredMappingOption(option, classIdByLabel));
        assignIds(options, "o");
        return { ...columnMapping, options: options };
    });
    const storedMapping = {
        classId: classIdByLabel[classLabel],
        ...mappingFields,
        rowResources: classMapping.rowResources.map((rowResource) => ({ classId: classIdByLabel[rowResource.classLabel], via: rowResource.via })),
        columnMappings: columnMappings,
    };
    return storedMapping;
}

// { decidedSemantizer, droppedLinksText } or { error }, step 6 of the workflow: for each class of steps 1 to 3, how one
// row of its table gives one instance, then what each column becomes, among the kinds of mapping_proposal.md, rested on what
// the data shows. An implicit association gets no model call: one blank node per row of its table, no column of its own
async function generateMappingProposals(source, databaseId, userInfo, userSources, tellStep) {
    const decidedSemantizer = getDecidedSemantizer((await getDatabaseAnalysis(source, databaseId)).semantizer);
    const classStepViews = getClassStepViews(decidedSemantizer);
    if (classStepViews.error) {
        return classStepViews;
    }
    const orchestrationsView = decidedSemantizer.orchestrations;
    if (!orchestrationsView) {
        return { error: "the associations of this database are not proposed" };
    }
    const preparedSource = await getPreparedSource(source);
    if (!preparedSource) {
        return { error: getNotPreparedError(source) };
    }
    const { database, connection, schema, columnsByTable } = await readDatabaseSchema(source, databaseId, userInfo);
    const clientDriver = databaseModel.getClientDriver(database.driver);
    const classStepViewList = [classStepViews.masterData, classStepViews.coreReferenceData, orchestrationsView];
    const { mappedClasses } = getMappedClasses(classStepViews, orchestrationsView);
    const links = decidedSemantizer.links?.links || [];
    const classMappings = mappedClasses.map(function (mappedClass) {
        const primaryKey = decidedSemantizer.primaryKeys.find((candidateKey) => candidateKey.table == mappedClass.table);
        const classMapping = {
            classLabel: mappedClass.classLabel,
            table: mappedClass.table,
            otherTables: mappedClass.otherTables,
            isImplicit: mappedClass.isImplicit,
            identifierColumns: primaryKey && !mappedClass.isImplicit ? primaryKey.columns : [],
            rowResources: getRowResources(mappedClass, mappedClasses, links),
            instance: null,
            columnMappings: [],
            unmappedColumns: [],
        };
        if (mappedClass.isImplicit) {
            classMapping.instance = { identifierColumns: [], uriType: "blankNode", prefixURI: "", labelColumn: null, reason: "an implicit association: one per row of " + mappedClass.table };
        }
        return classMapping;
    });
    const tellPropertiesStep = getProposalPhaseStep(tellStep, 1, mappingPhaseCount);
    tellPropertiesStep("reading the properties of the ontologies and of the vocabularies of base");
    const propertyByIri = await readAvailableProperties(preparedSource, { user: userInfo, userSources: userSources });
    const propertyLines = Object.entries(propertyByIri).map(
        ([propertyIri, property]) => "- <" + propertyIri + "> " + property.label + (property.range ? ", range " + property.range : "") + ", in " + property.source,
    );
    const propertiesText = propertyLines.join("\n");
    const tellColumnsStep = getProposalPhaseStep(tellStep, 2, mappingPhaseCount);
    const columnEvidencesByTable = {};
    classMappings.forEach(function (classMapping) {
        if (!columnsByTable[classMapping.table]) {
            classMapping.error = "no table " + classMapping.table + " in the database";
        }
    });
    const modelledMappings = classMappings.filter((classMapping) => !classMapping.isImplicit && !classMapping.error);
    for (const [mappingIndex, classMapping] of modelledMappings.entries()) {
        tellColumnsStep("reading the columns of " + classMapping.table + ", table " + (mappingIndex + 1) + "/" + modelledMappings.length);
        if (!columnEvidencesByTable[classMapping.table]) {
            columnEvidencesByTable[classMapping.table] = await readColumnEvidence(connection, clientDriver, classMapping.table, columnsByTable[classMapping.table]);
        }
    }
    const classAnchors = describeClassAnchors(classStepViewList);
    const tellModelStep = getProposalPhaseStep(tellStep, 3, mappingPhaseCount);
    let answeredCount = 0;
    tellModelStep("the model maps the columns of " + modelledMappings.length + " classes, about a minute each, three at a time");
    await async.eachLimit(modelledMappings, parallelModelCallCount, async function (classMapping) {
        await proposeClassMapping(
            classMapping,
            classAnchors.anchorTexts[classMapping.classLabel],
            classStepViews.masterData.domain,
            columnEvidencesByTable[classMapping.table],
            propertiesText,
            propertyByIri,
        );
        answeredCount++;
        tellModelStep("the model mapped " + answeredCount + "/" + modelledMappings.length + " classes, the last " + classMapping.classLabel);
    });
    const classIdByLabel = getClassIds(decidedSemantizer).classIdByLabel;
    const storedClassMappings = classMappings.map((classMapping) => toStoredClassMapping(classMapping, classIdByLabel));
    const mappingProposal = { classMappings: storedClassMappings, model: semantizerModelId, proposedAt: new Date().toISOString() };
    const proposedAgain = await saveStepProposedAgain(source, databaseId, "mapping", mappingProposal, schema, { columnEvidences: columnEvidencesByTable });
    return proposedAgain;
}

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

export { generateMappingProposals, changeProposalMapping, mappingChangeNames, readAvailableProperties };
