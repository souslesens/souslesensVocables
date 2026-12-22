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
        var proposalRows = self.getAllProposalsTableRows();
        if (proposalRows.length == 0) {
            return UI.message("the AI has found nothing yet");
        }
        // AI text is shown as text, never as html
        var renderAsText = $.fn.dataTable.render.text();
        var columns = [
            { title: "Class", data: "label", render: renderAsText, className: "allProposals-class" },
            { title: "Tables", data: "tableChips", render: self.renderChipsCell, className: "allProposals-tables" },
            { title: "AI suggestions", data: "optionChips", render: self.renderChipsCell, className: "allProposals-options" },
            { title: "Reason", data: "reason", render: renderAsText, className: "allProposals-textColumn" },
            { title: "Definition", data: "definition", render: renderAsText, className: "allProposals-textColumn" },
            { title: "Step", data: "stepIndex", render: (stepIndex, renderType) => (renderType == "sort" ? stepIndex : Semantizer.workflowSteps[stepIndex].label) },
            { title: "Decision", data: "decisionText", render: renderAsText },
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
            var proposalRow = Export.dataTable.row(clickedCell.closest("tr")).data();
            var clickedChipElement = $(event.target).closest(".allProposals-chip");
            var clickedCellChips = proposalRow[columns[Export.dataTable.cell(this).index().column].data];
            var clickedChip = clickedChipElement.length > 0 ? clickedCellChips[clickedChipElement.attr("data-chip-index")] : null;
            if (clickedCell.hasClass("allProposals-class")) {
                return self.showProposalCard(proposalRow, null);
            }
            if (!clickedChip) {
                return;
            }
            if (clickedCell.hasClass("allProposals-tables")) {
                return Semantizer_DataInput.showDatabaseSchema(Semantizer.currentDatabaseId, clickedChip.label, true);
            }
            if (clickedCell.hasClass("allProposals-options")) {
                self.showProposalCard(proposalRow, clickedChip);
            }
        });
    };

    // the card of a class or a relation of the all proposals table, in its own step; an option chip clicked is the
    // choice pointed in the card, to be validated there
    self.showProposalCard = function (proposalRow, optionChip) {
        if (Semantizer.currentStepIndex != proposalRow.stepIndex) {
            Semantizer.showStep(proposalRow.stepIndex);
        }
        if (proposalRow.relation) {
            self.focusRelationEdgeAndOpenCard(proposalRow.relation, optionChip ? optionChip.propertyOption : null);
        } else {
            if (!Semantizer_Classes.getProposalItem(proposalRow.proposalItem.id)) {
                return UI.message(proposalRow.proposalItem.label + " is no longer in the proposals");
            }
            Semantizer_Classes.openClassCard(proposalRow.proposalItem.id, optionChip ? optionChip.superClassId : null);
        }
        var pointedOptionButton = $("#semantizer_card .semantizer-pointedOption")[0];
        if (pointedOptionButton) {
            pointedOptionButton.scrollIntoView({ block: "center" });
        }
    };

    // the edge of the relation drawing the pointed option, under its superclass assumption, else its first edge: a
    // decided relation draws only its decided option
    self.focusRelationEdgeAndOpenCard = function (relation, pointedPropertyOption) {
        var edgesOfRelation = Semantizer_Relations.getRelationEdges().filter((candidateEdge) => candidateEdge.relations.some((edgeRelation) => edgeRelation.id == relation.id));
        var pointedEdge = !pointedPropertyOption
            ? null
            : edgesOfRelation.find(function (candidateEdge) {
                  var candidateEdgeRelation = candidateEdge.relations.find((edgeRelation) => edgeRelation.id == relation.id);
                  var edgePropertyOptions = Semantizer_Relations.getEdgePropertyOptions(candidateEdgeRelation, candidateEdge.superClassAssumption);
                  var isPointedOptionOnEdge = edgePropertyOptions.some((propertyOption) => propertyOption.propertyIri == pointedPropertyOption.propertyIri);
                  return isPointedOptionOnEdge;
              });
        var relationEdge = pointedEdge || edgesOfRelation[0];
        if (!relationEdge) {
            return UI.message(Semantizer_Relations.getRelationLabel(relation) + " is no longer in the proposals");
        }
        Semantizer_Relations.focusClassRelations(relationEdge.from);
        Semantizer_RelationCard.openRelationCard(relation.id, relationEdge, pointedPropertyOption ? pointedPropertyOption.propertyIri : null);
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

    // [{ label, tableChips, optionChips, reason, definition, stepIndex, decisionText, proposalItem | relation }], a field per
    // column of showAllProposalsTable; the proposal item or the relation, in no column, is what a click on the class cell or an
    // option chip opens
    self.getAllProposalsTableRows = function () {
        var decidedSemantizer = Semantizer.decidedSemantizer;
        var proposalRows = [];
        var tablesByClassLabel = (decidedSemantizer.orchestrations || {}).classTables || {};
        Semantizer.classStepAiProposalsKeys.forEach(function (aiProposalsKey) {
            var stepProposals = decidedSemantizer[aiProposalsKey];
            if (!stepProposals) {
                return;
            }
            var stepIndex = Semantizer.workflowSteps.findIndex((candidateStep) => candidateStep.aiProposalsKey == aiProposalsKey);
            Semantizer.getStepItems(stepProposals).forEach(function (proposalItem) {
                var classLabel = Semantizer_Classes.getDecidedClassLabel(proposalItem);
                var classTables = proposalItem.tables || tablesByClassLabel[classLabel] || [];
                var tableChips = classTables.map((table) => ({ label: table }));
                var parentOptions = Semantizer_Classes.getReadingClassification(proposalItem).parentOptions || [];
                var decidedSuperClassOption = proposalItem.decision ? parentOptions.find((parentOption) => parentOption.parentId == proposalItem.decision.superClassId) : null;
                var superClassChips = parentOptions.map((parentOption) => ({
                    label: parentOption.parentLabel,
                    probability: parentOption.probability,
                    isDecided: parentOption == decidedSuperClassOption,
                    superClassId: parentOption.parentId,
                }));
                var decisionText = proposalItem.decision ? (decidedSuperClassOption ? "subClassOf " + decidedSuperClassOption.parentLabel : "Decided") : "Not decided";
                proposalRows.push({
                    label: classLabel,
                    tableChips: tableChips,
                    optionChips: superClassChips,
                    reason: proposalItem.reason,
                    definition: proposalItem.definition,
                    stepIndex: stepIndex,
                    decisionText: decisionText,
                    proposalItem: proposalItem,
                });
            });
        });
        var relationsStepIndex = Semantizer.workflowSteps.findIndex((candidateStep) => candidateStep.aiProposalsKey == "links");
        Semantizer_Relations.getRelations(decidedSemantizer).forEach(function (relation) {
            var relationTables = relation.foreignKey ? [relation.foreignKey.table, relation.foreignKey.referencedTable] : [relation.sameRowTable].filter(Boolean);
            var tableChips = relationTables.map((table) => ({ label: table }));
            var propertyOptions = relation.propertyOptions || [];
            var decidedPropertyOption = relation.decision ? propertyOptions.find((propertyOption) => propertyOption.propertyIri == relation.decision.propertyIri) : null;
            var propertyChips = propertyOptions.map((propertyOption) => ({
                label: Semantizer_Relations.getSuperClassAssumptionText(propertyOption) + propertyOption.propertyLabel,
                probability: propertyOption.probability,
                isDecided: propertyOption == decidedPropertyOption,
                propertyOption: propertyOption,
            }));
            var relationLabel = Semantizer_Relations.getRelationLabel(relation);
            var joinReason = "joined by " + Semantizer_Relations.getRelationJoinText(relation);
            var decisionText = decidedPropertyOption ? decidedPropertyOption.propertyLabel : "Not decided";
            proposalRows.push({
                label: relationLabel,
                tableChips: tableChips,
                optionChips: propertyChips,
                reason: joinReason,
                definition: "",
                stepIndex: relationsStepIndex,
                decisionText: decisionText,
                relation: relation,
            });
        });
        return proposalRows;
    };

    return self;
})();

export default Semantizer_AllProposalsTable;
window.Semantizer_AllProposalsTable = Semantizer_AllProposalsTable;
