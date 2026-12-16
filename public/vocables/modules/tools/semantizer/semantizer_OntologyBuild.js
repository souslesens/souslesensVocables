import VisjsGraphClass from "../../graph/VisjsGraphClass.js";
import OntologyModels from "../../shared/ontologyModels.js";
import Sparql_common from "../../sparqlProxies/sparql_common.js";
import Sparql_generic from "../../sparqlProxies/sparql_generic.js";
import Sparql_OWL from "../../sparqlProxies/sparql_OWL.js";
import Lineage_createRelation from "../lineage/lineage_createRelation.js";
import Lineage_decoration from "../lineage/lineage_decoration.js";
import Lineage_sources from "../lineage/lineage_sources.js";
import Lineage_whiteboard from "../lineage/lineage_whiteboard.js";
import Semantizer from "./semantizer.js";
import Semantizer_Relations from "./semantizer_Relations.js";
import Semantizer_GraphPopupMenu from "./semantizer_GraphPopupMenu.js";
import Semantizer_MappingBuild from "./semantizer_MappingBuild.js";

/**
 * Step 5 of Semantizer: draws the domain ontology of the steps 1 to 4 and writes its classes and restrictions in the source.
 * @module Semantizer_OntologyBuild
 */
var Semantizer_OntologyBuild = (function () {
    var self = {};

    // the domain ontology of steps 1 to 4 drawn before the mapping, the choices of the user else the most probable options,
    // and the button writing its classes and restrictions in the source
    self.showOntologyStep = function () {
        var decidedSemantizer = Semantizer.decidedSemantizer;
        var ontologyPlanReport = { mostProbableOptionLines: [], notBuiltLines: [] };
        var classPlan = Semantizer_MappingBuild.getClassPlan(decidedSemantizer, ontologyPlanReport);
        var ontologyGraph = self.getOntologyGraph(decidedSemantizer, classPlan, ontologyPlanReport);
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
            { title: "Most probable option taken", lines: ontologyPlanReport.mostProbableOptionLines },
            { title: "Left out", lines: ontologyPlanReport.notBuiltLines },
        ];
        Semantizer_MappingBuild.appendReportLists(ontologyPanel, reportLists);
        var writeButton = $("<button type='button' class='slsv-button-1'>").text("Write the ontology");
        var writeStatusDiv = $("<div>");
        // a relation with no property under the superclasses taken would be written without it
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
                        Semantizer_MappingBuild.writeNewResources(source, classPlan, null, writeReport, function (error, iriByLabel) {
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
            // a class not written yet has nothing to describe in the source
        } else if (nodeOrEdge.data.type == "Class" && !nodeOrEdge.data.isNewClass) {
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
    // in the model of the source, the Lineage legend colors it as that superclass
    self.getClassOrSuperClassIriInSource = function (classPlan, classLabel) {
        var walkedClassLabels = [];
        var currentClass = classLabel;
        while (classPlan[currentClass] && walkedClassLabels.indexOf(currentClass) < 0) {
            if (classPlan[currentClass].classIri) {
                return classPlan[currentClass].classIri;
            }
            walkedClassLabels.push(currentClass);
            currentClass = classPlan[currentClass].superClassIriOrLabel;
        }
        var isSuperClassCycle = walkedClassLabels.indexOf(currentClass) > -1;
        var classOrSuperClassIri = isSuperClassCycle ? null : currentClass;
        return classOrSuperClassIri;
    };

    // { nodes, edges } of the domain ontology: each class of the plan and its superclass, the relations of step 4 between
    // them with their property, decided else the most probable one fitting the superclasses of the plan
    self.getOntologyGraph = function (decidedSemantizer, classPlan, ontologyPlanReport) {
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
        var relations = (decidedSemantizer.links || {}).links || [];
        relations.forEach(function (relation) {
            if (!classPlan[relation.fromClass] || !classPlan[relation.toClass]) {
                return;
            }
            var propertyChoice = Semantizer_MappingBuild.getRelationPropertyChoice(relation, classPlan);
            var relationText = Semantizer_Relations.getRelationLabel(relation);
            if (!propertyChoice) {
                ontologyGraph.edges.push({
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

    // one restriction per relation edge of the ontology graph, written and cached as Lineage does without its dialog; a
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
                subjectClassIri: Semantizer_MappingBuild.getPlannedClassIri(classPlan, resourceIriByLabel, edge.from),
                propertyIri: edge.data.propertyId,
                targetClassIri: Semantizer_MappingBuild.getPlannedClassIri(classPlan, resourceIriByLabel, edge.to),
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
            var newRestrictionTriples = [];
            var addedModelRestrictions = { restrictions: {} };
            var createdRestrictionTexts = [];
            plannedRestrictions.forEach(function (plannedRestriction) {
                var edge = plannedRestriction.edge;
                var propertyIri = plannedRestriction.propertyIri;
                var restrictionSignature = self.getRestrictionSignature(plannedRestriction.subjectClassIri, propertyIri, plannedRestriction.targetClassIri);
                if (knownRestrictionSignatures[restrictionSignature]) {
                    return;
                }
                knownRestrictionSignatures[restrictionSignature] = true;
                var restrictionTriples = Lineage_createRelation.getRestrictionTriples(
                    plannedRestriction.subjectClassIri,
                    plannedRestriction.targetClassIri,
                    restrictionConstraintType,
                    null,
                    propertyIri,
                );
                var domainNode = ontologyGraph.nodes.find((node) => node.id == edge.from);
                var rangeNode = ontologyGraph.nodes.find((node) => node.id == edge.to);
                var metaDataOptions = { domainSourceLabel: domainNode.data.source, rangeSourceLabel: rangeNode.data.source };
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
                createdRestrictionTexts.push(edge.from + " " + edge.label + " " + edge.to);
            });
            if (newRestrictionTriples.length == 0) {
                return callback();
            }
            Sparql_generic.insertTriples(source, newRestrictionTriples, null, function (error) {
                if (error) {
                    return callback(error);
                }
                writeReport.createdRestrictionTexts = createdRestrictionTexts;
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

    return self;
})();

export default Semantizer_OntologyBuild;
window.Semantizer_OntologyBuild = Semantizer_OntologyBuild;
