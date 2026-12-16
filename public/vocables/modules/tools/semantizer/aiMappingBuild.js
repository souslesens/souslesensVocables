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
 * AIMappingBuild module.
 * Step 7 of Semantizer: builds the whole mapping of the database from the steps 1 to 6, by code only.
 * A choice the user took is used, else the option of the AI of highest probability. The classes and datatype properties
 * the AI invented are written in the source, then the mapping of MappingModeler is replaced, exported first.
 * @module AIMappingBuild
 */
var AIMappingBuild = (function () {
    var self = {};

    self.classStepKeys = ["masterData", "coreReferenceData", "events"];
    self.mappedPropertyKinds = ["existingProperty", "newProperty"];
    // the edge MappingModeler draws from a table to its columns
    self.tableEdgeColor = "#8f8a8c";
    self.columnNodeIdLength = 8;
    self.edgeIdLength = 5;
    // the kind Lineage lists first, and MappingModeler takes when none is chosen
    self.restrictionConstraintType = "http://www.w3.org/2002/07/owl#someValuesFrom";

    self.showBuildPanel = function () {
        Semantizer.clearStepGraph();
        var buildPanel = $("<div class='masterData-panel'>");
        buildPanel.append(
            $("<div class='masterData-note'>").append(
                $("<div>").text("- Your choices first, else the most probable option of the AI"),
                $("<div>").text("- The classes and properties the AI invented are created in the source"),
                $("<div>").text("- The mapping of MappingModeler is replaced, exported before"),
            ),
        );
        if (Semantizer.databaseSources[Semantizer.currentDatabaseId].schemaFile) {
            buildPanel.append($("<div class='masterData-note'>").text("The source is a SQL schema file: the mapping is built, but no triple can be generated until it reads a database."));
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
        buildPanel.append(buildButton, $("<div id='aiMappingBuild_report'>"));
        $("#semantizer_helpPanel").empty().append(buildPanel);
    };

    // the domain ontology of steps 1 to 4 drawn before the mapping, the choices of the user else the most probable options,
    // and the button writing its classes and restrictions in the source
    self.showOntologyPanel = function () {
        var decidedSemantizer = Semantizer.decidedSemantizer;
        var ontologyReport = { createdResources: [], createdRestrictions: [], defaults: [], notBuilt: [], noProposalLinks: [] };
        var classPlan = self.getClassPlan(decidedSemantizer, ontologyReport);
        var ontologyGraph = self.getOntologyGraph(decidedSemantizer, classPlan, ontologyReport);
        var ontologyPanel = $("<div class='masterData-panel'>");
        ontologyPanel.append(
            $("<div class='masterData-note'>").append(
                $("<div>").text("- Your choices first, else the most probable option of the AI"),
                $("<div>").text("- The new classes are written in the source with their superclass and definition"),
                $("<div>").text("- Each relation is written as an owl:someValuesFrom restriction between its classes"),
                $("<div>").text("- A class already in the source with the same label is reused, a restriction on the same classes and property too"),
            ),
        );
        var reportLists = [
            { title: "Most probable option taken", lines: ontologyReport.defaults },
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
        var noProposalCount = ontologyReport.noProposalLinks.length;
        if (noProposalCount > 0) {
            writeButton.prop("disabled", true);
            writtenText.text(noProposalCount + " relation(s) with no proposal: right click each one to choose its property or remove it.");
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

    // a class not written yet has nothing to describe in the source
    self.showOntologyPopupMenu = function (nodeOrEdge, point, event) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        if (!nodeOrEdge || !nodeOrEdge.data) {
            return;
        }
        var html = "";
        if (nodeOrEdge.data.noProposalLinkId) {
            Semantizer_GraphPopupMenu.popupMenuRelation = Semantizer.decidedSemantizer.links.links.find((link) => link.id == nodeOrEdge.data.noProposalLinkId);
            html += '<span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showPropertyChoiceDialog()">Choose the property</span>';
            html += '<span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.removeRelation()">Remove</span>';
        } else if (nodeOrEdge.data.type == "Class" && !nodeOrEdge.data.isNewClass) {
            self.popupMenuNode = nodeOrEdge;
            html += '<span class="popupMenuItem" onclick="AIMappingBuild.showPopupMenuNodeInfos()">Node Infos</span>';
        } else {
            return;
        }
        $("#popupMenuWidgetDiv").html(html);
        point.x = event.x;
        point.y = event.y;
        PopupMenuWidget.showPopup(point, "popupMenuWidgetDiv");
    };

    self.showPopupMenuNodeInfos = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        NodeInfosWidget.showNodeInfos(self.popupMenuNode.data.source, self.popupMenuNode, "smallDialogDiv");
    };

    // the IRI of the class, else of its nearest superclass already in the source: a class not written yet has no ancestor
    // in the model of the source, the Lineage legend colors it as that superclass
    self.getClassIriInSource = function (classPlan, classLabel) {
        var classChain = [];
        var currentClass = classLabel;
        while (classPlan[currentClass] && classChain.indexOf(currentClass) < 0) {
            if (classPlan[currentClass].classIri) {
                return classPlan[currentClass].classIri;
            }
            classChain.push(currentClass);
            currentClass = classPlan[currentClass].superClassId;
        }
        return currentClass;
    };

    // { nodes, edges } of the domain ontology: each class of the plan and its superclass, the relations of step 4 between
    // them with their property, decided else the most probable one fitting the superclasses of the plan
    self.getOntologyGraph = function (decidedSemantizer, classPlan, ontologyReport) {
        var nodes = [];
        var edges = [];
        var nodeIds = {};
        var source = Semantizer.currentSource;
        // drawn as Lineage draws classes: a dot colored by the source holding the class
        var addClassNode = function (nodeId, label, nodeSource, classId, isNewClass) {
            if (nodeIds[nodeId]) {
                return;
            }
            nodeIds[nodeId] = true;
            nodes.push({
                id: nodeId,
                label: label,
                shape: Lineage_whiteboard.defaultShape,
                size: Lineage_whiteboard.defaultShapeSize,
                shadow: Lineage_whiteboard.nodeShadow,
                color: Lineage_whiteboard.getSourceColor(nodeSource),
                data: { id: classId, label: label, source: nodeSource, type: "Class", isNewClass: isNewClass },
            });
        };
        var plannedClassEntries = Object.entries(classPlan);
        plannedClassEntries.forEach(([classLabel, plannedClass]) =>
            addClassNode(classLabel, classLabel, plannedClass.classSource || source, self.getClassIriInSource(classPlan, classLabel), !plannedClass.classIri),
        );
        // a class of the plan names its superclass by IRI, a subclass of a local class by its label, which is a node already
        plannedClassEntries.forEach(function ([classLabel, plannedClass]) {
            if (plannedClass.classIri) {
                return;
            }
            addClassNode(plannedClass.superClassId, plannedClass.superClassLabel, plannedClass.superClassSource || source, plannedClass.superClassId, false);
            edges.push({
                id: classLabel + "_" + plannedClass.superClassId,
                from: classLabel,
                to: plannedClass.superClassId,
                color: Lineage_whiteboard.defaultEdgeColor,
                arrows: Lineage_whiteboard.arrowTypes.subClassOf,
                data: { type: "rdfs:subClassOf" },
            });
        });
        var links = (decidedSemantizer.links || {}).links || [];
        links.forEach(function (link) {
            if (!classPlan[link.fromClass] || !classPlan[link.toClass]) {
                return;
            }
            var linkChoice = self.getLinkChoice(link, classPlan);
            var relationText = link.fromClass + " -> " + link.toClass;
            if (!linkChoice) {
                ontologyReport.noProposalLinks.push(link);
                edges.push({
                    id: link.id,
                    from: link.fromClass,
                    to: link.toClass,
                    label: "no proposal",
                    font: { color: Semantizer_Relations.relationEdgeStyle.vagueColor },
                    color: Semantizer_Relations.relationEdgeStyle.vagueColor,
                    dashes: true,
                    arrows: { to: { enabled: true, type: "solid", scaleFactor: 0.5 } },
                    data: { noProposalLinkId: link.id },
                });
                return;
            }
            var linkOption = linkChoice.option;
            if (!linkChoice.isDecided) {
                ontologyReport.defaults.push(relationText + ": " + linkOption.propertyLabel + " (" + linkOption.probability + " %)");
            }
            var fromNodeId = linkOption.inverse ? link.toClass : link.fromClass;
            var toNodeId = linkOption.inverse ? link.fromClass : link.toClass;
            // drawn as a Lineage restriction
            edges.push({
                id: link.id,
                from: fromNodeId,
                to: toNodeId,
                label: linkOption.propertyLabel,
                font: { color: Lineage_whiteboard.restrictionColor, size: Lineage_whiteboard.restrictionFontSize },
                color: Lineage_whiteboard.restrictionColor,
                width: Lineage_whiteboard.restrictionEdgeWidth,
                dashes: true,
                arrows: { to: { enabled: true, type: "solid", scaleFactor: 0.5 } },
                data: { propertyId: linkOption.propertyIri, propertyLabel: linkOption.propertyLabel },
            });
        });
        var ontologyGraph = { nodes: nodes, edges: edges };
        return ontologyGraph;
    };

    // { option, isDecided } of a relation of step 4: among the options whose superclass assumptions hold in the class plan,
    // the one decided, else the most probable; null when none fits. Steps 5 and 7 take the same property this way
    self.getLinkChoice = function (link, classPlan) {
        var fittingOptions = (link.propertyOptions || []).filter(function (option) {
            var isFitting = Semantizer_Relations.getPropertyOptionAssumptions(option).every(function (assumption) {
                var assumedClass = classPlan[assumption.class];
                return !assumedClass || assumedClass.superClassLabel == assumption.superClass;
            });
            return isFitting;
        });
        var decidedOption = link.decision ? fittingOptions.find((option) => option.propertyIri == link.decision.propertyIri) : null;
        var chosenOption = decidedOption || self.getMostProbableOption(fittingOptions, (option) => option.propertyIri);
        if (!chosenOption) {
            return null;
        }
        var linkChoice = { option: chosenOption, isDecided: Boolean(decidedOption) };
        return linkChoice;
    };

    // callback(error, buildReport); no report when the user keeps the mapping in place
    self.buildMapping = function (callback) {
        var decidedSemantizer = Semantizer.decidedSemantizer;
        var source = Semantizer.currentSource;
        if (!decidedSemantizer.mapping) {
            return callback("Propose the mapping of step 6 first");
        }
        var buildReport = { createdResources: [], defaults: [], notBuilt: [] };
        var classPlan = self.getClassPlan(decidedSemantizer, buildReport);
        var mapping = null;
        var isMappingKept = false;
        var resourceIriByLabel = {};
        async.series(
            [
                function (callbackSeries) {
                    Semantizer_DataInput.readMappingFile(function (error, mappingFile) {
                        if (error) {
                            return callbackSeries(error);
                        }
                        mapping = mappingFile;
                        callbackSeries();
                    });
                },
                function (callbackSeries) {
                    var oldNodeCount = mapping.nodes ? mapping.nodes.length : 0;
                    if (oldNodeCount == 0) {
                        return callbackSeries();
                    }
                    var fileName = Semantizer_DataInput.getMappingFileName();
                    var replaceText =
                        "The mapping of " + source + " already holds " + oldNodeCount + " nodes: building replaces them.\nIt is exported first to your downloads as " + fileName + ".\nGo on?";
                    isMappingKept = !confirm(replaceText);
                    if (isMappingKept) {
                        return callbackSeries();
                    }
                    Export.downloadJSON(mapping, fileName);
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
                    mapping.nodes = mappingGraph.nodes;
                    mapping.edges = mappingGraph.edges;
                    // MappingModeler lays out a graph without positions in levels
                    mapping.positions = {};
                    buildReport.nodeCount = mappingGraph.nodes.length;
                    buildReport.edgeCount = mappingGraph.edges.length;
                    $.ajax({
                        type: "POST",
                        url: Config.apiUrl + "/data/file",
                        data: { dir: "graphs/", fileName: Semantizer_DataInput.getMappingFileName(), data: JSON.stringify(mapping, null, 2) },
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

    // one class per class label of steps 1 to 3, several entries may hold the same: { classLabel: { classIri, superClassId,
    // superClassLabel, definition } }, classIri null for a class to create. The local classes the chat added come too, as
    // new classes
    self.getClassPlan = function (decidedSemantizer, buildReport) {
        var classPlan = {};
        self.classStepKeys.forEach(function (aiProposalsKey) {
            var stepProposals = decidedSemantizer[aiProposalsKey];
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
                var classification = Semantizer_Classes.getDecidedClassification(proposalItem, stepProposals);
                var classLabel = Semantizer_Classes.getDecidedClassLabel(proposalItem, stepProposals);
                if (classPlan[classLabel]) {
                    return;
                }
                if (classification.classKind == "existingClass") {
                    classPlan[classLabel] = { classIri: classification.classId, classSource: classification.classSource };
                    return;
                }
                if (classification.classKind != "newClass") {
                    buildReport.notBuilt.push(classLabel + ": not classified");
                    return;
                }
                var decision = proposalItem.decision || {};
                var reading = Semantizer_Classes.getReadings(proposalItem)[Semantizer_Classes.getDecidedReadingIndex(proposalItem)];
                var parentOptions = classification.parentOptions || [];
                var superClassParent = decision.superClassId ? parentOptions.find((parentOption) => parentOption.parentId == decision.superClassId) : null;
                if (!superClassParent) {
                    superClassParent = self.getMostProbableOption(parentOptions, (parentOption) => parentOption.parentId);
                    if (!superClassParent) {
                        buildReport.notBuilt.push(classLabel + ": no superclass");
                        return;
                    }
                    buildReport.defaults.push(classLabel + ": subclass of " + superClassParent.parentLabel + " (" + superClassParent.probability + " %)");
                }
                var definition = (reading && reading.definition) || proposalItem.definition;
                classPlan[classLabel] = {
                    classIri: null,
                    superClassId: superClassParent.parentId,
                    superClassLabel: superClassParent.parentLabel,
                    superClassSource: superClassParent.parentSource,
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
        var classDepths = {};
        newClassLabels.forEach(function (classLabel) {
            // a local class names its superclass by IRI, a subclass of a local class by its label
            var classDepth = 0;
            var plannedSuperClass = classPlan[classPlan[classLabel].superClassId];
            while (plannedSuperClass && classDepth < newClassLabels.length) {
                classDepth++;
                plannedSuperClass = classPlan[plannedSuperClass.superClassId];
            }
            classDepths[classLabel] = classDepth;
        });
        newClassLabels.sort((classLabel, otherClassLabel) => classDepths[classLabel] - classDepths[otherClassLabel] || classLabel.localeCompare(otherClassLabel));
        var newPropertyRanges = {};
        // the ontology step writes the classes before any mapping is proposed
        var classMappings = mappingProposals ? mappingProposals.classMappings : [];
        classMappings.forEach(function (classMapping) {
            classMapping.columnMappings.forEach(function (columnMapping) {
                var option = self.getColumnOption(columnMapping);
                if (option && option.kind == "newProperty" && option.newPropertyName) {
                    newPropertyRanges[option.newPropertyName] = option.range;
                }
            });
        });
        var newResources = [];
        newClassLabels.forEach((classLabel) => newResources.push({ label: classLabel, resourceType: "owl:Class" }));
        Object.keys(newPropertyRanges).forEach((propertyName) => newResources.push({ label: propertyName, resourceType: "owl:DatatypeProperty" }));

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
                    var onResourceWritten = function (error, createdIri) {
                        if (error) {
                            return callbackEach(newResource.label + ": " + AIColumnClassSuggestion.getErrorText(error));
                        }
                        resourceIriByLabel[newResource.label] = createdIri;
                        buildReport.createdResources.push(newResource.label);
                        callbackEach();
                    };
                    if (newResource.resourceType == "owl:Class") {
                        var plannedClass = classPlan[newResource.label];
                        var superClassIri = resourceIriByLabel[plannedClass.superClassId] || plannedClass.superClassId;
                        // the predicate given keeps getResourceTriples from reading one left in a dialog of Lineage
                        var classTriples = Lineage_createResource.getResourceTriples(source, "owl:Class", null, newResource.label, superClassIri, "rdf:type", "owl:Class");
                        if (plannedClass.definition) {
                            // triplesObjectToString reads the part after @ as the language of the literal
                            classTriples.push({ subject: classTriples[0].subject, predicate: "skos:definition", object: Sparql_common.formatStringForTriple(plannedClass.definition) + "@en" });
                        }
                        return Lineage_createResource.writeResource(source, classTriples, onResourceWritten);
                    }
                    // written as createResource_bot writes a datatype property
                    var propertyIri = common.getURI(newResource.label, source, "fromLabel");
                    var propertyRange = newPropertyRanges[newResource.label] || "xsd:string";
                    var propertyTriples = [
                        { subject: propertyIri, predicate: "rdf:type", object: "owl:DatatypeProperty" },
                        { subject: propertyIri, predicate: "rdfs:label", object: Sparql_common.formatStringForTriple(newResource.label) },
                        { subject: propertyIri, predicate: "rdfs:range", object: propertyRange },
                    ];
                    Sparql_generic.insertTriples(source, propertyTriples, null, function (error) {
                        if (error) {
                            return onResourceWritten(error);
                        }
                        var modelData = { nonObjectProperties: { [propertyIri]: { id: propertyIri, label: newResource.label, range: propertyRange } } };
                        OntologyModels.updateModel(source, modelData, {}, function (error) {
                            onResourceWritten(error, propertyIri);
                        });
                    });
                },
                function (error) {
                    callback(error, resourceIriByLabel);
                },
            );
        });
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
        var getRestrictionKey = (subjectClassIri, propertyIri, targetClassIri) => subjectClassIri + " " + propertyIri + " " + targetClassIri;
        var edgeRestrictions = restrictionEdges.map(function (edge) {
            var edgeRestriction = {
                edge: edge,
                subjectClassIri: self.getWrittenClassIri(classPlan, resourceIriByLabel, edge.from),
                propertyIri: edge.data.propertyId,
                targetClassIri: self.getWrittenClassIri(classPlan, resourceIriByLabel, edge.to),
            };
            return edgeRestriction;
        });
        var subjectClassIris = edgeRestrictions.map((edgeRestriction) => edgeRestriction.subjectClassIri);
        Sparql_OWL.getObjectRestrictions(source, subjectClassIris, {}, function (error, sourceRestrictions) {
            if (error) {
                return callback(error);
            }
            // in the source, then written by this run: two relations of step 4 may give the same restriction
            var writtenRestrictionKeys = {};
            sourceRestrictions.forEach(function (sourceRestriction) {
                writtenRestrictionKeys[getRestrictionKey(sourceRestriction.subject.value, sourceRestriction.prop.value, sourceRestriction.value.value)] = true;
            });
            var restrictionWriteTriples = [];
            var modelData = { restrictions: {} };
            var createdRestrictionTexts = [];
            edgeRestrictions.forEach(function (edgeRestriction) {
                var edge = edgeRestriction.edge;
                var propertyIri = edgeRestriction.propertyIri;
                var restrictionKey = getRestrictionKey(edgeRestriction.subjectClassIri, propertyIri, edgeRestriction.targetClassIri);
                if (writtenRestrictionKeys[restrictionKey]) {
                    return;
                }
                writtenRestrictionKeys[restrictionKey] = true;
                var restrictionTriples = Lineage_createRelation.getRestrictionTriples(
                    edgeRestriction.subjectClassIri,
                    edgeRestriction.targetClassIri,
                    self.restrictionConstraintType,
                    null,
                    propertyIri,
                );
                var metaDataOptions = { domainSourceLabel: classPlan[edge.from].classSource || source, rangeSourceLabel: classPlan[edge.to].classSource || source };
                var metaDataTriples = Lineage_createRelation.getCommonMetaDataTriples(restrictionTriples.blankNode, "Semantizer", "candidate", metaDataOptions);
                restrictionWriteTriples = restrictionWriteTriples.concat(restrictionTriples, metaDataTriples);
                if (!modelData.restrictions[propertyIri]) {
                    modelData.restrictions[propertyIri] = [];
                }
                modelData.restrictions[propertyIri].push({
                    domain: edgeRestriction.subjectClassIri,
                    range: edgeRestriction.targetClassIri,
                    domainLabel: edge.from,
                    rangeLabel: edge.to,
                    constraintType: self.restrictionConstraintType,
                    constraintTypeLabel: Sparql_common.getLabelFromURI(self.restrictionConstraintType),
                    blankNodeId: restrictionTriples.blankNode,
                });
                createdRestrictionTexts.push(edge.from + " " + edge.data.propertyLabel + " " + edge.to);
            });
            if (restrictionWriteTriples.length == 0) {
                return callback();
            }
            Sparql_generic.insertTriples(source, restrictionWriteTriples, null, function (error) {
                if (error) {
                    return callback(error);
                }
                ontologyReport.createdRestrictions = createdRestrictionTexts;
                // updateModel appends only to a property the model already lists
                var modelRestrictions = Config.ontologiesVocabularyModels[source].restrictions;
                Object.keys(modelData.restrictions).forEach(function (propertyIri) {
                    if (!modelRestrictions[propertyIri]) {
                        modelRestrictions[propertyIri] = [];
                    }
                });
                OntologyModels.updateModel(source, modelData, {}, callback);
            });
        });
    };

    // the option the user applied on the card of step 6, else the most probable one
    self.getColumnOption = function (columnMapping) {
        var decidedOption = columnMapping.decision ? columnMapping.options.find((option) => option.id == columnMapping.decision.optionId) : null;
        if (decidedOption) {
            return decidedOption;
        }
        var mostProbableOption = self.getMostProbableOption(columnMapping.options, (option) => option.kind + " " + (option.propertyIri || option.newPropertyName || ""));
        return mostProbableOption;
    };

    // the instance applied on the card of step 6, else the one of the AI
    self.getClassInstance = function (classMapping) {
        var instance = classMapping.decision ? classMapping.decision.instance : classMapping.instance;
        return instance;
    };

    // the nodes and edges of MappingModeler: per class of step 6 a table, the column of its identifier typed by the class,
    // its value columns as datatype properties of that column; the relations of step 4 as object property edges between
    // the identifier columns. A class read in another table than its own takes there the column of the same values, marked
    // definedInColumn by its identifier column so both give one URI
    self.getMappingGraph = function (decidedSemantizer, classPlan, resourceIriByLabel, buildReport) {
        var datasourceId = Semantizer.currentDatabaseId;
        var source = Semantizer.currentSource;
        var classMappings = decidedSemantizer.mapping.classMappings;
        var columnLegendItem = Semantizer_Classes.getLegendItem("Column");
        var virtualColumnLegendItem = Semantizer_Classes.getLegendItem("VirtualColumn");
        var classLegendItem = Semantizer_Classes.getLegendItem("Class");
        var mappingGraph = { nodes: [], edges: [] };
        var graphIds = {};
        var propertyEdgeKeys = {};
        var identifierNodeByClass = {};
        var columnNodeByTableColumn = {};
        var tableColumns = {};
        var detectedForeignKeys = decidedSemantizer.foreignKeys || [];

        var addNode = function (node) {
            if (graphIds[node.id]) {
                return;
            }
            graphIds[node.id] = true;
            mappingGraph.nodes.push(node);
        };
        var addEdge = function (edge) {
            edge.id = common.getRandomHexaId(self.edgeIdLength);
            mappingGraph.edges.push(edge);
        };
        // a column node of a table typed by its class; the callers check no node holds this table and column yet
        var addColumnNode = function (table, column, nodeType, classLabel, columnData) {
            var legendItem = nodeType == "VirtualColumn" ? virtualColumnLegendItem : columnLegendItem;
            var columnNode = {
                id: common.getRandomHexaId(self.columnNodeIdLength),
                label: column,
                shape: legendItem.shape,
                color: legendItem.color,
                level: 2,
                data: { id: column, label: column, type: nodeType, dataTable: table, datasource: datasourceId },
            };
            Object.keys(columnData).forEach((dataKey) => (columnNode.data[dataKey] = columnData[dataKey]));
            addNode(MappingColumnsGraph.getVisjsTableNode(table));
            addNode(columnNode);
            addEdge({ from: table, to: columnNode.id, color: self.tableEdgeColor });
            var classIri = self.getWrittenClassIri(classPlan, resourceIriByLabel, classLabel);
            var classSource = classPlan[classLabel].classSource || source;
            addNode({
                id: classIri,
                label: classLabel,
                shape: classLegendItem.shape,
                color: classLegendItem.color,
                level: 3,
                data: { id: classIri, label: classLabel, type: "Class", source: classSource },
            });
            mappingGraph.edges.push(AIMappingColumnsGraph.getClassEdge(columnNode.id, classIri, "", "rdf:type"));
            columnNodeByTableColumn[table + "." + column] = columnNode;
            return columnNode;
        };
        // the column giving the URI of a class in a table: its identifier column, else the column of the table holding the
        // same values, by name or by the one foreign key detected on the identifier; null when none, or two keys, give it
        var getClassColumn = function (classLabel, table) {
            var identifierNode = identifierNodeByClass[classLabel];
            if (!identifierNode) {
                return null;
            }
            var identifierColumn = identifierNode.data.id;
            if (identifierNode.data.dataTable == table) {
                return identifierColumn;
            }
            // a blank node per row is only had in its own table
            if (identifierNode.data.type != "Column") {
                return null;
            }
            if (tableColumns[table] && tableColumns[table].includes(identifierColumn)) {
                return identifierColumn;
            }
            var referencingKeys = detectedForeignKeys.filter(
                (foreignKey) => foreignKey.table == table && foreignKey.referencedTable == identifierNode.data.dataTable && foreignKey.referencedColumn == identifierColumn,
            );
            var referencingColumn = referencingKeys.length == 1 ? referencingKeys[0].column : null;
            return referencingColumn;
        };
        // the node of a class on a column of a table, added as a column of the same values as the identifier of the class
        var getClassNode = function (classLabel, table, column) {
            var identifierNode = identifierNodeByClass[classLabel];
            if (identifierNode.data.dataTable == table && identifierNode.data.id == column) {
                return identifierNode;
            }
            var existingNode = columnNodeByTableColumn[table + "." + column];
            if (existingNode) {
                return existingNode;
            }
            var valueNode = addColumnNode(table, column, "Column", classLabel, {
                uriType: identifierNode.data.uriType,
                prefixURI: identifierNode.data.prefixURI,
                definedInColumn: identifierNode.id,
                otherPredicates: [],
            });
            return valueNode;
        };

        classMappings.forEach(function (classMapping) {
            var instance = self.getClassInstance(classMapping);
            var columns = instance ? instance.identifierColumns.slice() : [];
            classMapping.columnMappings.forEach((columnMapping) => columnMapping.columns.forEach((column) => columns.push(column)));
            classMapping.unmappedColumns.forEach((unmappedColumn) => columns.push(unmappedColumn.column));
            tableColumns[classMapping.table] = (tableColumns[classMapping.table] || []).concat(columns);
        });

        // the identifier columns first: the value columns and the relations of a class may sit on the identifier of another
        classMappings.forEach(function (classMapping) {
            var classLabel = classMapping.classLabel;
            if (!self.getWrittenClassIri(classPlan, resourceIriByLabel, classLabel)) {
                buildReport.notBuilt.push(classLabel + ": its class is not built");
                return;
            }
            var instance = self.getClassInstance(classMapping);
            if (!instance) {
                buildReport.notBuilt.push(classLabel + ": no instance proposed in step 6");
                return;
            }
            if (!classMapping.decision) {
                buildReport.defaults.push(classLabel + ": mapping of step 6 not applied, the options of the AI taken");
            }
            var identifierColumns = instance.identifierColumns;
            if (identifierColumns.length > 1) {
                var leftOutColumns = identifierColumns.slice(1);
                buildReport.notBuilt.push(classLabel + ": URI from " + identifierColumns[0] + " only, " + leftOutColumns.join(", ") + " left out");
            }
            var identifierColumn = identifierColumns[0];
            var columnData = { uriType: instance.uriType, prefixURI: instance.prefixURI || "", baseURI: "", rdfType: "owl:NamedIndividual", isMainColumn: true, otherPredicates: [] };
            if (instance.labelColumn) {
                columnData.rdfsLabel = instance.labelColumn;
            }
            // a class without identifier is a blank node per row
            var nodeType = identifierColumn ? "Column" : "VirtualColumn";
            var nodeColumn = identifierColumn || classLabel;
            if (columnNodeByTableColumn[classMapping.table + "." + nodeColumn]) {
                buildReport.notBuilt.push(classLabel + ": " + classMapping.table + "." + nodeColumn + " already gives another class");
                return;
            }
            identifierNodeByClass[classLabel] = addColumnNode(classMapping.table, nodeColumn, nodeType, classLabel, columnData);
        });

        classMappings.forEach(function (classMapping) {
            if (!identifierNodeByClass[classMapping.classLabel]) {
                return;
            }
            classMapping.columnMappings.forEach(function (columnMapping) {
                var option = self.getColumnOption(columnMapping);
                var columnsText = classMapping.table + "." + columnMapping.columns.join(", ");
                if (!option || option.kind == "unmapped") {
                    return;
                }
                if (!self.mappedPropertyKinds.includes(option.kind)) {
                    buildReport.notBuilt.push(columnsText + ": " + Semantizer_Mapping.mappingKindLabels[option.kind] + ", to map by hand");
                    return;
                }
                var propertyIri = option.kind == "existingProperty" ? option.propertyIri : resourceIriByLabel[option.newPropertyName];
                if (!propertyIri) {
                    buildReport.notBuilt.push(columnsText + ": no property");
                    return;
                }
                var subjectColumn = getClassColumn(option.onClass, classMapping.table);
                if (!subjectColumn) {
                    buildReport.notBuilt.push(columnsText + ": no column of " + option.onClass + " in the table");
                    return;
                }
                var subjectNode = getClassNode(option.onClass, classMapping.table, subjectColumn);
                // two classes of one table may map the same column the same way
                columnMapping.columns.forEach(function (column) {
                    var isAlreadyMapped = subjectNode.data.otherPredicates.some((otherPredicate) => otherPredicate.property == propertyIri && otherPredicate.object == column);
                    if (!isAlreadyMapped) {
                        subjectNode.data.otherPredicates.push({ property: propertyIri, object: column, range: option.range, dateFormat: option.dateFormat });
                    }
                });
            });
        });

        var links = decidedSemantizer.links ? decidedSemantizer.links.links : [];
        links.forEach(function (link) {
            var linkText = link.fromClass + " -> " + link.toClass;
            var linkChoice = self.getLinkChoice(link, classPlan);
            if (!linkChoice) {
                buildReport.notBuilt.push(linkText + ": no property");
                return;
            }
            var propertyOption = linkChoice.option;
            var foreignKey = link.foreignKey;
            if (foreignKey && foreignKey.columns.length > 1) {
                buildReport.notBuilt.push(linkText + ": key of " + foreignKey.columns.length + " columns");
                return;
            }
            var table = foreignKey ? foreignKey.table : link.sameRowTable;
            if (!table) {
                var [rowColumnTable] = link.rowColumns[0].split(".");
                table = rowColumnTable;
            }
            var toColumn = null;
            if (foreignKey) {
                var referencedNode = identifierNodeByClass[link.toClass];
                var isReferencingIdentifier = Boolean(referencedNode) && referencedNode.data.id == foreignKey.referencedColumns[0];
                if (!isReferencingIdentifier) {
                    buildReport.notBuilt.push(linkText + ": " + foreignKey.referencedTable + "." + foreignKey.referencedColumns[0] + " is not the identifier of " + link.toClass);
                    return;
                }
                toColumn = foreignKey.columns[0];
            } else {
                toColumn = getClassColumn(link.toClass, table);
            }
            var fromColumn = getClassColumn(link.fromClass, table);
            if (!fromColumn || !toColumn) {
                buildReport.notBuilt.push(linkText + ": no column of " + (fromColumn ? link.toClass : link.fromClass) + " in " + table);
                return;
            }
            if (!linkChoice.isDecided) {
                buildReport.defaults.push(linkText + ": " + propertyOption.propertyLabel + " (" + propertyOption.probability + " %)");
            }
            var fromNode = getClassNode(link.fromClass, table, fromColumn);
            var toNode = getClassNode(link.toClass, table, toColumn);
            var subjectNode = propertyOption.inverse ? toNode : fromNode;
            var objectNode = propertyOption.inverse ? fromNode : toNode;
            // the same relation proposed twice, from two keys of one table, is drawn once
            var propertyEdgeKey = subjectNode.id + " " + propertyOption.propertyIri + " " + objectNode.id;
            if (propertyEdgeKeys[propertyEdgeKey]) {
                return;
            }
            propertyEdgeKeys[propertyEdgeKey] = true;
            var property = { source: propertyOption.propertySource };
            var edge = MappingColumnsGraph.getVisjsObjectPropertyEdge(subjectNode.id, objectNode.id, propertyOption.propertyLabel, "arrow", property, propertyOption.propertyIri);
            addEdge(edge);
        });
        return mappingGraph;
    };

    self.showBuildReport = function (buildReport) {
        var reportDiv = $("#aiMappingBuild_report").empty();
        var builtText =
            "Mapping built: " + buildReport.nodeCount + " nodes, " + buildReport.edgeCount + " edges, " + buildReport.createdResources.length + " classes and properties created in the source.";
        reportDiv.append($("<div>").text(builtText));
        var reportLists = [
            { title: "Most probable option taken", lines: buildReport.defaults },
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
        var openButton = $("<button type='button' class='slsv-button-1'>").text("Open in MappingModeler");
        openButton.on("click", function () {
            MainController.onToolSelect("MappingModeler");
        });
        reportDiv.append(openButton);
    };

    return self;
})();

export default AIMappingBuild;
window.AIMappingBuild = AIMappingBuild;
