import VisjsGraphClass from "../../graph/VisjsGraphClass.js";
import AIMappingModeler from "../aiMappingModeler/aiMappingModeler.js";
import AIMappingColumnsGraph from "../aiMappingModeler/aiMappingColumnsGraph.js";
import LegendOverlayWidget from "../../uiWidgets/legendOverlayWidget.js";

/**
 * Steps 1 to 3 of Semantizer: the graph of the classes proposed with their superclass options, and the card of a class proposal.
 * @module Semantizer_Classes
 */
var Semantizer_Classes = (function () {
    var self = {};

    // the proposal item whose card is shown and the choices made on it, not applied yet: { proposalId, currentSelectedReadingId,
    // currentSelectedSuperClassId, pointedSuperClassId }
    self.currentClassCard = null;

    // a class the server found in none of the upper ontologies keeps its bare label
    self.getSourcePrefixedLabel = function (source, label) {
        var classLabel = source ? AIMappingModeler.getClassLabelInTool(source, label) : label;
        return classLabel;
    };

    // the color of a class by the step it comes from, the same in every graph; a class of the upper ontologies, proposed as
    // a superclass, is blue
    self.classColorByStep = { masterData: "#2a9d8f", coreReferenceData: "#e05780", events: "#9b5de5", upperClass: "#00afef" };

    // the color of a class of steps 1 to 3 by its label, blue for any other class
    self.getClassColor = function (classLabel) {
        var classColor = self.classColorByStep[self.getClassStep(classLabel)];
        return classColor;
    };

    self.getClassStep = function (classLabel) {
        var classStep = ["masterData", "coreReferenceData", "events"].find(function (stepName) {
            var stepProposals = Semantizer.decidedSemantizer[stepName];
            return stepProposals && Semantizer.getStepItems(stepProposals).some((proposalItem) => self.getDecidedClassLabel(proposalItem, stepProposals) == classLabel);
        });
        var classKind = classStep || "upperClass";
        return classKind;
    };

    // every node and edge the graphs of the steps may draw, in the order of the legend
    self.getStepLegendItems = function () {
        var classStepLabels = { masterData: "Master data", coreReferenceData: "Core reference data", events: "Orchestration class", upperClass: "Class of the upper ontologies" };
        var workflowStep = Semantizer.workflowSteps[Semantizer.currentStepIndex];
        var columnColor = self.getLegendItem("Column").color;
        var classEdgeColor = AIMappingColumnsGraph.getClassEdge("", "", "", "").color;
        var stepLegendItems = {
            proposalData: { section: "nodes", label: "Tables", color: columnColor, swatch: "box" },
            unclassifiedProposal: { section: "nodes", label: "Not classified", color: columnColor, swatch: "dashedFrame" },
            newClass: { section: "nodes", label: "Proposed class", color: self.classColorByStep[workflowStep.aiProposalsKey], swatch: "box" },
            existingClass: { section: "nodes", label: "Existing class", color: self.classColorByStep[workflowStep.aiProposalsKey], swatch: "frame" },
            table: { section: "nodes", label: "Table", color: AIMappingColumnsGraph.getVisjsTableNode("").color, swatch: "box" },
            mappingColumn: { section: "nodes", label: "Column", color: columnColor, swatch: "box" },
            rowIndex: { section: "nodes", label: "Row", color: self.getLegendItem("RowIndex").color, swatch: "triangle" },
            masterData: { section: "nodes", label: classStepLabels.masterData, color: self.classColorByStep.masterData, swatch: "box" },
            coreReferenceData: { section: "nodes", label: classStepLabels.coreReferenceData, color: self.classColorByStep.coreReferenceData, swatch: "box" },
            events: { section: "nodes", label: "Orchestration class", color: self.classColorByStep.events, swatch: "box" },
            orchestrationClass: { section: "nodes", label: "Orchestration class", color: self.classColorByStep.events, swatch: "frame" },
            undecidedClass: { section: "nodes", label: "Undecided class", color: "#ffffff", swatch: "dashedFrame" },
            upperClass: { section: "nodes", label: "Upper class", color: self.classColorByStep.upperClass, swatch: "box" },
            columnTarget: { section: "nodes", label: "Value class", color: self.getLegendItem("Class").color, swatch: "box" },
            valueColumn: { section: "nodes", label: "Value column", color: Semantizer_Mapping.mappingValueColumnColor, swatch: "box" },
            valueGroup: { section: "nodes", label: "Group of values", color: Semantizer_Mapping.mappingValueColumnColor, swatch: "ellipse" },
            rdfType: { section: "edges", label: "rdf:type", color: classEdgeColor, swatch: "line" },
            datatypeProperty: { section: "edges", label: "Datatype property", color: LegendOverlayWidget.defaultColors.edge.DatatypeProperty, swatch: "dashed" },
            implicitClasses: { section: "edges", label: "Implicit classes, work in progress", color: classEdgeColor, swatch: "dotted" },
            subClassOf: { section: "edges", label: "Superclass", color: classEdgeColor, swatch: "line" },
            possibleSuperClass: { section: "edges", label: "Possible superclass", color: classEdgeColor, swatch: "dashed" },
            declared: { section: "edges", label: "Declared key", color: Semantizer_Relations.relationEdgeStyle.color, swatch: "line" },
            ai: { section: "edges", label: "AI key", color: Semantizer_Relations.relationEdgeStyle.color, swatch: "dashed" },
            row: { section: "edges", label: "Same row", color: Semantizer_Relations.relationEdgeStyle.color, swatch: "dotted" },
        };
        return stepLegendItems;
    };

    // after the canvas of vis.js, which would cover a legend added before it
    // superClassAssumptionLegendItems follow the edges of the step, as the superclasses the edges of a focused class are proposed under
    self.renderStepLegend = function (legendKeys, superClassAssumptionLegendItems) {
        var legendItems = { nodes: [], edges: [] };
        var stepLegendItemEntries = Object.entries(self.getStepLegendItems());
        stepLegendItemEntries.forEach(function ([legendKey, stepLegendItem]) {
            if (!legendKeys.has(legendKey)) {
                return;
            }
            var legendItem = { label: stepLegendItem.label, color: stepLegendItem.color, swatch: stepLegendItem.swatch };
            if (stepLegendItem.section == "nodes") {
                legendItem.type = legendKey;
            } else {
                legendItem.cat = legendKey;
            }
            legendItems[stepLegendItem.section].push(legendItem);
        });
        legendItems.edges = legendItems.edges.concat(superClassAssumptionLegendItems || []);
        // drawn again on each click of a class: a legend the user closed stays closed
        var shownLegend = LegendOverlayWidget.instances[Semantizer.graphDivId];
        var isLegendExpanded = shownLegend ? shownLegend.expanded : true;
        LegendOverlayWidget.destroy(Semantizer.graphDivId);
        LegendOverlayWidget.render(Semantizer.graphDivId, { title: "🔍 Legend", items: legendItems, initiallyExpanded: isLegendExpanded });
    };

    // the nodes look as the mapping graph draws a column and a class
    self.getLegendItem = function (nodeType) {
        var legendItem = AIMappingModeler.legendItemsArray.find((legendItemOfMapping) => legendItemOfMapping.label == nodeType);
        return legendItem;
    };

    // a proposal saved before the readings holds no reading: its class is the proposal item itself
    self.getReadings = function (proposalItem) {
        var proposalAsReading = { label: "", rowIs: "", inData: "", askBusiness: "", definition: proposalItem.definition, classKey: proposalItem.label };
        var readings = proposalItem.readings || [proposalAsReading];
        return readings;
    };

    // a reading of a proposal item by its id, the first one for an id it no longer holds
    self.getReading = function (proposalItem, readingId) {
        var readings = self.getReadings(proposalItem);
        var reading = readings.find((candidateReading) => candidateReading.id == readingId) || readings[0];
        return reading;
    };

    // the reading decided for a proposal item, the first one while undecided
    self.getDecidedReading = function (proposalItem) {
        var decidedReading = self.getReading(proposalItem, proposalItem.decision ? proposalItem.decision.readingId : null);
        return decidedReading;
    };

    // the local class a superclass option names, added by the chat; null for a class of the upper ontologies
    self.getLocalClass = function (parentOption) {
        var localClasses = Semantizer.currentStepProposals.localClasses || [];
        var localClass = localClasses.find((localClassItem) => localClassItem.label == parentOption.parentId) || null;
        return localClass;
    };

    // the classification of the reading chosen, the one the data point to most until a choice is applied
    self.getReadingClassification = function (proposalItem, readingId) {
        var reading = self.getReading(proposalItem, readingId);
        var classificationByClass = Semantizer.currentStepProposals.classificationByClass;
        var classification = (classificationByClass && classificationByClass[reading.classKey]) || proposalItem.classification;
        if (!classification) {
            classification = { classKind: "unclassified", reason: "not classified" };
        }
        return classification;
    };

    // the data mapped on the class, its tables or the columns of an implicit event, the main one first as the model names
    // them; a proposal saved without tables takes those step 3 found for its class, else the proposal label
    self.getProposalDataNames = function (proposalItem) {
        var eventsStepTables = ((Semantizer.decidedSemantizer.events || {}).classTables || {})[self.getDecidedClassLabel(proposalItem, Semantizer.currentStepProposals)];
        var dataNames = [proposalItem.tables, proposalItem.columns, eventsStepTables].find((candidateNames) => candidateNames && candidateNames.length > 0);
        return dataNames || [proposalItem.label];
    };

    // drawn as the mapping graph draws a mapped column: the proposal data node at the bottom, its class above it, and for a new class
    // its possible superclasses above the class, dashed until one is applied, one tree per proposal item
    self.drawStepGraph = function () {
        // the legend of the last step, the mapping list and its back button
        LegendOverlayWidget.destroy(Semantizer.graphDivId);
        $("#semantizer_mappingList, #semantizer_mappingBackButton").remove();
        if (Semantizer.workflowSteps[Semantizer.currentStepIndex].aiProposalsKey == "links") {
            return Semantizer_Relations.drawRelationsGraph();
        }
        if (Semantizer.workflowSteps[Semantizer.currentStepIndex].aiProposalsKey == "mapping") {
            return Semantizer_Mapping.drawMappingGraph();
        }
        var classLegendItem = self.getLegendItem("Class");
        var columnLegendItem = self.getLegendItem("Column");
        var nodes = [];
        var edges = [];
        var legendKeys = new Set(["proposalData"]);
        // the left edge of the next tree
        var nextTreeLeftX = 0;
        Semantizer.getStepItems(Semantizer.currentStepProposals).forEach(function (proposalItem) {
            var decision = proposalItem.decision || { superClassId: null };
            var classification = self.getReadingClassification(proposalItem, self.getDecidedReading(proposalItem).id);
            var isExistingClass = classification.classKind == "existingClass";
            var isUnclassified = classification.classKind == "unclassified";
            var parentOptions = classification.classKind == "newClass" ? classification.parentOptions : [];
            // an applied superclass leaves the other options out
            if (decision.superClassId) {
                parentOptions = parentOptions.filter((parentOption) => parentOption.parentId == decision.superClassId);
            }
            // the tree is centered in its own slots, so that its options never reach into the tree before it
            var treeWidth = Math.max(1, parentOptions.length) * Semantizer.superClassSpacing;
            var treeCenterX = nextTreeLeftX + treeWidth / 2;
            nextTreeLeftX += treeWidth;
            var proposalDataNodeId = "proposalData|" + proposalItem.label;
            var proposalDataNames = self.getProposalDataNames(proposalItem);
            nodes.push({
                id: proposalDataNodeId,
                label: proposalDataNames[0],
                shape: columnLegendItem.shape,
                color: columnLegendItem.color,
                x: treeCenterX,
                y: 200,
                // a proposal the model could not classify is no class yet
                shapeProperties: { borderDashes: isUnclassified ? [4, 4] : false },
                data: { id: proposalDataNodeId, label: proposalItem.label, type: "Column", proposalId: proposalItem.id },
                title: self.getTooltip([proposalItem.label, proposalItem.definition, proposalItem.reason, "Data: " + proposalDataNames.join(", ")]),
            });
            if (isUnclassified) {
                legendKeys.add("unclassifiedProposal");
                return;
            }
            legendKeys.add(isExistingClass ? "existingClass" : "newClass");
            legendKeys.add("rdfType");
            var classLabel = isExistingClass
                ? self.getSourcePrefixedLabel(classification.classSource, classification.classLabel)
                : self.getSourcePrefixedLabel(Semantizer.currentSource, classification.classLabel || proposalItem.label);
            var classNodeId = proposalDataNodeId + "|class";
            nodes.push({
                id: classNodeId,
                label: classLabel,
                shape: classLegendItem.shape,
                color: self.classColorByStep[Semantizer.workflowSteps[Semantizer.currentStepIndex].aiProposalsKey],
                x: treeCenterX,
                y: 0,
                borderWidth: isExistingClass ? 3 : 1,
                data: { id: isExistingClass ? classification.classId : classNodeId, label: classLabel, type: "Class", proposalId: proposalItem.id },
            });
            edges.push(AIMappingColumnsGraph.getClassEdge(proposalDataNodeId, classNodeId, "", "rdf:type"));
            // one superclass node per tree: two trees sharing it would cross their edges
            parentOptions.forEach(function (parentOption, parentOptionIndex) {
                var superClassNodeId = classNodeId + "|" + parentOption.parentId;
                var superClassLabel = self.getSourcePrefixedLabel(parentOption.parentSource, parentOption.parentLabel);
                var superClassX = treeCenterX + (parentOptionIndex - (parentOptions.length - 1) / 2) * Semantizer.superClassSpacing;
                nodes.push({
                    id: superClassNodeId,
                    label: superClassLabel,
                    shape: classLegendItem.shape,
                    color: self.classColorByStep.upperClass,
                    x: superClassX,
                    y: -200,
                    data: { id: parentOption.parentId, label: superClassLabel, type: "Class" },
                });
                var isAppliedSuperClass = decision.superClassId == parentOption.parentId;
                legendKeys.add("upperClass");
                legendKeys.add(isAppliedSuperClass ? "subClassOf" : "possibleSuperClass");
                var superClassOptionEdge = AIMappingColumnsGraph.getClassEdge(classNodeId, superClassNodeId, isAppliedSuperClass ? "" : parentOption.probability + "%", "rdfs:subClassOf");
                superClassOptionEdge.dashes = !isAppliedSuperClass;
                superClassOptionEdge.title = self.getTooltip([parentOption.definition, parentOption.impact]);
                edges.push(superClassOptionEdge);
                // a local class shows its own superclass above it
                var localClass = self.getLocalClass(parentOption);
                if (!localClass) {
                    return;
                }
                var localSuperClassNodeId = superClassNodeId + "|" + localClass.superClassId;
                var localSuperClassLabel = self.getSourcePrefixedLabel(localClass.superClassSource, localClass.superClassLabel);
                nodes.push({
                    id: localSuperClassNodeId,
                    label: localSuperClassLabel,
                    shape: classLegendItem.shape,
                    color: self.classColorByStep.upperClass,
                    x: superClassX,
                    y: -400,
                    data: { id: localClass.superClassId, label: localSuperClassLabel, type: "Class" },
                });
                edges.push(AIMappingColumnsGraph.getClassEdge(superClassNodeId, localSuperClassNodeId, "", "rdfs:subClassOf"));
            });
        });

        if (Semantizer.stepGraph && Semantizer.stepGraph.network) {
            Semantizer.stepGraph.network.destroy();
        }
        var graphOptions = {
            visjsOptions: { physics: { enabled: false }, edges: { smooth: true }, interaction: { hover: true } },
            onclickFn: self.showClassCard,
            onRightClickFn: Semantizer_GraphPopupMenu.showGraphPopupMenu,
        };
        var stepGraph = new VisjsGraphClass(Semantizer.graphDivId, { nodes: nodes, edges: edges }, graphOptions);
        Semantizer.stepGraph = stepGraph;
        stepGraph.draw(function () {
            if (Semantizer.stepGraph == stepGraph) {
                self.renderStepLegend(legendKeys);
            }
            self.setStepGraphStartView(stepGraph, Date.now());
        });
    };

    // an element: vis.js would read a title string as html
    self.getTooltip = function (lines) {
        var tooltip = $("<div style='max-width: 400px; white-space: normal'>");
        lines.forEach(function (line) {
            tooltip.append($("<div>").text(line));
        });
        return tooltip[0];
    };

    // the network fits its whole extent several times after its opening, too far out to read: the view is set on the
    // first trees, at a readable scale, again after each of those fits for a moment, then it belongs to the user
    self.setStepGraphStartView = function (stepGraph, drawStartTime) {
        var startViewScale = 0.8;
        // in ms, the time the graph takes to end the fits of its opening
        var startViewDuration = 4000;
        if (Semantizer.stepGraph != stepGraph || Date.now() - drawStartTime > startViewDuration) {
            return;
        }
        var graphWidth = $("#" + Semantizer.graphDivId).width();
        stepGraph.network.moveTo({ position: { x: graphWidth / 2 / startViewScale, y: 0 }, scale: startViewScale });
        stepGraph.network.once("afterDrawing", function () {
            self.setStepGraphStartView(stepGraph, drawStartTime);
        });
    };

    // the classification decided for one proposal item of steps 1 to 3, read in its own step: the relations graph shows the proposals of step 4
    self.getDecidedClassification = function (proposalItem, stepProposals) {
        var reading = proposalItem.readings ? self.getDecidedReading(proposalItem) : null;
        // a proposal saved before the readings: its class is the proposal item itself, as the server reads it
        if (!reading) {
            return {};
        }
        var classification = (stepProposals.classificationByClass && stepProposals.classificationByClass[reading.classKey]) || proposalItem.classification || {};
        return classification;
    };

    // the label the relations of the server name the class of a proposal item by: its class, or the proposal item itself while unclassified
    self.getDecidedClassLabel = function (proposalItem, stepProposals) {
        var classification = self.getDecidedClassification(proposalItem, stepProposals);
        var isClassNamed = classification.classKind == "newClass" || classification.classKind == "existingClass";
        var classLabel = isClassNamed ? classification.classLabel : proposalItem.label;
        return classLabel;
    };

    // the proposal item a proposal data node or a class node draws, null for any other node or edge, or one no longer in the proposals
    self.getNodeProposalItem = function (nodeOrEdge) {
        if (!nodeOrEdge || !nodeOrEdge.data || !nodeOrEdge.data.proposalId) {
            return null;
        }
        var proposalItem = self.getProposalItem(nodeOrEdge.data.proposalId);
        return proposalItem;
    };

    // a proposal item of the step shown, null once it is no longer in the proposals
    self.getProposalItem = function (proposalId) {
        var stepItems = Semantizer.getStepItems(Semantizer.currentStepProposals);
        var proposalItem = stepItems.find((stepProposalItem) => stepProposalItem.id == proposalId) || null;
        return proposalItem;
    };

    self.showClassCard = function (node) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var proposalItem = self.getNodeProposalItem(node);
        // a superclass, an edge or the blank canvas
        if (!proposalItem) {
            return;
        }
        self.openClassCard(proposalItem.id, null);
    };

    // the card of a proposal item at its decided reading and superclass; a superclass pointed from the all proposals table is
    // picked instead, and marked
    self.openClassCard = function (proposalId, pointedSuperClassId) {
        var proposalItem = self.getProposalItem(proposalId);
        var decidedSuperClassId = proposalItem.decision ? proposalItem.decision.superClassId : null;
        Semantizer_RelationCard.currentRelationCard = null;
        self.currentClassCard = {
            proposalId: proposalId,
            currentSelectedReadingId: self.getDecidedReading(proposalItem).id,
            currentSelectedSuperClassId: pointedSuperClassId || decidedSuperClassId,
            pointedSuperClassId: pointedSuperClassId,
        };
        self.renderClassCard();
    };

    // the card drawn again from its proposal id once the proposals changed, closed when its proposal is gone; formerStepProposals: the
    // proposals of the step before the change
    self.refreshClassCard = function (formerStepProposals) {
        var classCard = self.currentClassCard;
        var proposalItem = self.getProposalItem(classCard.proposalId);
        if (!proposalItem) {
            return Semantizer.closeCard();
        }
        var formerProposalItem = Semantizer.getStepItems(formerStepProposals).find((stepProposalItem) => stepProposalItem.id == classCard.proposalId);
        // an undecided card keeps the superclass picked on it, not applied yet; an undone decision opens the options again
        var pickedSuperClassId = formerProposalItem.decision ? null : classCard.currentSelectedSuperClassId;
        if (proposalItem.decision) {
            classCard.currentSelectedReadingId = self.getDecidedReading(proposalItem).id;
        }
        classCard.currentSelectedSuperClassId = proposalItem.decision ? proposalItem.decision.superClassId : pickedSuperClassId;
        classCard.pointedSuperClassId = null;
        self.renderClassCard();
    };

    // the card of one class proposal: what one of its rows denotes, laid out from the data its evidence query read, then the
    // superclass of its class under the reading chosen
    self.renderClassCard = function () {
        var classCard = self.currentClassCard;
        var proposalItem = self.getProposalItem(classCard.proposalId);
        var readings = self.getReadings(proposalItem);
        var cardDiv = $("#semantizer_card");
        cardDiv.empty();
        var classification = self.getReadingClassification(proposalItem, classCard.currentSelectedReadingId);
        var bareClassLabel = (classification.classKind == "newClass" && classification.classLabel) || proposalItem.label;
        var classLabel = self.getSourcePrefixedLabel(Semantizer.currentSource, bareClassLabel);
        var headerPanel = $("<div class='semantizer-panel'>");
        headerPanel.append(
            $("<span class='semantizer-class'>").text(classLabel),
            Semantizer_Relations.getFieldsTable([
                ["Definition", proposalItem.definition],
                ["Tables", (proposalItem.tables || []).join(", ")],
                ["Columns", (proposalItem.columns || []).join(", ")],
                ["Also claimed", (proposalItem.contestedTables || []).join(", ")],
                ["Data", proposalItem.hasNoData ? "none, no relation" : null],
            ]),
        );
        cardDiv.append(headerPanel);

        var cardSectionNumber = 1;
        // a proposal saved before the readings shared the class of the proposal: each reading has its own class, picked first
        var readingClassLabels = new Set(readings.map((reading) => reading.classKey));
        var hasClassPerReading = readingClassLabels.size > 1;
        if (readings.length > 1 && !hasClassPerReading) {
            var readingListDiv = $("<div class='semantizer-cardSection'>");
            readingListDiv.append($("<div class='semantizer-cardSectionTitle'>").text("One row is"));
            readings.forEach(function (reading) {
                var readingBox = $("<div class='semantizer-optionBox'>").append(
                    $("<div>").append($("<b>").text(reading.label + ": "), $("<span>").text(self.getRowIsText(reading))),
                    self.getReadingDetails(reading),
                );
                readingListDiv.append(readingBox);
            });
            cardDiv.append(readingListDiv);
        }
        if (hasClassPerReading) {
            var readingChoiceDiv = $("<div class='semantizer-cardSection'>");
            readingChoiceDiv.append(self.getCardSectionTitle(cardSectionNumber, "One row is"));
            cardSectionNumber++;
            readings.forEach(function (reading, readingIndex) {
                var titleElements = [$("<span>").text(reading.label)];
                // the first reading is the one the data point to most
                if (readingIndex == 0) {
                    titleElements.push($("<span class='semantizer-badge'>").text("Data point here"));
                }
                var readingBox = $("<div class='semantizer-optionBox'>").append(
                    self.getOptionButton(reading.id == classCard.currentSelectedReadingId, titleElements, [["", self.getRowIsText(reading)]], function () {
                        self.pickClassCardReading(classCard, reading.id);
                    }),
                    self.getReadingDetails(reading),
                );
                readingChoiceDiv.append(readingBox);
            });
            cardDiv.append(readingChoiceDiv);
        }

        var superClassDiv = $("<div class='semantizer-cardSection'>");
        superClassDiv.append(self.getCardSectionTitle(cardSectionNumber, "Superclass"));
        var willBeWrittenText = "nothing chosen yet";
        var isSuperClassChoiceOpen = classification.classKind == "newClass";
        if (classification.classKind == "existingClass") {
            var existingClassLabel = self.getSourcePrefixedLabel(classification.classSource, classification.classLabel);
            superClassDiv.append($("<div class='semantizer-note'>").text(existingClassLabel + " already denotes it: taken as it is, no new class and no superclass."));
            willBeWrittenText = classLabel + " is " + existingClassLabel;
        } else if (!isSuperClassChoiceOpen) {
            superClassDiv.append($("<div class='semantizer-note'>").text("Not classified: " + classification.reason));
        } else {
            classification.parentOptions.forEach(function (parentOption) {
                var parentLabel = self.getSourcePrefixedLabel(parentOption.parentSource, parentOption.parentLabel);
                var isSelected = classCard.currentSelectedSuperClassId == parentOption.parentId;
                if (isSelected) {
                    willBeWrittenText = classLabel + " subClassOf " + parentLabel;
                }
                var probabilityFill = $("<div class='semantizer-probabilityFill'>").css("width", parentOption.probability + "%");
                var probabilityGauge = $("<div class='semantizer-probability'>").append(
                    $("<div class='semantizer-probabilityBar'>").append(probabilityFill),
                    $("<span>").text(parentOption.probability + "%"),
                );
                var localClass = self.getLocalClass(parentOption);
                // a reading named only when the row may denote several things
                var superClassFields = [
                    ["If a row is", parentOption.readings && readings.length > 1 ? parentOption.readings.join(", ") : null],
                    ["Under", localClass ? localClass.superClassLabel : null],
                    ["Impact", parentOption.impact],
                ];
                var superClassButton = self.getOptionButton(isSelected, [$("<span class='semantizer-class'>").text(parentLabel), probabilityGauge], superClassFields, function () {
                    self.pickClassCardSuperClass(classCard, parentOption.parentId);
                });
                superClassDiv.append(superClassButton.toggleClass("semantizer-pointedOption", parentOption.parentId == classCard.pointedSuperClassId));
            });
        }
        cardDiv.append(superClassDiv);

        var split = classification.split;
        if (split && !proposalItem.decision) {
            var splitParentLabel = self.getSourcePrefixedLabel(split.parentOption.parentSource, split.parentOption.parentLabel);
            var splitButton = $("<button type='button' class='semantizer-cardButton'>").text("Split into two classes");
            splitButton.on("click", function () {
                Semantizer.changeProposalByHand("split_entry", { entry: proposalItem.label });
            });
            cardDiv.append(
                $("<div class='semantizer-cardSection'>").append(
                    $("<div class='semantizer-cardSectionTitle'>").text("Two meanings at once?"),
                    Semantizer_Relations.getFieldsTable([
                        ["Second class", split.newLabel + " subClassOf " + splitParentLabel],
                        ["Why", split.reason],
                    ]),
                    splitButton,
                ),
            );
        }

        var applyButton = $("<button type='button' class='semantizer-cardButton'>").text("Apply");
        applyButton.prop("disabled", isSuperClassChoiceOpen && !classCard.currentSelectedSuperClassId);
        applyButton.on("click", function () {
            Semantizer.applyClassDecision(proposalItem, { readingId: classCard.currentSelectedReadingId, superClassId: classCard.currentSelectedSuperClassId });
        });
        // nothing written yet: every superclass goes on to the relations, which settle it
        var leaveToRelationsButton = $("<button type='button' class='semantizer-cardButton'>").text("Leave open until the relations");
        leaveToRelationsButton.prop("disabled", !isSuperClassChoiceOpen || Boolean(proposalItem.decision));
        leaveToRelationsButton.on("click", function () {
            Semantizer.applyClassDecision(proposalItem, { readingId: classCard.currentSelectedReadingId, superClassId: null, isLeftToLinks: true });
        });
        if (proposalItem.decision && proposalItem.decision.isLeftToLinks) {
            willBeWrittenText = "nothing yet, the relations settle the superclass";
        }
        // also undoes a class replaced by hand
        var isClassReplaced = Boolean(proposalItem.isClassReplaced);
        // on a class born of a split, the undo gives the split back to the class it came from
        var undoButton = $("<button type='button' class='semantizer-cardButton'>").text(proposalItem.splitFrom ? "Undo the split" : "Undo the choice");
        undoButton.prop("disabled", !proposalItem.decision && !isClassReplaced && !proposalItem.splitFrom);
        undoButton.on("click", function () {
            Semantizer.changeProposalByHand("undo_decision", { entry: proposalItem.label });
        });
        var footer = $("<div class='semantizer-footer'>");
        footer.append(
            $("<div>").append($("<span class='semantizer-writtenLabel'>").text("Will be written"), $("<span>").text(willBeWrittenText)),
            $("<div class='semantizer-footerButtons'>").append(undoButton, leaveToRelationsButton, applyButton),
        );
        cardDiv.append(footer);
        Semantizer.openCard(proposalItem.label);
    };

    self.getCardSectionTitle = function (sectionNumber, title) {
        var cardSectionTitle = $("<div class='semantizer-cardSectionTitle'>").append($("<span class='semantizer-cardSectionNumber'>").text(sectionNumber), $("<span>").text(title));
        return cardSectionTitle;
    };

    self.getOptionButton = function (isSelected, titleElements, fields, onPick) {
        var optionButton = $("<button type='button' class='semantizer-option'>").toggleClass("semantizer-selected", isSelected);
        optionButton.append($("<div class='semantizer-optionTitle'>").append($("<span class='semantizer-radio'>"), titleElements), Semantizer_Relations.getFieldsTable(fields));
        optionButton.on("click", onPick);
        return optionButton;
    };

    // one box per reading: what the data say, its example rows and the question for the business folded under it
    self.getReadingDetails = function (reading) {
        var readingDetailsDiv = $("<div class='semantizer-readingDetails'>");
        var moreDetails = $("<details>").append($("<summary>").text("More details"), Semantizer_Relations.getFieldsTable([["In the data", reading.inData]]));
        if (reading.example) {
            var exampleTable = $("<table class='masterData-evidenceTable'>");
            var headerCells = reading.example.columns.map((column) => $("<th>").text(column));
            exampleTable.append($("<tr>").append(headerCells));
            reading.example.rows.forEach(function (exampleRow) {
                var valueCells = exampleRow.map((value) => $("<td>").text(value));
                exampleTable.append($("<tr>").append(valueCells));
            });
            moreDetails.append($("<div class='semantizer-evidence'>").append(exampleTable));
        }
        moreDetails.append(Semantizer_Relations.getFieldsTable([["Ask the business", reading.askBusiness]]));
        readingDetailsDiv.append(moreDetails);
        return readingDetailsDiv;
    };

    self.pickClassCardReading = function (classCard, readingId) {
        classCard.currentSelectedReadingId = readingId;
        classCard.currentSelectedSuperClassId = null;
        self.renderClassCard();
    };

    self.pickClassCardSuperClass = function (classCard, superClassId) {
        classCard.currentSelectedSuperClassId = superClassId;
        self.renderClassCard();
    };

    self.getRowIsText = function (reading) {
        // the start a reading of the model repeats, which the card already writes
        var rowIsPrefixRegex = /^one row is\s+/i;
        var rowIsText = (reading.rowIs || "").replace(rowIsPrefixRegex, "");
        return rowIsText;
    };

    // the reading a change acts on: the one picked on the class card, else the one decided, else the first
    self.getReadingToChange = function (proposalItem) {
        var isClassCardOfProposal = Boolean(self.currentClassCard) && self.currentClassCard.proposalId == proposalItem.id;
        var reading = isClassCardOfProposal ? self.getReading(proposalItem, self.currentClassCard.currentSelectedReadingId) : self.getDecidedReading(proposalItem);
        return reading;
    };

    self.renameClass = function (proposalId) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var proposalItem = self.getProposalItem(proposalId);
        if (!proposalItem) {
            return;
        }
        var reading = self.getReadingToChange(proposalItem);
        var classification = self.getReadingClassification(proposalItem, reading.id);
        var newLabel = prompt("New name of " + proposalItem.label, classification.classLabel || proposalItem.label);
        if (!newLabel) {
            return;
        }
        Semantizer.changeProposalByHand("update_class", { entry: proposalItem.label, reading: reading.label, newLabel: newLabel });
    };

    self.removeProposalItem = function (proposalId) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var proposalItem = self.getProposalItem(proposalId);
        if (!proposalItem) {
            return;
        }
        if (!confirm("Remove " + proposalItem.label + " from the proposals?")) {
            return;
        }
        Semantizer.changeProposalByHand("remove_entry", { entry: proposalItem.label });
    };

    return self;
})();

export default Semantizer_Classes;
window.Semantizer_Classes = Semantizer_Classes;
