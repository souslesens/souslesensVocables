import VisjsGraphClass from "../../graph/VisjsGraphClass.js";
import AIMappingModeler from "../aiMappingModeler/aiMappingModeler.js";
import AIMappingColumnsGraph from "../aiMappingModeler/aiMappingColumnsGraph.js";
import LegendOverlayWidget from "../../uiWidgets/legendOverlayWidget.js";

/**
 * Steps 1 to 3 of Semantizer: the graph of the classes proposed with their superclass options, and the card of an entry.
 * @module Semantizer_Classes
 */
var Semantizer_Classes = (function () {
    var self = {};

    // the decisions on the entry whose card is shown: { entry, readings, readingIndex, superClassId }
    self.currentClassCard = null;

    // the label of a class as the AI Mapping Modeler writes it, prefixed by its source; a class the server
    // found in none of the upper ontologies keeps its bare label
    self.getClassLabel = function (source, label) {
        var classLabel = source ? AIMappingModeler.getClassLabelInTool(source, label) : label;
        return classLabel;
    };

    // the color of a class by the step it comes from, the same in every graph; a class of the upper ontologies, proposed as
    // a superclass, is blue
    self.classKindColors = { masterData: "#2a9d8f", coreReferenceData: "#e05780", events: "#9b5de5", upperClass: "#00afef" };

    // the color of a class of steps 1 to 3 by its label, blue for any other class
    self.getClassKindColor = function (classLabel) {
        var classKindColor = self.classKindColors[self.getClassKind(classLabel)];
        return classKindColor;
    };

    // the key of classKindColors of a class by its label
    self.getClassKind = function (classLabel) {
        var classStepKey = ["masterData", "coreReferenceData", "events"].find(function (aiProposalsKey) {
            var stepProposals = Semantizer.decidedSemantizer[aiProposalsKey];
            return stepProposals && Semantizer.getStepItems(stepProposals).some((proposalItem) => self.getDecidedClassLabel(proposalItem, stepProposals) == classLabel);
        });
        var classKind = classStepKey || "upperClass";
        return classKind;
    };

    // every node and edge the graphs of the steps may draw, by legend key, in the order of the legend
    self.getStepLegendItems = function () {
        var classKindLabels = { masterData: "Master data", coreReferenceData: "Core reference data", events: "Orchestration class", upperClass: "Class of the upper ontologies" };
        var workflowStep = Semantizer.workflowSteps[Semantizer.currentStepIndex];
        var columnColor = self.getLegendItem("Column").color;
        var classEdgeColor = AIMappingColumnsGraph.getClassEdge("", "", "", "").color;
        var stepLegendItems = {
            entry: { section: "nodes", label: "Tables", color: columnColor, swatch: "box" },
            unclassifiedEntry: { section: "nodes", label: "Not classified", color: columnColor, swatch: "dashedFrame" },
            newClass: { section: "nodes", label: "Proposed class", color: self.classKindColors[workflowStep.aiProposalsKey], swatch: "box" },
            importedClass: { section: "nodes", label: "Existing class", color: self.classKindColors[workflowStep.aiProposalsKey], swatch: "frame" },
            table: { section: "nodes", label: "Table", color: AIMappingColumnsGraph.getVisjsTableNode("").color, swatch: "box" },
            mappingColumn: { section: "nodes", label: "Column", color: columnColor, swatch: "box" },
            rowIndex: { section: "nodes", label: "Row", color: self.getLegendItem("RowIndex").color, swatch: "triangle" },
            masterData: { section: "nodes", label: classKindLabels.masterData, color: self.classKindColors.masterData, swatch: "box" },
            coreReferenceData: { section: "nodes", label: classKindLabels.coreReferenceData, color: self.classKindColors.coreReferenceData, swatch: "box" },
            events: { section: "nodes", label: "Orchestration class", color: self.classKindColors.events, swatch: "box" },
            orchestrationClass: { section: "nodes", label: "Orchestration class", color: self.classKindColors.events, swatch: "frame" },
            undecidedClass: { section: "nodes", label: "Undecided class", color: "#ffffff", swatch: "dashedFrame" },
            upperClass: { section: "nodes", label: "Upper class", color: self.classKindColors.upperClass, swatch: "box" },
            columnTarget: { section: "nodes", label: "Value class", color: self.getLegendItem("Class").color, swatch: "box" },
            valueColumn: { section: "nodes", label: "Value column", color: Semantizer_Mapping.mappingValueColumnColor, swatch: "box" },
            valueGroup: { section: "nodes", label: "Group of values", color: Semantizer_Mapping.mappingValueColumnColor, swatch: "ellipse" },
            rdfType: { section: "edges", label: "rdf:type", color: classEdgeColor, swatch: "line" },
            datatypeProperty: { section: "edges", label: "Datatype property", color: LegendOverlayWidget.defaultColors.edge.DatatypeProperty, swatch: "dashed" },
            implicitClasses: { section: "edges", label: "Implicit classes, work in progress", color: classEdgeColor, swatch: "dotted" },
            subClassOf: { section: "edges", label: "Superclass", color: classEdgeColor, swatch: "line" },
            possibleSuperClass: { section: "edges", label: "Possible superclass", color: classEdgeColor, swatch: "dashed" },
            declared: { section: "edges", label: "Declared key", color: Semantizer_Relations.linkArrowStyle.color, swatch: "line" },
            ai: { section: "edges", label: "AI key", color: Semantizer_Relations.linkArrowStyle.color, swatch: "dashed" },
            row: { section: "edges", label: "Same row", color: Semantizer_Relations.linkArrowStyle.color, swatch: "dotted" },
        };
        return stepLegendItems;
    };

    // after the canvas of vis.js, which would cover a legend added before it
    // extraEdgeItems follow the edges of the step, as the superclasses the arrows of a focused class are proposed under
    self.renderStepLegend = function (legendKeys, extraEdgeItems) {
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
        legendItems.edges = legendItems.edges.concat(extraEdgeItems || []);
        // drawn again on each click of a class: a legend the user closed stays closed
        var shownLegend = LegendOverlayWidget.instances[Semantizer.graphDivId];
        var isLegendExpanded = shownLegend ? shownLegend.expanded : true;
        LegendOverlayWidget.destroy(Semantizer.graphDivId);
        LegendOverlayWidget.render(Semantizer.graphDivId, { title: "🔍 Legend", items: legendItems, initiallyExpanded: isLegendExpanded });
    };

    // the nodes look as the mapping graph draws a column and a class
    self.getLegendItem = function (label) {
        var legendItem = AIMappingModeler.legendItemsArray.find((legendItemOfMapping) => legendItemOfMapping.label == label);
        return legendItem;
    };

    // a proposal saved before the readings holds no reading: its class is the entry itself
    self.getReadings = function (proposalItem) {
        var defaultReading = { label: "", rowIs: "", inData: "", askBusiness: "", definition: proposalItem.definition, classKey: proposalItem.label };
        var readings = proposalItem.readings || [defaultReading];
        return readings;
    };

    // the index among its readings of the reading decided for an entry, the first one while undecided
    self.getDecidedReadingIndex = function (proposalItem) {
        var decidedReadingId = proposalItem.decision ? proposalItem.decision.readingId : null;
        var readingIndex = self.getReadings(proposalItem).findIndex((reading) => reading.id == decidedReadingId);
        var decidedReadingIndex = Math.max(readingIndex, 0);
        return decidedReadingIndex;
    };

    // the local class a superclass option names, added by the chat; null for a class of the upper ontologies
    self.getLocalClass = function (parentOption) {
        var localClasses = Semantizer.currentStepProposals.localClasses || [];
        var localClass = localClasses.find((candidateClass) => candidateClass.label == parentOption.parentId) || null;
        return localClass;
    };

    // the classification of the reading chosen, the one the data point to most until a choice is applied
    self.getClassification = function (proposalItem, readingIndex) {
        var reading = self.getReadings(proposalItem)[readingIndex];
        var classificationByClass = Semantizer.currentStepProposals.classificationByClass;
        var classification = (classificationByClass && classificationByClass[reading.classKey]) || proposalItem.classification;
        if (!classification) {
            classification = { classKind: "unclassified", reason: "not classified" };
        }
        return classification;
    };

    // the data mapped on the class, its tables or the columns of an implicit event, the main one first as the model names
    // them; a proposal saved without tables takes those step 3 found for its class, else the entry label
    self.getEntryDataNames = function (proposalItem) {
        var stepThreeTables = ((Semantizer.decidedSemantizer.events || {}).classTables || {})[self.getDecidedClassLabel(proposalItem, Semantizer.currentStepProposals)];
        var dataNames = [proposalItem.tables, proposalItem.columns, stepThreeTables].find((names) => names && names.length > 0);
        return dataNames || [proposalItem.label];
    };

    // drawn as the mapping graph draws a mapped column: the entry at the bottom, its class above it, and for a new class
    // its possible superclasses above the class, dashed until one is applied, one tree per entry
    self.drawStepGraph = function () {
        // only the mapping step has its legend, its list and its back button over the graph
        LegendOverlayWidget.destroy(Semantizer.graphDivId);
        $("#semantizer_mappingList, #semantizer_mappingBack").remove();
        if (Semantizer.workflowSteps[Semantizer.currentStepIndex].aiProposalsKey == "links") {
            return Semantizer_Relations.drawLinksGraph();
        }
        if (Semantizer.workflowSteps[Semantizer.currentStepIndex].aiProposalsKey == "mapping") {
            return Semantizer_Mapping.drawMappingGraph();
        }
        var classLegendItem = self.getLegendItem("Class");
        var columnLegendItem = self.getLegendItem("Column");
        var nodes = [];
        var edges = [];
        var legendKeys = new Set(["entry"]);
        // the left edge of the next tree
        var treeX = 0;
        Semantizer.getStepItems(Semantizer.currentStepProposals).forEach(function (proposalItem) {
            var decision = proposalItem.decision || { superClassId: null };
            var classification = self.getClassification(proposalItem, self.getDecidedReadingIndex(proposalItem));
            var isImportedClass = classification.classKind == "existingClass";
            var isUnclassified = classification.classKind == "unclassified";
            var parentOptions = classification.classKind == "newClass" ? classification.parentOptions : [];
            // an applied superclass leaves the other options out
            if (decision.superClassId) {
                parentOptions = parentOptions.filter((parentOption) => parentOption.parentId == decision.superClassId);
            }
            // the tree is centered in its own slots, so that its options never reach into the tree before it
            var treeWidth = Math.max(1, parentOptions.length) * Semantizer.superClassSpacing;
            var treeCenterX = treeX + treeWidth / 2;
            treeX += treeWidth;
            var entryNodeId = "entry|" + proposalItem.label;
            var entryDataNames = self.getEntryDataNames(proposalItem);
            nodes.push({
                id: entryNodeId,
                label: entryDataNames[0],
                shape: columnLegendItem.shape,
                color: columnLegendItem.color,
                x: treeCenterX,
                y: 200,
                // an entry the model could not classify is no class yet
                shapeProperties: { borderDashes: isUnclassified ? [4, 4] : false },
                data: { id: entryNodeId, label: proposalItem.label, type: "Column", proposalId: proposalItem.id },
                title: self.getTooltip([proposalItem.label, proposalItem.definition, proposalItem.reason, "Data: " + entryDataNames.join(", ")]),
            });
            if (isUnclassified) {
                legendKeys.add("unclassifiedEntry");
                return;
            }
            legendKeys.add(isImportedClass ? "importedClass" : "newClass");
            legendKeys.add("rdfType");
            var classLabel = isImportedClass
                ? self.getClassLabel(classification.classSource, classification.classLabel)
                : self.getClassLabel(Semantizer.currentSource, classification.classLabel || proposalItem.label);
            var classNodeId = entryNodeId + "|class";
            nodes.push({
                id: classNodeId,
                label: classLabel,
                shape: classLegendItem.shape,
                color: self.classKindColors[Semantizer.workflowSteps[Semantizer.currentStepIndex].aiProposalsKey],
                x: treeCenterX,
                y: 0,
                borderWidth: isImportedClass ? 3 : 1,
                data: { id: isImportedClass ? classification.classId : classNodeId, label: classLabel, type: "Class", proposalId: proposalItem.id },
            });
            edges.push(AIMappingColumnsGraph.getClassEdge(entryNodeId, classNodeId, "", "rdf:type"));
            // one superclass node per tree: two trees sharing it would cross their edges
            parentOptions.forEach(function (parentOption, parentIndex) {
                var parentNodeId = classNodeId + "|" + parentOption.parentId;
                var parentLabel = self.getClassLabel(parentOption.parentSource, parentOption.parentLabel);
                var parentX = treeCenterX + (parentIndex - (parentOptions.length - 1) / 2) * Semantizer.superClassSpacing;
                nodes.push({
                    id: parentNodeId,
                    label: parentLabel,
                    shape: classLegendItem.shape,
                    color: self.classKindColors.upperClass,
                    x: parentX,
                    y: -200,
                    data: { id: parentOption.parentId, label: parentLabel, type: "Class" },
                });
                var isApplied = decision.superClassId == parentOption.parentId;
                legendKeys.add("upperClass");
                legendKeys.add(isApplied ? "subClassOf" : "possibleSuperClass");
                var optionEdge = AIMappingColumnsGraph.getClassEdge(classNodeId, parentNodeId, isApplied ? "" : parentOption.probability + "%", "rdfs:subClassOf");
                optionEdge.dashes = !isApplied;
                optionEdge.title = self.getTooltip([parentOption.definition, parentOption.impact]);
                edges.push(optionEdge);
                // a local class shows its own superclass above it
                var localClass = self.getLocalClass(parentOption);
                if (!localClass) {
                    return;
                }
                var localSuperClassNodeId = parentNodeId + "|" + localClass.superClassId;
                var localSuperClassLabel = self.getClassLabel(localClass.superClassSource, localClass.superClassLabel);
                nodes.push({
                    id: localSuperClassNodeId,
                    label: localSuperClassLabel,
                    shape: classLegendItem.shape,
                    color: self.classKindColors.upperClass,
                    x: parentX,
                    y: -400,
                    data: { id: localClass.superClassId, label: localSuperClassLabel, type: "Class" },
                });
                edges.push(AIMappingColumnsGraph.getClassEdge(parentNodeId, localSuperClassNodeId, "", "rdfs:subClassOf"));
            });
        });

        if (Semantizer.stepGraph && Semantizer.stepGraph.network) {
            Semantizer.stepGraph.network.destroy();
        }
        var graphOptions = {
            visjsOptions: { physics: { enabled: false }, edges: { smooth: true }, interaction: { hover: true } },
            onclickFn: self.showEntryCard,
            onRightClickFn: Semantizer_GraphPopupMenu.showGraphPopupMenu,
        };
        var stepGraph = new VisjsGraphClass(Semantizer.graphDivId, { nodes: nodes, edges: edges }, graphOptions);
        Semantizer.stepGraph = stepGraph;
        stepGraph.draw(function () {
            if (Semantizer.stepGraph == stepGraph) {
                self.renderStepLegend(legendKeys);
            }
            self.setStartView(stepGraph, Date.now());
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
    self.setStartView = function (stepGraph, startViewTime) {
        var startViewScale = 0.8;
        // in ms, the time the graph takes to end the fits of its opening
        var startViewDuration = 4000;
        if (Semantizer.stepGraph != stepGraph || Date.now() - startViewTime > startViewDuration) {
            return;
        }
        var graphWidth = $("#" + Semantizer.graphDivId).width();
        stepGraph.network.moveTo({ position: { x: graphWidth / 2 / startViewScale, y: 0 }, scale: startViewScale });
        stepGraph.network.once("afterDrawing", function () {
            self.setStartView(stepGraph, startViewTime);
        });
    };

    // the classification decided for one entry of steps 1 to 3, read in its own step: the links graph shows the proposals of step 4
    self.getDecidedClassification = function (proposalItem, stepProposals) {
        var reading = proposalItem.readings ? proposalItem.readings[self.getDecidedReadingIndex(proposalItem)] : null;
        // a proposal saved before the readings: its class is the entry itself, as the server reads it
        if (!reading) {
            return {};
        }
        var classification = (stepProposals.classificationByClass && stepProposals.classificationByClass[reading.classKey]) || proposalItem.classification || {};
        return classification;
    };

    // the label the links of the server name the class of an entry by: its class, or the entry itself while unclassified
    self.getDecidedClassLabel = function (proposalItem, stepProposals) {
        var classification = self.getDecidedClassification(proposalItem, stepProposals);
        var isClassNamed = classification.classKind == "newClass" || classification.classKind == "existingClass";
        var classLabel = isClassNamed ? classification.classLabel : proposalItem.label;
        return classLabel;
    };

    // the proposal item an entry or a class node draws, null for any other node or edge, or one no longer in the proposals
    self.getNodeProposalItem = function (nodeOrEdge) {
        if (!nodeOrEdge || !nodeOrEdge.data || !nodeOrEdge.data.proposalId) {
            return null;
        }
        var stepItems = Semantizer.getStepItems(Semantizer.currentStepProposals);
        var proposalItem = stepItems.find((stepItem) => stepItem.id == nodeOrEdge.data.proposalId);
        return proposalItem || null;
    };

    self.showEntryCard = function (node) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var proposalItem = self.getNodeProposalItem(node);
        // a superclass, an edge or the blank canvas
        if (!proposalItem) {
            return;
        }
        var superClassId = proposalItem.decision ? proposalItem.decision.superClassId : null;
        Semantizer_RelationCard.currentLinkCard = null;
        self.currentClassCard = { entry: proposalItem, readings: self.getReadings(proposalItem), readingIndex: self.getDecidedReadingIndex(proposalItem), superClassId: superClassId };
        self.renderEntryCard();
    };

    // the card of one entry: what one of its rows denotes, laid out from the data its evidence query read, then the
    // superclass of its class under the reading chosen
    self.renderEntryCard = function () {
        var card = self.currentClassCard;
        var entry = card.entry;
        var cardDiv = $("#semantizer_card");
        cardDiv.empty();
        var classification = self.getClassification(entry, card.readingIndex);
        var localClassLabel = (classification.classKind == "newClass" && classification.classLabel) || entry.label;
        var classLabel = self.getClassLabel(Semantizer.currentSource, localClassLabel);
        var headerPanel = $("<div class='masterData-panel'>");
        headerPanel.append(
            $("<span class='masterData-class'>").text(classLabel),
            Semantizer_Relations.getFieldsTable([
                ["Definition", entry.definition],
                ["Tables", (entry.tables || []).join(", ")],
                ["Columns", (entry.columns || []).join(", ")],
                ["Also claimed", (entry.contestedTables || []).join(", ")],
                ["Data", entry.hasNoData ? "none, no relation" : null],
            ]),
        );
        cardDiv.append(headerPanel);

        var stepNumber = 1;
        // a proposal saved before the readings shared the class of the entry: each reading has its own class, picked first
        var readingClassKeys = new Set(card.readings.map((reading) => reading.classKey));
        var isReadingPickedFirst = readingClassKeys.size > 1;
        if (card.readings.length > 1 && !isReadingPickedFirst) {
            var rowsDiv = $("<div class='masterData-stepContent'>");
            rowsDiv.append($("<div class='masterData-step'>").text("One row is"));
            card.readings.forEach(function (reading) {
                var readingBox = $("<div class='masterData-readingBox'>").append(
                    $("<div>").append($("<b>").text(reading.label + ": "), $("<span>").text(self.getRowIsText(reading))),
                    self.getReadingEvidence(reading),
                );
                rowsDiv.append(readingBox);
            });
            cardDiv.append(rowsDiv);
        }
        if (isReadingPickedFirst) {
            var readingsDiv = $("<div class='masterData-stepContent'>");
            readingsDiv.append(self.getStepTitle(stepNumber, "One row is"));
            stepNumber++;
            card.readings.forEach(function (reading, readingIndex) {
                var titleElements = [$("<span>").text(reading.label)];
                // the first reading is the one the data point to most
                if (readingIndex == 0) {
                    titleElements.push($("<span class='masterData-badge'>").text("Data point here"));
                }
                var readingBox = $("<div class='masterData-readingBox'>").append(
                    self.getOptionButton(readingIndex == card.readingIndex, titleElements, [["", self.getRowIsText(reading)]], function () {
                        self.pickEntryCardReading(card, readingIndex);
                    }),
                    self.getReadingEvidence(reading),
                );
                readingsDiv.append(readingBox);
            });
            cardDiv.append(readingsDiv);
        }

        var superClassDiv = $("<div class='masterData-stepContent'>");
        superClassDiv.append(self.getStepTitle(stepNumber, "Superclass"));
        var writtenText = "nothing chosen yet";
        var isChoiceOpen = classification.classKind == "newClass";
        if (classification.classKind == "existingClass") {
            var importedLabel = self.getClassLabel(classification.classSource, classification.classLabel);
            superClassDiv.append($("<div class='masterData-note'>").text(importedLabel + " already denotes it: taken as it is, no new class and no superclass."));
            writtenText = classLabel + " is " + importedLabel;
        } else if (!isChoiceOpen) {
            superClassDiv.append($("<div class='masterData-note'>").text("Not classified: " + classification.reason));
        } else {
            classification.parentOptions.forEach(function (parentOption) {
                var parentLabel = self.getClassLabel(parentOption.parentSource, parentOption.parentLabel);
                var isSelected = card.superClassId == parentOption.parentId;
                if (isSelected) {
                    writtenText = classLabel + " subClassOf " + parentLabel;
                }
                var probabilityFill = $("<div class='masterData-probabilityFill'>").css("width", parentOption.probability + "%");
                var probability = $("<div class='masterData-probability'>").append(
                    $("<div class='masterData-probabilityBar'>").append(probabilityFill),
                    $("<span>").text(parentOption.probability + "%"),
                );
                var localClass = self.getLocalClass(parentOption);
                // a reading named only when the row may denote several things
                var superClassFields = [
                    ["If a row is", parentOption.readings && card.readings.length > 1 ? parentOption.readings.join(", ") : null],
                    ["Under", localClass ? localClass.superClassLabel : null],
                    ["Impact", parentOption.impact],
                ];
                var superClassButton = self.getOptionButton(isSelected, [$("<span class='masterData-class'>").text(parentLabel), probability], superClassFields, function () {
                    self.pickEntryCardSuperClass(card, parentOption.parentId);
                });
                superClassDiv.append(superClassButton.toggleClass("masterData-pointed", parentOption.parentId == card.pointedSuperClassId));
            });
        }
        cardDiv.append(superClassDiv);

        var split = classification.split;
        if (split && !entry.decision) {
            var splitParentLabel = self.getClassLabel(split.parentOption.parentSource, split.parentOption.parentLabel);
            var splitButton = $("<button type='button' class='masterData-applyButton'>").text("Split into two classes");
            splitButton.on("click", function () {
                Semantizer.changeProposalByHand("split_entry", { entry: entry.label });
            });
            cardDiv.append(
                $("<div class='masterData-stepContent'>").append(
                    $("<div class='masterData-step'>").text("Two meanings at once?"),
                    Semantizer_Relations.getFieldsTable([
                        ["Second class", split.newLabel + " subClassOf " + splitParentLabel],
                        ["Why", split.reason],
                    ]),
                    splitButton,
                ),
            );
        }

        var applyButton = $("<button type='button' class='masterData-applyButton'>").text("Apply");
        applyButton.prop("disabled", isChoiceOpen && !card.superClassId);
        applyButton.on("click", function () {
            Semantizer.applyClassDecision(entry, { readingIndex: card.readingIndex, superClassId: card.superClassId });
        });
        // nothing written yet: every superclass goes on to the links, which settle it
        var leaveOpenButton = $("<button type='button' class='masterData-applyButton'>").text("Leave open until the relations");
        leaveOpenButton.prop("disabled", !isChoiceOpen || Boolean(entry.decision));
        leaveOpenButton.on("click", function () {
            Semantizer.applyClassDecision(entry, { readingIndex: card.readingIndex, superClassId: null, isLeftToLinks: true });
        });
        if (entry.decision && entry.decision.isLeftToLinks) {
            writtenText = "nothing yet, the relations settle the superclass";
        }
        // back to the options of the AI, the upper class taken as the class included
        var isClassReplaced = Boolean(entry.isClassReplaced);
        // on a class born of a split, the undo gives the split back to the class it came from
        var undoButton = $("<button type='button' class='masterData-applyButton'>").text(entry.splitFrom ? "Undo the split" : "Undo the choice");
        undoButton.prop("disabled", !entry.decision && !isClassReplaced && !entry.splitFrom);
        undoButton.on("click", function () {
            Semantizer.changeProposalByHand("undo_decision", { entry: entry.label });
        });
        var footer = $("<div class='masterData-footer'>");
        footer.append(
            $("<div>").append($("<span class='masterData-writtenLabel'>").text("Will be written"), $("<span>").text(writtenText)),
            $("<div class='masterData-footerButtons'>").append(undoButton, leaveOpenButton, applyButton),
        );
        cardDiv.append(footer);
        Semantizer.openCard(entry.label);
    };

    self.getStepTitle = function (stepNumber, title) {
        var stepTitle = $("<div class='masterData-step'>").append($("<span class='masterData-stepNumber'>").text(stepNumber), $("<span>").text(title));
        return stepTitle;
    };

    self.getOptionButton = function (isSelected, titleElements, fields, onPick) {
        var optionButton = $("<button type='button' class='masterData-option'>").toggleClass("masterData-selected", isSelected);
        optionButton.append($("<div class='masterData-optionTitle'>").append($("<span class='masterData-radio'>"), titleElements), Semantizer_Relations.getFieldsTable(fields));
        optionButton.on("click", onPick);
        return optionButton;
    };

    // one box per reading: what the data say, its example rows and the question for the business folded under it
    self.getReadingEvidence = function (reading) {
        var readingEvidence = $("<div class='masterData-readingEvidence'>");
        var moreDetails = $("<details>").append($("<summary>").text("More details"), Semantizer_Relations.getFieldsTable([["In the data", reading.inData]]));
        if (reading.example) {
            var exampleTable = $("<table class='masterData-evidenceTable'>");
            var headerCells = reading.example.columns.map((column) => $("<th>").text(column));
            exampleTable.append($("<tr>").append(headerCells));
            reading.example.rows.forEach(function (exampleRow) {
                var valueCells = exampleRow.map((value) => $("<td>").text(value));
                exampleTable.append($("<tr>").append(valueCells));
            });
            moreDetails.append($("<div class='masterData-evidence'>").append(exampleTable));
        }
        moreDetails.append(Semantizer_Relations.getFieldsTable([["Ask the business", reading.askBusiness]]));
        readingEvidence.append(moreDetails);
        return readingEvidence;
    };

    self.pickEntryCardReading = function (card, readingIndex) {
        card.readingIndex = readingIndex;
        card.superClassId = null;
        self.renderEntryCard();
    };

    self.pickEntryCardSuperClass = function (card, superClassId) {
        card.superClassId = superClassId;
        self.renderEntryCard();
    };

    // what one row is under a reading, without the "One row is" its title already says
    self.getRowIsText = function (reading) {
        // the start a reading of the model repeats, which the card already writes
        var rowIsPrefixRegex = /^one row is\s+/i;
        var rowIsText = (reading.rowIs || "").replace(rowIsPrefixRegex, "");
        return rowIsText;
    };

    // the reading a change acts on: the one picked on the card of the entry, else the one decided, else the first
    self.getEntryReadingIndex = function (proposalItem) {
        var isCardOfEntry = Boolean(self.currentClassCard) && self.currentClassCard.entry.label == proposalItem.label;
        var readingIndex = isCardOfEntry ? self.currentClassCard.readingIndex : self.getDecidedReadingIndex(proposalItem);
        return readingIndex;
    };

    self.renameEntry = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var proposalItem = Semantizer_GraphPopupMenu.popupMenuEntry;
        var readingIndex = self.getEntryReadingIndex(proposalItem);
        var classification = self.getClassification(proposalItem, readingIndex);
        var newLabel = prompt("New name of " + proposalItem.label, classification.classLabel || proposalItem.label);
        if (!newLabel) {
            return;
        }
        var reading = self.getReadings(proposalItem)[readingIndex];
        Semantizer.changeProposalByHand("update_class", { entry: proposalItem.label, reading: reading.label, newLabel: newLabel });
    };

    self.removeEntry = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var proposalItem = Semantizer_GraphPopupMenu.popupMenuEntry;
        if (!confirm("Remove " + proposalItem.label + " from the proposals?")) {
            return;
        }
        Semantizer.changeProposalByHand("remove_entry", { entry: proposalItem.label });
    };

    return self;
})();

export default Semantizer_Classes;
window.Semantizer_Classes = Semantizer_Classes;
