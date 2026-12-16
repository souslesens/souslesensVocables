import common from "../../shared/common.js";
import VisjsGraphClass from "../../graph/VisjsGraphClass.js";
import Export from "../../shared/export.js";
import OntologyModels from "../../shared/ontologyModels.js";
import Sparql_common from "../../sparqlProxies/sparql_common.js";
import Sparql_generic from "../../sparqlProxies/sparql_generic.js";
import Sparql_OWL from "../../sparqlProxies/sparql_OWL.js";
import Sparql_proxy from "../../sparqlProxies/sparql_proxy.js";
import Lineage_createRelation from "../lineage/lineage_createRelation.js";
import Lineage_createResource from "../lineage/lineage_createResource.js";
import Lineage_decoration from "../lineage/lineage_decoration.js";
import Lineage_sources from "../lineage/lineage_sources.js";
import Lineage_whiteboard from "../lineage/lineage_whiteboard.js";
import MappingColumnsGraph from "../mappingModeler/mappingColumnsGraph.js";
import AIMappingColumnsGraph from "../aiMappingModeler/aiMappingColumnsGraph.js";
import AIColumnClassSuggestion from "../aiMappingModeler/aiColumnClassSuggestion.js";
import Semantizer from "./semantizer.js";
import Semantizer_DataInput from "./semantizer_DataInput.js";
import Semantizer_Classes from "./semantizer_Classes.js";
import Semantizer_Relations from "./semantizer_Relations.js";
import Semantizer_Mapping from "./semantizer_Mapping.js";
import Semantizer_GraphPopupMenu from "./semantizer_GraphPopupMenu.js";

/**
 * Step 7 of Semantizer: builds the whole mapping of the database from the steps 1 to 6, by code only.
 * A choice the user took is used, else the option of the AI of highest probability. The classes and datatype properties
 * the AI invented are written in the source, then the mapping of MappingModeler is replaced, exported first.
 * @module Semantizer_MappingBuild
 */
var Semantizer_MappingBuild = (function () {
    var self = {};

    self.classStepNames = ["masterData", "coreReferenceData", "events"];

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

    // the domain ontology of steps 1 to 4 drawn before the mapping, the choices of the user else the most probable options,
    // and the button writing its classes and restrictions in the source
    self.showOntologyPanel = function () {
        var decidedSemantizer = Semantizer.decidedSemantizer;
        var ontologyReport = { createdResources: [], createdRestrictions: [], mostProbableOptionLines: [], notBuilt: [], noProposalRelations: [] };
        var classPlan = self.getClassPlan(decidedSemantizer, ontologyReport);
        var ontologyGraph = self.getOntologyGraph(decidedSemantizer, classPlan, ontologyReport);
        var ontologyPanel = $("<div class='semantizer-panel'>");
        ontologyPanel.append(
            $("<div class='semantizer-note'>").append(
                $("<div>").text("- Your choices first, else the most probable option of the AI"),
                $("<div>").text("- The new classes are written in the source with their superclass and definition"),
                $("<div>").text("- Each relation is written as an owl:someValuesFrom restriction between its classes"),
                $("<div>").text("- A class already in the source with the same label is reused, a restriction on the same classes and property too"),
            ),
        );
        var reportLists = [
            { title: "Most probable option taken", lines: ontologyReport.mostProbableOptionLines },
            { title: "Left out", lines: ontologyReport.notBuilt },
        ];
        reportLists.forEach(function (reportList) {
            if (reportList.lines.length == 0) {
                return;
            }
            var listDetails = $("<details>").append($("<summary>").text(reportList.title + " (" + reportList.lines.length + ")"));
            reportList.lines.forEach((line) => listDetails.append($("<div>").text("- " + line)));
            ontologyPanel.append(listDetails);
        });
        var writeButton = $("<button type='button' class='slsv-button-1'>").text("Write the ontology");
        var writtenText = $("<div>");
        // a relation with no property under the superclasses taken would be written without it
        var noProposalRelationCount = ontologyReport.noProposalRelations.length;
        if (noProposalRelationCount > 0) {
            writeButton.prop("disabled", true);
            writtenText.text(noProposalRelationCount + " relation(s) with no proposal: right click each one to choose its property or remove it.");
        }
        writeButton.on("click", function () {
            writeButton.prop("disabled", true);
            ontologyReport.createdResources = [];
            ontologyReport.createdRestrictions = [];
            var source = Semantizer.currentSource;
            var resourceIriByLabel = {};
            async.series(
                [
                    function (callbackSeries) {
                        self.writeNewResources(source, classPlan, null, ontologyReport, function (error, iriByLabel) {
                            resourceIriByLabel = iriByLabel;
                            callbackSeries(error);
                        });
                    },
                    function (callbackSeries) {
                        self.writeRestrictions(source, ontologyGraph, classPlan, resourceIriByLabel, ontologyReport, callbackSeries);
                    },
                ],
                function (error) {
                    writeButton.prop("disabled", false);
                    if (error) {
                        return MainController.errorAlert(error);
                    }
                    var createdClasses = ontologyReport.createdResources;
                    var createdRestrictions = ontologyReport.createdRestrictions;
                    var classesText = createdClasses.length > 0 ? "Classes created in the source: " + createdClasses.join(", ") + "." : "Every class was already in the source.";
                    var restrictionsText =
                        createdRestrictions.length > 0 ? "Restrictions created in the source: " + createdRestrictions.join(", ") + "." : "Every restriction was already in the source.";
                    writtenText.text(classesText + " " + restrictionsText);
                },
            );
        });
        ontologyPanel.append(writeButton, writtenText);
        $("#semantizer_helpPanel").empty().append(ontologyPanel);
        Semantizer.clearStepGraph();
        // the layout and fonts of the Lineage whiteboard
        var visjsOptions = {
            interaction: { hover: true },
            physics: { barnesHut: { springLength: 0, damping: 0.15, centralGravity: 0.8 }, minVelocity: 0.75 },
            nodes: { font: { color: Lineage_whiteboard.defaultNodeFontColor } },
            edges: { font: { multi: true, size: 10, strokeWidth: 0 } },
        };
        Semantizer.stepGraph = new VisjsGraphClass(Semantizer.graphDivId, ontologyGraph, {
            visjsOptions: visjsOptions,
            onclickFn: function () {
                PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
            },
            onRightClickFn: self.showOntologyPopupMenu,
        });
        Semantizer.stepGraph.draw(function () {
            Lineage_sources.setTopLevelOntologyFromImports(Semantizer.currentSource);
            Lineage_decoration.decorateByUpperOntologyByClass(ontologyGraph.nodes, Semantizer.stepGraph);
        });
    };

    self.showOntologyPopupMenu = function (nodeOrEdge, point, event) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        if (!nodeOrEdge || !nodeOrEdge.data) {
            return;
        }
        var html = "";
        if (nodeOrEdge.data.noProposalRelationId) {
            var relationIdArgument = Semantizer_GraphPopupMenu.getOnclickArgument(nodeOrEdge.data.noProposalRelationId);
            html += '<span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showPropertyChoiceDialog(' + relationIdArgument + ')">Choose the property</span>';
            html += '<span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.removeRelation(' + relationIdArgument + ')">Remove</span>';
            // a class not written yet has nothing to describe in the source
        } else if (nodeOrEdge.data.type == "Class" && !nodeOrEdge.data.isNewClass) {
            var classNodeIdArgument = Semantizer_GraphPopupMenu.getOnclickArgument(nodeOrEdge.id);
            html += '<span class="popupMenuItem" onclick="Semantizer_MappingBuild.showPopupMenuClassInfos(' + classNodeIdArgument + ')">Node Infos</span>';
        } else {
            return;
        }
        $("#popupMenuWidgetDiv").html(html);
        point.x = event.x;
        point.y = event.y;
        PopupMenuWidget.showPopup(point, "popupMenuWidgetDiv");
    };

    self.showPopupMenuClassInfos = function (classNodeId) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var classNode = Semantizer.stepGraph.data.nodes.get(classNodeId);
        NodeInfosWidget.showNodeInfos(classNode.data.source, classNode, "smallDialogDiv");
    };

    // the IRI of the class, else of its nearest superclass already in the source: a class not written yet has no ancestor
    // in the model of the source, the Lineage legend colors it as that superclass
    self.getClassOrSuperClassIriInSource = function (classPlan, classLabel) {
        var walkedClassLabels = [];
        var currentClass = classLabel;
        while (classPlan[currentClass] && walkedClassLabels.indexOf(currentClass) < 0) {
            if (classPlan[currentClass].classIri) {
                return classPlan[currentClass].classIri;
            }
            walkedClassLabels.push(currentClass);
            currentClass = classPlan[currentClass].superClassId;
        }
        return currentClass;
    };

    // { nodes, edges } of the domain ontology: each class of the plan and its superclass, the relations of step 4 between
    // them with their property, decided else the most probable one fitting the superclasses of the plan
    self.getOntologyGraph = function (decidedSemantizer, classPlan, ontologyReport) {
        var ontologyGraph = { nodes: [], edges: [] };
        var source = Semantizer.currentSource;
        var plannedClassEntries = Object.entries(classPlan);
        plannedClassEntries.forEach(([classLabel, plannedClass]) =>
            self.addOntologyClassNode(ontologyGraph, classLabel, classLabel, plannedClass.classSource || source, self.getClassOrSuperClassIriInSource(classPlan, classLabel), !plannedClass.classIri),
        );
        // a class of the plan names its superclass by IRI, a subclass of a local class by its label, which is a node already
        plannedClassEntries.forEach(function ([classLabel, plannedClass]) {
            if (plannedClass.classIri) {
                return;
            }
            self.addOntologyClassNode(ontologyGraph, plannedClass.superClassId, plannedClass.superClassLabel, plannedClass.superClassSource || source, plannedClass.superClassId, false);
            ontologyGraph.edges.push({
                id: classLabel + "_" + plannedClass.superClassId,
                from: classLabel,
                to: plannedClass.superClassId,
                color: Lineage_whiteboard.defaultEdgeColor,
                arrows: Lineage_whiteboard.arrowTypes.subClassOf,
                data: { type: "rdfs:subClassOf" },
            });
        });
        var relations = (decidedSemantizer.links || {}).links || [];
        relations.forEach(function (relation) {
            if (!classPlan[relation.fromClass] || !classPlan[relation.toClass]) {
                return;
            }
            var propertyChoice = self.getRelationPropertyChoice(relation, classPlan);
            var relationText = relation.fromClass + " -> " + relation.toClass;
            if (!propertyChoice) {
                ontologyReport.noProposalRelations.push(relation);
                ontologyGraph.edges.push({
                    id: relation.id,
                    from: relation.fromClass,
                    to: relation.toClass,
                    label: "no proposal",
                    font: { color: Semantizer_Relations.relationEdgeStyle.vagueColor },
                    color: Semantizer_Relations.relationEdgeStyle.vagueColor,
                    dashes: true,
                    arrows: { to: { enabled: true, type: "solid", scaleFactor: 0.5 } },
                    data: { noProposalRelationId: relation.id },
                });
                return;
            }
            var propertyOption = propertyChoice.option;
            if (!propertyChoice.isDecided) {
                ontologyReport.mostProbableOptionLines.push(relationText + ": " + propertyOption.propertyLabel + " (" + propertyOption.probability + " %)");
            }
            var fromNodeId = propertyOption.inverse ? relation.toClass : relation.fromClass;
            var toNodeId = propertyOption.inverse ? relation.fromClass : relation.toClass;
            // drawn as a Lineage restriction
            ontologyGraph.edges.push({
                id: relation.id,
                from: fromNodeId,
                to: toNodeId,
                label: propertyOption.propertyLabel,
                font: { color: Lineage_whiteboard.restrictionColor, size: Lineage_whiteboard.restrictionFontSize },
                color: Lineage_whiteboard.restrictionColor,
                width: Lineage_whiteboard.restrictionEdgeWidth,
                dashes: true,
                arrows: { to: { enabled: true, type: "solid", scaleFactor: 0.5 } },
                data: { propertyId: propertyOption.propertyIri, propertyLabel: propertyOption.propertyLabel },
            });
        });
        return ontologyGraph;
    };

    // a class drawn as Lineage draws classes, once per node id
    self.addOntologyClassNode = function (ontologyGraph, nodeId, label, classSource, classIri, isNewClass) {
        if (ontologyGraph.nodes.some((node) => node.id == nodeId)) {
            return;
        }
        ontologyGraph.nodes.push({
            id: nodeId,
            label: label,
            shape: Lineage_whiteboard.defaultShape,
            size: Lineage_whiteboard.defaultShapeSize,
            shadow: Lineage_whiteboard.nodeShadow,
            color: Lineage_whiteboard.getSourceColor(classSource),
            data: { id: classIri, label: label, source: classSource, type: "Class", isNewClass: isNewClass },
        });
    };

    // { option, isDecided } of a relation of step 4: among the options whose superclass assumptions hold in the class plan,
    // the one decided, else the most probable; null when none fits. The ontology step and the build step both call it
    self.getRelationPropertyChoice = function (relation, classPlan) {
        var fittingOptions = (relation.propertyOptions || []).filter(function (propertyOption) {
            var isFitting = Semantizer_Relations.getPropertyOptionAssumptions(propertyOption).every(function (assumption) {
                var assumedClass = classPlan[assumption.class];
                return !assumedClass || assumedClass.superClassLabel == assumption.superClass;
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
        var buildReport = { createdResources: [], mostProbableOptionLines: [], notBuilt: [] };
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
                    var createdText = buildReport.createdResources.length > 0 ? "\nAlready created in the source: " + buildReport.createdResources.join(", ") : "";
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

    // one class per class label of steps 1 to 3, several proposal items may hold the same: { classLabel: { classIri, superClassId,
    // superClassLabel, definition } }, classIri null for a class to create. The local classes the chat added come too, as
    // new classes
    self.getClassPlan = function (decidedSemantizer, report) {
        var classPlan = {};
        self.classStepNames.forEach(function (stepName) {
            var stepProposals = decidedSemantizer[stepName];
            if (!stepProposals) {
                return;
            }
            (stepProposals.localClasses || []).forEach(function (localClass) {
                classPlan[localClass.label] = {
                    classIri: null,
                    superClassId: localClass.superClassId,
                    superClassLabel: localClass.superClassLabel,
                    superClassSource: localClass.superClassSource,
                    definition: localClass.definition,
                };
            });
            Semantizer.getStepItems(stepProposals).forEach(function (proposalItem) {
                var classification = Semantizer_Classes.getSuperClassProposals(proposalItem);
                var classLabel = Semantizer_Classes.getDecidedClassLabel(proposalItem);
                if (classPlan[classLabel]) {
                    return;
                }
                if (classification.classKind == "existingClass") {
                    classPlan[classLabel] = { classIri: classification.classId, classSource: classification.classSource };
                    return;
                }
                if (classification.classKind != "newClass") {
                    report.notBuilt.push(classLabel + ": not classified");
                    return;
                }
                var decision = proposalItem.decision || {};
                var reading = Semantizer_Classes.getDecidedReading(proposalItem);
                var superClassOptions = classification.parentOptions || [];
                var superClassOption = decision.superClassId ? superClassOptions.find((parentOption) => parentOption.parentId == decision.superClassId) : null;
                if (!superClassOption) {
                    superClassOption = self.getMostProbableOption(superClassOptions, (parentOption) => parentOption.parentId);
                    if (!superClassOption) {
                        report.notBuilt.push(classLabel + ": no superclass");
                        return;
                    }
                    report.mostProbableOptionLines.push(classLabel + ": subclass of " + superClassOption.parentLabel + " (" + superClassOption.probability + " %)");
                }
                var definition = (reading && reading.definition) || proposalItem.definition;
                classPlan[classLabel] = {
                    classIri: null,
                    superClassId: superClassOption.parentId,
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
        var superClassDepthByLabel = {};
        newClassLabels.forEach(function (classLabel) {
            var classDepth = 0;
            var plannedSuperClass = classPlan[classPlan[classLabel].superClassId];
            while (plannedSuperClass && classDepth < newClassLabels.length) {
                classDepth++;
                plannedSuperClass = classPlan[plannedSuperClass.superClassId];
            }
            superClassDepthByLabel[classLabel] = classDepth;
        });
        newClassLabels.sort((classLabel, otherClassLabel) => superClassDepthByLabel[classLabel] - superClassDepthByLabel[otherClassLabel] || classLabel.localeCompare(otherClassLabel));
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
        var newResources = [];
        newClassLabels.forEach((classLabel) => newResources.push({ label: classLabel, resourceType: "owl:Class" }));
        Object.keys(rangeByNewPropertyName).forEach((propertyName) => newResources.push({ label: propertyName, resourceType: "owl:DatatypeProperty" }));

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
                newResources,
                function (newResource, callbackEach) {
                    var resourceTypeIri = Sparql_common.getUriFromPrefixedName(newResource.resourceType);
                    var existingIri = sourceIriByTypedLabel[resourceTypeIri + " " + newResource.label.toLowerCase()];
                    if (existingIri) {
                        resourceIriByLabel[newResource.label] = existingIri;
                        return callbackEach();
                    }
                    if (newResource.resourceType == "owl:Class") {
                        var plannedClass = classPlan[newResource.label];
                        var superClassIri = resourceIriByLabel[plannedClass.superClassId] || plannedClass.superClassId;
                        // the predicate given keeps getResourceTriples from reading one left in a dialog of Lineage
                        var classTriples = Lineage_createResource.getResourceTriples(source, "owl:Class", null, newResource.label, superClassIri, "rdf:type", "owl:Class");
                        if (plannedClass.definition) {
                            // triplesObjectToString reads the part after @ as the language of the literal
                            classTriples.push({ subject: classTriples[0].subject, predicate: "skos:definition", object: Sparql_common.formatStringForTriple(plannedClass.definition) + "@en" });
                        }
                        return Lineage_createResource.writeResource(source, classTriples, function (error, createdIri) {
                            self.registerWrittenResource(newResource, resourceIriByLabel, buildReport, error, createdIri, callbackEach);
                        });
                    }
                    // written as createResource_bot writes a datatype property
                    var propertyIri = common.getURI(newResource.label, source, "fromLabel");
                    var propertyRange = rangeByNewPropertyName[newResource.label] || "xsd:string";
                    var propertyTriples = [
                        { subject: propertyIri, predicate: "rdf:type", object: "owl:DatatypeProperty" },
                        { subject: propertyIri, predicate: "rdfs:label", object: Sparql_common.formatStringForTriple(newResource.label) },
                        { subject: propertyIri, predicate: "rdfs:range", object: propertyRange },
                    ];
                    Sparql_generic.insertTriples(source, propertyTriples, null, function (error) {
                        if (error) {
                            return self.registerWrittenResource(newResource, resourceIriByLabel, buildReport, error, null, callbackEach);
                        }
                        var addedModelProperties = { nonObjectProperties: { [propertyIri]: { id: propertyIri, label: newResource.label, range: propertyRange } } };
                        OntologyModels.updateModel(source, addedModelProperties, {}, function (error) {
                            self.registerWrittenResource(newResource, resourceIriByLabel, buildReport, error, propertyIri, callbackEach);
                        });
                    });
                },
                function (error) {
                    callback(error, resourceIriByLabel);
                },
            );
        });
    };

    // a class or datatype property written by writeNewResources: its IRI kept for the next resources, its label reported
    self.registerWrittenResource = function (newResource, resourceIriByLabel, buildReport, error, createdIri, callbackEach) {
        if (error) {
            return callbackEach(newResource.label + ": " + AIColumnClassSuggestion.getErrorText(error));
        }
        resourceIriByLabel[newResource.label] = createdIri;
        buildReport.createdResources.push(newResource.label);
        callbackEach();
    };

    // the IRI of a class of the plan once writeNewResources gave the new ones theirs, null for a class out of the plan
    self.getWrittenClassIri = function (classPlan, resourceIriByLabel, classLabel) {
        var plannedClass = classPlan[classLabel];
        if (!plannedClass) {
            return null;
        }
        var classIri = plannedClass.classIri || resourceIriByLabel[classLabel] || null;
        return classIri;
    };

    // one restriction per relation edge of the ontology graph, written and cached as Lineage does without its dialog; a
    // restriction the source or its imports hold on the same classes and property is reused, so a write run again creates
    // none twice
    self.writeRestrictions = function (source, ontologyGraph, classPlan, resourceIriByLabel, ontologyReport, callback) {
        var restrictionEdges = ontologyGraph.edges.filter((edge) => edge.data.propertyId);
        // no subject would read every restriction of the source
        if (restrictionEdges.length == 0) {
            return callback();
        }
        // the kind Lineage lists first, and MappingModeler takes when none is chosen
        var restrictionConstraintType = "http://www.w3.org/2002/07/owl#someValuesFrom";
        var plannedRestrictions = restrictionEdges.map(function (edge) {
            var plannedRestriction = {
                edge: edge,
                subjectClassIri: self.getWrittenClassIri(classPlan, resourceIriByLabel, edge.from),
                propertyIri: edge.data.propertyId,
                targetClassIri: self.getWrittenClassIri(classPlan, resourceIriByLabel, edge.to),
            };
            return plannedRestriction;
        });
        var subjectClassIris = plannedRestrictions.map((plannedRestriction) => plannedRestriction.subjectClassIri);
        Sparql_OWL.getObjectRestrictions(source, subjectClassIris, {}, function (error, sourceRestrictions) {
            if (error) {
                return callback(error);
            }
            // in the source, then written by this run: two relations of step 4 may give the same restriction
            var writtenRestrictionSignatures = {};
            sourceRestrictions.forEach(function (sourceRestriction) {
                writtenRestrictionSignatures[self.getRestrictionSignature(sourceRestriction.subject.value, sourceRestriction.prop.value, sourceRestriction.value.value)] = true;
            });
            var newRestrictionTriples = [];
            var addedModelRestrictions = { restrictions: {} };
            var createdRestrictionTexts = [];
            plannedRestrictions.forEach(function (plannedRestriction) {
                var edge = plannedRestriction.edge;
                var propertyIri = plannedRestriction.propertyIri;
                var restrictionSignature = self.getRestrictionSignature(plannedRestriction.subjectClassIri, propertyIri, plannedRestriction.targetClassIri);
                if (writtenRestrictionSignatures[restrictionSignature]) {
                    return;
                }
                writtenRestrictionSignatures[restrictionSignature] = true;
                var restrictionTriples = Lineage_createRelation.getRestrictionTriples(
                    plannedRestriction.subjectClassIri,
                    plannedRestriction.targetClassIri,
                    restrictionConstraintType,
                    null,
                    propertyIri,
                );
                var metaDataOptions = { domainSourceLabel: classPlan[edge.from].classSource || source, rangeSourceLabel: classPlan[edge.to].classSource || source };
                var metaDataTriples = Lineage_createRelation.getCommonMetaDataTriples(restrictionTriples.blankNode, "Semantizer", "candidate", metaDataOptions);
                newRestrictionTriples = newRestrictionTriples.concat(restrictionTriples, metaDataTriples);
                if (!addedModelRestrictions.restrictions[propertyIri]) {
                    addedModelRestrictions.restrictions[propertyIri] = [];
                }
                addedModelRestrictions.restrictions[propertyIri].push({
                    domain: plannedRestriction.subjectClassIri,
                    range: plannedRestriction.targetClassIri,
                    domainLabel: edge.from,
                    rangeLabel: edge.to,
                    constraintType: restrictionConstraintType,
                    constraintTypeLabel: Sparql_common.getLabelFromURI(restrictionConstraintType),
                    blankNodeId: restrictionTriples.blankNode,
                });
                createdRestrictionTexts.push(edge.from + " " + edge.data.propertyLabel + " " + edge.to);
            });
            if (newRestrictionTriples.length == 0) {
                return callback();
            }
            Sparql_generic.insertTriples(source, newRestrictionTriples, null, function (error) {
                if (error) {
                    return callback(error);
                }
                ontologyReport.createdRestrictions = createdRestrictionTexts;
                // updateModel appends only to a property the model already lists
                var modelRestrictions = Config.ontologiesVocabularyModels[source].restrictions;
                Object.keys(addedModelRestrictions.restrictions).forEach(function (propertyIri) {
                    if (!modelRestrictions[propertyIri]) {
                        modelRestrictions[propertyIri] = [];
                    }
                });
                OntologyModels.updateModel(source, addedModelRestrictions, {}, callback);
            });
        });
    };

    self.getRestrictionSignature = function (subjectClassIri, propertyIri, targetClassIri) {
        var restrictionSignature = subjectClassIri + " " + propertyIri + " " + targetClassIri;
        return restrictionSignature;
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
        var drawnPropertyEdgeSignatures = {};
        // by label: two labels may share the IRI of one existing class, and the nodes written to the mapping file carry no label
        var identifierNodeByClassLabel = {};
        var columnsByTable = {};
        // the graph being built with what its column and class nodes are read from
        var mappingGraphBuild = {
            mappingGraph: mappingGraph,
            identifierNodeByClassLabel: identifierNodeByClassLabel,
            columnsByTable: columnsByTable,
            detectedForeignKeys: decidedSemantizer.foreignKeys || [],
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
            if (!self.getWrittenClassIri(classPlan, resourceIriByLabel, classLabel)) {
                buildReport.notBuilt.push(classLabel + ": its class is not built");
                return;
            }
            var instance = self.getChosenInstance(classMapping);
            if (!instance) {
                buildReport.notBuilt.push(classLabel + ": no instance proposed in step 6");
                return;
            }
            if (!classMapping.decision) {
                buildReport.mostProbableOptionLines.push(classLabel + ": mapping of step 6 not applied, the options of the AI taken");
            }
            var identifierColumns = instance.identifierColumns;
            if (identifierColumns.length > 1) {
                var leftOutColumns = identifierColumns.slice(1);
                buildReport.notBuilt.push(classLabel + ": URI from " + identifierColumns[0] + " only, " + leftOutColumns.join(", ") + " left out");
            }
            var identifierColumn = identifierColumns[0];
            var columnNodeFields = { uriType: instance.uriType, prefixURI: instance.prefixURI || "", baseURI: "", rdfType: "owl:NamedIndividual", isMainColumn: true, otherPredicates: [] };
            if (instance.labelColumn) {
                columnNodeFields.rdfsLabel = instance.labelColumn;
            }
            var nodeType = identifierColumn ? "Column" : "VirtualColumn";
            var identifierNodeColumn = identifierColumn || classLabel;
            if (self.getColumnNode(mappingGraph, classMapping.table, identifierNodeColumn)) {
                buildReport.notBuilt.push(classLabel + ": " + classMapping.table + "." + identifierNodeColumn + " already gives another class");
                return;
            }
            identifierNodeByClassLabel[classLabel] = self.addMappingColumnNode(mappingGraphBuild, classMapping.table, identifierNodeColumn, nodeType, classLabel, columnNodeFields);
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
                    buildReport.notBuilt.push(columnsText + ": " + Semantizer_Mapping.mappingKindLabels[option.kind] + ", to map by hand");
                    return;
                }
                var propertyIri = option.kind == "existingProperty" ? option.propertyIri : resourceIriByLabel[option.newPropertyName];
                if (!propertyIri) {
                    buildReport.notBuilt.push(columnsText + ": no property");
                    return;
                }
                var subjectColumn = self.getClassColumn(mappingGraphBuild, option.onClass, classMapping.table);
                if (!subjectColumn) {
                    buildReport.notBuilt.push(columnsText + ": no column of " + option.onClass + " in the table");
                    return;
                }
                var subjectNode = self.getClassNode(mappingGraphBuild, option.onClass, classMapping.table, subjectColumn);
                // two classes of one table may map the same column the same way
                columnMapping.columns.forEach(function (column) {
                    var isAlreadyMapped = subjectNode.data.otherPredicates.some((otherPredicate) => otherPredicate.property == propertyIri && otherPredicate.object == column);
                    if (!isAlreadyMapped) {
                        subjectNode.data.otherPredicates.push({ property: propertyIri, object: column, range: option.range, dateFormat: option.dateFormat });
                    }
                });
            });
        });

        var relations = decidedSemantizer.links ? decidedSemantizer.links.links : [];
        relations.forEach(function (relation) {
            var relationText = relation.fromClass + " -> " + relation.toClass;
            var propertyChoice = self.getRelationPropertyChoice(relation, classPlan);
            if (!propertyChoice) {
                buildReport.notBuilt.push(relationText + ": no property");
                return;
            }
            var propertyOption = propertyChoice.option;
            var foreignKey = relation.foreignKey;
            if (foreignKey && foreignKey.columns.length > 1) {
                buildReport.notBuilt.push(relationText + ": key of " + foreignKey.columns.length + " columns");
                return;
            }
            var table = foreignKey ? foreignKey.table : relation.sameRowTable;
            if (!table) {
                var [rowColumnTable] = relation.rowColumns[0].split(".");
                table = rowColumnTable;
            }
            var toColumn = null;
            if (foreignKey) {
                var referencedNode = identifierNodeByClassLabel[relation.toClass];
                var isReferencingIdentifier = Boolean(referencedNode) && referencedNode.data.id == foreignKey.referencedColumns[0];
                if (!isReferencingIdentifier) {
                    buildReport.notBuilt.push(relationText + ": " + foreignKey.referencedTable + "." + foreignKey.referencedColumns[0] + " is not the identifier of " + relation.toClass);
                    return;
                }
                toColumn = foreignKey.columns[0];
            } else {
                toColumn = self.getClassColumn(mappingGraphBuild, relation.toClass, table);
            }
            var fromColumn = self.getClassColumn(mappingGraphBuild, relation.fromClass, table);
            if (!fromColumn || !toColumn) {
                buildReport.notBuilt.push(relationText + ": no column of " + (fromColumn ? relation.toClass : relation.fromClass) + " in " + table);
                return;
            }
            if (!propertyChoice.isDecided) {
                buildReport.mostProbableOptionLines.push(relationText + ": " + propertyOption.propertyLabel + " (" + propertyOption.probability + " %)");
            }
            var fromNode = self.getClassNode(mappingGraphBuild, relation.fromClass, table, fromColumn);
            var toNode = self.getClassNode(mappingGraphBuild, relation.toClass, table, toColumn);
            var subjectNode = propertyOption.inverse ? toNode : fromNode;
            var objectNode = propertyOption.inverse ? fromNode : toNode;
            // the same relation proposed twice, from two keys of one table, is drawn once
            var propertyEdgeSignature = subjectNode.id + " " + propertyOption.propertyIri + " " + objectNode.id;
            if (drawnPropertyEdgeSignatures[propertyEdgeSignature]) {
                return;
            }
            drawnPropertyEdgeSignatures[propertyEdgeSignature] = true;
            var property = { source: propertyOption.propertySource };
            var edge = MappingColumnsGraph.getVisjsObjectPropertyEdge(subjectNode.id, objectNode.id, propertyOption.propertyLabel, "arrow", property, propertyOption.propertyIri);
            self.addMappingEdge(mappingGraph, edge);
        });
        return mappingGraph;
    };

    // lengths of the random ids MappingModeler gives
    self.mappingRandomIdLength = { columnNode: 8, edge: 5 };

    self.addMappingNode = function (mappingGraph, node) {
        if (mappingGraph.nodes.some((addedNode) => addedNode.id == node.id)) {
            return;
        }
        mappingGraph.nodes.push(node);
    };

    self.addMappingEdge = function (mappingGraph, edge) {
        edge.id = common.getRandomHexaId(self.mappingRandomIdLength.edge);
        mappingGraph.edges.push(edge);
    };

    // a column node of a table typed by its class; the callers check no node holds this table and column yet.
    // mappingGraphBuild: the graph being built by getMappingGraph
    self.addMappingColumnNode = function (mappingGraphBuild, table, column, nodeType, classLabel, columnNodeFields) {
        // the edge MappingModeler draws from a table to its columns
        var tableToColumnEdgeColor = "#8f8a8c";
        var mappingGraph = mappingGraphBuild.mappingGraph;
        var legendItem = Semantizer_Classes.getLegendItem(nodeType == "VirtualColumn" ? "VirtualColumn" : "Column");
        var classLegendItem = Semantizer_Classes.getLegendItem("Class");
        var columnNode = {
            id: common.getRandomHexaId(self.mappingRandomIdLength.columnNode),
            label: column,
            shape: legendItem.shape,
            color: legendItem.color,
            level: 2,
            data: { id: column, label: column, type: nodeType, dataTable: table, datasource: Semantizer.currentDatabaseId },
        };
        Object.keys(columnNodeFields).forEach((fieldName) => (columnNode.data[fieldName] = columnNodeFields[fieldName]));
        self.addMappingNode(mappingGraph, MappingColumnsGraph.getVisjsTableNode(table));
        self.addMappingNode(mappingGraph, columnNode);
        self.addMappingEdge(mappingGraph, { from: table, to: columnNode.id, color: tableToColumnEdgeColor });
        var classIri = self.getWrittenClassIri(mappingGraphBuild.classPlan, mappingGraphBuild.resourceIriByLabel, classLabel);
        var classSource = mappingGraphBuild.classPlan[classLabel].classSource || Semantizer.currentSource;
        self.addMappingNode(mappingGraph, {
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
        var referencingForeignKeys = mappingGraphBuild.detectedForeignKeys.filter(
            (foreignKey) => foreignKey.table == table && foreignKey.referencedTable == identifierNode.data.dataTable && foreignKey.referencedColumn == identifierColumn,
        );
        var referencingColumn = referencingForeignKeys.length == 1 ? referencingForeignKeys[0].column : null;
        return referencingColumn;
    };

    // the node of a class on a column of a table, added as a column of the same values as the identifier of the class
    self.getClassNode = function (mappingGraphBuild, classLabel, table, column) {
        var identifierNode = mappingGraphBuild.identifierNodeByClassLabel[classLabel];
        if (identifierNode.data.dataTable == table && identifierNode.data.id == column) {
            return identifierNode;
        }
        var existingNode = self.getColumnNode(mappingGraphBuild.mappingGraph, table, column);
        if (existingNode) {
            return existingNode;
        }
        var sameValuesColumnNode = self.addMappingColumnNode(mappingGraphBuild, table, column, "Column", classLabel, {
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
            "Mapping built: " + buildReport.nodeCount + " nodes, " + buildReport.edgeCount + " edges, " + buildReport.createdResources.length + " classes and properties created in the source.";
        reportDiv.append($("<div>").text(builtText));
        var reportLists = [
            { title: "Most probable option taken", lines: buildReport.mostProbableOptionLines },
            { title: "To do by hand in MappingModeler", lines: buildReport.notBuilt },
        ];
        reportLists.forEach(function (reportList) {
            if (reportList.lines.length == 0) {
                return;
            }
            var listDetails = $("<details>").append($("<summary>").text(reportList.title + " (" + reportList.lines.length + ")"));
            reportList.lines.forEach((line) => listDetails.append($("<div>").text("- " + line)));
            reportDiv.append(listDetails);
        });
        var openMappingModelerButton = $("<button type='button' class='slsv-button-1'>").text("Open in MappingModeler");
        openMappingModelerButton.on("click", function () {
            MainController.onToolSelect("MappingModeler");
        });
        reportDiv.append(openMappingModelerButton);
    };

    return self;
})();

export default Semantizer_MappingBuild;
window.Semantizer_MappingBuild = Semantizer_MappingBuild;
