import VisjsGraphClass from "../../graph/VisjsGraphClass.js";
import CommonBotFunctions from "../../bots/_commonBotFunctions.js";
import SemantizerChat from "./semantizerChat.js";
import Semantizer_MappingBuild from "./semantizer_MappingBuild.js";
import Semantizer_OntologyBuild from "./semantizer_OntologyBuild.js";

/**
 * Step 4 of Semantizer: the graph of the relations between the classes of steps 1 to 3, under the superclasses still open.
 * @module Semantizer_Relations
 */
var Semantizer_Relations = (function () {
    var self = {};

    // the class whose relations are shown
    self.focusedClassNodeId = null;
    self.relationEdgePopupDivId = "semantizer_relationEdgePopup";
    // superclass button next to a class label, in canvas pixels so it follows the zoom
    self.superClassButtonLayout = { size: 20, gap: 5 };
    // the default font of vis, as KGquery_graph measures it; bold, as vis draws a selected node
    self.nodeLabelFont = "bold 14px arial,verdana,sans-serif";

    self.showRelationsStep = function (helpPanel) {
        var helpText = `
            <div>- Click a class: it alone with its relations</div>
            <div>- Click outside: all classes again</div>
            <div>- Click a relation: its card</div>
            <div>- Right click a relation: change its property, remove it</div>
            <div>- Thick arrow: property chosen</div>
        `;
        helpPanel.prepend($("<div class='semantizer-note'>").html(helpText));
        helpPanel.append($("<div>").append($("<b>").text("Domain: "), $("<span>").text(Semantizer.decidedSemantizer.masterData.domain)));
        var classesWithoutTables = (Semantizer.decidedSemantizer.orchestrations || {}).classesWithoutTables || [];
        if (classesWithoutTables.length > 0) {
            helpPanel.append($("<div class='semantizer-note'>").text("No table of the database was found for " + classesWithoutTables.join(", ") + ": no relation reaches them."));
        }
        $("#semantizer_helpPanel").empty().append(helpPanel);
        Semantizer_Classes.drawStepGraph();
        SemantizerChat.show();
    };

    self.drawRelationsGraph = function () {
        var stepClasses = self.readStepClasses();
        var relations = self.getStepClassRelations(stepClasses);
        var layerPositionByClassLabel = self.placeClassesOnLayers(stepClasses, relations);
        var classGraphNodes = self.buildClassGraphNodes(stepClasses, layerPositionByClassLabel);
        var relationCombinations = self.getRelationCombinations(stepClasses, relations);
        var relationGraphEdges = self.buildRelationGraphEdges(relationCombinations, relations);
        self.drawRelationsStepGraph(classGraphNodes, relationGraphEdges);
        // focused before draw calls back, so that the whole graph never shows in between
        var isFocusedClassDrawn = classGraphNodes.some((node) => node.id == self.focusedClassNodeId);
        var refocusedClassNodeId = isFocusedClassDrawn ? self.focusedClassNodeId : null;
        self.focusClassRelations(refocusedClassNodeId, true);
    };

    // the classes of steps 1 to 3
    self.readStepClasses = function () {
        var stepClasses = [];
        Semantizer.classStepAiProposalsKeys.forEach(function (stepName) {
            var stepProposals = Semantizer.decidedSemantizer[stepName];
            if (!stepProposals) {
                return;
            }
            Semantizer.getStepItems(stepProposals).forEach(function (proposalItem) {
                var classification = Semantizer_Classes.getReadingClassification(proposalItem);
                var classLabel = Semantizer_Classes.getDecidedClassLabel(proposalItem);
                // several proposal items may be taken as the same class: one node
                if (stepClasses.some((stepClass) => stepClass.classLabel == classLabel)) {
                    return;
                }
                var parentOptions = classification.parentOptions || [];
                var decidedParent = proposalItem.decision ? parentOptions.find((parentOption) => parentOption.parentId == proposalItem.decision.superClassId) : null;
                var sortedParentOptions = parentOptions.slice();
                sortedParentOptions.sort((parentA, parentB) => parentB.probability - parentA.probability || parentA.parentLabel.localeCompare(parentB.parentLabel));
                var nodeLabel = Semantizer_Classes.getSourcePrefixedLabel(classification.classKind == "existingClass" ? classification.classSource : Semantizer.currentSource, classLabel);
                var hasChosenReading = Boolean(proposalItem.decision && proposalItem.decision.readingId);
                stepClasses.push({
                    classLabel: classLabel,
                    nodeLabel: decidedParent ? nodeLabel + "\nis a " + Semantizer_Classes.getSourcePrefixedLabel(decidedParent.parentSource, decidedParent.parentLabel) : nodeLabel,
                    stepName: stepName,
                    isDecided: Boolean(proposalItem.decision) && !proposalItem.decision.isLeftToLinks,
                    definition: hasChosenReading ? Semantizer_Classes.getDecidedReading(proposalItem).definition : proposalItem.definition,
                    decidedSuperClass: decidedParent ? decidedParent.parentLabel : null,
                    parentOptions: sortedParentOptions.length > 0 ? sortedParentOptions : null,
                });
            });
        });
        return stepClasses;
    };

    self.getStepClassRelations = function (stepClasses) {
        var drawnClassLabels = stepClasses.map((stepClass) => stepClass.classLabel);
        var stepRelations = self.getRelations(Semantizer.decidedSemantizer);
        var graphClassRelations = stepRelations.filter((relation) => drawnClassLabels.indexOf(relation.fromClass) > -1 && drawnClassLabels.indexOf(relation.toClass) > -1);
        return graphClassRelations;
    };

    self.buildClassGraphNodes = function (stepClasses, layerPositionByClassLabel) {
        var classLegendItem = Semantizer_Classes.getMappingGraphLegendItem("Class");
        var classNodes = stepClasses.map(function (stepClass) {
            var classNodeId = self.getClassNodeId(stepClass.classLabel);
            var isOrchestrationClass = stepClass.stepName == "orchestrations";
            var stepKind = isOrchestrationClass ? "orchestrationClass" : stepClass.stepName;
            var classPosition = layerPositionByClassLabel[stepClass.classLabel];
            var classNode = {
                id: classNodeId,
                label: stepClass.nodeLabel,
                shape: classLegendItem.shape,
                color: Semantizer_Classes.classColorByStep[stepClass.stepName],
                x: classPosition.x,
                y: classPosition.y,
                borderWidth: isOrchestrationClass ? 3 : 1,
                // room for the superclass button right of the label, as the subclass button of KGquery_graph
                widthConstraint: stepClass.parentOptions
                    ? { minimum: self.getLabelWidth(stepClass.nodeLabel, self.nodeLabelFont) + 2 * (self.superClassButtonLayout.gap + self.superClassButtonLayout.size) }
                    : undefined,
                shapeProperties: { borderDashes: stepClass.isDecided ? false : [4, 4] },
                // the layout position stays in data: x and y follow the focus
                data: {
                    id: classNodeId,
                    label: stepClass.nodeLabel,
                    classLabel: stepClass.classLabel,
                    type: "Class",
                    stepKind: stepKind,
                    isDecided: stepClass.isDecided,
                    layoutPosition: classPosition,
                    hoverText: stepClass.definition,
                    decidedSuperClass: stepClass.decidedSuperClass,
                    parentOptions: stepClass.parentOptions,
                },
            };
            return classNode;
        });
        return classNodes;
    };

    // the relations between the same two classes under the same superclass assumption make one edge
    self.getRelationCombinations = function (stepClasses, relations) {
        var relationCombinations = { combinationById: {}, combinationIdsByClassPair: {} };
        relations.forEach(function (relation) {
            var decidedOption = relation.decision ? (relation.propertyOptions || []).find((propertyOption) => propertyOption.propertyIri == relation.decision.propertyIri) : null;
            if (decidedOption) {
                return self.addRelationToCombination(relationCombinations, {
                    relation: relation,
                    propertyOption: decidedOption,
                    superClassAssumption: self.getOpenSuperClassAssumption(decidedOption, stepClasses),
                    isDecided: true,
                    isVague: false,
                });
            }
            if (self.hasTwoOpenSuperClasses(relation, stepClasses)) {
                return self.addRelationToCombination(relationCombinations, { relation: relation, propertyOption: null, superClassAssumption: null, isDecided: false, isVague: true });
            }
            var edgeOptions = self.getRelationEdgeOptions(relation, stepClasses);
            edgeOptions.forEach((edgeOption) =>
                self.addRelationToCombination(relationCombinations, {
                    relation: relation,
                    propertyOption: edgeOption.propertyOption,
                    superClassAssumption: edgeOption.superClassAssumption,
                    isDecided: false,
                    isVague: false,
                }),
            );
        });
        return relationCombinations;
    };

    self.buildRelationGraphEdges = function (relationCombinations, relations) {
        var dashesByJoinKind = { declared: false, ai: [8, 6], row: [2, 5] };
        // an edge joining relations on several join kinds is drawn with the first kind of this order among them
        var joinKindOrder = ["declared", "ai", "row"];
        var relationCountByClassPair = {};
        relations.forEach(function (relation) {
            var classPairId = self.getClassPairId(relation.fromClass, relation.toClass);
            relationCountByClassPair[classPairId] = (relationCountByClassPair[classPairId] || 0) + 1;
        });
        var relationEdges = Object.values(relationCombinations.combinationById);
        var relationVisEdges = relationEdges.map(function (relationEdge) {
            relationEdge.label = self.getRelationEdgeLabel(relationEdge, relationCountByClassPair);
            var edgeJoinKinds = relationEdge.relations.map(self.getRelationJoinKind);
            relationEdge.joinKind = joinKindOrder.find((orderedJoinKind) => edgeJoinKinds.indexOf(orderedJoinKind) > -1);
            var classPairEdgeIds = relationCombinations.combinationIdsByClassPair[self.getClassPairId(relationEdge.from, relationEdge.to)];
            var relationVisEdge = {
                id: relationEdge.id,
                from: relationEdge.from,
                to: relationEdge.to,
                // the full label stays in data, drawn only on a focus
                label: "",
                dashes: dashesByJoinKind[relationEdge.joinKind],
                width: relationEdge.isEveryRelationDecided ? Semantizer.relationEdgeStyle.decidedWidth : Semantizer.relationEdgeStyle.proposedWidth,
                color: Semantizer.relationEdgeStyle.fadedColor,
                arrows: { to: { enabled: true, type: "arrow" } },
                // the edges of one pair of classes bend apart, each a little more than the one before
                smooth: classPairEdgeIds.length > 1 ? { type: "curvedCW", roundness: Semantizer.relationEdgeStyle.oppositeRoundness * (classPairEdgeIds.indexOf(relationEdge.id) + 1) } : false,
                // along its line: the labels of the edges of one pair of classes lie side by side, as their curves
                font: { color: Semantizer.relationEdgeStyle.focusedColor, background: Semantizer.relationEdgeStyle.labelBackground, align: "middle" },
                data: relationEdge,
            };
            return relationVisEdge;
        });
        return relationVisEdges;
    };

    self.getRelationEdgeLabel = function (relationEdge, relationCountByClassPair) {
        var edgeRelations = relationEdge.relations;
        var labelOption = relationEdge.decidedPropertyOption || relationEdge.bestPropertyOption;
        var probabilityText = labelOption && !relationEdge.decidedPropertyOption ? " " + labelOption.probability + "%" : "";
        var noPropertyText = relationEdge.isVague ? "related to" : "no proposal";
        // a superclass still open names its edge, its properties listed on hover
        var isOpenSuperClassEdge = Boolean(relationEdge.superClassAssumption) && !relationEdge.decidedPropertyOption;
        var propertyText = labelOption ? labelOption.propertyLabel + probabilityText : noPropertyText;
        if (isOpenSuperClassEdge) {
            propertyText = relationEdge.superClassAssumption.superClass;
        }
        var superClassText = relationEdge.superClassAssumption && !isOpenSuperClassEdge ? " (" + relationEdge.superClassAssumption.superClass + ")" : "";
        var relationCountText = edgeRelations.length > 1 ? ", " + edgeRelations.length + " relations" : "";
        var isToReview = edgeRelations.some((relation) => relation.decision && relation.decision.isToReview);
        var reviewText = isToReview ? ", to review" : "";
        // several keys joining the same two classes may carry different relations: their edges name their tables
        var isSharedClassPair = edgeRelations.length == 1 && relationCountByClassPair[self.getClassPairId(edgeRelations[0].fromClass, edgeRelations[0].toClass)] > 1;
        var isAgainstForeignKey = relationEdge.from != self.getClassNodeId(edgeRelations[0].fromClass);
        var tablesText = isSharedClassPair ? "\n" + self.getRelationTablesText(edgeRelations[0], isAgainstForeignKey) : "";
        var relationEdgeLabel = propertyText + superClassText + relationCountText + reviewText + tablesText;
        return relationEdgeLabel;
    };

    self.drawRelationsStepGraph = function (nodes, edges) {
        Semantizer.destroyStepGraph();
        var graphOptions = {
            visjsOptions: { physics: { enabled: false }, interaction: { hover: true } },
            onclickFn: Semantizer_RelationCard.onRelationGraphClick,
            onRightClickFn: Semantizer_GraphPopupMenu.showGraphPopupMenu,
        };
        var stepGraph = new VisjsGraphClass(Semantizer.graphDivId, { nodes: nodes, edges: edges }, graphOptions);
        Semantizer.stepGraph = stepGraph;
        stepGraph.draw(function () {
            if (Semantizer.stepGraph != stepGraph) {
                return;
            }
            self.addSuperClassButtons();
            Semantizer.addGraphTooltips(stepGraph);
            self.addRelationEdgeHoverPopup(stepGraph);
        });
    };

    // vis hovers an edge only on its line, never on its label
    self.addRelationEdgeHoverPopup = function (stepGraph) {
        $(stepGraph.network.canvas.frame.canvas).on("mousemove", function (event) {
            var hoveredEdgeId = self.getShownRelationEdgeAt({ x: event.offsetX, y: event.offsetY });
            var hoveredEdge = Semantizer.stepGraph.data.edges.get(hoveredEdgeId).data;
            // a green edge, both classes decided, is chosen by a click
            if (!hoveredEdge || !hoveredEdge.superClassAssumption) {
                return Semantizer.closeGraphHoverPopup(self.relationEdgePopupDivId);
            }
            Semantizer.showGraphHoverPopup(self.relationEdgePopupDivId, hoveredEdgeId, event, function () {
                return self.getRelationEdgePopupContent(hoveredEdgeId);
            });
        });
        $(stepGraph.network.canvas.frame.canvas).on("mouseleave", function () {
            Semantizer.closeGraphHoverPopup(self.relationEdgePopupDivId);
        });
    };

    self.addRelationToCombination = function (relationCombinations, { relation, propertyOption, superClassAssumption, isDecided, isVague }) {
        // an edge points the way its property reads, against the foreign key for an inverse option
        var isInverse = Boolean(propertyOption) && propertyOption.inverse;
        var fromNodeId = self.getClassNodeId(isInverse ? relation.toClass : relation.fromClass);
        var toNodeId = self.getClassNodeId(isInverse ? relation.fromClass : relation.toClass);
        var edgeId =
            fromNodeId +
            ">" +
            toNodeId +
            (superClassAssumption ? "|" + superClassAssumption.class + "|" + superClassAssumption.superClass : "") +
            (propertyOption ? "|" + propertyOption.propertyIri + "|" + propertyOption.inverse : "") +
            (isVague ? "|vague" : "");
        if (!relationCombinations.combinationById[edgeId]) {
            var classPairId = self.getClassPairId(fromNodeId, toNodeId);
            if (!relationCombinations.combinationIdsByClassPair[classPairId]) {
                relationCombinations.combinationIdsByClassPair[classPairId] = [];
            }
            relationCombinations.combinationIdsByClassPair[classPairId].push(edgeId);
            relationCombinations.combinationById[edgeId] = {
                id: edgeId,
                from: fromNodeId,
                to: toNodeId,
                superClassAssumption: superClassAssumption,
                isVague: isVague,
                relations: [],
                decidedPropertyOption: null,
                bestPropertyOption: null,
                isEveryRelationDecided: true,
            };
        }
        var relationEdge = relationCombinations.combinationById[edgeId];
        if (relationEdge.relations.indexOf(relation) < 0) {
            relationEdge.relations.push(relation);
        }
        if (!isDecided) {
            relationEdge.isEveryRelationDecided = false;
        }
        if (propertyOption && isDecided) {
            relationEdge.decidedPropertyOption = propertyOption;
        }
        if (propertyOption && !isDecided && (!relationEdge.bestPropertyOption || propertyOption.probability > relationEdge.bestPropertyOption.probability)) {
            relationEdge.bestPropertyOption = propertyOption;
        }
    };

    self.getClassNodeId = function (classLabel) {
        var classNodeId = "class|" + classLabel;
        return classNodeId;
    };

    // { decidedSuperClass, parentOptions } of a class: from stepClasses while drawRelationsGraph builds the edges, the graph
    // not drawn yet, else from its node; on the ontology step, which draws no class node, only the superclass of the class
    // plan, decided else the most probable, as that step draws it; empty for a class not drawn, or on another step
    self.getClassSuperClasses = function (classLabel, stepClasses) {
        var classSuperClasses = null;
        if (stepClasses) {
            classSuperClasses = stepClasses.find((stepClass) => stepClass.classLabel == classLabel);
        } else if (Semantizer.workflowSteps[Semantizer.currentStepIndex].isOntologyStep) {
            var plannedClass = self.getDecidedClassPlan()[classLabel];
            classSuperClasses = plannedClass ? { decidedSuperClass: plannedClass.superClassLabel } : null;
        } else {
            var classNode = Semantizer.stepGraph.data.nodes.get(self.getClassNodeId(classLabel));
            classSuperClasses = classNode ? classNode.data : null;
        }
        if (!classSuperClasses) {
            return {};
        }
        return classSuperClasses;
    };

    // the report of the plan is left to the ontology and build steps
    self.getDecidedClassPlan = function () {
        var classPlan = Semantizer_MappingBuild.getClassPlan(Semantizer.decidedSemantizer, { mostProbableOptionLines: [], notBuiltLines: [] });
        return classPlan;
    };

    // the IRI a relation end is matched with the domain or range of a property: the class itself when a source holds it,
    // else its decided superclass, the nearest one in a source under a local class; null while its superclass is undecided
    self.getDecidedClassIri = function (classLabel) {
        var classPlan = self.getDecidedClassPlan();
        var plannedClass = classPlan[classLabel];
        if (!plannedClass) {
            return null;
        }
        // on step 4 a new class may have no decided superclass, where the plan takes the most probable
        if (!plannedClass.classIri && !self.getClassSuperClasses(classLabel).decidedSuperClass) {
            return null;
        }
        var decidedClassIri = Semantizer_OntologyBuild.getClassOrSuperClassIriInSource(classPlan, classLabel);
        return decidedClassIri;
    };

    // the same id for two classes, or two class nodes, either way
    self.getClassPairId = function (firstClass, secondClass) {
        var classPair = [firstClass, secondClass];
        classPair.sort();
        var classPairId = classPair.join(">");
        return classPairId;
    };

    // the edges of the step 4 graph as drawRelationsGraph built them, none on another step
    self.getRelationEdges = function () {
        if (!Semantizer.stepGraph || !Semantizer.stepGraph.network) {
            return [];
        }
        var relationVisEdges = Semantizer.stepGraph.data.edges.get({ filter: (edge) => Boolean(edge.data && edge.data.relations) });
        var relationEdges = relationVisEdges.map((relationVisEdge) => relationVisEdge.data);
        return relationEdges;
    };

    // the width of the longest line of a label drawn in a font, in canvas pixels
    self.getLabelWidth = function (label, font) {
        var canvasContext = document.createElement("canvas").getContext("2d");
        canvasContext.font = font;
        var labelLines = label.split("\n");
        var lineWidths = labelLines.map((labelLine) => canvasContext.measureText(labelLine).width);
        var labelWidth = Math.max(...lineWidths);
        return labelWidth;
    };

    // the button of each class with superclass options, right of its label, as the subclass button of KGquery_graph;
    // inside the frame of vis, so that the next graph drawn takes them away
    self.addSuperClassButtons = function () {
        var network = Semantizer.stepGraph.network;
        var classNodesWithParentOptions = Semantizer.stepGraph.data.nodes.get({ filter: (classNode) => Boolean(classNode.data.parentOptions) });
        classNodesWithParentOptions.forEach(function (classNode) {
            var classLabel = classNode.data.classLabel;
            var superClassButton = $("<button type='button' class='arrow-icon slsv slsv-invisible-button semantizer-superClassButton'>");
            superClassButton.data("classLabel", classLabel);
            // no padding: the button keeps the size of the room left for it in the box, at every zoom; no background: the
            // white of the button style shows as a frame on the colored box
            superClassButton.css({ position: "absolute", transform: "translate(0,-50%)", cursor: "pointer", padding: 0, backgroundColor: "transparent" });
            superClassButton.on("click", function (event) {
                event.stopPropagation();
                self.showSuperClassMenu(classLabel, event);
            });
            $(network.canvas.frame).append(superClassButton);
        });
        self.placeSuperClassButtons();
        network.on("afterDrawing", self.placeSuperClassButtons);
    };

    self.placeSuperClassButtons = function () {
        var network = Semantizer.stepGraph.network;
        var buttonSize = Math.round(self.superClassButtonLayout.size * network.getScale());
        $(network.canvas.frame)
            .find(".semantizer-superClassButton")
            .each(function () {
                var superClassButton = $(this);
                var classNodeId = self.getClassNodeId(superClassButton.data("classLabel"));
                if (Semantizer.stepGraph.data.nodes.get(classNodeId).hidden) {
                    return superClassButton.hide();
                }
                var nodePosition = network.getPositions([classNodeId])[classNodeId];
                var labelWidth = self.getLabelWidth(Semantizer.stepGraph.data.nodes.get(classNodeId).label, self.nodeLabelFont);
                var buttonPosition = network.canvasToDOM({ x: nodePosition.x + labelWidth / 2 + self.superClassButtonLayout.gap, y: nodePosition.y });
                superClassButton.show().css({ left: buttonPosition.x, top: buttonPosition.y, width: buttonSize, height: buttonSize, backgroundSize: "contain" });
            });
    };

    // the superclass options of a class with their probability, the decided one checked: a choice is a decision of the class,
    // and the edges of its relations are drawn again for it
    self.showSuperClassMenu = function (classLabel, event) {
        var classLabelArgument = Semantizer_GraphPopupMenu.getOnclickArgument(classLabel);
        var classSuperClasses = self.getClassSuperClasses(classLabel);
        var decidedSuperClass = classSuperClasses.decidedSuperClass;
        var menuHtml = "";
        classSuperClasses.parentOptions.forEach(function (parentOption, superClassOptionIndex) {
            var checkText = parentOption.parentLabel == decidedSuperClass ? "&#10003; " : "";
            var optionText = CommonBotFunctions.escapeHtml(parentOption.parentLabel) + " " + parentOption.probability + "%";
            menuHtml += '<span class="popupMenuItem" onclick="Semantizer_Relations.chooseSuperClass(' + classLabelArgument + ", " + superClassOptionIndex + ')">' + checkText + optionText + "</span>";
        });
        var undecidedCheckText = decidedSuperClass ? "" : "&#10003; ";
        menuHtml += '<span class="popupMenuItem" onclick="Semantizer_Relations.chooseSuperClass(' + classLabelArgument + ', null)">' + undecidedCheckText + "Not decided</span>";
        $("#popupMenuWidgetDiv").html(menuHtml);
        PopupMenuWidget.showPopup({ x: event.clientX, y: event.clientY }, "popupMenuWidgetDiv");
    };

    self.chooseSuperClass = function (classLabel, superClassOptionIndex) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var parentOptions = self.getClassSuperClasses(classLabel).parentOptions;
        if (!parentOptions) {
            return;
        }
        var parentOption = superClassOptionIndex == null ? null : parentOptions[superClassOptionIndex];
        var superClassDecision = { class: classLabel, superClass: parentOption ? parentOption.parentLabel : null };
        self.applySuperClassDecision(superClassDecision, function (error) {
            if (error) {
                return MainController.errorAlert(error);
            }
        });
    };

    // calculate layers to have a good spatial distribution of the classes
    // orchestration classes at the center, master data around, core reference data outside; a class sits near the classes it is linked to, so few edges cross
    self.placeClassesOnLayers = function (stepClasses, relations) {
        // in canvas pixels, the distance between two layers of classes around the center, and the classes a layer holds per
        // layer of distance
        var layerSpacing = 500;
        var layerCapacityStep = 6;
        var layerOrderByStepName = ["orchestrations", "masterData", "coreReferenceData"];
        var neighbourClassLabelsByClassLabel = {};
        stepClasses.forEach((stepClass) => (neighbourClassLabelsByClassLabel[stepClass.classLabel] = []));
        relations.forEach(function (relation) {
            if (relation.fromClass == relation.toClass) {
                return;
            }
            // a shared key gives several relations between the same two classes: one neighbour
            if (neighbourClassLabelsByClassLabel[relation.fromClass].indexOf(relation.toClass) > -1) {
                return;
            }
            neighbourClassLabelsByClassLabel[relation.fromClass].push(relation.toClass);
            neighbourClassLabelsByClassLabel[relation.toClass].push(relation.fromClass);
        });
        var layerRankByClass = {};
        stepClasses.forEach((stepClass) => (layerRankByClass[stepClass.classLabel] = layerOrderByStepName.indexOf(stepClass.stepName)));
        var classesInLayerOrder = Object.keys(neighbourClassLabelsByClassLabel);
        classesInLayerOrder.sort(
            (classA, classB) =>
                layerRankByClass[classA] - layerRankByClass[classB] ||
                neighbourClassLabelsByClassLabel[classB].length - neighbourClassLabelsByClassLabel[classA].length ||
                classA.localeCompare(classB),
        );
        // a layer closes when full or when the step changes
        var classLayers = [];
        classesInLayerOrder.forEach(function (classLabel) {
            var lastLayer = classLayers[classLayers.length - 1];
            var layerCapacity = Math.max(1, (classLayers.length - 1) * layerCapacityStep);
            var isNewLayer = !lastLayer || lastLayer.length >= layerCapacity || layerRankByClass[lastLayer[0]] != layerRankByClass[classLabel];
            if (isNewLayer) {
                classLayers.push([classLabel]);
                return;
            }
            lastLayer.push(classLabel);
        });
        var angleByClass = {};
        var layerPositionByClassLabel = {};
        classLayers.forEach(function (layerClasses, layerIndex) {
            var layerRadius = layerIndex * layerSpacing;
            var preferredAngleByClass = {};
            layerClasses.forEach(function (classLabel, classIndex) {
                var placedNeighbours = neighbourClassLabelsByClassLabel[classLabel].filter((neighbour) => angleByClass[neighbour] != null);
                var neighbourAngles = placedNeighbours.map((neighbour) => angleByClass[neighbour]);
                var sumX = neighbourAngles.reduce((sum, angle) => sum + Math.cos(angle), 0);
                var sumY = neighbourAngles.reduce((sum, angle) => sum + Math.sin(angle), 0);
                preferredAngleByClass[classLabel] = neighbourAngles.length > 0 ? Math.atan2(sumY, sumX) : (2 * Math.PI * classIndex) / layerClasses.length;
            });
            layerClasses.sort((classA, classB) => preferredAngleByClass[classA] - preferredAngleByClass[classB]);
            layerClasses.forEach(function (classLabel, classIndex) {
                var angle = preferredAngleByClass[layerClasses[0]] + (2 * Math.PI * classIndex) / layerClasses.length;
                // the center holds no angle: its neighbours on the first layer keep their own order
                if (layerRadius > 0) {
                    angleByClass[classLabel] = angle;
                }
                layerPositionByClassLabel[classLabel] = { x: layerRadius * Math.cos(angle), y: layerRadius * Math.sin(angle) };
            });
        });
        return layerPositionByClassLabel;
    };

    // one class alone with its edges, labelled, and the classes they reach, zoomed on; no class shows every
    // edge faded and unlabelled; a graph drawn again is zoomed on at once
    self.focusClassRelations = function (classNodeId, isWithoutAnimation) {
        var focusAnimation = { duration: 400 };
        // a clicked class gathers the classes its relations reach on a circle around it, at least this far, back to their layer after
        var minimumFocusRadius = 400;
        // the classes reached move away until no labels overlap, the circle growing by a factor a few times at most
        var focusRadiusGrowthFactor = 1.3;
        var maxSpreadAttempts = 6;
        // the edges of a focused class proposed under a superclass an undecided class may still take, one color each
        var superClassAssumptionColors = ["#d62828", "#0077b6", "#f77f00", "#6d597a", "#8d6e63", "#ff006e", "#00a6a6", "#bc6c25"];
        self.focusedClassNodeId = classNodeId;
        var shownClassNodeIds = classNodeId ? [classNodeId] : null;
        var legendKeys = new Set();
        // each superclass assumed by the edges shown takes the next color, so that two undecided classes never share one
        var superClassAssumptionLegendItems = [];
        var colorBySuperClassAssumptionId = {};
        var shownEdges = [];
        var relationEdges = self.getRelationEdges();
        // every superclass an undecided class of a shown edge may take, drawn or not, so that its swatch matches its edges
        relationEdges.forEach(function (relationEdge) {
            if (!self.isRelationEdgeOfClass(relationEdge, classNodeId)) {
                return;
            }
            relationEdge.relations.forEach(function (relation) {
                var openClass = self.getClassWithOpenSuperClass(relation);
                if (!openClass || self.hasTwoOpenSuperClasses(relation)) {
                    return;
                }
                self.getClassSuperClasses(openClass).parentOptions.forEach(function (parentOption) {
                    var assumption = { class: openClass, superClass: parentOption.parentLabel };
                    var superClassAssumptionId = self.getSuperClassAssumptionId(assumption);
                    if (colorBySuperClassAssumptionId[superClassAssumptionId]) {
                        return;
                    }
                    var colorRank = superClassAssumptionLegendItems.length % superClassAssumptionColors.length;
                    colorBySuperClassAssumptionId[superClassAssumptionId] = superClassAssumptionColors[colorRank];
                    var legendText = self.getSuperClassProbabilityText(assumption) + " (" + assumption.class + ")";
                    superClassAssumptionLegendItems.push({ label: legendText, color: colorBySuperClassAssumptionId[superClassAssumptionId], swatch: "line", cat: superClassAssumptionId });
                });
            });
        });
        var edgeUpdates = relationEdges.map(function (relationEdge) {
            var isEdgeOfClass = self.isRelationEdgeOfClass(relationEdge, classNodeId);
            if (!classNodeId || isEdgeOfClass) {
                legendKeys.add(relationEdge.joinKind);
            }
            var edgeColor = Semantizer.relationEdgeStyle.fadedColor;
            if (isEdgeOfClass) {
                shownClassNodeIds.push(relationEdge.from, relationEdge.to);
                shownEdges.push(relationEdge);
                edgeColor = relationEdge.isVague ? Semantizer.relationEdgeStyle.vagueColor : Semantizer.relationEdgeStyle.focusedColor;
            }
            if (isEdgeOfClass && relationEdge.superClassAssumption) {
                edgeColor = colorBySuperClassAssumptionId[self.getSuperClassAssumptionId(relationEdge.superClassAssumption)];
            }
            var edgeUpdate = {
                id: relationEdge.id,
                hidden: Boolean(classNodeId) && !isEdgeOfClass,
                label: isEdgeOfClass ? relationEdge.label : "",
                color: edgeColor,
                font: { color: edgeColor },
            };
            return edgeUpdate;
        });
        // the classes reached, by their angle on the layers, spread evenly on the circle of the class
        var focusedClassCenter = classNodeId ? self.getLayoutPosition(classNodeId) : null;
        var reachedClassNodeIds = shownClassNodeIds
            ? shownClassNodeIds.filter((shownClassNodeId, shownClassIndex) => shownClassNodeId != classNodeId && shownClassNodeIds.indexOf(shownClassNodeId) == shownClassIndex)
            : [];
        reachedClassNodeIds.sort(
            (classNodeIdA, classNodeIdB) => self.getLayoutAngleFromFocusedClass(classNodeIdA, focusedClassCenter) - self.getLayoutAngleFromFocusedClass(classNodeIdB, focusedClassCenter),
        );
        var drawnClassNodeIds = Semantizer.stepGraph.data.nodes.getIds();
        var shownNodeIds = shownClassNodeIds ? drawnClassNodeIds.filter((drawnClassNodeId) => shownClassNodeIds.indexOf(drawnClassNodeId) > -1) : drawnClassNodeIds;
        var focusCircle = { focusedClassCenter: focusedClassCenter, reachedClassNodeIds: reachedClassNodeIds, drawnClassNodeIds: drawnClassNodeIds, shownNodeIds: shownNodeIds };
        Semantizer.stepGraph.data.edges.update(edgeUpdates);
        // a circle long enough for the classes side by side, one superClassSpacing each, then larger until no labels overlap
        var focusRadius = Math.max(minimumFocusRadius, (reachedClassNodeIds.length * Semantizer.superClassSpacing) / Math.PI);
        self.placeClassNodesForFocus(focusCircle, focusRadius);
        for (var spreadAttempt = 0; classNodeId && spreadAttempt < maxSpreadAttempts && self.hasOverlappingEdgeLabels(shownEdges); spreadAttempt++) {
            focusRadius *= focusRadiusGrowthFactor;
            self.placeClassNodesForFocus(focusCircle, focusRadius);
        }
        Semantizer.stepGraph.network.fit({ nodes: shownNodeIds, animation: isWithoutAnimation ? false : focusAnimation });
        var shownNodes = Semantizer.stepGraph.data.nodes.get(shownNodeIds);
        shownNodes.forEach(function (shownNode) {
            legendKeys.add(shownNode.data.stepKind);
            if (!shownNode.data.isDecided) {
                legendKeys.add("undecidedClass");
            }
        });
        Semantizer_Classes.renderStepLegend(legendKeys, superClassAssumptionLegendItems);
        // a node left selected is deselected by the next click, and VisjsGraphClass then clears the whole selection: the
        // relation clicked would read as a click outside
        Semantizer.stepGraph.network.unselectAll();
    };

    self.isRelationEdgeOfClass = function (relationEdge, classNodeId) {
        var isEdgeOfClass = Boolean(classNodeId) && (relationEdge.from == classNodeId || relationEdge.to == classNodeId);
        return isEdgeOfClass;
    };

    self.getLayoutPosition = function (classNodeId) {
        var classNode = Semantizer.stepGraph.data.nodes.get(classNodeId);
        var layoutPosition = classNode.data.layoutPosition;
        return layoutPosition;
    };

    self.getLayoutAngleFromFocusedClass = function (reachedClassNodeId, focusedClassCenter) {
        var layoutPosition = self.getLayoutPosition(reachedClassNodeId);
        var layoutAngle = Math.atan2(layoutPosition.y - focusedClassCenter.y, layoutPosition.x - focusedClassCenter.x);
        return layoutAngle;
    };

    self.placeClassNodesForFocus = function (focusCircle, focusRadius) {
        // in radians, canvas y downward: the whole circle from the top
        var focusCircleSector = { start: -Math.PI / 2, span: 2 * Math.PI };
        var shiftByClassNodeId = {};
        focusCircle.reachedClassNodeIds.forEach(function (reachedClassNodeId, reachedClassIndex) {
            var layoutPosition = self.getLayoutPosition(reachedClassNodeId);
            var angle = focusCircleSector.start + (focusCircleSector.span * (reachedClassIndex + 0.5)) / focusCircle.reachedClassNodeIds.length;
            shiftByClassNodeId[reachedClassNodeId] = {
                x: focusCircle.focusedClassCenter.x + focusRadius * Math.cos(angle) - layoutPosition.x,
                y: focusCircle.focusedClassCenter.y + focusRadius * Math.sin(angle) - layoutPosition.y,
            };
        });
        var nodeUpdates = focusCircle.drawnClassNodeIds.map(function (classNodeId) {
            var layoutPosition = self.getLayoutPosition(classNodeId);
            var classShift = shiftByClassNodeId[classNodeId] || { x: 0, y: 0 };
            var nodeUpdate = { id: classNodeId, hidden: focusCircle.shownNodeIds.indexOf(classNodeId) < 0, x: layoutPosition.x + classShift.x, y: layoutPosition.y + classShift.y };
            return nodeUpdate;
        });
        Semantizer.stepGraph.data.nodes.update(nodeUpdates);
    };

    // the superclasses of the combination an option holds under, one per end undecided when it was proposed; a proposal
    // saved before the combinations assumes one class
    self.getPropertyOptionAssumptions = function (propertyOption) {
        if (!propertyOption.assumes) {
            return [];
        }
        var optionAssumptions = Array.isArray(propertyOption.assumes) ? propertyOption.assumes : [propertyOption.assumes];
        return optionAssumptions;
    };

    // the options of a relation still possible: an option assuming a superclass the user did not decide for its class drops out
    self.getPossiblePropertyOptions = function (relation, stepClasses) {
        var possibleOptions = (relation.propertyOptions || []).filter(function (propertyOption) {
            var isPossible = self.getPropertyOptionAssumptions(propertyOption).every(function (assumption) {
                var decidedSuperClass = self.getClassSuperClasses(assumption.class, stepClasses).decidedSuperClass;
                return !decidedSuperClass || decidedSuperClass == assumption.superClass;
            });
            return isPossible;
        });
        return possibleOptions;
    };

    // the superclass an option assumes for a class still undecided, null once all are decided
    self.getOpenSuperClassAssumption = function (propertyOption, stepClasses) {
        var openAssumption = self.getPropertyOptionAssumptions(propertyOption).find((assumption) => !self.getClassSuperClasses(assumption.class, stepClasses).decidedSuperClass) || null;
        return openAssumption;
    };

    self.getSuperClassProbabilityText = function (assumption) {
        var parentOptions = self.getClassSuperClasses(assumption.class).parentOptions || [];
        var assumedParent = parentOptions.find((parentOption) => parentOption.parentLabel == assumption.superClass);
        var probabilityText = assumedParent ? " " + assumedParent.probability + "%" : "";
        var superClassProbabilityText = assumption.superClass + probabilityText;
        return superClassProbabilityText;
    };

    // shown on hover: every relation of an edge with the options its edge draws, under the superclass of the edge, each a
    // choice; texts of the model, never read as html
    self.getRelationEdgePopupContent = function (edgeId) {
        var visEdge = Semantizer.stepGraph.data.edges.get(edgeId);
        var edgeRelations = visEdge.data.relations;
        var assumption = visEdge.data.superClassAssumption;
        var popupContent = $("<div>");
        if (assumption) {
            // the color focusClassRelations gave the edge, its swatch in the legend
            var assumptionColor = visEdge.color || Semantizer.relationEdgeStyle.focusedColor;
            var swatch = $("<div style='display:inline-block;width:10px;height:10px;margin-right:4px'>").css("background", assumptionColor);
            var superClassText = $("<b>").css("color", assumptionColor).text(self.getSuperClassProbabilityText(assumption));
            var classText = $("<div style='display:inline;color:#777'>").text(" (" + assumption.class + ")");
            popupContent.append($("<div>").append(swatch, superClassText, classText));
        }
        edgeRelations.forEach(function (relation) {
            popupContent.append($("<div style='margin-top:6px;font-weight:bold'>").text(relation.fromClass + " → " + relation.toClass), $("<div>").text(self.getRelationTablesText(relation)));
            if (self.hasTwoOpenSuperClasses(relation)) {
                popupContent.append($("<div>").text("Both superclasses undecided: decide one with the button of its class"));
                return;
            }
            var edgePropertyOptions = self.getEdgePropertyOptions(relation, assumption);
            edgePropertyOptions.forEach(function (propertyOption) {
                var isDecided = Boolean(relation.decision) && relation.decision.propertyIri == propertyOption.propertyIri;
                var inverseReadingText = propertyOption.inverse ? ", read from " + relation.toClass : "";
                var optionText = (isDecided ? "✓ " : "") + propertyOption.propertyLabel + " " + propertyOption.probability + "%" + inverseReadingText;
                var optionButton = $("<button type='button' class='semantizer-relationEdgePopupOption'>").text(optionText);
                optionButton.on("click", function () {
                    PopupMenuWidget.hidePopup(self.relationEdgePopupDivId);
                    Semantizer.closeCard();
                    self.chooseRelationPropertyOption(relation, propertyOption);
                });
                popupContent.append(optionButton);
            });
            if (edgePropertyOptions.length == 0) {
                popupContent.append($("<div>").text("no proposal"));
            }
        });
        return popupContent;
    };

    self.getRelationLabel = function (relation) {
        var relationLabel = relation.fromClass + " -> " + relation.toClass;
        return relationLabel;
    };

    // the relations of step 4, none before the step is proposed
    self.getRelations = function (decidedSemantizer) {
        var relations = (decidedSemantizer.links || {}).links || [];
        return relations;
    };

    // a relation of step 4, null once it is no longer in the proposals
    self.getRelation = function (relationId) {
        var relations = self.getRelations(Semantizer.decidedSemantizer);
        var relation = relations.find((candidateRelation) => candidateRelation.id == relationId) || null;
        return relation;
    };

    // the decision of a relation goes through the server as the changes of the chat do; callback once saved, if given
    self.applyRelationDecision = function (relation, propertyIri, callback) {
        Semantizer.changeProposalByHand("apply_link_decision", { step: "links", link: relation.id, property: propertyIri }, callback);
    };

    // an option assuming a superclass still undecided decides it first, then the property
    self.chooseRelationPropertyOption = function (relation, propertyOption) {
        var openAssumption = self.getOpenSuperClassAssumption(propertyOption);
        if (!openAssumption) {
            return self.applyRelationDecision(relation, propertyOption.propertyIri);
        }
        var relationCard = Semantizer_RelationCard.currentRelationCard;
        self.applySuperClassDecision(openAssumption, function (error) {
            if (error) {
                return MainController.errorAlert(error);
            }
            // the step drawn again after the superclass closed the card
            Semantizer_RelationCard.currentRelationCard = relationCard;
            self.applyRelationDecision(relation, propertyOption.propertyIri);
        });
    };

    // the labels of the shown edges, written along their line at its middle as vis.js draws them, each taken as points
    // a few pixels apart on its length: two labels overlap when points of both are closer than a label height, in canvas
    // pixels
    self.hasOverlappingEdgeLabels = function (shownRelationEdges) {
        // the labels of vis.js edges, by default
        var edgeLabelFont = "14px arial";
        // in canvas pixels between two points of a label, and in fractions of the line on each side of its middle
        var pointStep = 8;
        var tangentHalfSpan = 0.05;
        var network = Semantizer.stepGraph.network;
        var shownLabels = shownRelationEdges.map(function (relationEdge) {
            var edgeType = network.body.edges[relationEdge.id].edgeType;
            // the direction of the line at its middle, from two points on each side of it
            var labelCenter = edgeType.getPoint(0.5);
            var tangentStart = edgeType.getPoint(0.5 - tangentHalfSpan);
            var tangentEnd = edgeType.getPoint(0.5 + tangentHalfSpan);
            var tangentLength = Math.hypot(tangentEnd.x - tangentStart.x, tangentEnd.y - tangentStart.y) || 1;
            var labelWidth = self.getLabelWidth(relationEdge.label, edgeLabelFont);
            var labelLines = relationEdge.label.split("\n");
            var labelPoints = [];
            for (var distanceFromStart = 0; distanceFromStart <= labelWidth; distanceFromStart += pointStep) {
                var distanceFromCenter = distanceFromStart - labelWidth / 2;
                labelPoints.push({
                    x: labelCenter.x + (distanceFromCenter * (tangentEnd.x - tangentStart.x)) / tangentLength,
                    y: labelCenter.y + (distanceFromCenter * (tangentEnd.y - tangentStart.y)) / tangentLength,
                });
            }
            var shownLabel = { points: labelPoints, lineCount: labelLines.length };
            return shownLabel;
        });
        var hasOverlappingEdgeLabels = shownLabels.some(function (shownLabel, labelIndex) {
            var laterShownLabels = shownLabels.slice(labelIndex + 1);
            var isOverlapping = laterShownLabels.some((laterShownLabel) => self.areEdgeLabelsTooClose(shownLabel, laterShownLabel));
            return isOverlapping;
        });
        return hasOverlappingEdgeLabels;
    };

    // two labels keep apart by half the height of each
    self.areEdgeLabelsTooClose = function (shownLabel, otherShownLabel) {
        // the labels of vis.js edges, by default
        var edgeLabelHeight = 20;
        var minimumDistance = (edgeLabelHeight * (shownLabel.lineCount + otherShownLabel.lineCount)) / 2;
        var areTooClose = shownLabel.points.some((labelPoint) => otherShownLabel.points.some((otherPoint) => Math.hypot(labelPoint.x - otherPoint.x, labelPoint.y - otherPoint.y) < minimumDistance));
        return areTooClose;
    };

    self.isSuperClassOpen = function (classLabel, stepClasses) {
        var classSuperClasses = self.getClassSuperClasses(classLabel, stepClasses);
        var isSuperClassOpen = Boolean(classSuperClasses.parentOptions) && !classSuperClasses.decidedSuperClass;
        return isSuperClassOpen;
    };

    // both ends undecided: too vague for a property, the relation is drawn without one until a superclass is decided
    self.hasTwoOpenSuperClasses = function (relation, stepClasses) {
        var hasTwoOpenSuperClasses = relation.fromClass != relation.toClass && self.isSuperClassOpen(relation.fromClass, stepClasses) && self.isSuperClassOpen(relation.toClass, stepClasses);
        return hasTwoOpenSuperClasses;
    };

    // whether the domain and range of the property of an option fit the superclasses each end may still take: the decided
    // one, else the one the option assumes, else any; a proposal made before the pairs were kept, or a pair it did not read
    // as a superclass decided since, keeps the option
    self.isPropertyOptionFitting = function (relation, propertyOption, stepClasses) {
        if (!relation.fittingPropertiesByClassPair) {
            return true;
        }
        // an inverse option holds from the TO class to the FROM class
        var domainSuperClassIris = self.getPossibleSuperClassIris(propertyOption, propertyOption.inverse ? relation.toClass : relation.fromClass, stepClasses);
        var rangeSuperClassIris = self.getPossibleSuperClassIris(propertyOption, propertyOption.inverse ? relation.fromClass : relation.toClass, stepClasses);
        var fittingPropertiesEntries = Object.entries(relation.fittingPropertiesByClassPair);
        var matchingClassPairEntries = fittingPropertiesEntries.filter(function ([classPairIris]) {
            var [domainIri, rangeIri] = classPairIris.split(" ");
            var isReadPair = (!domainSuperClassIris || domainSuperClassIris.includes(domainIri)) && (!rangeSuperClassIris || rangeSuperClassIris.includes(rangeIri));
            return isReadPair;
        });
        if (matchingClassPairEntries.length == 0) {
            return true;
        }
        var isPropertyOptionFitting = matchingClassPairEntries.some(([, fittingProperties]) => fittingProperties.includes(propertyOption.propertyIri));
        return isPropertyOptionFitting;
    };

    // the superclasses an end of an option may take, null for an end without superclass options
    self.getPossibleSuperClassIris = function (propertyOption, classLabel, stepClasses) {
        var classSuperClasses = self.getClassSuperClasses(classLabel, stepClasses);
        var parentOptions = classSuperClasses.parentOptions;
        if (!parentOptions) {
            return null;
        }
        var classAssumption = self.getPropertyOptionAssumptions(propertyOption).find((assumption) => assumption.class == classLabel);
        var assumedSuperClass = classAssumption ? classAssumption.superClass : null;
        var endSuperClass = classSuperClasses.decidedSuperClass || assumedSuperClass;
        var endParentOptions = endSuperClass ? parentOptions.filter((parentOption) => parentOption.parentLabel == endSuperClass) : parentOptions;
        var endIris = endParentOptions.map((parentOption) => parentOption.parentId);
        return endIris;
    };

    // the options a relation draws, fitting its decided superclasses; while an end is undecided, those assuming one of its
    // superclasses, an edge each: the options assuming the other end were proposed with this one open. One per
    // property, way and open assumption
    self.getDrawnPropertyOptions = function (relation, stepClasses) {
        var possibleOptions = self.getPossiblePropertyOptions(relation, stepClasses);
        var fittingOptions = possibleOptions.filter((propertyOption) => self.isPropertyOptionFitting(relation, propertyOption, stepClasses));
        var hasUndecidedEnd = self.isSuperClassOpen(relation.fromClass, stepClasses) || self.isSuperClassOpen(relation.toClass, stepClasses);
        var candidateOptions = hasUndecidedEnd ? fittingOptions.filter((propertyOption) => !propertyOption.assumes || self.getOpenSuperClassAssumption(propertyOption, stepClasses)) : fittingOptions;
        // both ends decided: the same property may come from the options of each end
        var bestOptionByDrawnOptionId = {};
        candidateOptions.forEach(function (propertyOption) {
            var openAssumption = self.getOpenSuperClassAssumption(propertyOption, stepClasses);
            var drawnOptionId = propertyOption.propertyIri + "|" + propertyOption.inverse + "|" + (openAssumption ? openAssumption.class + "|" + openAssumption.superClass : "");
            var bestOption = bestOptionByDrawnOptionId[drawnOptionId];
            // a tie between the options of the two ends goes to the first class by name, not to the order of the answer
            var isBetter =
                !bestOption ||
                propertyOption.probability > bestOption.probability ||
                (propertyOption.probability == bestOption.probability && self.getFirstAssumedClassLabel(propertyOption) < self.getFirstAssumedClassLabel(bestOption));
            if (isBetter) {
                bestOptionByDrawnOptionId[drawnOptionId] = propertyOption;
            }
        });
        var drawnOptions = Object.values(bestOptionByDrawnOptionId);
        drawnOptions.sort(
            (optionA, optionB) => optionB.probability - optionA.probability || optionA.propertyLabel.localeCompare(optionB.propertyLabel) || Number(optionA.inverse) - Number(optionB.inverse),
        );
        return drawnOptions;
    };

    self.getFirstAssumedClassLabel = function (propertyOption) {
        var optionAssumptions = self.getPropertyOptionAssumptions(propertyOption);
        var assumedClass = optionAssumptions.length > 0 ? optionAssumptions[0].class : "";
        return assumedClass;
    };

    // the relation as its property reads: from the TO class for an inverse option
    self.getRelationTripleText = function (relation, propertyOption) {
        var subjectClass = propertyOption.inverse ? relation.toClass : relation.fromClass;
        var objectClass = propertyOption.inverse ? relation.fromClass : relation.toClass;
        var relationTripleText = subjectClass + " " + propertyOption.propertyLabel + " " + objectClass;
        return relationTripleText;
    };

    self.getClassWithOpenSuperClass = function (relation, stepClasses) {
        var openClass = [relation.fromClass, relation.toClass].find((classLabel) => self.isSuperClassOpen(classLabel, stepClasses));
        return openClass;
    };

    self.getSuperClassAssumptionId = function (assumption) {
        var superClassAssumptionId = assumption.class + "|" + assumption.superClass;
        return superClassAssumptionId;
    };

    // the drawn options of a relation grouped by the superclass of its undecided end they assume, best first, in the order of
    // the superclasses; the options assuming none, or a superclass the class no longer offers, in a last group without one
    self.getSuperClassAssumptionGroups = function (relation, stepClasses) {
        var drawnOptions = self.getDrawnPropertyOptions(relation, stepClasses);
        var openClass = self.getClassWithOpenSuperClass(relation, stepClasses);
        var parentOptions = openClass ? self.getClassSuperClasses(openClass, stepClasses).parentOptions : [];
        var superClassAssumptionGroups = parentOptions.map(function (parentOption) {
            var assumedOptions = drawnOptions.filter(
                (propertyOption) =>
                    self.getOpenSuperClassAssumption(propertyOption, stepClasses) && self.getOpenSuperClassAssumption(propertyOption, stepClasses).superClass == parentOption.parentLabel,
            );
            var superClassAssumptionGroup = { assumption: { class: openClass, superClass: parentOption.parentLabel }, options: assumedOptions };
            return superClassAssumptionGroup;
        });
        var parentLabels = parentOptions.map((parentOption) => parentOption.parentLabel);
        var unassumedOptions = drawnOptions.filter(
            (propertyOption) => !self.getOpenSuperClassAssumption(propertyOption, stepClasses) || parentLabels.indexOf(self.getOpenSuperClassAssumption(propertyOption, stepClasses).superClass) < 0,
        );
        if (!openClass || unassumedOptions.length > 0) {
            superClassAssumptionGroups.push({ assumption: null, options: unassumedOptions });
        }
        return superClassAssumptionGroups;
    };

    // the edges a relation draws, at most maxEdgesPerRelation: one per superclass its undecided end may take, its other
    // options listed on hover; with both ends decided, the best options in turn
    self.getRelationEdgeOptions = function (relation, stepClasses) {
        var maxEdgesPerRelation = 3;
        var superClassAssumptionGroups = self.getSuperClassAssumptionGroups(relation, stepClasses);
        var edgeOptions = superClassAssumptionGroups.map((superClassAssumptionGroup) => ({
            propertyOption: superClassAssumptionGroup.options[0] || null,
            superClassAssumption: superClassAssumptionGroup.assumption,
        }));
        var longestOptionCount = Math.max(...superClassAssumptionGroups.map((superClassAssumptionGroup) => superClassAssumptionGroup.options.length));
        for (var optionRank = 1; optionRank < longestOptionCount; optionRank++) {
            var unassumedGroupsAtRank = superClassAssumptionGroups.filter((superClassAssumptionGroup) => !superClassAssumptionGroup.assumption && superClassAssumptionGroup.options[optionRank]);
            unassumedGroupsAtRank.forEach((superClassAssumptionGroup) =>
                edgeOptions.push({ propertyOption: superClassAssumptionGroup.options[optionRank], superClassAssumption: superClassAssumptionGroup.assumption }),
            );
        }
        var cappedEdgeOptions = edgeOptions.slice(0, maxEdgesPerRelation);
        return cappedEdgeOptions;
    };

    // the join a relation rests on: a foreign key declared in the database, one the AI found in the data, or the row holding both
    // classes, an implicit orchestration class in its columns included
    self.getRelationJoinKind = function (relation) {
        if (!relation.foreignKey) {
            return "row";
        }
        var joinKind = relation.foreignKey.foundInData ? "ai" : "declared";
        return joinKind;
    };

    self.getSuperClassAssumptionText = function (propertyOption) {
        var assumptionTexts = self.getPropertyOptionAssumptions(propertyOption).map((assumption) => assumption.class + " is a " + assumption.superClass);
        var assumptionText = assumptionTexts.length > 0 ? "if " + assumptionTexts.join(" and ") + ": " : "";
        return assumptionText;
    };

    // what carries a relation in the database, in one line: the join of a foreign key with whether the AI found its keys,
    // the row holding both classes, or the columns of the row carrying an implicit orchestration class
    self.getRelationJoinText = function (relation) {
        if (relation.sameRowTable) {
            return "same row of " + relation.sameRowTable;
        }
        if (relation.rowColumns) {
            return "columns " + relation.rowColumns.join(", ") + " of the row of " + relation.toClass;
        }
        var foreignKey = relation.foreignKey;
        var columnMatches = foreignKey.columns.map((column, columnIndex) => foreignKey.table + "." + column + " = " + foreignKey.referencedTable + "." + foreignKey.referencedColumns[columnIndex]);
        var aiPrimaryKeys = (Semantizer.decidedSemantizer && Semantizer.decidedSemantizer.primaryKeys) || [];
        var isAiPrimaryKey = aiPrimaryKeys.some((primaryKey) => primaryKey.table == foreignKey.referencedTable && primaryKey.columns.join(",") == foreignKey.referencedColumns.join(","));
        var keyOrigin = (isAiPrimaryKey ? "AI PK" : "PK") + " / " + (foreignKey.foundInData ? "AI FK" : "FK");
        var joinText = columnMatches.join(", ") + " (" + keyOrigin + ")";
        return joinText;
    };

    // the tables a relation joins, the foreign key pointing from one to the other; written from the TO table on an edge drawn
    // against the foreign key
    self.getRelationTablesText = function (relation, isAgainstForeignKey) {
        if (!relation.foreignKey) {
            return self.getRelationJoinText(relation);
        }
        var foreignKey = relation.foreignKey;
        var relationTablesText = isAgainstForeignKey ? foreignKey.referencedTable + " ← " + foreignKey.table : foreignKey.table + " → " + foreignKey.referencedTable;
        return relationTablesText;
    };

    // the options of a relation its edge draws: those assuming the open superclass of the edge, or none; none when both ends are open
    self.getEdgePropertyOptions = function (relation, edgeAssumption) {
        if (self.hasTwoOpenSuperClasses(relation)) {
            return [];
        }
        var edgePropertyOptions = self.getDrawnPropertyOptions(relation).filter(function (propertyOption) {
            var openAssumption = self.getOpenSuperClassAssumption(propertyOption);
            if (!edgeAssumption || !openAssumption) {
                return !edgeAssumption && !openAssumption;
            }
            var isEdgeAssumption = openAssumption.class == edgeAssumption.class && openAssumption.superClass == edgeAssumption.superClass;
            return isEdgeAssumption;
        });
        return edgePropertyOptions;
    };

    // the labelled edge of the class shown closest to a point, on its label or near its line; none outside a focus
    self.getShownRelationEdgeAt = function (screenPoint) {
        // in screen pixels, how far from the line or the label of a shown edge a click or a hover still takes it
        var edgeHoverTolerance = 12;
        if (!self.focusedClassNodeId || !screenPoint) {
            return null;
        }
        var network = Semantizer.stepGraph.network;
        var canvasPoint = network.DOMtoCanvas(screenPoint);
        var canvasTolerance = edgeHoverTolerance / network.getScale();
        var closestEdgeId = null;
        var closestDistance = canvasTolerance;
        self.getRelationEdges().forEach(function (relationEdge) {
            var visEdge = network.body.edges[relationEdge.id];
            if (!visEdge || visEdge.options.hidden || !visEdge.connected) {
                return;
            }
            var labelBox = visEdge.labelModule.size;
            var isOnLabel =
                canvasPoint.x >= labelBox.left - canvasTolerance &&
                canvasPoint.x <= labelBox.left + labelBox.width + canvasTolerance &&
                canvasPoint.y >= labelBox.top - canvasTolerance &&
                canvasPoint.y <= labelBox.top + labelBox.height + canvasTolerance;
            var lineDistance = visEdge.edgeType.getDistanceToEdge(visEdge.from.x, visEdge.from.y, visEdge.to.x, visEdge.to.y, canvasPoint.x, canvasPoint.y);
            var edgeDistance = isOnLabel ? 0 : lineDistance;
            if (edgeDistance < closestDistance) {
                closestDistance = edgeDistance;
                closestEdgeId = relationEdge.id;
            }
        });
        return closestEdgeId;
    };

    // a property of step 4 chosen under a superclass assumption decides the superclass of the class too, in the step of
    // steps 1 to 3 holding its proposal item, as its card would; no superclass leaves the class open until step 4. A superclass
    // chosen in step 4 is a trial: the next generation of step 4 proposes the relations under every superclass again
    self.applySuperClassDecision = function (superClassDecision, callback) {
        var isDecisionApplied = false;
        Semantizer.classStepAiProposalsKeys.forEach(function (stepName) {
            var stepProposals = Semantizer.decidedSemantizer[stepName];
            if (isDecisionApplied || !stepProposals) {
                return;
            }
            var assumedClassProposalItem = Semantizer.getStepItems(stepProposals).find((proposalItem) => Semantizer_Classes.getDecidedClassLabel(proposalItem) == superClassDecision.class);
            if (!assumedClassProposalItem) {
                return;
            }
            var parentOptions = Semantizer_Classes.getReadingClassification(assumedClassProposalItem).parentOptions || [];
            var assumedParent = parentOptions.find((parentOption) => parentOption.parentLabel == superClassDecision.superClass) || null;
            if (superClassDecision.superClass && !assumedParent) {
                return;
            }
            isDecisionApplied = true;
            var readingId = Semantizer_Classes.getDecidedReading(assumedClassProposalItem).id;
            var decision = assumedParent ? { readingId: readingId, superClassId: assumedParent.parentId, isChosenInLinks: true } : { readingId: readingId, superClassId: null, isLeftToLinks: true };
            Semantizer.applyClassDecision(assumedClassProposalItem, decision, stepName, callback);
        });
        if (!isDecisionApplied) {
            return callback(superClassDecision.superClass + " is no longer a superclass option of " + superClassDecision.class);
        }
    };

    return self;
})();

export default Semantizer_Relations;
window.Semantizer_Relations = Semantizer_Relations;
