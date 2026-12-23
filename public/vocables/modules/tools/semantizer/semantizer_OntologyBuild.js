import common from "../../shared/common.js";
import VisjsGraphClass from "../../graph/VisjsGraphClass.js";
import Sparql_common from "../../sparqlProxies/sparql_common.js";
import Sparql_OWL from "../../sparqlProxies/sparql_OWL.js";
import Sparql_proxy from "../../sparqlProxies/sparql_proxy.js";
import Lineage_createResource from "../lineage/lineage_createResource.js";
import Lineage_createRelation from "../lineage/lineage_createRelation.js";
import Lineage_decoration from "../lineage/lineage_decoration.js";
import Lineage_sources from "../lineage/lineage_sources.js";
import Lineage_whiteboard from "../lineage/lineage_whiteboard.js";
import Semantizer from "./semantizer.js";
import Semantizer_Relations from "./semantizer_Relations.js";
import Semantizer_SuperClasses from "./semantizer_SuperClasses.js";
import Semantizer_GraphPopupMenu from "./semantizer_GraphPopupMenu.js";
import Semantizer_Classes from "./semantizer_Classes.js";

/**
 * Step 5 of Semantizer: draws the domain ontology of the steps 1 to 4 and writes its classes and restrictions in the source.
 * @module Semantizer_OntologyBuild
 */
var Semantizer_OntologyBuild = (function () {
    var self = {};

    // step 5: the choices of the user, else the most probable options
    self.showOntologyStep = function () {
        var semantizerState = Semantizer.semantizerState;
        var ontologyPlanReport = { mostProbableOptionLines: [], notBuiltLines: [] };
        var classPlan = self.getClassPlan(semantizerState, ontologyPlanReport);
        var ontologyGraph = self.getOntologyGraph(semantizerState, classPlan, ontologyPlanReport);
        var ontologyPanel = $("<div class='semantizer-panel'>");
        var writeRulesText = `
            <div>- Your choices first, else the most probable option of the AI</div>
            <div>- The new classes are written in the source with their superclass and definition</div>
            <div>- Each relation is written as an owl:someValuesFrom restriction between its classes</div>
            <div>- A class already in the source with the same label is reused, a restriction on the same classes and property too</div>
        `;
        ontologyPanel.append($("<div class='semantizer-note'>").html(writeRulesText));
        var reportLists = [
            { title: "Most probable option taken", lines: ontologyPlanReport.mostProbableOptionLines },
            { title: "Left out", lines: ontologyPlanReport.notBuiltLines },
        ];
        self.appendReportLists(ontologyPanel, reportLists);
        var writeButton = $("<button type='button' class='slsv-button-1'>").text("Write the ontology");
        var writeStatusDiv = $("<div>");
        // a relation with no property would be silently left out of the restrictions
        var noProposalEdges = ontologyGraph.edges.filter((edge) => edge.data.hasNoProposal);
        var noProposalRelationCount = noProposalEdges.length;
        if (noProposalRelationCount > 0) {
            writeButton.prop("disabled", true);
            writeStatusDiv.text(noProposalRelationCount + " relation(s) with no proposal: right click each one to choose its property or remove it.");
        }
        writeButton.on("click", function () {
            writeButton.prop("disabled", true);
            var writeReport = { createdResourceLabels: [], createdRestrictionTexts: [] };
            var source = Semantizer.currentSource;
            var resourceIriByLabel = {};
            async.series(
                [
                    function (callbackSeries) {
                        self.writeNewClasses(source, classPlan, writeReport, function (error, iriByLabel) {
                            resourceIriByLabel = iriByLabel;
                            callbackSeries(error);
                        });
                    },
                    function (callbackSeries) {
                        self.writeRestrictions(source, ontologyGraph, classPlan, resourceIriByLabel, writeReport, callbackSeries);
                    },
                ],
                function (error) {
                    writeButton.prop("disabled", false);
                    if (error) {
                        return MainController.errorAlert(error);
                    }
                    var createdClasses = writeReport.createdResourceLabels;
                    var createdRestrictionTexts = writeReport.createdRestrictionTexts;
                    var classesText = createdClasses.length > 0 ? "Classes created in the source: " + createdClasses.join(", ") + "." : "Every class was already in the source.";
                    var restrictionsText =
                        createdRestrictionTexts.length > 0 ? "Restrictions created in the source: " + createdRestrictionTexts.join(", ") + "." : "Every restriction was already in the source.";
                    writeStatusDiv.text(classesText + " " + restrictionsText);
                },
            );
        });
        ontologyPanel.append(writeButton, writeStatusDiv);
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
        if (nodeOrEdge.data.hasNoProposal) {
            var relationIdArgument = Semantizer_GraphPopupMenu.getOnclickArgument(nodeOrEdge.id);
            html += '<span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showPropertyChoiceDialog(' + relationIdArgument + ')">Choose the property</span>';
            html += '<span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.removeRelation(' + relationIdArgument + ')">Remove</span>';
        } else if (nodeOrEdge.data.type == "Class" && !nodeOrEdge.data.isNewClass) {
            // a class not written yet has nothing to describe in the source
            var classNodeIdArgument = Semantizer_GraphPopupMenu.getOnclickArgument(nodeOrEdge.id);
            html += '<span class="popupMenuItem" onclick="Semantizer_OntologyBuild.showClassNodeInfos(' + classNodeIdArgument + ')">Node Infos</span>';
        } else {
            return;
        }
        $("#popupMenuWidgetDiv").html(html);
        point.x = event.x;
        point.y = event.y;
        PopupMenuWidget.showPopup(point, "popupMenuWidgetDiv");
    };

    self.showClassNodeInfos = function (classNodeId) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var classNode = Semantizer.stepGraph.data.nodes.get(classNodeId);
        NodeInfosWidget.showNodeInfos(classNode.data.source, classNode, "smallDialogDiv");
    };

    // the IRI of the class, else of its nearest superclass already in the source: a class not written yet has no ancestor
    // in the model of the source, the Lineage legend colors it as that superclass; null on a superclass cycle
    self.getClassOrSuperClassIriInSource = function (classPlan, classLabel) {
        var superClassByClass = {};
        Object.entries(classPlan).forEach(function ([plannedClassLabel, plannedClass]) {
            superClassByClass[plannedClassLabel] = plannedClass.classIri || plannedClass.superClassIriOrLabel;
        });
        var reachedClass = Semantizer_SuperClasses.climbSuperClasses(superClassByClass, classLabel);
        // each class of the plan names the next one: the climb stops on one only by coming back to it
        var isSuperClassCycle = Object.hasOwn(superClassByClass, reachedClass);
        var classOrSuperClassIri = isSuperClassCycle ? null : reachedClass;
        return classOrSuperClassIri;
    };

    // { nodes, edges } of the domain ontology: each class of the plan and its superclass, the relations of step 4 between
    // them with their property, decided else the most probable one fitting the superclasses of the plan
    self.getOntologyGraph = function (semantizerState, classPlan, ontologyPlanReport) {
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
            self.addOntologyClassNode(
                ontologyGraph,
                plannedClass.superClassIriOrLabel,
                plannedClass.superClassLabel,
                plannedClass.superClassSource || source,
                plannedClass.superClassIriOrLabel,
                false,
            );
            ontologyGraph.edges.push({
                id: classLabel + "_" + plannedClass.superClassIriOrLabel,
                from: classLabel,
                to: plannedClass.superClassIriOrLabel,
                color: Lineage_whiteboard.defaultEdgeColor,
                arrows: Lineage_whiteboard.arrowTypes.subClassOf,
                data: { type: "rdfs:subClassOf" },
            });
        });
        var relations = Semantizer_Relations.getRelations(semantizerState);
        relations.forEach(function (relation) {
            if (!classPlan[relation.fromClass] || !classPlan[relation.toClass]) {
                return;
            }
            var propertyChoice = Semantizer_Relations.getRelationPropertyChoice(relation, classPlan);
            var relationText = Semantizer_Relations.getRelationLabel(relation);
            if (!propertyChoice) {
                ontologyGraph.edges.push({
                    // read back as the relation id by the popup menu
                    id: relation.id,
                    from: relation.fromClass,
                    to: relation.toClass,
                    label: "no proposal",
                    font: { color: Semantizer.relationEdgeStyle.vagueColor },
                    color: Semantizer.relationEdgeStyle.vagueColor,
                    dashes: true,
                    arrows: { to: { enabled: true, type: "solid", scaleFactor: 0.5 } },
                    data: { hasNoProposal: true },
                });
                return;
            }
            var propertyOption = propertyChoice.option;
            if (!propertyChoice.isDecided) {
                ontologyPlanReport.mostProbableOptionLines.push(relationText + ": " + propertyOption.propertyLabel + " (" + propertyOption.probability + " %)");
            }
            var fromNodeId = propertyOption.isInverse ? relation.toClass : relation.fromClass;
            var toNodeId = propertyOption.isInverse ? relation.fromClass : relation.toClass;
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
                data: { propertyId: propertyOption.propertyIri },
            });
        });
        return ontologyGraph;
    };

    // a class drawn as Lineage draws classes, once per node id
    self.addOntologyClassNode = function (ontologyGraph, nodeId, label, classSource, decorationClassIri, isNewClass) {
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
            data: { id: decorationClassIri, label: label, source: classSource, type: "Class", isNewClass: isNewClass },
        });
    };

    // one restriction per relation edge of the ontology graph, written and cached by Lineage without its dialog; a
    // restriction the source or its imports hold on the same classes and property is reused, so a write run again creates
    // none twice
    // writeReport: { createdResourceLabels, createdRestrictionTexts } of the write button
    self.writeRestrictions = function (source, ontologyGraph, classPlan, resourceIriByLabel, writeReport, callback) {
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
                subjectClassIri: self.getPlannedClassIri(classPlan, resourceIriByLabel, edge.from),
                propertyIri: edge.data.propertyId,
                targetClassIri: self.getPlannedClassIri(classPlan, resourceIriByLabel, edge.to),
            };
            return plannedRestriction;
        });
        var subjectClassIris = plannedRestrictions.map((plannedRestriction) => plannedRestriction.subjectClassIri);
        Sparql_OWL.getObjectRestrictions(source, subjectClassIris, {}, function (error, sourceRestrictions) {
            if (error) {
                return callback(error);
            }
            // in the source, then written by this run: two relations of step 4 may give the same restriction
            var knownRestrictionSignatures = {};
            sourceRestrictions.forEach(function (sourceRestriction) {
                knownRestrictionSignatures[self.getRestrictionSignature(sourceRestriction.subject.value, sourceRestriction.prop.value, sourceRestriction.value.value)] = true;
            });
            var newRestrictions = [];
            var createdRestrictionTexts = [];
            plannedRestrictions.forEach(function (plannedRestriction) {
                var edge = plannedRestriction.edge;
                var restrictionSignature = self.getRestrictionSignature(plannedRestriction.subjectClassIri, plannedRestriction.propertyIri, plannedRestriction.targetClassIri);
                if (knownRestrictionSignatures[restrictionSignature]) {
                    return;
                }
                knownRestrictionSignatures[restrictionSignature] = true;
                var domainNode = ontologyGraph.nodes.find((node) => node.id == edge.from);
                var rangeNode = ontologyGraph.nodes.find((node) => node.id == edge.to);
                newRestrictions.push({
                    propertyIri: plannedRestriction.propertyIri,
                    domain: { id: plannedRestriction.subjectClassIri, label: edge.from, source: domainNode.data.source },
                    range: { id: plannedRestriction.targetClassIri, label: edge.to, source: rangeNode.data.source },
                    constraintType: restrictionConstraintType,
                    cardinality: null,
                });
                createdRestrictionTexts.push(edge.from + " " + edge.label + " " + edge.to);
            });
            if (newRestrictions.length == 0) {
                return callback();
            }
            Lineage_createRelation.createRestrictions(source, newRestrictions, { origin: "Semantizer", status: "candidate" }, function (error) {
                if (error) {
                    return callback(error);
                }
                writeReport.createdRestrictionTexts = createdRestrictionTexts;
                callback();
            });
        });
    };

    self.getRestrictionSignature = function (subjectClassIri, propertyIri, targetClassIri) {
        var restrictionSignature = subjectClassIri + " " + propertyIri + " " + targetClassIri;
        return restrictionSignature;
    };

    // one class per class label of steps 1 to 3, several entities may hold the same: { classLabel: { classIri, classSource } }
    // for an existing class, { classIri: null, superClassIriOrLabel, superClassLabel, superClassSource, definition } for a class
    // to create. The local classes the user added come too, as new classes
    self.getClassPlan = function (semantizerState, stepReport) {
        var classPlan = {};
        Semantizer.classStepAiProposalsKeys.forEach(function (stepName) {
            var stepProposals = semantizerState[stepName];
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
            Semantizer.getStepEntities(stepProposals).forEach(function (entity) {
                var classification = Semantizer_Classes.getReadingClassification(entity);
                var classLabel = Semantizer_Classes.getDecidedClassLabel(entity);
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
                var decision = entity.decision || {};
                var reading = Semantizer_Classes.getDecidedReading(entity);
                var superClassOptions = classification.superClassOptions || [];
                var chosenSuperClassOption = decision.superClassId ? superClassOptions.find((superClassOption) => superClassOption.superClassId == decision.superClassId) : null;
                if (!chosenSuperClassOption) {
                    chosenSuperClassOption = Semantizer.getMostProbableOption(superClassOptions, (superClassOption) => superClassOption.superClassId);
                    if (!chosenSuperClassOption) {
                        stepReport.notBuiltLines.push(classLabel + ": no superclass");
                        return;
                    }
                    stepReport.mostProbableOptionLines.push(classLabel + ": subclass of " + chosenSuperClassOption.superClassLabel + " (" + chosenSuperClassOption.probability + " %)");
                }
                var definition = (reading && reading.definition) || entity.definition;
                classPlan[classLabel] = {
                    classIri: null,
                    superClassIriOrLabel: chosenSuperClassOption.superClassId,
                    superClassLabel: chosenSuperClassOption.superClassLabel,
                    superClassSource: chosenSuperClassOption.superClassSource,
                    definition: definition,
                };
            });
        });
        return classPlan;
    };

    // the new classes of the plan, a class after its superclass when that one is created too; a class of the source already
    // holding the label is reused, so a write run again creates nothing twice. callback(error, resourceIriByLabel,
    // sourceIriByTypedLabel), the classes and datatype properties of the source read for getSourceResourceIri
    self.writeNewClasses = function (source, classPlan, writeReport, callback) {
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
                newClassLabels,
                function (classLabel, callbackEach) {
                    var existingIri = self.getSourceResourceIri(sourceIriByTypedLabel, "owl:Class", classLabel);
                    if (existingIri) {
                        resourceIriByLabel[classLabel] = existingIri;
                        return callbackEach();
                    }
                    var plannedClass = classPlan[classLabel];
                    var superClassIri = resourceIriByLabel[plannedClass.superClassIriOrLabel] || plannedClass.superClassIriOrLabel;
                    // the predicate given keeps getResourceTriples from reading one left in a dialog of Lineage
                    var classTriples = Lineage_createResource.getResourceTriples(source, "owl:Class", null, classLabel, superClassIri, "rdf:type", "owl:Class");
                    if (plannedClass.definition) {
                        // triplesObjectToString reads the part after @ as the language of the literal
                        classTriples.push({ subject: classTriples[0].subject, predicate: "skos:definition", object: Sparql_common.formatStringForTriple(plannedClass.definition) + "@en" });
                    }
                    Lineage_createResource.writeResource(source, classTriples, function (error, createdIri) {
                        self.registerWrittenResource(error, createdIri, classLabel, resourceIriByLabel, writeReport, callbackEach);
                    });
                },
                function (error) {
                    callback(error, resourceIriByLabel, sourceIriByTypedLabel);
                },
            );
        });
    };

    // the IRI of a resource of the source by its type, owl:Class or owl:DatatypeProperty, and its label in any case
    self.getSourceResourceIri = function (sourceIriByTypedLabel, resourceType, label) {
        var resourceTypeIri = Sparql_common.getUriFromPrefixedName(resourceType);
        var sourceResourceIri = sourceIriByTypedLabel[resourceTypeIri + " " + label.toLowerCase()];
        return sourceResourceIri;
    };

    // ends the eachSeries step writing a class or a datatype property: the IRI kept for the next resources, the label reported
    // or leading the error
    self.registerWrittenResource = function (error, createdIri, resourceLabel, resourceIriByLabel, writeReport, callbackEach) {
        if (error) {
            return callbackEach(resourceLabel + ": " + common.getErrorText(error));
        }
        resourceIriByLabel[resourceLabel] = createdIri;
        writeReport.createdResourceLabels.push(resourceLabel);
        callbackEach();
    };

    // the IRI of a class of the plan once writeNewClasses gave the new ones theirs, null for a class out of the plan
    self.getPlannedClassIri = function (classPlan, resourceIriByLabel, classLabel) {
        var plannedClass = classPlan[classLabel];
        if (!plannedClass) {
            return null;
        }
        var classIri = plannedClass.classIri || resourceIriByLabel[classLabel] || null;
        return classIri;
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

export default Semantizer_OntologyBuild;
window.Semantizer_OntologyBuild = Semantizer_OntologyBuild;
