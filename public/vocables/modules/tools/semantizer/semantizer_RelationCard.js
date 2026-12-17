import AIDatabaseSchemaGraph from "../aiMappingModeler/aiDatabaseSchemaGraph.js";

/**
 * Step 4 of Semantizer: the card of one relation and the choice of its property.
 * @module Semantizer_RelationCard
 */
var Semantizer_RelationCard = (function () {
    var self = {};

    // the relation whose card is shown, the relations of its edge and the superclass the edge assumes: { relationId,
    // edgeRelationIds, superClassAssumption }
    self.currentRelationCard = null;

    // a class node focuses its relations, a click on empty space clears them; an edge opens the card of its first
    // relation; a class is decided in its own step
    self.onRelationGraphClick = function (nodeOrEdge, clickPoint) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        // vis takes an edge only within a few pixels of its line, never on its label
        var clickedNodeOrEdgeId = nodeOrEdge ? nodeOrEdge.id : Semantizer_Relations.getShownRelationEdgeAt(clickPoint);
        if (!clickedNodeOrEdgeId) {
            Semantizer_Relations.focusClassRelations(null);
            return;
        }
        if (Semantizer.stepGraph.data.nodes.get(clickedNodeOrEdgeId)) {
            Semantizer_Relations.focusClassRelations(clickedNodeOrEdgeId);
            return;
        }
        var clickedRelationEdge = Semantizer_Relations.getRelationEdges().find((relationEdge) => relationEdge.id == clickedNodeOrEdgeId);
        if (!clickedRelationEdge) {
            return;
        }
        var edgeRelations = clickedRelationEdge.relations;
        // a click on an edge both of whose classes are decided chooses its property; its card through the right click menu
        var isPropertyChosenOnClick =
            !clickedRelationEdge.superClassAssumption &&
            !clickedRelationEdge.isVague &&
            Boolean(clickedRelationEdge.bestPropertyOption) &&
            edgeRelations.length == 1 &&
            !Semantizer_Relations.getClassWithOpenSuperClass(edgeRelations[0]);
        if (isPropertyChosenOnClick) {
            Semantizer.closeCard();
            return Semantizer_Relations.chooseRelationPropertyOption(edgeRelations[0], clickedRelationEdge.bestPropertyOption);
        }
        self.openRelationCard(edgeRelations[0].id, clickedRelationEdge, null);
    };

    // the card of a relation among the relations its edge draws, under the superclass the edge assumes; a property pointed
    // from the all proposals table is marked
    self.openRelationCard = function (relationId, relationEdge, pointedPropertyIri) {
        Semantizer_Classes.currentClassCard = null;
        self.currentRelationCard = {
            relationId: relationId,
            edgeRelationIds: relationEdge.relations.map((edgeRelation) => edgeRelation.id),
            superClassAssumption: relationEdge.superClassAssumption,
        };
        self.renderRelationCard(pointedPropertyIri);
    };

    // the card drawn again from its relation id once the proposals changed, closed when its relation is gone; the relations
    // of its edge read again
    self.refreshRelationCard = function () {
        var relationCard = self.currentRelationCard;
        var relation = Semantizer_Relations.getRelation(relationCard.relationId);
        if (!relation) {
            return Semantizer.closeCard();
        }
        var relationEdge = Semantizer_Relations.getRelationEdges().find((candidateEdge) => candidateEdge.relations.some((edgeRelation) => edgeRelation.id == relation.id));
        relationCard.edgeRelationIds = relationEdge ? relationEdge.relations.map((edgeRelation) => edgeRelation.id) : null;
        // a superclass decided since: its options no longer assume it
        if (relationCard.superClassAssumption && !Semantizer_Relations.isSuperClassOpen(relationCard.superClassAssumption.class)) {
            relationCard.superClassAssumption = null;
        }
        self.renderRelationCard(null);
    };

    // the card of one relation: the relation as a sentence, its cardinality both ways, what carries it in the database, and the
    // property options of the upper ontologies under the superclass its edge assumes
    self.renderRelationCard = function (pointedPropertyIri) {
        // the cardinalities the AI proposed as UML multiplicities, for a key it found in the data, where the schema guarantees nothing
        var multiplicityByCardinality = { one: "1", several: "0..*" };
        var relation = Semantizer_Relations.getRelation(self.currentRelationCard.relationId);
        var superClassAssumption = self.currentRelationCard.superClassAssumption;
        var cardDiv = $("#semantizer_card");
        cardDiv.empty();
        var headerPanel = $("<div class='semantizer-panel'>");
        var foreignKey = relation.foreignKey;
        var joinPanel = $("<div style='margin:8px 0;padding:8px 10px;border:1px solid #dde1e6;border-radius:8px;background:#fff'>");
        if (foreignKey) {
            var foreignKeyOriginText = foreignKey.foundInData ? "Foreign key found by the AI in the data" : "Foreign key declared in the database";
            var tableChipStyle = "flex:0 1 auto;min-width:0;overflow-wrap:anywhere;padding:3px 8px;border-radius:4px;background:#eef1f4;color:#333;font-size:0.85em;font-weight:600";
            var tableMultiplicity = foreignKey.multiplicities ? foreignKey.multiplicities.table : multiplicityByCardinality[relation.inverseCardinality] || "";
            var referencedTableMultiplicity = foreignKey.multiplicities ? foreignKey.multiplicities.referencedTable : multiplicityByCardinality[relation.cardinality] || "";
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
            joinPanel.append(
                $("<div style='font-size:0.75em;color:#777;margin-bottom:6px'>").text(foreignKeyOriginText),
                $("<div style='display:flex;align-items:center'>").append(
                    $("<span style='" + tableChipStyle + "'>").text(foreignKey.table),
                    joinLine,
                    $("<span style='" + tableChipStyle + "'>").text(foreignKey.referencedTable),
                ),
            );
        } else {
            joinPanel.text(Semantizer_Relations.getRelationJoinText(relation));
        }
        // an edge drawing several relations, one per join: each has its own card
        var edgeRelationIds = self.currentRelationCard.edgeRelationIds || [relation.id];
        var edgeRelations = edgeRelationIds.map((edgeRelationId) => Semantizer_Relations.getRelation(edgeRelationId));
        var edgeRelationButtonsDiv = $("<div>");
        if (edgeRelations.length > 1) {
            edgeRelations.forEach(function (edgeRelation) {
                var edgeRelationButton = $("<button type='button' class='semantizer-option'>")
                    .toggleClass("semantizer-selected", edgeRelation == relation)
                    .text(Semantizer_Relations.getRelationTablesText(edgeRelation));
                edgeRelationButton.on("click", function () {
                    self.currentRelationCard.relationId = edgeRelation.id;
                    self.renderRelationCard(null);
                });
                edgeRelationButtonsDiv.append(edgeRelationButton);
            });
        }
        headerPanel.append(
            $("<div class='semantizer-optionTitle'>").append(
                self.getRelationClassChip(relation.fromClass, superClassAssumption),
                $("<span style='margin:0 8px'>").text("→"),
                self.getRelationClassChip(relation.toClass, superClassAssumption),
            ),
            edgeRelationButtonsDiv,
            joinPanel,
        );
        cardDiv.append(headerPanel);
        var propertyOptionsDiv = $("<div class='semantizer-cardSection'>");
        propertyOptionsDiv.append($("<div class='semantizer-cardSectionTitle'>").text("Property"));
        var edgePropertyOptions = Semantizer_Relations.getEdgePropertyOptions(relation, superClassAssumption);
        edgePropertyOptions.forEach(function (propertyOption) {
            var isDecidedOption = Boolean(relation.decision) && propertyOption.propertyIri == relation.decision.propertyIri;
            var probabilityFill = $("<div class='semantizer-probabilityFill'>").css("width", propertyOption.probability + "%");
            var probabilityGauge = $("<div class='semantizer-probability'>").append(
                $("<div class='semantizer-probabilityBar'>").append(probabilityFill),
                $("<span>").text(propertyOption.probability + "%"),
            );
            var propertyOptionTitle = Semantizer_Classes.getSourcePrefixedLabel(propertyOption.propertySource, propertyOption.propertyLabel) + (propertyOption.inverse ? " (inverse)" : "");
            var propertyOptionButton = $("<button type='button' class='semantizer-option'>").toggleClass("semantizer-selected", isDecidedOption);
            propertyOptionButton.toggleClass("semantizer-pointedOption", propertyOption.propertyIri == pointedPropertyIri);
            propertyOptionButton.append($("<div class='semantizer-optionTitle'>").append($("<span>").text(propertyOptionTitle), probabilityGauge));
            propertyOptionButton.on("click", function () {
                var openSuperClassAssumption = Semantizer_Relations.getOpenSuperClassAssumption(propertyOption);
                var confirmationText = openSuperClassAssumption
                    ? "Validate both choices?\n- " +
                      openSuperClassAssumption.class +
                      " is a " +
                      openSuperClassAssumption.superClass +
                      "\n- " +
                      Semantizer_Relations.getRelationTripleText(relation, propertyOption)
                    : "";
                if (openSuperClassAssumption && !confirm(confirmationText)) {
                    return;
                }
                Semantizer_Relations.chooseRelationPropertyOption(relation, propertyOption);
            });
            var propertyOptionDetails = $("<details>").append(
                $("<summary>").text("More details"),
                Semantizer.getCardFieldsTable([
                    ["Reason", propertyOption.reason],
                    ["Definition", propertyOption.definition],
                ]),
            );
            propertyOptionsDiv.append($("<div class='semantizer-optionBox'>").append(propertyOptionButton, propertyOptionDetails));
        });
        if (Semantizer_Relations.hasTwoOpenSuperClasses(relation)) {
            propertyOptionsDiv.append($("<div class='semantizer-note'>").text("Both classes are undecided: decide the superclass of one of them with the button of its box."));
        } else if (edgePropertyOptions.length == 0) {
            var noPropertyOptionText = relation.hasNoAllowedProperty
                ? "No property of the upper ontologies has a domain and a range fitting these two classes: the superclass of one of them is likely wrong."
                : "No property of the upper ontologies was proposed: right click the relation to choose one, or ask the chat.";
            propertyOptionsDiv.append($("<div class='semantizer-note'>").text(noPropertyOptionText));
        }
        if (relation.decision && relation.decision.isToReview) {
            var toReviewText = "To review: the domain or range of the chosen property does not fit the superclasses decided since. Choose another property or undo the choice.";
            propertyOptionsDiv.append($("<div class='semantizer-note'>").text(toReviewText));
        }
        cardDiv.append(propertyOptionsDiv);
        var footer = $("<div class='semantizer-footer'>");
        // the choice may be an option of another edge of the relation, under another superclass
        var decidedPropertyOption = relation.decision
            ? Semantizer_Relations.getPossiblePropertyOptions(relation).find((propertyOption) => propertyOption.propertyIri == relation.decision.propertyIri)
            : null;
        var writtenTripleText = decidedPropertyOption ? Semantizer_Relations.getRelationTripleText(relation, decidedPropertyOption) : "nothing chosen yet";
        var undoDecisionButton = $("<button type='button' class='semantizer-cardButton'>").text("Undo the choice");
        undoDecisionButton.prop("disabled", !relation.decision);
        undoDecisionButton.on("click", function () {
            Semantizer.changeProposalByHand("undo_link_decision", { link: relation.id });
        });
        footer.append($("<div>").append($("<span class='semantizer-writtenLabel'>").text("Will be written: "), $("<span>").text(writtenTripleText)), undoDecisionButton);
        cardDiv.append(footer);
        Semantizer.openCard(Semantizer_Relations.getRelationLabel(relation));
    };

    self.getRelationClassChip = function (classLabel, superClassAssumption) {
        var isAssumedClass = superClassAssumption && superClassAssumption.class == classLabel;
        var classText = classLabel + (isAssumedClass ? " as " + superClassAssumption.superClass : "");
        return $("<span class='semantizer-class'>").text(classText);
    };

    return self;
})();

export default Semantizer_RelationCard;
window.Semantizer_RelationCard = Semantizer_RelationCard;
