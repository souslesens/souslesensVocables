import Export from "../../shared/export.js";
import AIMappingBuild from "./aiMappingBuild.js";

/**
 * Everything the AI found in steps 1 to 4 in one table, a row opening its card.
 * @module Semantizer_AllProposalsTable
 */
var Semantizer_AllProposalsTable = (function () {
    var self = {};

    // every class and relation the AI proposed in steps 1 to 4 in one datatable, sorted by step; its search and CSV
    // export are those of Export.showDataTable
    self.showAiFindings = function () {
        var findingsDialogWidthRatio = 0.9;
        // the place of the finding target in a row of getAiFindingRows
        var findingTargetIndex = 7;
        var findingRows = self.getAiFindingRows();
        if (findingRows.length == 0) {
            return UI.message("the AI has found nothing yet");
        }
        // AI text is shown as text, never as html
        var textRender = $.fn.dataTable.render.text();
        var columns = [
            { title: "Class", render: textRender, className: "aiFindings-class" },
            { title: "Tables", render: self.renderFindingChips, className: "aiFindings-tables" },
            { title: "AI suggestions", render: self.renderFindingChips, className: "aiFindings-suggestions" },
            { title: "Reason", render: textRender, className: "aiFindings-text" },
            { title: "Definition", render: textRender, className: "aiFindings-text" },
            { title: "Step", render: (stepIndex, renderType) => (renderType == "sort" ? stepIndex : Semantizer.workflowSteps[stepIndex].label) },
            { title: "Decision", render: textRender },
        ];
        // a class proposed without a definition or a reason leaves its cell empty
        columns.forEach((column) => (column.defaultContent = ""));
        var stepColumnIndex = columns.findIndex((column) => column.title == "Step");
        Export.showDataTable("mainDialogDiv", columns, findingRows);
        // the widths are measured again once the smaller font of the class applies
        $("#dataTableDivExport").addClass("aiFindings-table");
        Export.dataTable
            .order([[stepColumnIndex, "asc"]])
            .columns.adjust()
            .draw();
        $("#mainDialogDiv").dialog("option", { title: "Everything the AI found", width: $(window).width() * findingsDialogWidthRatio });
        Export.dataTable.columns.adjust();
        UI.clampAndCenterDialog("mainDialogDiv");
        $("#dataTableDivExport tbody").on("click", "td", function (event) {
            var findingCell = $(this);
            var rowCells = Export.dataTable.row(findingCell.closest("tr")).data();
            var findingTarget = rowCells[findingTargetIndex];
            var chipElement = $(event.target).closest(".aiFindings-chip");
            var cellChips = rowCells[Export.dataTable.cell(this).index().column];
            var clickedChip = chipElement.length > 0 ? cellChips[chipElement.attr("data-chip-index")] : null;
            if (findingCell.hasClass("aiFindings-class")) {
                return self.showFindingCard(findingTarget, null);
            }
            if (!clickedChip) {
                return;
            }
            if (findingCell.hasClass("aiFindings-tables")) {
                return Semantizer_DataInput.showDatabaseSchema(Semantizer.currentDatabaseId, clickedChip.label, true);
            }
            if (findingCell.hasClass("aiFindings-suggestions")) {
                self.showFindingCard(findingTarget, clickedChip);
            }
        });
    };

    // the card of a class or a relation of the findings table, in its own step; a suggestion clicked is the choice
    // pointed in the card, to be validated there
    self.showFindingCard = function (findingTarget, suggestionChip) {
        if (Semantizer.currentStepIndex != findingTarget.stepIndex) {
            Semantizer.showStep(findingTarget.stepIndex);
        }
        if (findingTarget.link) {
            self.showLinkFindingCard(findingTarget.link, suggestionChip ? suggestionChip.option : null);
        } else {
            var proposalNodes = Semantizer.stepGraph.data.nodes.get({ filter: (node) => node.data && node.data.proposalId == findingTarget.proposalItem.id });
            if (proposalNodes.length == 0) {
                return UI.message(findingTarget.proposalItem.label + " is no longer in the proposals");
            }
            Semantizer_Classes.showClassCard(proposalNodes[0]);
            if (suggestionChip) {
                Semantizer_Classes.currentClassCard.pickedSuperClassId = suggestionChip.parentId;
                Semantizer_Classes.currentClassCard.pointedSuperClassId = suggestionChip.parentId;
                Semantizer_Classes.renderClassCard();
            }
        }
        var pointedOption = $("#semantizer_card .masterData-pointed")[0];
        if (pointedOption) {
            pointedOption.scrollIntoView({ block: "center" });
        }
    };

    // the arrow of the link drawing the pointed option, under its superclass assumption, else its first arrow: a decided
    // link draws only its decided option
    self.showLinkFindingCard = function (link, pointedOption) {
        var arrowsOfLink = Semantizer_Relations.relationEdges.filter((candidateArrow) => Semantizer_Relations.relationsByEdgeId[candidateArrow.id].some((edgeLink) => edgeLink.id == link.id));
        var pointedArrow = !pointedOption
            ? null
            : arrowsOfLink.find(function (candidateArrow) {
                  var arrowLink = Semantizer_Relations.relationsByEdgeId[candidateArrow.id].find((edgeLink) => edgeLink.id == link.id);
                  var arrowOptions = Semantizer_Relations.getEdgePropertyOptions(arrowLink, candidateArrow.superClassAssumption);
                  var isPointedOptionArrow = arrowOptions.some((option) => option.propertyIri == pointedOption.propertyIri);
                  return isPointedOptionArrow;
              });
        var linkArrow = pointedArrow || arrowsOfLink[0];
        if (!linkArrow) {
            return UI.message(link.fromClass + " -> " + link.toClass + " is no longer in the proposals");
        }
        Semantizer_Relations.focusClassRelations(Semantizer_Relations.classNodeIdByNodeId[linkArrow.from]);
        Semantizer_RelationCard.showRelationCard({ id: linkArrow.id });
        Semantizer_RelationCard.currentRelationCard.relation = Semantizer_Relations.relationsByEdgeId[linkArrow.id].find((edgeLink) => edgeLink.id == link.id);
        Semantizer_RelationCard.currentRelationCard.pointedPropertyIri = pointedOption ? pointedOption.propertyIri : null;
        Semantizer_RelationCard.renderRelationCard();
    };

    // [{ label, probability, isDecided }] as chips; the CSV strips the html of the display, the hidden separators keep
    // the chips apart there
    self.renderFindingChips = function (chips, renderType) {
        if (renderType != "display") {
            var chipTexts = chips.map((chip) => chip.label + (chip.probability ? " " + chip.probability + "%" : ""));
            var plainText = chipTexts.join(", ");
            return plainText;
        }
        var chipHtmls = chips.map(function (chip, chipIndex) {
            var chipElement = $("<span class='aiFindings-chip'>").text(chip.label).toggleClass("aiFindings-decidedChip", Boolean(chip.isDecided));
            chipElement.attr("data-chip-index", chipIndex);
            if (chip.probability) {
                chipElement.append(" ", $("<span class='aiFindings-probability'>").text(chip.probability + "%"));
            }
            return chipElement.prop("outerHTML");
        });
        var chipsHtml = chipHtmls.join("<span class='aiFindings-separator'>, </span>");
        return chipsHtml;
    };

    // [[class, table chips, suggestion chips, reason, definition, step index, decision, finding target]], in the order of
    // the columns of showAiFindings; the finding target, past the last column, is what a click on the row opens
    self.getAiFindingRows = function () {
        var decidedSemantizer = Semantizer.decidedSemantizer;
        var findingRows = [];
        var classTables = (decidedSemantizer.events || {}).classTables || {};
        AIMappingBuild.classStepKeys.forEach(function (aiProposalsKey) {
            var stepProposals = decidedSemantizer[aiProposalsKey];
            if (!stepProposals) {
                return;
            }
            var stepIndex = Semantizer.workflowSteps.findIndex((candidateStep) => candidateStep.aiProposalsKey == aiProposalsKey);
            Semantizer.getStepItems(stepProposals).forEach(function (proposalItem) {
                var classLabel = Semantizer_Classes.getDecidedClassLabel(proposalItem, stepProposals);
                var entryTables = proposalItem.tables || classTables[classLabel] || [];
                var tableChips = entryTables.map((table) => ({ label: table }));
                var parentOptions = Semantizer_Classes.getDecidedClassification(proposalItem, stepProposals).parentOptions || [];
                var decidedParent = proposalItem.decision ? parentOptions.find((parentOption) => parentOption.parentId == proposalItem.decision.superClassId) : null;
                var parentChips = parentOptions.map((parentOption) => ({
                    label: parentOption.parentLabel,
                    probability: parentOption.probability,
                    isDecided: parentOption == decidedParent,
                    parentId: parentOption.parentId,
                }));
                var decisionText = proposalItem.decision ? (decidedParent ? "subClassOf " + decidedParent.parentLabel : "Decided") : "Not decided";
                var findingTarget = { stepIndex: stepIndex, proposalItem: proposalItem };
                findingRows.push([classLabel, tableChips, parentChips, proposalItem.reason, proposalItem.definition, stepIndex, decisionText, findingTarget]);
            });
        });
        var linksStepIndex = Semantizer.workflowSteps.findIndex((candidateStep) => candidateStep.aiProposalsKey == "links");
        ((decidedSemantizer.links || {}).links || []).forEach(function (link) {
            var linkTables = link.foreignKey ? [link.foreignKey.table, link.foreignKey.referencedTable] : [link.sameRowTable].filter(Boolean);
            var tableChips = linkTables.map((table) => ({ label: table }));
            var propertyOptions = link.propertyOptions || [];
            var decidedOption = link.decision ? propertyOptions.find((option) => option.propertyIri == link.decision.propertyIri) : null;
            var propertyChips = propertyOptions.map((option) => ({
                label: Semantizer_Relations.getSuperClassAssumptionText(option) + option.propertyLabel,
                probability: option.probability,
                isDecided: option == decidedOption,
                option: option,
            }));
            var relationLabel = link.fromClass + " -> " + link.toClass;
            var keyReason = "joined by " + Semantizer_Relations.getRelationJoinText(link);
            var findingTarget = { stepIndex: linksStepIndex, link: link };
            findingRows.push([relationLabel, tableChips, propertyChips, keyReason, "", linksStepIndex, decidedOption ? decidedOption.propertyLabel : "Not decided", findingTarget]);
        });
        return findingRows;
    };

    return self;
})();

export default Semantizer_AllProposalsTable;
window.Semantizer_AllProposalsTable = Semantizer_AllProposalsTable;
