import Export from "../../shared/export.js";
import Semantizer_MappingBuild from "./semantizer_MappingBuild.js";

/**
 * Every proposal of steps 1 to 4 in one table, a row opening its card.
 * @module Semantizer_AllProposalsTable
 */
var Semantizer_AllProposalsTable = (function () {
    var self = {};

    // every class and relation of steps 1 to 4 in one datatable, sorted by step; its search and CSV export are those
    // of Export.showDataTable
    self.showAllProposalsTable = function () {
        var dialogWidthRatio = 0.9;
        // the place of the row proposal in a row of getAllProposalsTableRows, past the last column
        var rowProposalIndex = 7;
        var proposalRows = self.getAllProposalsTableRows();
        if (proposalRows.length == 0) {
            return UI.message("the AI has found nothing yet");
        }
        // AI text is shown as text, never as html
        var renderAsText = $.fn.dataTable.render.text();
        var columns = [
            { title: "Class", render: renderAsText, className: "allProposals-class" },
            { title: "Tables", render: self.renderChipsCell, className: "allProposals-tables" },
            { title: "AI suggestions", render: self.renderChipsCell, className: "allProposals-options" },
            { title: "Reason", render: renderAsText, className: "allProposals-textColumn" },
            { title: "Definition", render: renderAsText, className: "allProposals-textColumn" },
            { title: "Step", render: (stepIndex, renderType) => (renderType == "sort" ? stepIndex : Semantizer.workflowSteps[stepIndex].label) },
            { title: "Decision", render: renderAsText },
        ];
        // a class proposed without a definition or a reason leaves its cell empty
        columns.forEach((column) => (column.defaultContent = ""));
        var stepColumnIndex = columns.findIndex((column) => column.title == "Step");
        Export.showDataTable("mainDialogDiv", columns, proposalRows);
        // the widths are measured again once the smaller font of the class applies
        $("#dataTableDivExport").addClass("allProposals-table");
        Export.dataTable
            .order([[stepColumnIndex, "asc"]])
            .columns.adjust()
            .draw();
        $("#mainDialogDiv").dialog("option", { title: "Everything the AI found", width: $(window).width() * dialogWidthRatio });
        Export.dataTable.columns.adjust();
        UI.clampAndCenterDialog("mainDialogDiv");
        $("#dataTableDivExport tbody").on("click", "td", function (event) {
            var clickedCell = $(this);
            var rowValues = Export.dataTable.row(clickedCell.closest("tr")).data();
            var rowProposal = rowValues[rowProposalIndex];
            var clickedChipElement = $(event.target).closest(".allProposals-chip");
            var clickedCellChips = rowValues[Export.dataTable.cell(this).index().column];
            var clickedChip = clickedChipElement.length > 0 ? clickedCellChips[clickedChipElement.attr("data-chip-index")] : null;
            if (clickedCell.hasClass("allProposals-class")) {
                return self.showProposalCard(rowProposal, null);
            }
            if (!clickedChip) {
                return;
            }
            if (clickedCell.hasClass("allProposals-tables")) {
                return Semantizer_DataInput.showDatabaseSchema(Semantizer.currentDatabaseId, clickedChip.label, true);
            }
            if (clickedCell.hasClass("allProposals-options")) {
                self.showProposalCard(rowProposal, clickedChip);
            }
        });
    };

    // the card of a class or a relation of the all proposals table, in its own step; an option chip clicked is the
    // choice pointed in the card, to be validated there
    self.showProposalCard = function (rowProposal, optionChip) {
        if (Semantizer.currentStepIndex != rowProposal.stepIndex) {
            Semantizer.showStep(rowProposal.stepIndex);
        }
        if (rowProposal.relation) {
            self.showRelationProposalCard(rowProposal.relation, optionChip ? optionChip.propertyOption : null);
        } else {
            var proposalNodes = Semantizer.stepGraph.data.nodes.get({ filter: (node) => node.data && node.data.proposalId == rowProposal.proposalItem.id });
            if (proposalNodes.length == 0) {
                return UI.message(rowProposal.proposalItem.label + " is no longer in the proposals");
            }
            Semantizer_Classes.showClassCard(proposalNodes[0]);
            if (optionChip) {
                Semantizer_Classes.currentClassCard.pickedSuperClassId = optionChip.superClassId;
                Semantizer_Classes.currentClassCard.pointedSuperClassId = optionChip.superClassId;
                Semantizer_Classes.renderClassCard();
            }
        }
        var pointedOptionButton = $("#semantizer_card .semantizer-pointedOption")[0];
        if (pointedOptionButton) {
            pointedOptionButton.scrollIntoView({ block: "center" });
        }
    };

    // the edge of the relation drawing the pointed option, under its superclass assumption, else its first edge: a
    // decided relation draws only its decided option
    self.showRelationProposalCard = function (relation, pointedPropertyOption) {
        var edgesOfRelation = Semantizer_Relations.relationEdges.filter((candidateEdge) =>
            Semantizer_Relations.relationsByEdgeId[candidateEdge.id].some((edgeRelation) => edgeRelation.id == relation.id),
        );
        var pointedEdge = !pointedPropertyOption
            ? null
            : edgesOfRelation.find(function (candidateEdge) {
                  var candidateEdgeRelation = Semantizer_Relations.relationsByEdgeId[candidateEdge.id].find((edgeRelation) => edgeRelation.id == relation.id);
                  var edgePropertyOptions = Semantizer_Relations.getEdgePropertyOptions(candidateEdgeRelation, candidateEdge.superClassAssumption);
                  var isPointedOptionOnEdge = edgePropertyOptions.some((option) => option.propertyIri == pointedPropertyOption.propertyIri);
                  return isPointedOptionOnEdge;
              });
        var relationEdge = pointedEdge || edgesOfRelation[0];
        if (!relationEdge) {
            return UI.message(relation.fromClass + " -> " + relation.toClass + " is no longer in the proposals");
        }
        Semantizer_Relations.focusClassRelations(Semantizer_Relations.classNodeIdByNodeId[relationEdge.from]);
        Semantizer_RelationCard.showRelationCard({ id: relationEdge.id });
        Semantizer_RelationCard.currentRelationCard.relation = Semantizer_Relations.relationsByEdgeId[relationEdge.id].find((edgeRelation) => edgeRelation.id == relation.id);
        Semantizer_RelationCard.currentRelationCard.pointedPropertyIri = pointedPropertyOption ? pointedPropertyOption.propertyIri : null;
        Semantizer_RelationCard.renderRelationCard();
    };

    // [{ label, probability, isDecided }] as chips; the CSV strips the html of the display, the hidden separators keep
    // the chips apart there
    self.renderChipsCell = function (chips, renderType) {
        if (renderType != "display") {
            var chipTexts = chips.map((chip) => chip.label + (chip.probability ? " " + chip.probability + "%" : ""));
            var plainText = chipTexts.join(", ");
            return plainText;
        }
        var chipHtmls = chips.map(function (chip, chipIndex) {
            var chipElement = $("<span class='allProposals-chip'>").text(chip.label).toggleClass("allProposals-decidedChip", Boolean(chip.isDecided));
            chipElement.attr("data-chip-index", chipIndex);
            if (chip.probability) {
                chipElement.append(" ", $("<span class='allProposals-probability'>").text(chip.probability + "%"));
            }
            return chipElement.prop("outerHTML");
        });
        var chipsHtml = chipHtmls.join("<span class='allProposals-separator'>, </span>");
        return chipsHtml;
    };

    // [[class, table chips, option chips, reason, definition, step index, decision, row proposal]], in the order of the
    // columns of showAllProposalsTable; the row proposal, past the last column, is what a click on the row opens
    self.getAllProposalsTableRows = function () {
        var decidedSemantizer = Semantizer.decidedSemantizer;
        var proposalRows = [];
        var tablesByClassLabel = (decidedSemantizer.events || {}).classTables || {};
        Semantizer_MappingBuild.classStepNames.forEach(function (stepName) {
            var stepProposals = decidedSemantizer[stepName];
            if (!stepProposals) {
                return;
            }
            var stepIndex = Semantizer.workflowSteps.findIndex((candidateStep) => candidateStep.aiProposalsKey == stepName);
            Semantizer.getStepItems(stepProposals).forEach(function (proposalItem) {
                var classLabel = Semantizer_Classes.getDecidedClassLabel(proposalItem, stepProposals);
                var classTables = proposalItem.tables || tablesByClassLabel[classLabel] || [];
                var tableChips = classTables.map((table) => ({ label: table }));
                var superClassOptions = Semantizer_Classes.getDecidedClassification(proposalItem, stepProposals).parentOptions || [];
                var decidedSuperClassOption = proposalItem.decision ? superClassOptions.find((parentOption) => parentOption.parentId == proposalItem.decision.superClassId) : null;
                var superClassChips = superClassOptions.map((parentOption) => ({
                    label: parentOption.parentLabel,
                    probability: parentOption.probability,
                    isDecided: parentOption == decidedSuperClassOption,
                    superClassId: parentOption.parentId,
                }));
                var decisionText = proposalItem.decision ? (decidedSuperClassOption ? "subClassOf " + decidedSuperClassOption.parentLabel : "Decided") : "Not decided";
                var rowProposal = { stepIndex: stepIndex, proposalItem: proposalItem };
                proposalRows.push([classLabel, tableChips, superClassChips, proposalItem.reason, proposalItem.definition, stepIndex, decisionText, rowProposal]);
            });
        });
        var relationsStepIndex = Semantizer.workflowSteps.findIndex((candidateStep) => candidateStep.aiProposalsKey == "links");
        ((decidedSemantizer.links || {}).links || []).forEach(function (relation) {
            var relationTables = relation.foreignKey ? [relation.foreignKey.table, relation.foreignKey.referencedTable] : [relation.sameRowTable].filter(Boolean);
            var tableChips = relationTables.map((table) => ({ label: table }));
            var propertyOptions = relation.propertyOptions || [];
            var decidedPropertyOption = relation.decision ? propertyOptions.find((option) => option.propertyIri == relation.decision.propertyIri) : null;
            var propertyChips = propertyOptions.map((option) => ({
                label: Semantizer_Relations.getSuperClassAssumptionText(option) + option.propertyLabel,
                probability: option.probability,
                isDecided: option == decidedPropertyOption,
                propertyOption: option,
            }));
            var relationLabel = relation.fromClass + " -> " + relation.toClass;
            var joinReason = "joined by " + Semantizer_Relations.getRelationJoinText(relation);
            var rowProposal = { stepIndex: relationsStepIndex, relation: relation };
            proposalRows.push([relationLabel, tableChips, propertyChips, joinReason, "", relationsStepIndex, decidedPropertyOption ? decidedPropertyOption.propertyLabel : "Not decided", rowProposal]);
        });
        return proposalRows;
    };

    return self;
})();

export default Semantizer_AllProposalsTable;
window.Semantizer_AllProposalsTable = Semantizer_AllProposalsTable;
