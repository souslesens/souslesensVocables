import common from "../../shared/common.js";
import Export from "../../shared/export.js";
import OntologyModels from "../../shared/ontologyModels.js";
import Sparql_common from "../../sparqlProxies/sparql_common.js";
import Sparql_generic from "../../sparqlProxies/sparql_generic.js";
import Sparql_proxy from "../../sparqlProxies/sparql_proxy.js";
import Lineage_createResource from "../lineage/lineage_createResource.js";
import MappingColumnsGraph from "../mappingModeler/mappingColumnsGraph.js";
import AIMappingColumnsGraph from "../aiMappingModeler/aiMappingColumnsGraph.js";
import AIColumnClassSuggestion from "../aiMappingModeler/aiColumnClassSuggestion.js";
import Semantizer from "./semantizer.js";
import Semantizer_DataInput from "./semantizer_DataInput.js";
import Semantizer_Classes from "./semantizer_Classes.js";
import Semantizer_Relations from "./semantizer_Relations.js";
import Semantizer_Mapping from "./semantizer_Mapping.js";

/**
 * Step 7 of Semantizer: builds the whole mapping of the database from the steps 1 to 6, by code only.
 * A choice the user took is used, else the option of the AI of highest probability. The classes and datatype properties
 * the AI invented are written in the source, then the mapping of MappingModeler is replaced, exported first.
 * @module Semantizer_MappingBuild
 */
var Semantizer_MappingBuild = (function () {
    var self = {};

    self.showBuildPanel = function () {
        Semantizer.clearStepGraph();
        var buildPanel = $("<div class='semantizer-panel'>");
        buildPanel.append(
            $("<div class='semantizer-note'>").append(
                $("<div>").text("- Your choices first, else the most probable option of the AI"),
                $("<div>").text("- The classes and properties the AI invented are created in the source"),
                $("<div>").text("- The mapping of MappingModeler is replaced, exported before"),
            ),
        );
        if (Semantizer.databaseSources[Semantizer.currentDatabaseId].schemaFile) {
            buildPanel.append($("<div class='semantizer-note'>").text("The source is a SQL schema file: the mapping is built, but no triple can be generated until it reads a database."));
        }
        var buildButton = $("<button type='button' class='slsv-button-1'>").text("Build the mapping");
        buildButton.on("click", function () {
            buildButton.prop("disabled", true);
            self.buildMapping(function (error, buildReport) {
                buildButton.prop("disabled", false);
                if (error) {
                    return MainController.errorAlert(error);
                }
                if (buildReport) {
                    self.showBuildReport(buildReport);
                }
            });
        });
        buildPanel.append(buildButton, $("<div id='semantizer_buildReport'>"));
        $("#semantizer_helpPanel").empty().append(buildPanel);
    };

    // { option, isDecided } of a relation of step 4: among the options whose superclass assumptions hold in the class plan,
    // the one decided, else the most probable; null when none fits. The ontology step and the build step both call it
    self.getRelationPropertyChoice = function (relation, classPlan) {
        var fittingOptions = (relation.propertyOptions || []).filter(function (propertyOption) {
            var isFitting = Semantizer_Relations.getPropertyOptionAssumptions(propertyOption).every(function (assumption) {
                var plannedClass = classPlan[assumption.class];
                return !plannedClass || plannedClass.superClassLabel == assumption.superClass;
            });
            return isFitting;
        });
        var decidedOption = relation.decision ? fittingOptions.find((propertyOption) => propertyOption.propertyIri == relation.decision.propertyIri) : null;
        var chosenOption = decidedOption || self.getMostProbableOption(fittingOptions, (propertyOption) => propertyOption.propertyIri);
        if (!chosenOption) {
            return null;
        }
        var propertyChoice = { option: chosenOption, isDecided: Boolean(decidedOption) };
        return propertyChoice;
    };

    // callback(error, buildReport); no report when the user keeps the mapping in place
    self.buildMapping = function (callback) {
        var decidedSemantizer = Semantizer.decidedSemantizer;
        var source = Semantizer.currentSource;
        if (!decidedSemantizer.mapping) {
            return callback("Propose the mapping of step 6 first");
        }
        var buildReport = { createdResourceLabels: [], mostProbableOptionLines: [], notBuiltLines: [] };
        var classPlan = self.getClassPlan(decidedSemantizer, buildReport);
        var mappingModelerFile = null;
        var isMappingKept = false;
        var resourceIriByLabel = {};
        async.series(
            [
                function (callbackSeries) {
                    Semantizer_DataInput.readMappingFile(function (error, mappingFile) {
                        if (error) {
                            return callbackSeries(error);
                        }
                        mappingModelerFile = mappingFile;
                        callbackSeries();
                    });
                },
                function (callbackSeries) {
                    var savedNodeCount = mappingModelerFile.nodes ? mappingModelerFile.nodes.length : 0;
                    if (savedNodeCount == 0) {
                        return callbackSeries();
                    }
                    var fileName = Semantizer_DataInput.getMappingFileName();
                    var replaceConfirmText =
                        "The mapping of " + source + " already holds " + savedNodeCount + " nodes: building replaces them.\nIt is exported first to your downloads as " + fileName + ".\nGo on?";
                    isMappingKept = !confirm(replaceConfirmText);
                    if (isMappingKept) {
                        return callbackSeries();
                    }
                    Export.downloadJSON(mappingModelerFile, fileName);
                    UI.message("Former mapping exported as " + fileName);
                    callbackSeries();
                },
                function (callbackSeries) {
                    if (isMappingKept) {
                        return callbackSeries();
                    }
                    self.writeNewResources(source, classPlan, decidedSemantizer.mapping, buildReport, function (error, iriByLabel) {
                        if (error) {
                            return callbackSeries(error);
                        }
                        resourceIriByLabel = iriByLabel;
                        callbackSeries();
                    });
                },
                function (callbackSeries) {
                    if (isMappingKept) {
                        return callbackSeries();
                    }
                    var mappingGraph = self.getMappingGraph(decidedSemantizer, classPlan, resourceIriByLabel, buildReport);
                    mappingModelerFile.nodes = mappingGraph.nodes;
                    mappingModelerFile.edges = mappingGraph.edges;
                    // MappingModeler lays out a graph without positions in levels
                    mappingModelerFile.positions = {};
                    buildReport.nodeCount = mappingGraph.nodes.length;
                    buildReport.edgeCount = mappingGraph.edges.length;
                    $.ajax({
                        type: "POST",
                        url: Config.apiUrl + "/data/file",
                        data: { dir: "graphs/", fileName: Semantizer_DataInput.getMappingFileName(), data: JSON.stringify(mappingModelerFile, null, 2) },
                        dataType: "json",
                        success: function () {
                            callbackSeries();
                        },
                        error: function (saveError) {
                            callbackSeries("Mapping not saved: " + AIColumnClassSuggestion.getErrorText(saveError));
                        },
                    });
                },
            ],
            function (error) {
                if (error) {
                    // what was written in the source stays there, a build run again reuses it
                    var createdText = buildReport.createdResourceLabels.length > 0 ? "\nAlready created in the source: " + buildReport.createdResourceLabels.join(", ") : "";
                    return callback(error + createdText);
                }
                if (isMappingKept) {
                    return callback(null, null);
                }
                callback(null, buildReport);
            },
        );
    };

    // the option of highest probability; equal ones are told apart by getTieBreakValue, never by the order of the answer
    self.getMostProbableOption = function (options, getTieBreakValue) {
        var mostProbableOption = null;
        options.forEach(function (option) {
            var isMoreProbable = !mostProbableOption || option.probability > mostProbableOption.probability;
            var isEquallyProbable = Boolean(mostProbableOption) && option.probability == mostProbableOption.probability;
            if (isMoreProbable || (isEquallyProbable && getTieBreakValue(option) < getTieBreakValue(mostProbableOption))) {
                mostProbableOption = option;
            }
        });
        return mostProbableOption;
    };

    // one class per class label of steps 1 to 3, several proposal items may hold the same: { classLabel: { classIri, classSource } }
    // for an existing class, { classIri: null, superClassIriOrLabel, superClassLabel, superClassSource, definition } for a class
    // to create. The local classes the user added come too, as new classes
    self.getClassPlan = function (decidedSemantizer, stepReport) {
        var classPlan = {};
        Semantizer.classStepAiProposalsKeys.forEach(function (stepName) {
            var stepProposals = decidedSemantizer[stepName];
            if (!stepProposals) {
                return;
            }
            (stepProposals.localClasses || []).forEach(function (localClass) {
                classPlan[localClass.label] = {
                    classIri: null,
                    superClassIriOrLabel: localClass.superClassId,
                    superClassLabel: localClass.superClassLabel,
                    superClassSource: localClass.superClassSource,
                    definition: localClass.definition,
                };
            });
            Semantizer.getStepItems(stepProposals).forEach(function (proposalItem) {
                var classification = Semantizer_Classes.getReadingClassification(proposalItem);
                var classLabel = Semantizer_Classes.getDecidedClassLabel(proposalItem);
                if (classPlan[classLabel]) {
                    return;
                }
                if (classification.classKind == "existingClass") {
                    classPlan[classLabel] = { classIri: classification.classId, classSource: classification.classSource };
                    return;
                }
                if (classification.classKind != "newClass") {
                    stepReport.notBuiltLines.push(classLabel + ": not classified");
                    return;
                }
                var decision = proposalItem.decision || {};
                var reading = Semantizer_Classes.getDecidedReading(proposalItem);
                var parentOptions = classification.parentOptions || [];
                var superClassOption = decision.superClassId ? parentOptions.find((parentOption) => parentOption.parentId == decision.superClassId) : null;
                if (!superClassOption) {
                    superClassOption = self.getMostProbableOption(parentOptions, (parentOption) => parentOption.parentId);
                    if (!superClassOption) {
                        stepReport.notBuiltLines.push(classLabel + ": no superclass");
                        return;
                    }
                    stepReport.mostProbableOptionLines.push(classLabel + ": subclass of " + superClassOption.parentLabel + " (" + superClassOption.probability + " %)");
                }
                var definition = (reading && reading.definition) || proposalItem.definition;
                classPlan[classLabel] = {
                    classIri: null,
                    superClassIriOrLabel: superClassOption.parentId,
                    superClassLabel: superClassOption.parentLabel,
                    superClassSource: superClassOption.parentSource,
                    definition: definition,
                };
            });
        });
        return classPlan;
    };

    // the classes and datatype properties to create, a class after its superclass when that one is created too; a resource
    // of the source of the same type already holding the label is reused, so a build run again creates nothing twice
    self.writeNewResources = function (source, classPlan, mappingProposals, buildReport, callback) {
        var classLabels = Object.keys(classPlan);
        var newClassLabels = classLabels.filter((classLabel) => !classPlan[classLabel].classIri);
        var classDepthByLabel = {};
        newClassLabels.forEach(function (classLabel) {
            var classDepth = 0;
            var plannedSuperClass = classPlan[classPlan[classLabel].superClassIriOrLabel];
            while (plannedSuperClass && classDepth < newClassLabels.length) {
                classDepth++;
                plannedSuperClass = classPlan[plannedSuperClass.superClassIriOrLabel];
            }
            classDepthByLabel[classLabel] = classDepth;
        });
        newClassLabels.sort((classLabel, otherClassLabel) => classDepthByLabel[classLabel] - classDepthByLabel[otherClassLabel] || classLabel.localeCompare(otherClassLabel));
        var rangeByNewPropertyName = {};
        // the ontology step writes the classes before any mapping is proposed
        var classMappings = mappingProposals ? mappingProposals.classMappings : [];
        classMappings.forEach(function (classMapping) {
            classMapping.columnMappings.forEach(function (columnMapping) {
                var option = self.getChosenColumnOption(columnMapping);
                if (option && option.kind == "newProperty" && option.newPropertyName) {
                    rangeByNewPropertyName[option.newPropertyName] = option.range;
                }
            });
        });
        var plannedResources = [];
        newClassLabels.forEach((classLabel) => plannedResources.push({ label: classLabel, resourceType: "owl:Class" }));
        Object.keys(rangeByNewPropertyName).forEach((propertyName) => plannedResources.push({ label: propertyName, resourceType: "owl:DatatypeProperty" }));

        var resourceIriByLabel = {};
        var fromStr = Sparql_common.getFromStr(source, false, true);
        var query =
            "PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#> PREFIX owl: <http://www.w3.org/2002/07/owl#> " +
            "SELECT ?resource ?type ?label " +
            fromStr +
            " WHERE { ?resource rdf:type ?type . ?resource rdfs:label ?label . FILTER (?type IN (owl:Class, owl:DatatypeProperty)) }";
        var url = Config.sources[source].sparql_server.url + "?format=json&query=";
        Sparql_proxy.querySPARQL_GET_proxy(url, query, "", { source: source }, function (error, result) {
            if (error) {
                return callback(error);
            }
            // by type and lowercased label; two resources of one label keep the smallest IRI, whatever the row order
            var sourceIriByTypedLabel = {};
            result.results.bindings.forEach(function (binding) {
                var typedLabel = binding.type.value + " " + binding.label.value.toLowerCase();
                var knownIri = sourceIriByTypedLabel[typedLabel];
                if (!knownIri || binding.resource.value < knownIri) {
                    sourceIriByTypedLabel[typedLabel] = binding.resource.value;
                }
            });
            async.eachSeries(
                plannedResources,
                function (plannedResource, callbackEach) {
                    var resourceTypeIri = Sparql_common.getUriFromPrefixedName(plannedResource.resourceType);
                    var existingIri = sourceIriByTypedLabel[resourceTypeIri + " " + plannedResource.label.toLowerCase()];
                    if (existingIri) {
                        resourceIriByLabel[plannedResource.label] = existingIri;
                        return callbackEach();
                    }
                    if (plannedResource.resourceType == "owl:Class") {
                        var plannedClass = classPlan[plannedResource.label];
                        var superClassIri = resourceIriByLabel[plannedClass.superClassIriOrLabel] || plannedClass.superClassIriOrLabel;
                        // the predicate given keeps getResourceTriples from reading one left in a dialog of Lineage
                        var classTriples = Lineage_createResource.getResourceTriples(source, "owl:Class", null, plannedResource.label, superClassIri, "rdf:type", "owl:Class");
                        if (plannedClass.definition) {
                            // triplesObjectToString reads the part after @ as the language of the literal
                            classTriples.push({ subject: classTriples[0].subject, predicate: "skos:definition", object: Sparql_common.formatStringForTriple(plannedClass.definition) + "@en" });
                        }
                        return Lineage_createResource.writeResource(source, classTriples, function (error, createdIri) {
                            self.registerWrittenResource(error, createdIri, plannedResource, resourceIriByLabel, buildReport, callbackEach);
                        });
                    }
                    // written as createResource_bot writes a datatype property
                    var propertyIri = common.getURI(plannedResource.label, source, "fromLabel");
                    var propertyRange = rangeByNewPropertyName[plannedResource.label] || "xsd:string";
                    var propertyTriples = [
                        { subject: propertyIri, predicate: "rdf:type", object: "owl:DatatypeProperty" },
                        { subject: propertyIri, predicate: "rdfs:label", object: Sparql_common.formatStringForTriple(plannedResource.label) },
                        { subject: propertyIri, predicate: "rdfs:range", object: propertyRange },
                    ];
                    Sparql_generic.insertTriples(source, propertyTriples, null, function (error) {
                        if (error) {
                            return self.registerWrittenResource(error, null, plannedResource, resourceIriByLabel, buildReport, callbackEach);
                        }
                        var addedModelProperties = { nonObjectProperties: { [propertyIri]: { id: propertyIri, label: plannedResource.label, range: propertyRange } } };
                        OntologyModels.updateModel(source, addedModelProperties, {}, function (error) {
                            self.registerWrittenResource(error, propertyIri, plannedResource, resourceIriByLabel, buildReport, callbackEach);
                        });
                    });
                },
                function (error) {
                    callback(error, resourceIriByLabel);
                },
            );
        });
    };

    // ends the eachSeries step of writeNewResources: the IRI kept for the next resources, the label reported or leading the error
    self.registerWrittenResource = function (error, createdIri, plannedResource, resourceIriByLabel, buildReport, callbackEach) {
        if (error) {
            return callbackEach(plannedResource.label + ": " + AIColumnClassSuggestion.getErrorText(error));
        }
        resourceIriByLabel[plannedResource.label] = createdIri;
        buildReport.createdResourceLabels.push(plannedResource.label);
        callbackEach();
    };

    // the IRI of a class of the plan once writeNewResources gave the new ones theirs, null for a class out of the plan
    self.getPlannedClassIri = function (classPlan, resourceIriByLabel, classLabel) {
        var plannedClass = classPlan[classLabel];
        if (!plannedClass) {
            return null;
        }
        var classIri = plannedClass.classIri || resourceIriByLabel[classLabel] || null;
        return classIri;
    };

    // the option the user applied on the card of step 6, else the most probable one
    self.getChosenColumnOption = function (columnMapping) {
        var decidedOption = columnMapping.decision ? columnMapping.options.find((option) => option.id == columnMapping.decision.optionId) : null;
        if (decidedOption) {
            return decidedOption;
        }
        var mostProbableOption = self.getMostProbableOption(columnMapping.options, (option) => option.kind + " " + (option.propertyIri || option.newPropertyName || ""));
        return mostProbableOption;
    };

    // the instance applied on the card of step 6, else the one of the AI
    self.getChosenInstance = function (classMapping) {
        var instance = classMapping.decision ? classMapping.decision.instance : classMapping.instance;
        return instance;
    };

    // the nodes and edges of MappingModeler: per class of step 6 a table, the column of its identifier typed by the class,
    // its value columns as datatype properties of that column; the relations of step 4 as object property edges between
    // the identifier columns. A class read in another table than its own takes there the column of the same values, marked
    // definedInColumn by its identifier column so both give one URI
    self.getMappingGraph = function (decidedSemantizer, classPlan, resourceIriByLabel, buildReport) {
        var classMappings = decidedSemantizer.mapping.classMappings;
        var mappedPropertyKinds = ["existingProperty", "newProperty"];
        var mappingGraph = { nodes: [], edges: [] };
        // by label: two labels may share the IRI of one existing class, and the nodes written to the mapping file carry no label
        var identifierNodeByClassLabel = {};
        var columnsByTable = {};
        // the graph being built with what its column and class nodes are read from
        var mappingGraphBuild = {
            mappingGraph: mappingGraph,
            identifierNodeByClassLabel: identifierNodeByClassLabel,
            columnsByTable: columnsByTable,
            foreignKeys: decidedSemantizer.foreignKeys || [],
            classPlan: classPlan,
            resourceIriByLabel: resourceIriByLabel,
        };

        classMappings.forEach(function (classMapping) {
            var instance = self.getChosenInstance(classMapping);
            var columns = instance ? instance.identifierColumns.slice() : [];
            classMapping.columnMappings.forEach((columnMapping) => columnMapping.columns.forEach((column) => columns.push(column)));
            classMapping.unmappedColumns.forEach((unmappedColumn) => columns.push(unmappedColumn.column));
            columnsByTable[classMapping.table] = (columnsByTable[classMapping.table] || []).concat(columns);
        });

        // the identifier columns first: the value columns and the relations of a class may sit on the identifier of another
        classMappings.forEach(function (classMapping) {
            var classLabel = classMapping.classLabel;
            if (!self.getPlannedClassIri(classPlan, resourceIriByLabel, classLabel)) {
                buildReport.notBuiltLines.push(classLabel + ": its class is not built");
                return;
            }
            var instance = self.getChosenInstance(classMapping);
            if (!instance) {
                buildReport.notBuiltLines.push(classLabel + ": no instance proposed in step 6");
                return;
            }
            if (!classMapping.decision) {
                buildReport.mostProbableOptionLines.push(classLabel + ": mapping of step 6 not applied, the options of the AI taken");
            }
            var identifierColumns = instance.identifierColumns;
            if (identifierColumns.length > 1) {
                var leftOutColumns = identifierColumns.slice(1);
                buildReport.notBuiltLines.push(classLabel + ": URI from " + identifierColumns[0] + " only, " + leftOutColumns.join(", ") + " left out");
            }
            var identifierColumn = identifierColumns[0];
            var columnNodeFields = { uriType: instance.uriType, prefixURI: instance.prefixURI || "", baseURI: "", rdfType: "owl:NamedIndividual", isMainColumn: true, otherPredicates: [] };
            if (instance.labelColumn) {
                columnNodeFields.rdfsLabel = instance.labelColumn;
            }
            var nodeType = identifierColumn ? "Column" : "VirtualColumn";
            var identifierNodeColumn = identifierColumn || classLabel;
            if (self.getColumnNode(mappingGraph, classMapping.table, identifierNodeColumn)) {
                buildReport.notBuiltLines.push(classLabel + ": " + classMapping.table + "." + identifierNodeColumn + " already gives another class");
                return;
            }
            identifierNodeByClassLabel[classLabel] = self.addColumnNodeTypedByClass(mappingGraphBuild, classMapping.table, identifierNodeColumn, nodeType, classLabel, columnNodeFields);
        });

        classMappings.forEach(function (classMapping) {
            if (!identifierNodeByClassLabel[classMapping.classLabel]) {
                return;
            }
            classMapping.columnMappings.forEach(function (columnMapping) {
                var option = self.getChosenColumnOption(columnMapping);
                var columnsText = classMapping.table + "." + columnMapping.columns.join(", ");
                if (!option || option.kind == "unmapped") {
                    return;
                }
                if (!mappedPropertyKinds.includes(option.kind)) {
                    buildReport.notBuiltLines.push(columnsText + ": " + Semantizer_Mapping.labelByMappingKind[option.kind] + ", to map by hand");
                    return;
                }
                var propertyIri = option.kind == "existingProperty" ? option.propertyIri : resourceIriByLabel[option.newPropertyName];
                if (!propertyIri) {
                    buildReport.notBuiltLines.push(columnsText + ": no property");
                    return;
                }
                var subjectColumn = self.getClassColumn(mappingGraphBuild, option.onClass, classMapping.table);
                if (!subjectColumn) {
                    buildReport.notBuiltLines.push(columnsText + ": no column of " + option.onClass + " in the table");
                    return;
                }
                var subjectNode = self.getOrAddClassColumnNode(mappingGraphBuild, option.onClass, classMapping.table, subjectColumn);
                // two classes of one table may map the same column the same way
                columnMapping.columns.forEach(function (column) {
                    var isAlreadyMapped = subjectNode.data.otherPredicates.some((otherPredicate) => otherPredicate.property == propertyIri && otherPredicate.object == column);
                    if (!isAlreadyMapped) {
                        subjectNode.data.otherPredicates.push({ property: propertyIri, object: column, range: option.range, dateFormat: option.dateFormat });
                    }
                });
            });
        });

        var relations = Semantizer_Relations.getRelations(decidedSemantizer);
        relations.forEach(function (relation) {
            var relationText = Semantizer_Relations.getRelationLabel(relation);
            var propertyChoice = self.getRelationPropertyChoice(relation, classPlan);
            if (!propertyChoice) {
                buildReport.notBuiltLines.push(relationText + ": no property");
                return;
            }
            var propertyOption = propertyChoice.option;
            var foreignKey = relation.foreignKey;
            if (foreignKey && foreignKey.columns.length > 1) {
                buildReport.notBuiltLines.push(relationText + ": key of " + foreignKey.columns.length + " columns");
                return;
            }
            var table = foreignKey ? foreignKey.table : relation.sameRowTable;
            if (!table) {
                var [rowColumnTable] = relation.rowColumns[0].split(".");
                table = rowColumnTable;
            }
            var toColumn = null;
            if (foreignKey) {
                var toClassIdentifierNode = identifierNodeByClassLabel[relation.toClass];
                var isReferencingIdentifier = Boolean(toClassIdentifierNode) && toClassIdentifierNode.data.id == foreignKey.referencedColumns[0];
                if (!isReferencingIdentifier) {
                    buildReport.notBuiltLines.push(relationText + ": " + foreignKey.referencedTable + "." + foreignKey.referencedColumns[0] + " is not the identifier of " + relation.toClass);
                    return;
                }
                toColumn = foreignKey.columns[0];
            } else {
                toColumn = self.getClassColumn(mappingGraphBuild, relation.toClass, table);
            }
            var fromColumn = self.getClassColumn(mappingGraphBuild, relation.fromClass, table);
            if (!fromColumn || !toColumn) {
                buildReport.notBuiltLines.push(relationText + ": no column of " + (fromColumn ? relation.toClass : relation.fromClass) + " in " + table);
                return;
            }
            if (!propertyChoice.isDecided) {
                buildReport.mostProbableOptionLines.push(relationText + ": " + propertyOption.propertyLabel + " (" + propertyOption.probability + " %)");
            }
            var fromNode = self.getOrAddClassColumnNode(mappingGraphBuild, relation.fromClass, table, fromColumn);
            var toNode = self.getOrAddClassColumnNode(mappingGraphBuild, relation.toClass, table, toColumn);
            var subjectNode = propertyOption.inverse ? toNode : fromNode;
            var objectNode = propertyOption.inverse ? fromNode : toNode;
            // the same relation proposed twice, from two keys of one table, is drawn once
            var isPropertyEdgeDrawn = mappingGraph.edges.some((edge) => edge.from == subjectNode.id && edge.to == objectNode.id && edge.data && edge.data.id == propertyOption.propertyIri);
            if (isPropertyEdgeDrawn) {
                return;
            }
            var edge = MappingColumnsGraph.getVisjsObjectPropertyEdge(
                subjectNode.id,
                objectNode.id,
                propertyOption.propertyLabel,
                "arrow",
                { source: propertyOption.propertySource },
                propertyOption.propertyIri,
            );
            self.addMappingEdge(mappingGraph, edge);
        });
        return mappingGraph;
    };

    self.addMappingNodeOnce = function (mappingGraph, node) {
        if (mappingGraph.nodes.some((addedNode) => addedNode.id == node.id)) {
            return;
        }
        mappingGraph.nodes.push(node);
    };

    self.addMappingEdge = function (mappingGraph, edge) {
        // the length of the random edge ids MappingModeler gives
        var edgeIdLength = 5;
        edge.id = common.getRandomHexaId(edgeIdLength);
        mappingGraph.edges.push(edge);
    };

    // a column node of a table typed by its class; the callers check no node holds this table and column yet
    self.addColumnNodeTypedByClass = function (mappingGraphBuild, table, column, nodeType, classLabel, columnNodeFields) {
        // the edge MappingModeler draws from a table to its columns
        var tableToColumnEdgeColor = "#8f8a8c";
        // the length of the random column node ids MappingModeler gives
        var columnNodeIdLength = 8;
        var mappingGraph = mappingGraphBuild.mappingGraph;
        var columnLegendItem = Semantizer_Classes.getMappingGraphLegendItem(nodeType == "VirtualColumn" ? "VirtualColumn" : "Column");
        var classLegendItem = Semantizer_Classes.getMappingGraphLegendItem("Class");
        var columnNode = {
            id: common.getRandomHexaId(columnNodeIdLength),
            label: column,
            shape: columnLegendItem.shape,
            color: columnLegendItem.color,
            level: 2,
            data: { id: column, label: column, type: nodeType, dataTable: table, datasource: Semantizer.currentDatabaseId },
        };
        Object.keys(columnNodeFields).forEach((fieldName) => (columnNode.data[fieldName] = columnNodeFields[fieldName]));
        self.addMappingNodeOnce(mappingGraph, MappingColumnsGraph.getVisjsTableNode(table));
        self.addMappingNodeOnce(mappingGraph, columnNode);
        self.addMappingEdge(mappingGraph, { from: table, to: columnNode.id, color: tableToColumnEdgeColor });
        var classIri = self.getPlannedClassIri(mappingGraphBuild.classPlan, mappingGraphBuild.resourceIriByLabel, classLabel);
        var classSource = mappingGraphBuild.classPlan[classLabel].classSource || Semantizer.currentSource;
        self.addMappingNodeOnce(mappingGraph, {
            id: classIri,
            label: classLabel,
            shape: classLegendItem.shape,
            color: classLegendItem.color,
            level: 3,
            data: { id: classIri, label: classLabel, type: "Class", source: classSource },
        });
        mappingGraph.edges.push(AIMappingColumnsGraph.getClassEdge(columnNode.id, classIri, "", "rdf:type"));
        return columnNode;
    };

    // the column giving the URI of a class in a table: its identifier column, else the column of the table holding the
    // same values, by name or by the one foreign key detected on the identifier; null when none, or two keys, give it
    self.getClassColumn = function (mappingGraphBuild, classLabel, table) {
        var identifierNode = mappingGraphBuild.identifierNodeByClassLabel[classLabel];
        if (!identifierNode) {
            return null;
        }
        var identifierColumn = identifierNode.data.id;
        if (identifierNode.data.dataTable == table) {
            return identifierColumn;
        }
        // a blank node per row exists only in its own table
        if (identifierNode.data.type != "Column") {
            return null;
        }
        var tableColumns = mappingGraphBuild.columnsByTable[table];
        if (tableColumns && tableColumns.includes(identifierColumn)) {
            return identifierColumn;
        }
        var referencingForeignKeys = mappingGraphBuild.foreignKeys.filter(
            (foreignKey) => foreignKey.table == table && foreignKey.referencedTable == identifierNode.data.dataTable && foreignKey.referencedColumn == identifierColumn,
        );
        var referencingColumn = referencingForeignKeys.length == 1 ? referencingForeignKeys[0].column : null;
        return referencingColumn;
    };

    // the node of a class on a column of a table: its identifier node, the one already there, else a new column of the same
    // values as its identifier
    self.getOrAddClassColumnNode = function (mappingGraphBuild, classLabel, table, column) {
        var identifierNode = mappingGraphBuild.identifierNodeByClassLabel[classLabel];
        if (identifierNode.data.dataTable == table && identifierNode.data.id == column) {
            return identifierNode;
        }
        var existingNode = self.getColumnNode(mappingGraphBuild.mappingGraph, table, column);
        if (existingNode) {
            return existingNode;
        }
        var sameValuesColumnNode = self.addColumnNodeTypedByClass(mappingGraphBuild, table, column, "Column", classLabel, {
            uriType: identifierNode.data.uriType,
            prefixURI: identifierNode.data.prefixURI,
            definedInColumn: identifierNode.id,
            otherPredicates: [],
        });
        return sameValuesColumnNode;
    };

    // the column node of a table, its table node aside
    self.getColumnNode = function (mappingGraph, table, column) {
        var columnNode = mappingGraph.nodes.find((node) => node.data.type != "Table" && node.data.dataTable == table && node.data.id == column) || null;
        return columnNode;
    };

    self.showBuildReport = function (buildReport) {
        var reportDiv = $("#semantizer_buildReport").empty();
        var builtText =
            "Mapping built: " + buildReport.nodeCount + " nodes, " + buildReport.edgeCount + " edges, " + buildReport.createdResourceLabels.length + " classes and properties created in the source.";
        reportDiv.append($("<div>").text(builtText));
        var reportLists = [
            { title: "Most probable option taken", lines: buildReport.mostProbableOptionLines },
            { title: "To do by hand in MappingModeler", lines: buildReport.notBuiltLines },
        ];
        self.appendReportLists(reportDiv, reportLists);
        var openMappingModelerButton = $("<button type='button' class='slsv-button-1'>").text("Open in MappingModeler");
        openMappingModelerButton.on("click", function () {
            MainController.onToolSelect("MappingModeler");
        });
        reportDiv.append(openMappingModelerButton);
    };

    // each { title, lines } as a folded list, skipped when empty
    self.appendReportLists = function (reportContainer, reportLists) {
        reportLists.forEach(function (reportList) {
            if (reportList.lines.length == 0) {
                return;
            }
            var listDetails = $("<details>").append($("<summary>").text(reportList.title + " (" + reportList.lines.length + ")"));
            reportList.lines.forEach((line) => listDetails.append($("<div>").text("- " + line)));
            reportContainer.append(listDetails);
        });
    };

    return self;
})();

export default Semantizer_MappingBuild;
window.Semantizer_MappingBuild = Semantizer_MappingBuild;
