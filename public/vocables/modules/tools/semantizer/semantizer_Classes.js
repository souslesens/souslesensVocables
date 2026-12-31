import VisjsGraphClass from "../../graph/VisjsGraphClass.js";
import common from "../../shared/common.js";
import MappingModeler from "../mappingModeler/mappingModeler.js";
import LegendOverlayWidget from "../../uiWidgets/legendOverlayWidget.js";

/**
 * Steps 1 to 3 of Semantizer, plus the step graph and legend shared by every step: the graph of the classes proposed with their
 * superclass options, and the card of a class proposal.
 * @module Semantizer_Classes
 */
var Semantizer_Classes = (function () {
    var self = {};

    // the id of the entity whose card is shown, and the choices made on it, not applied yet: { proposalId, selectedReadingId,
    // selectedSuperClassId, pointedSuperClassId }
    self.currentClassCard = null;

    // a class the server found in none of the upper ontologies keeps its bare label
    self.getSourcePrefixedLabel = function (source, label) {
        var classLabel = source ? common.getSourcePrefixedLabel(Semantizer.currentSource, source, label) : label;
        return classLabel;
    };

    // the color of a class by the step it comes from, the same in every graph; a class of the upper ontologies, proposed as
    // a superclass, is blue
    self.classColorByStep = { masterData: "#2a9d8f", coreReferenceData: "#e05780", orchestrations: "#9b5de5", upperClass: "#00afef" };
    // the step of steps 1 to 3 holding an entity, undefined for none
    self.getEntityStepName = function (entityId) {
        var entityStepName = Semantizer.classStepAiProposalsKeys.find(function (stepName) {
            var stepProposals = Semantizer.semantizerState[stepName];
            return stepProposals && Semantizer.getStepEntities(stepProposals).some((stepEntity) => stepEntity.id == entityId);
        });
        return entityStepName;
    };

    // after the canvas of vis.js, which would cover a legend added before it
    // superClassAssumptionLegendItems follow the edges of the step, as the superclasses the edges of a focused class are proposed under
    self.renderStepLegend = function (legendKeys, superClassAssumptionLegendItems) {
        var workflowStep = Semantizer.workflowSteps[Semantizer.currentStepIndex];
        var columnColor = self.getMappingGraphLegendItem("Column").color;
        // every node and edge the graphs of the steps may draw, in the order of the legend
        var stepLegendItems = {
            proposalTablesOrColumns: { section: "nodes", label: "Tables", color: columnColor, swatch: "box" },
            unclassifiedProposal: { section: "nodes", label: "Not classified", color: columnColor, swatch: "dashedFrame" },
            newClass: { section: "nodes", label: "Proposed class", color: self.classColorByStep[workflowStep.aiProposalsKey], swatch: "box" },
            existingClass: { section: "nodes", label: "Existing class", color: self.classColorByStep[workflowStep.aiProposalsKey], swatch: "frame" },
            mappingColumn: { section: "nodes", label: "Column", color: columnColor, swatch: "box" },
            rowIndex: { section: "nodes", label: "Row", color: self.getMappingGraphLegendItem("RowIndex").color, swatch: "triangle" },
            masterData: { section: "nodes", label: "Master data", color: self.classColorByStep.masterData, swatch: "box" },
            coreReferenceData: { section: "nodes", label: "Core reference data", color: self.classColorByStep.coreReferenceData, swatch: "box" },
            orchestrations: { section: "nodes", label: "Orchestration class", color: self.classColorByStep.orchestrations, swatch: "box" },
            undecidedClass: { section: "nodes", label: "Undecided class", color: "#ffffff", swatch: "dashedFrame" },
            upperClass: { section: "nodes", label: "Upper class", color: self.classColorByStep.upperClass, swatch: "box" },
            valueColumn: { section: "nodes", label: "Value column", color: Semantizer_Mapping.mappingValueNodeColor, swatch: "box" },
            valueGroup: { section: "nodes", label: "Group of values", color: Semantizer_Mapping.mappingValueNodeColor, swatch: "ellipse" },
            rdfType: { section: "edges", label: "rdf:type", color: common.classEdgeColor, swatch: "line" },
            datatypeProperty: { section: "edges", label: "Datatype property", color: LegendOverlayWidget.defaultColors.edge.DatatypeProperty, swatch: "dashed" },
            implicitClasses: { section: "edges", label: "Implicit classes, work in progress", color: common.classEdgeColor, swatch: "dotted" },
            subClassOf: { section: "edges", label: "Superclass", color: common.classEdgeColor, swatch: "line" },
            possibleSuperClass: { section: "edges", label: "Possible superclass", color: common.classEdgeColor, swatch: "dashed" },
            declared: { section: "edges", label: "Declared key", color: Semantizer.relationEdgeStyle.focusedColor, swatch: "line" },
            ai: { section: "edges", label: "AI key", color: Semantizer.relationEdgeStyle.focusedColor, swatch: "dashed" },
            row: { section: "edges", label: "Same row", color: Semantizer.relationEdgeStyle.focusedColor, swatch: "dotted" },
        };
        var legendItems = { nodes: [], edges: [] };
        var stepLegendItemEntries = Object.entries(stepLegendItems);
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
    self.getMappingGraphLegendItem = function (nodeType) {
        var legendItem = MappingModeler.legendItemsArray.find((legendItemOfMapping) => legendItemOfMapping.label == nodeType);
        return legendItem;
    };

    // a reading of an entity by its id, the first one for an id it no longer holds
    self.getReading = function (entity, readingId) {
        var reading = entity.readings.find((candidateReading) => candidateReading.id == readingId) || entity.readings[0];
        return reading;
    };

    // the reading decided for an entity, the first one while undecided
    self.getDecidedReading = function (entity) {
        var decidedReading = self.getReading(entity, entity.decision ? entity.decision.readingId : null);
        return decidedReading;
    };

    // the local class a superclass option names, added by the user; null for a class of the upper ontologies
    self.getLocalClass = function (superClassOption) {
        var localClasses = Semantizer.getCurrentStepProposals().localClasses || [];
        var localClass = localClasses.find((localClassItem) => localClassItem.label == superClassOption.superClassId) || null;
        return localClass;
    };

    // the class of a reading of an entity, of its decided reading when no reading is given: an existing class, or a new
    // class with its superclass options, read in the step holding the entity; unclassified when the model gave none
    self.getReadingClassification = function (entity, readingId) {
        var reading = readingId ? self.getReading(entity, readingId) : self.getDecidedReading(entity);
        var entityStepName = self.getEntityStepName(entity.id);
        var classificationByClass = Semantizer.semantizerState[entityStepName].classificationByClass;
        var classification = (classificationByClass && classificationByClass[reading.classKey]) || entity.classification;
        if (!classification) {
            classification = { classKind: "unclassified", reason: "not classified" };
        }
        return classification;
    };

    // the data mapped on the class, its tables or the columns of an implicit orchestration class, the main one first as the model names
    // them; a proposal saved without tables takes those step 3 found for its class, else the proposal label
    self.getProposalTablesOrColumns = function (entity) {
        var orchestrationsStepTables = ((Semantizer.semantizerState.orchestrations || {}).classTables || {})[self.getDecidedClassLabel(entity)];
        var tableOrColumnNames = [entity.tables, entity.columns, orchestrationsStepTables].find((candidateNames) => candidateNames && candidateNames.length > 0);
        var proposalTablesOrColumns = tableOrColumnNames || [entity.label];
        return proposalTablesOrColumns;
    };

    // drawn as the mapping graph draws a mapped column: the proposal data node at the bottom, its class above it, and for a new class
    // its possible superclasses above the class, dashed until one is applied, one tree per entity
    self.drawStepGraph = function () {
        // the legend of the last step, the mapping list and its back button
        LegendOverlayWidget.destroy(Semantizer.graphDivId);
        $("#semantizer_mappingList, #semantizer_mappingBackButton").remove();
        if (Semantizer.workflowSteps[Semantizer.currentStepIndex].aiProposalsKey == "relations") {
            return Semantizer_Relations.drawRelationsGraph();
        }
        if (Semantizer.workflowSteps[Semantizer.currentStepIndex].aiProposalsKey == "mapping") {
            return Semantizer_Mapping.drawClassMappingListOrGraph();
        }
        var classLegendItem = self.getMappingGraphLegendItem("Class");
        var columnLegendItem = self.getMappingGraphLegendItem("Column");
        var nodes = [];
        var edges = [];
        var legendKeys = new Set(["proposalTablesOrColumns"]);
        var nextTreeLeftX = 0;
        Semantizer.getStepEntities(Semantizer.getCurrentStepProposals()).forEach(function (entity) {
            var decision = entity.decision || { superClassId: null };
            var classification = self.getReadingClassification(entity);
            var isExistingClass = classification.classKind == "existingClass";
            var isUnclassified = classification.classKind == "unclassified";
            var superClassOptions = classification.classKind == "newClass" ? classification.superClassOptions : [];
            // an applied superclass leaves the other options out
            if (decision.superClassId) {
                superClassOptions = superClassOptions.filter((superClassOption) => superClassOption.superClassId == decision.superClassId);
            }
            // the tree is centered in its own slots, so that its options never reach into the tree before it
            var treeWidth = Math.max(1, superClassOptions.length) * Semantizer.superClassSpacing;
            var treeCenterX = nextTreeLeftX + treeWidth / 2;
            nextTreeLeftX += treeWidth;
            var proposalTablesOrColumnsNodeId = "proposalTablesOrColumns|" + entity.label;
            var proposalTablesOrColumns = self.getProposalTablesOrColumns(entity);
            nodes.push({
                id: proposalTablesOrColumnsNodeId,
                label: proposalTablesOrColumns[0],
                shape: columnLegendItem.shape,
                color: columnLegendItem.color,
                x: treeCenterX,
                y: 200,
                // a proposal the model could not classify is no class yet
                shapeProperties: { borderDashes: isUnclassified ? [4, 4] : false },
                data: {
                    label: entity.label,
                    proposalId: entity.id,
                    hoverText: [entity.label, entity.definition, entity.reason, "Data: " + proposalTablesOrColumns.join(", ")].join("\n"),
                },
            });
            if (isUnclassified) {
                legendKeys.add("unclassifiedProposal");
                return;
            }
            legendKeys.add(isExistingClass ? "existingClass" : "newClass");
            legendKeys.add("rdfType");
            var classNodeLabel = isExistingClass
                ? self.getSourcePrefixedLabel(classification.classSource, classification.classLabel)
                : self.getSourcePrefixedLabel(Semantizer.currentSource, classification.classLabel || entity.label);
            var classNodeId = proposalTablesOrColumnsNodeId + "|class";
            nodes.push({
                id: classNodeId,
                label: classNodeLabel,
                shape: classLegendItem.shape,
                color: self.classColorByStep[Semantizer.workflowSteps[Semantizer.currentStepIndex].aiProposalsKey],
                x: treeCenterX,
                y: 0,
                borderWidth: isExistingClass ? 3 : 1,
                data: { label: classNodeLabel, proposalId: entity.id },
            });
            edges.push(common.getClassEdge(proposalTablesOrColumnsNodeId, classNodeId, "", "rdf:type"));
            // one superclass node per tree: two trees sharing it would cross their edges
            superClassOptions.forEach(function (superClassOption, superClassOptionIndex) {
                var superClassNodeId = classNodeId + "|" + superClassOption.superClassId;
                var superClassLabel = self.getSourcePrefixedLabel(superClassOption.superClassSource, superClassOption.superClassLabel);
                var superClassX = treeCenterX + (superClassOptionIndex - (superClassOptions.length - 1) / 2) * Semantizer.superClassSpacing;
                nodes.push({
                    id: superClassNodeId,
                    label: superClassLabel,
                    shape: classLegendItem.shape,
                    color: self.classColorByStep.upperClass,
                    x: superClassX,
                    y: -200,
                    data: { label: superClassLabel },
                });
                var isAppliedSuperClass = decision.superClassId == superClassOption.superClassId;
                legendKeys.add("upperClass");
                legendKeys.add(isAppliedSuperClass ? "subClassOf" : "possibleSuperClass");
                var superClassOptionEdge = common.getClassEdge(classNodeId, superClassNodeId, isAppliedSuperClass ? "" : superClassOption.probability + "%", "rdfs:subClassOf");
                superClassOptionEdge.dashes = !isAppliedSuperClass;
                superClassOptionEdge.data.hoverText = [superClassOption.definition, superClassOption.impact].join("\n");
                edges.push(superClassOptionEdge);
                // a local class shows its own superclass above it
                var localClass = self.getLocalClass(superClassOption);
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
                    data: { label: localSuperClassLabel },
                });
                edges.push(common.getClassEdge(superClassNodeId, localSuperClassNodeId, "", "rdfs:subClassOf"));
            });
        });

        Semantizer.destroyStepGraph();
        var graphOptions = {
            visjsOptions: { physics: { enabled: false }, edges: { smooth: true }, interaction: { hover: true } },
            onclickFn: self.onClassGraphClick,
            onRightClickFn: Semantizer_GraphPopupMenu.showGraphPopupMenu,
        };
        var stepGraph = new VisjsGraphClass(Semantizer.graphDivId, { nodes: nodes, edges: edges }, graphOptions);
        Semantizer.stepGraph = stepGraph;
        stepGraph.draw(function () {
            if (Semantizer.stepGraph == stepGraph) {
                self.renderStepLegend(legendKeys);
                Semantizer.addGraphTooltips(stepGraph);
            }
            self.setStepGraphStartView(stepGraph, Date.now());
        });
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

    // the label the relations of the server name the class of an entity by: its class, or the entity itself while unclassified
    self.getDecidedClassLabel = function (entity) {
        var classification = self.getReadingClassification(entity);
        var isClassNamed = classification.classKind == "newClass" || classification.classKind == "existingClass";
        var classLabel = isClassNamed ? classification.classLabel : entity.label;
        return classLabel;
    };

    // the entity a proposal data node or a class node draws, null for any other node or edge, or one no longer in the proposals
    self.getNodeEntity = function (nodeOrEdge) {
        if (!nodeOrEdge || !nodeOrEdge.data || !nodeOrEdge.data.proposalId) {
            return null;
        }
        var entity = self.getEntity(nodeOrEdge.data.proposalId);
        return entity;
    };

    // an entity of the step shown, null once it is no longer in the proposals
    self.getEntity = function (proposalId) {
        var stepEntities = Semantizer.getStepEntities(Semantizer.getCurrentStepProposals());
        var entity = stepEntities.find((stepEntity) => stepEntity.id == proposalId) || null;
        return entity;
    };

    self.onClassGraphClick = function (clickedNodeOrEdge) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var entity = self.getNodeEntity(clickedNodeOrEdge);
        // a superclass, an edge or the blank canvas
        if (!entity) {
            return;
        }
        self.openClassCard(entity.id, null);
    };

    // the card of an entity at its decided reading and superclass; a superclass pointed from the all proposals table is
    // picked instead, and marked
    self.openClassCard = function (proposalId, pointedSuperClassId) {
        var entity = self.getEntity(proposalId);
        var decidedSuperClassId = entity.decision ? entity.decision.superClassId : null;
        Semantizer_RelationCard.currentRelationCard = null;
        self.currentClassCard = {
            proposalId: proposalId,
            selectedReadingId: self.getDecidedReading(entity).id,
            selectedSuperClassId: pointedSuperClassId || decidedSuperClassId,
            pointedSuperClassId: pointedSuperClassId,
        };
        self.renderClassCard();
    };

    // the card drawn again from its proposal id once the proposals changed, closed when its proposal is gone; formerStepProposals: the
    // proposals of the step before the change
    self.refreshClassCard = function (formerStepProposals) {
        var classCard = self.currentClassCard;
        var entity = self.getEntity(classCard.proposalId);
        if (!entity) {
            return Semantizer.closeCard();
        }
        var formerEntity = Semantizer.getStepEntities(formerStepProposals).find((stepEntity) => stepEntity.id == classCard.proposalId);
        // an undecided card keeps the superclass picked on it, not applied yet; an undone decision opens the options again
        var pickedSuperClassId = formerEntity.decision ? null : classCard.selectedSuperClassId;
        if (entity.decision) {
            classCard.selectedReadingId = self.getDecidedReading(entity).id;
        }
        classCard.selectedSuperClassId = entity.decision ? entity.decision.superClassId : pickedSuperClassId;
        classCard.pointedSuperClassId = null;
        self.renderClassCard();
    };

    // the card of one class proposal: what one of its rows denotes, then the superclass of its class under the reading chosen
    self.renderClassCard = function () {
        var classCard = self.currentClassCard;
        var entity = self.getEntity(classCard.proposalId);
        var readings = entity.readings;
        var cardDiv = $("#semantizer_card");
        cardDiv.empty();
        var classification = self.getReadingClassification(entity, classCard.selectedReadingId);
        var bareClassLabel = (classification.classKind == "newClass" && classification.classLabel) || entity.label;
        var classLabel = self.getSourcePrefixedLabel(Semantizer.currentSource, bareClassLabel);
        var headerPanel = $("<div class='semantizer-panel'>");
        headerPanel.append(
            $("<span class='semantizer-class'>").text(classLabel),
            Semantizer.getCardFieldsTable([
                ["Definition", entity.definition],
                ["Tables", (entity.tables || []).join(", ")],
                ["Columns", (entity.columns || []).join(", ")],
                ["Also claimed", (entity.contestedTables || []).join(", ")],
                ["Data", entity.hasNoData ? "none, no relation" : null],
            ]),
        );
        cardDiv.append(headerPanel);

        var cardSectionNumber = 1;
        // readings sharing one class are listed only; readings with a class each are picked first
        var readingClassLabels = new Set(readings.map((reading) => reading.classKey));
        var hasClassPerReading = readingClassLabels.size > 1;
        // a class whose test failed holds one reading
        if (readings.length == 1 && readings[0].testError) {
            cardDiv.append($("<div class='semantizer-note'>").text("What a row is was not tested in the data, the AI call failed: " + readings[0].testError));
        }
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
                    self.getOptionButton(reading.id == classCard.selectedReadingId, titleElements, [["", self.getRowIsText(reading)]], function () {
                        self.pickClassCardReading(reading.id);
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
        var isNewClass = classification.classKind == "newClass";
        if (classification.classKind == "existingClass") {
            var existingClassLabel = self.getSourcePrefixedLabel(classification.classSource, classification.classLabel);
            superClassDiv.append($("<div class='semantizer-note'>").text(existingClassLabel + " already denotes it: taken as it is, no new class and no superclass."));
            willBeWrittenText = classLabel + " is " + existingClassLabel;
        } else if (!isNewClass) {
            superClassDiv.append($("<div class='semantizer-note'>").text("Not classified: " + classification.reason));
        } else {
            classification.superClassOptions.forEach(function (superClassOption) {
                var superClassLabel = self.getSourcePrefixedLabel(superClassOption.superClassSource, superClassOption.superClassLabel);
                var isSelected = classCard.selectedSuperClassId == superClassOption.superClassId;
                if (isSelected) {
                    willBeWrittenText = classLabel + " subClassOf " + superClassLabel;
                }
                var probabilityFill = $("<div class='semantizer-probabilityFill'>").css("width", superClassOption.probability + "%");
                var probabilityGauge = $("<div class='semantizer-probability'>").append(
                    $("<div class='semantizer-probabilityBar'>").append(probabilityFill),
                    $("<span>").text(superClassOption.probability + "%"),
                );
                var localClass = self.getLocalClass(superClassOption);
                // a reading named only when the row may denote several things
                var superClassFields = [
                    ["If a row is", superClassOption.readings && readings.length > 1 ? superClassOption.readings.join(", ") : null],
                    ["Under", localClass ? localClass.superClassLabel : null],
                    ["Impact", superClassOption.impact],
                ];
                var superClassButton = self.getOptionButton(isSelected, [$("<span class='semantizer-class'>").text(superClassLabel), probabilityGauge], superClassFields, function () {
                    self.pickClassCardSuperClass(superClassOption.superClassId);
                });
                superClassDiv.append(superClassButton.toggleClass("semantizer-pointedOption", superClassOption.superClassId == classCard.pointedSuperClassId));
            });
        }
        cardDiv.append(superClassDiv);

        var split = classification.split;
        if (split && !entity.decision) {
            var splitSuperClassLabel = self.getSourcePrefixedLabel(split.superClassOption.superClassSource, split.superClassOption.superClassLabel);
            var splitButton = $("<button type='button' class='semantizer-cardButton'>").text("Split into two classes");
            splitButton.on("click", function () {
                Semantizer.changeProposalByHand("split_entity", { entity: entity.label });
            });
            cardDiv.append(
                $("<div class='semantizer-cardSection'>").append(
                    $("<div class='semantizer-cardSectionTitle'>").text("Two meanings at once?"),
                    Semantizer.getCardFieldsTable([
                        ["Second class", split.newLabel + " subClassOf " + splitSuperClassLabel],
                        ["Why", split.reason],
                    ]),
                    splitButton,
                ),
            );
        }

        var applyButton = $("<button type='button' class='semantizer-cardButton'>").text("Apply");
        applyButton.prop("disabled", isNewClass && !classCard.selectedSuperClassId);
        applyButton.on("click", function () {
            Semantizer.applyClassDecision(entity, { readingId: classCard.selectedReadingId, superClassId: classCard.selectedSuperClassId });
        });
        // nothing written yet: every superclass goes on to the relations, which settle it
        var leaveToRelationsButton = $("<button type='button' class='semantizer-cardButton'>").text("Leave open until the relations");
        leaveToRelationsButton.prop("disabled", !isNewClass || Boolean(entity.decision));
        leaveToRelationsButton.on("click", function () {
            Semantizer.applyClassDecision(entity, { readingId: classCard.selectedReadingId, superClassId: null, isLeftToRelations: true });
        });
        if (entity.decision && entity.decision.isLeftToRelations) {
            willBeWrittenText = "nothing yet, the relations settle the superclass";
        }
        // also undoes a class replaced by hand
        var isClassReplaced = Boolean(entity.isClassReplaced);
        // on a class born of a split, the undo gives the split back to the class it came from
        var undoButton = $("<button type='button' class='semantizer-cardButton'>").text(entity.splitFrom ? "Undo the split" : "Undo the choice");
        undoButton.prop("disabled", !entity.decision && !isClassReplaced && !entity.splitFrom);
        undoButton.on("click", function () {
            Semantizer.changeProposalByHand("undo_decision", { entity: entity.label });
        });
        var footer = $("<div class='semantizer-footer'>");
        footer.append(
            $("<div>").append($("<span class='semantizer-writtenLabel'>").text("Will be written"), $("<span>").text(willBeWrittenText)),
            $("<div class='semantizer-footerButtons'>").append(undoButton, leaveToRelationsButton, applyButton),
        );
        cardDiv.append(footer);
        Semantizer.openCard(entity.label);
    };

    self.getCardSectionTitle = function (sectionNumber, title) {
        var cardSectionTitle = $("<div class='semantizer-cardSectionTitle'>").append($("<span class='semantizer-cardSectionNumber'>").text(sectionNumber), $("<span>").text(title));
        return cardSectionTitle;
    };

    self.getOptionButton = function (isSelected, titleElements, fields, onPick) {
        var optionButton = $("<button type='button' class='semantizer-option'>").toggleClass("semantizer-selected", isSelected);
        optionButton.append($("<div class='semantizer-optionTitle'>").append($("<span class='semantizer-radio'>"), titleElements), Semantizer.getCardFieldsTable(fields));
        optionButton.on("click", onPick);
        return optionButton;
    };

    // one box per reading: what the data say, its example rows and the question for the business folded under it
    self.getReadingDetails = function (reading) {
        var readingDetailsDiv = $("<div class='semantizer-readingDetails'>");
        var moreDetails = $("<details>").append($("<summary>").text("More details"), Semantizer.getCardFieldsTable([["In the data", reading.inData]]));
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
        moreDetails.append(Semantizer.getCardFieldsTable([["Ask the business", reading.askBusiness]]));
        readingDetailsDiv.append(moreDetails);
        return readingDetailsDiv;
    };

    self.pickClassCardReading = function (readingId) {
        self.currentClassCard.selectedReadingId = readingId;
        self.currentClassCard.selectedSuperClassId = null;
        self.renderClassCard();
    };

    self.pickClassCardSuperClass = function (superClassId) {
        self.currentClassCard.selectedSuperClassId = superClassId;
        self.renderClassCard();
    };

    self.getRowIsText = function (reading) {
        // the start a reading of the model repeats, which the card already writes
        var rowIsPrefixRegex = /^one row is\s+/i;
        var rowIsText = (reading.rowIs || "").replace(rowIsPrefixRegex, "");
        return rowIsText;
    };

    // the reading a change acts on: the one picked on the class card, else the one decided, else the first
    self.getReadingToChange = function (entity) {
        var isClassCardOfProposal = Boolean(self.currentClassCard) && self.currentClassCard.proposalId == entity.id;
        var reading = isClassCardOfProposal ? self.getReading(entity, self.currentClassCard.selectedReadingId) : self.getDecidedReading(entity);
        return reading;
    };

    self.renameClass = function (proposalId) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var entity = self.getEntity(proposalId);
        if (!entity) {
            return;
        }
        var reading = self.getReadingToChange(entity);
        var classification = self.getReadingClassification(entity, reading.id);
        var newLabel = prompt("New name of " + entity.label, classification.classLabel || entity.label);
        if (!newLabel) {
            return;
        }
        Semantizer.changeProposalByHand("update_class", { entity: entity.label, reading: reading.label, newLabel: newLabel });
    };

    self.removeEntity = function (proposalId) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var entity = self.getEntity(proposalId);
        if (!entity) {
            return;
        }
        if (!confirm("Remove " + entity.label + " from the proposals?")) {
            return;
        }
        Semantizer.changeProposalByHand("remove_entity", { entity: entity.label });
    };

    return self;
})();

export default Semantizer_Classes;
window.Semantizer_Classes = Semantizer_Classes;
