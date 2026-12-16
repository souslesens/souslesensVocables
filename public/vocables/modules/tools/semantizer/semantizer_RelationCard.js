import CommonBotFunctions from "../../bots/_commonBotFunctions.js";
import AIDatabaseSchemaGraph from "../aiMappingModeler/aiDatabaseSchemaGraph.js";

/**
 * Step 4 of Semantizer: the card of one relation and the save of its property.
 * @module Semantizer_RelationCard
 */
var Semantizer_RelationCard = (function () {
    var self = {};

    // step 4: the link open on the card
    self.currentLinkCard = null;

    // a class shows its links, a click outside them all; a link opens the card of its property, the first of the
    // links its arrow draws; a class is decided in its own step
    self.showLinksCard = function (nodeOrEdge, clickPoint) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        // vis takes a link only within a few pixels of its line, never on its label
        var clickedNodeOrEdgeId = nodeOrEdge ? nodeOrEdge.id : Semantizer_Relations.getShownRelationEdgeAt(clickPoint);
        if (!clickedNodeOrEdgeId) {
            Semantizer_Relations.focusClassRelations(null);
            return;
        }
        var clickedClassNodeId = Semantizer_Relations.classNodeIdByNodeId[clickedNodeOrEdgeId];
        if (clickedClassNodeId) {
            Semantizer_Relations.focusClassRelations(clickedClassNodeId);
            return;
        }
        var edgeLinks = Semantizer_Relations.relationsByEdgeId[clickedNodeOrEdgeId];
        if (!edgeLinks) {
            return;
        }
        var clickedArrow = Semantizer_Relations.relationEdges.find((linkArrow) => linkArrow.id == clickedNodeOrEdgeId);
        Semantizer_Classes.currentClassCard = null;
        self.currentLinkCard = { link: edgeLinks[0], edgeLinks: edgeLinks, assumption: clickedArrow.superClassAssumption };
        // a click on an arrow both of whose classes are decided chooses its property, its card on the right click
        var isChosenOnClick =
            Boolean(clickPoint) &&
            !clickedArrow.superClassAssumption &&
            !clickedArrow.isVague &&
            Boolean(clickedArrow.bestPropertyOption) &&
            edgeLinks.length == 1 &&
            !Semantizer_Relations.getClassWithOpenSuperClass(edgeLinks[0]);
        if (isChosenOnClick) {
            self.currentLinkCard = null;
            Semantizer.closeCard();
            return Semantizer_Relations.chooseRelationPropertyOption(edgeLinks[0], clickedArrow.bestPropertyOption);
        }
        self.renderLinkCard();
    };

    // the card of one link: the link as a sentence, its cardinality both ways, what carries it in the database, and the
    // property options of the upper ontologies, under each superclass of a class still undecided
    self.renderLinkCard = function () {
        // the cardinalities the AI proposed as UML multiplicities, for a key it found in the data, where the schema guarantees nothing
        var cardinalitySymbols = { one: "1", several: "0..*" };
        var link = self.currentLinkCard.link;
        var arrowAssumption = self.currentLinkCard.assumption;
        var cardDiv = $("#semantizer_card");
        cardDiv.empty();
        var headerPanel = $("<div class='masterData-panel'>");
        var foreignKey = link.foreignKey;
        var keyPanel = $("<div style='margin:8px 0;padding:8px 10px;border:1px solid #dde1e6;border-radius:8px;background:#fff'>");
        if (foreignKey) {
            var keyOriginText = foreignKey.foundInData ? "Foreign key found by the AI in the data" : "Foreign key declared in the database";
            var tableChipStyle = "flex:0 1 auto;min-width:0;overflow-wrap:anywhere;padding:3px 8px;border-radius:4px;background:#eef1f4;color:#333;font-size:0.85em;font-weight:600";
            var tableMultiplicity = foreignKey.multiplicities ? foreignKey.multiplicities.table : cardinalitySymbols[link.inverseCardinality] || "";
            var referencedTableMultiplicity = foreignKey.multiplicities ? foreignKey.multiplicities.referencedTable : cardinalitySymbols[link.cardinality] || "";
            var multiplicityStyle = "position:absolute;top:26px;color:#444;font-size:0.85em;font-weight:700;line-height:1";
            // an unbroken line with its arrowhead, the join columns above its middle and setting its width, a multiplicity under each end
            var joinLine = $("<div style='flex:1 0 auto;min-width:60px;position:relative;margin:0 6px;padding:0 22px 18px;text-align:center'>").append(
                $("<div style='position:absolute;left:0;right:6px;top:21px;border-top:1.5px solid #8a94a0'>"),
                $("<div style='position:absolute;right:0;top:17.25px;border-left:7px solid #8a94a0;border-top:4.5px solid transparent;border-bottom:4.5px solid transparent'>"),
                $("<span style='color:#2b6cb0;font-family:monospace;font-size:0.8em;line-height:20px'>").text(foreignKey.columns.join(", ")),
                $("<span style='" + multiplicityStyle + ";left:2px'>").text(tableMultiplicity),
                $("<span style='" + multiplicityStyle + ";right:10px'>").text(referencedTableMultiplicity),
            );
            if (tableMultiplicity && referencedTableMultiplicity) {
                var multiplicityOriginText = foreignKey.multiplicities ? "read in the schema" : "proposed by the AI";
                var multiplicityText =
                    AIDatabaseSchemaGraph.getMultiplicityText(foreignKey.table, foreignKey.referencedTable, tableMultiplicity, referencedTableMultiplicity) + "\n(" + multiplicityOriginText + ")";
                joinLine.attr("title", multiplicityText);
            }
            keyPanel.append(
                $("<div style='font-size:0.75em;color:#777;margin-bottom:6px'>").text(keyOriginText),
                $("<div style='display:flex;align-items:center'>").append(
                    $("<span style='" + tableChipStyle + "'>").text(foreignKey.table),
                    joinLine,
                    $("<span style='" + tableChipStyle + "'>").text(foreignKey.referencedTable),
                ),
            );
        } else {
            keyPanel.text(Semantizer_Relations.getRelationJoinText(link));
        }
        // an arrow drawing several links, one per key: each has its own card
        var edgeLinks = self.currentLinkCard.edgeLinks || [link];
        var keysDiv = $("<div>");
        edgeLinks.forEach(function (edgeLink) {
            if (edgeLinks.length == 1) {
                return;
            }
            var keyButton = $("<button type='button' class='masterData-option'>")
                .toggleClass("masterData-selected", edgeLink == link)
                .text(Semantizer_Relations.getRelationTablesText(edgeLink));
            keyButton.on("click", function () {
                self.currentLinkCard = { link: edgeLink, edgeLinks: edgeLinks, assumption: self.currentLinkCard.assumption };
                self.renderLinkCard();
            });
            keysDiv.append(keyButton);
        });
        headerPanel.append(
            $("<div class='masterData-optionTitle'>").append(
                self.getLinkClassChip(link.fromClass, arrowAssumption),
                $("<span style='margin:0 8px'>").text("→"),
                self.getLinkClassChip(link.toClass, arrowAssumption),
            ),
            keysDiv,
            keyPanel,
        );
        cardDiv.append(headerPanel);
        var optionsDiv = $("<div class='masterData-stepContent'>");
        optionsDiv.append($("<div class='masterData-step'>").text("Property"));
        var visibleOptions = Semantizer_Relations.getEdgePropertyOptions(link, arrowAssumption);
        visibleOptions.forEach(function (option) {
            var isSelected = Boolean(link.decision) && option.propertyIri == link.decision.propertyIri;
            var probabilityFill = $("<div class='masterData-probabilityFill'>").css("width", option.probability + "%");
            var probability = $("<div class='masterData-probability'>").append($("<div class='masterData-probabilityBar'>").append(probabilityFill), $("<span>").text(option.probability + "%"));
            var optionTitle = Semantizer_Classes.getSourcePrefixedLabel(option.propertySource, option.propertyLabel) + (option.inverse ? " (inverse)" : "");
            var optionButton = $("<button type='button' class='masterData-option'>").toggleClass("masterData-selected", isSelected);
            optionButton.toggleClass("masterData-pointed", option.propertyIri == self.currentLinkCard.pointedPropertyIri);
            optionButton.append($("<div class='masterData-optionTitle'>").append($("<span>").text(optionTitle), probability));
            optionButton.on("click", function () {
                var openAssumption = Semantizer_Relations.getOpenSuperClassAssumption(option);
                var confirmationText = openAssumption
                    ? "Validate both choices?\n- " + openAssumption.class + " is a " + openAssumption.superClass + "\n- " + Semantizer_Relations.getRelationTripleText(link, option)
                    : "";
                if (openAssumption && !confirm(confirmationText)) {
                    return;
                }
                Semantizer_Relations.chooseRelationPropertyOption(link, option);
            });
            var moreDetails = $("<details>").append(
                $("<summary>").text("More details"),
                Semantizer_Relations.getFieldsTable([
                    ["Reason", option.reason],
                    ["Definition", option.definition],
                ]),
            );
            optionsDiv.append($("<div class='masterData-readingBox'>").append(optionButton, moreDetails));
        });
        if (Semantizer_Relations.hasTwoOpenSuperClasses(link)) {
            optionsDiv.append($("<div class='masterData-note'>").text("Both classes are undecided: decide the superclass of one of them with the button of its box."));
        } else if (visibleOptions.length == 0) {
            var noOptionText = link.hasNoAllowedProperty
                ? "No property of the upper ontologies has a domain and a range fitting these two classes: the superclass of one of them is likely wrong."
                : "No property of the upper ontologies was proposed: right click the relation to choose one, or ask the chat.";
            optionsDiv.append($("<div class='masterData-note'>").text(noOptionText));
        }
        cardDiv.append(optionsDiv);
        var footer = $("<div class='masterData-footer'>");
        // the choice may be an option of another arrow of the link, under another superclass
        var decidedOption = link.decision ? Semantizer_Relations.getPossiblePropertyOptions(link).find((option) => option.propertyIri == link.decision.propertyIri) : null;
        var writtenText = decidedOption ? Semantizer_Relations.getRelationTripleText(link, decidedOption) : "nothing chosen yet";
        var undoButton = $("<button type='button' class='masterData-applyButton'>").text("Undo the choice");
        undoButton.prop("disabled", !link.decision);
        undoButton.on("click", function () {
            Semantizer.changeProposalByHand("undo_link_decision", { link: link.id });
        });
        footer.append($("<div>").append($("<span class='masterData-writtenLabel'>").text("Will be written: "), $("<span>").text(writtenText)), undoButton);
        cardDiv.append(footer);
        Semantizer.openCard(link.fromClass + " -> " + link.toClass);
    };

    self.getLinkClassChip = function (classLabel, arrowAssumption) {
        var isAssumedClass = arrowAssumption && arrowAssumption.class == classLabel;
        var classText = classLabel + (isAssumedClass ? " as " + arrowAssumption.superClass : "");
        return $("<span class='masterData-class'>").text(classText);
    };

    // the decision of a link goes through the server as the changes of the chat do
    self.applyLinkDecision = function (link, decision) {
        Semantizer.changeProposalByHand("apply_link_decision", { step: "links", link: link.id, property: decision.propertyIri });
    };

    return self;
})();

export default Semantizer_RelationCard;
window.Semantizer_RelationCard = Semantizer_RelationCard;
