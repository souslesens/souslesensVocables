import CommonBotFunctions from "../../bots/_commonBotFunctions.js";
import AIDatabaseSchemaGraph from "../aiMappingModeler/aiDatabaseSchemaGraph.js";

/**
 * Step 4 of Semantizer: the card of one relation and the save of its property.
 * @module Semantizer_RelationCard
 */
var Semantizer_RelationCard = (function () {
    var self = {};

    // a class shows its links, a click outside them all; a link opens the card of its property, the first of the
    // links its arrow draws; a class is decided in its own step
    self.showLinksCard = function (nodeOrEdge, clickPoint) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        // vis takes a link only within a few pixels of its line, never on its label
        var clickedNodeOrEdgeId = nodeOrEdge ? nodeOrEdge.id : Semantizer_Relations.getShownLinkArrowAt(clickPoint);
        if (!clickedNodeOrEdgeId) {
            Semantizer_Relations.highlightLinkClass(null);
            return;
        }
        var clickedClassNodeId = Semantizer_Relations.linkClassNodeIdByNodeId[clickedNodeOrEdgeId];
        if (clickedClassNodeId) {
            Semantizer_Relations.highlightLinkClass(clickedClassNodeId);
            return;
        }
        var edgeLinks = Semantizer_Relations.linksByEdgeId[clickedNodeOrEdgeId];
        if (!edgeLinks) {
            return;
        }
        var clickedArrow = Semantizer_Relations.linkArrows.find((linkArrow) => linkArrow.id == clickedNodeOrEdgeId);
        Semantizer.entryCard = null;
        Semantizer.currentLinkCard = { link: edgeLinks[0], edgeLinks: edgeLinks, assumption: clickedArrow.assumption };
        // a click on an arrow both of whose classes are decided chooses its property, its card on the right click
        var isChosenOnClick =
            Boolean(clickPoint) && !clickedArrow.assumption && !clickedArrow.isVague && Boolean(clickedArrow.bestOption) && edgeLinks.length == 1 && !Semantizer_Relations.getOpenClass(edgeLinks[0]);
        if (isChosenOnClick) {
            Semantizer.currentLinkCard = null;
            Semantizer.closeCard();
            return Semantizer_Relations.chooseLinkOption(edgeLinks[0], clickedArrow.bestOption);
        }
        self.renderLinkCard();
    };

    // the card of one link: the link as a sentence, its cardinality both ways, what carries it in the database, and the
    // property options of the upper ontologies, under each superclass of a class still undecided
    self.renderLinkCard = function () {
        // the cardinalities the AI guessed as UML multiplicities, for a key it found in the data, where the schema guarantees nothing
        var cardinalitySymbols = { one: "1", several: "0..*" };
        var link = Semantizer.currentLinkCard.link;
        var arrowAssumption = Semantizer.currentLinkCard.assumption;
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
                var multiplicityOriginText = foreignKey.multiplicities ? "read in the schema" : "guessed by the AI";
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
            keyPanel.text(Semantizer_Relations.getLinkKeyText(link));
        }
        // an arrow drawing several links, one per key: each has its own card
        var edgeLinks = Semantizer.currentLinkCard.edgeLinks || [link];
        var keysDiv = $("<div>");
        edgeLinks.forEach(function (edgeLink) {
            if (edgeLinks.length == 1) {
                return;
            }
            var keyButton = $("<button type='button' class='masterData-option'>")
                .toggleClass("masterData-selected", edgeLink == link)
                .text(Semantizer_Relations.getLinkTablesText(edgeLink));
            keyButton.on("click", function () {
                Semantizer.currentLinkCard = { link: edgeLink, edgeLinks: edgeLinks, assumption: Semantizer.currentLinkCard.assumption };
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
        var visibleOptions = Semantizer_Relations.getArrowLinkOptions(link, arrowAssumption);
        visibleOptions.forEach(function (option) {
            var isSelected = Boolean(link.decision) && option.propertyIri == link.decision.propertyIri;
            var probabilityFill = $("<div class='masterData-probabilityFill'>").css("width", option.probability + "%");
            var probability = $("<div class='masterData-probability'>").append($("<div class='masterData-probabilityBar'>").append(probabilityFill), $("<span>").text(option.probability + "%"));
            var optionTitle = Semantizer_Classes.getClassLabel(option.propertySource, option.propertyLabel) + (option.inverse ? " (inverse)" : "");
            var optionButton = $("<button type='button' class='masterData-option'>").toggleClass("masterData-selected", isSelected);
            optionButton.toggleClass("masterData-pointed", option.propertyIri == Semantizer.currentLinkCard.pointedPropertyIri);
            optionButton.append($("<div class='masterData-optionTitle'>").append($("<span>").text(optionTitle), probability));
            optionButton.on("click", function () {
                var openAssumption = Semantizer_Relations.getOpenAssumption(option);
                var confirmationText = openAssumption
                    ? "Validate both choices?\n- " + openAssumption.class + " is a " + openAssumption.superClass + "\n- " + Semantizer_Relations.getLinkTripleText(link, option)
                    : "";
                if (openAssumption && !confirm(confirmationText)) {
                    return;
                }
                Semantizer_Relations.chooseLinkOption(link, option);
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
        if (Semantizer_Relations.isLinkVague(link)) {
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
        var decidedOption = link.decision ? Semantizer_Relations.getVisibleLinkOptions(link).find((option) => option.propertyIri == link.decision.propertyIri) : null;
        var writtenText = decidedOption ? Semantizer_Relations.getLinkTripleText(link, decidedOption) : "nothing chosen yet";
        var undoButton = $("<button type='button' class='masterData-applyButton'>").text("Undo the choice");
        undoButton.prop("disabled", !link.decision);
        undoButton.on("click", function () {
            Semantizer.changeGuessByHand("undo_link_decision", { link: link.id });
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

    // the decision of a link goes in the keys of the database in the mapping, read again right before the write so
    // that nothing the server wrote meanwhile is lost, like applyDecision does
    self.applyLinkDecision = function (link, decision) {
        var databaseId = Semantizer.currentDatabaseId;
        Semantizer_DataInput.readMappingFile(function (error, mapping) {
            if (error) {
                return MainController.errorAlert(error);
            }
            var databaseSource = mapping.options.config.databaseSources[databaseId];
            var savedLinksGuess = databaseSource && databaseSource.aiKeys ? databaseSource.aiKeys.linksGuess : null;
            var savedLink = savedLinksGuess && (savedLinksGuess.links || []).find((savedLinkOfLinks) => savedLinkOfLinks.id == link.id);
            if (!savedLink) {
                return MainController.errorAlert("The relations guess of " + databaseId + " is no longer in the mapping: open the database again.");
            }
            savedLink.decision = decision;
            if (!savedLinksGuess.changeLog) {
                savedLinksGuess.changeLog = [];
            }
            savedLinksGuess.changeLog.push({
                change: "apply_link_decision",
                entry: savedLink.id,
                summary: "decided on the card",
                userRequest: null,
                rationale: null,
                queries: [],
                at: new Date().toISOString(),
            });
            $.ajax({
                type: "POST",
                url: Config.apiUrl + "/data/file",
                data: { dir: "graphs/", fileName: Semantizer_DataInput.getMappingFileName(), data: JSON.stringify(mapping, null, 2) },
                dataType: "json",
                success: function () {
                    link.decision = decision;
                    Semantizer.currentAiKeys.linksGuess = savedLinksGuess;
                    // a superclass decided just before replaced the guess drawn: the links come from the one saved
                    Semantizer.currentGuess = savedLinksGuess;
                    Semantizer_Relations.drawLinksGraph();
                    // a choice made on the graph opens no card
                    if (Semantizer.currentLinkCard) {
                        // the arrow is drawn again from the saved links: the card takes them, the keys of the arrow with it
                        var arrowLinks = Object.values(Semantizer_Relations.linksByEdgeId).find((edgeLinks) => edgeLinks.indexOf(savedLink) > -1);
                        Semantizer.currentLinkCard = { link: savedLink, edgeLinks: arrowLinks, assumption: Semantizer.currentLinkCard.assumption };
                        self.renderLinkCard();
                    }
                    Semantizer.drawWorkflowTabs();
                    UI.message(CommonBotFunctions.escapeHtml("Choice saved for the relation"));
                },
                error: function (saveError) {
                    MainController.errorAlert(saveError);
                },
            });
        });
    };

    return self;
})();

export default Semantizer_RelationCard;
window.Semantizer_RelationCard = Semantizer_RelationCard;
