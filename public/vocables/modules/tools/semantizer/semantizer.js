import Export from "../../shared/export.js";
import CommonBotFunctions from "../../bots/_commonBotFunctions.js";
import MappingModeler from "../mappingModeler/mappingModeler.js";
import common from "../../shared/common.js";
import SemantizerChat from "./semantizerChat.js";
import LegendOverlayWidget from "../../uiWidgets/legendOverlayWidget.js";
import Semantizer_MappingBuild from "./semantizer_MappingBuild.js";
import Semantizer_OntologyBuild from "./semantizer_OntologyBuild.js";
import Semantizer_DataInput from "./semantizer_DataInput.js";
import Semantizer_Classes from "./semantizer_Classes.js";
import Semantizer_Relations from "./semantizer_Relations.js";
import Semantizer_RelationCard from "./semantizer_RelationCard.js";
import Semantizer_AllProposalsTable from "./semantizer_AllProposalsTable.js";
import Semantizer_Mapping from "./semantizer_Mapping.js";
import Semantizer_MappingCard from "./semantizer_MappingCard.js";
import Semantizer_GraphPopupMenu from "./semantizer_GraphPopupMenu.js";

/**
 * Semantizer module.
 * Opens a database of the mapping of a source and shows, step after step, as a graph, the entities the AI proposed in it, master data then core reference data, with their
 * classes and possible superclasses in the upper ontologies; the left panel explains the graph and holds the decisions.
 * @module Semantizer
 */
var Semantizer = (function () {
    var self = {};

    self.graphDivId = "semantizer_graphDiv";
    // the AI operation under way, told in the message line with its elapsed time
    self.aiWaitMessage = { stepText: "", startTime: null, elapsedTimeTimer: null };
    // the trees of the graph, one per entity, in canvas pixels: one superclass slot per option, wider than the longest
    // superclass label
    self.superClassSpacing = 280;
    // the edges of the relations of step 4, also drawn by the legend of every step and by the ontology step
    self.relationEdgeStyle = {
        focusedColor: "#409304",
        fadedColor: "#b9d6a4",
        vagueColor: "#9e9e9e",
        decidedWidth: 3,
        proposedWidth: 1.5,
        oppositeRoundness: 0.2,
        labelBackground: "rgba(255,255,255,0.9)",
    };
    // in ms, the time left to the mouse to travel between a graph element and its hover popup
    self.hoverPopupDelayOnMouseLeave = 400;
    self.graphTooltipDivId = "semantizer_graphTooltip";

    self.currentSource = null;
    // { databaseId: { name, ... } }, the databases of the mapping of the source
    self.databaseSources = {};
    self.currentDatabaseId = null;
    // the semantizer of the database opened as the server decides it, holding the proposals of each step with their decisions
    self.semantizerState = null;
    self.stepGraph = null;
    // the steps of the workflow, in their order, each one reached once the one before has its proposals, decided or not;
    // the next one is shown by its number only. aiProposalsKey names the proposals of the step in the decided semantizer,
    // for the change_proposal tool of the chat and for the steps route generating them, generationText what the run
    // button tells
    self.workflowSteps = [
        { label: "Master data", aiProposalsKey: "masterData", entryLegend: "Master data", entryNoun: "master data", reasonLabel: "Why master data" },
        {
            label: "Core reference data",
            aiProposalsKey: "coreReferenceData",
            generationText: "The AI now proposes the core reference data of the business around the master data, reads what their rows denote and classifies them: a few minutes.",
            entryLegend: "Core reference data",
            entryNoun: "core reference data",
            reasonLabel: "Why core reference data",
        },
        {
            label: "Orchestration classes",
            aiProposalsKey: "orchestrations",
            generationText:
                "The AI now proposes the orchestration classes of the business joining the classes of steps 1 and 2 (orders, notifications, assignments, contracts), held by tables or implicit in columns, and classifies them: a few minutes.",
            entryLegend: "Orchestration class",
            entryNoun: "orchestration classes",
            reasonLabel: "Why",
        },
        {
            label: "Semantic relations",
            aiProposalsKey: "relations",
            generationText:
                "The AI now proposes the properties of the upper ontologies for the relations between the classes of steps 1 to 3, for each alternative of a class still undecided: a few minutes.",
            entryLegend: "Class",
            entryNoun: "relations",
            reasonLabel: "Why",
        },
        // no proposals of its own: it writes the domain ontology of steps 1 to 4 in the source, before the mapping
        { label: "Ontology", isOntologyStep: true },
        {
            label: "Mapping",
            aiProposalsKey: "mapping",
            generationText:
                "The AI now reads the columns of the table of each class of steps 1 to 3 and proposes how one row gives one instance, then what each column becomes: an existing or new property, a code list, an implicit class, an instant of an event, or nothing. About a minute per class.",
            entryLegend: "Class",
            entryNoun: "class mappings",
            reasonLabel: "Why",
        },
        // no proposals of its own: it writes the mapping of MappingModeler from the steps before
        { label: "Build", isBuildStep: true },
    ];
    self.currentStepIndex = 0;
    // the aiProposalsKey of the steps proposing classes, in their order
    self.classStepAiProposalsKeys = ["masterData", "coreReferenceData", "orchestrations"];

    self.onLoaded = function () {
        self.currentSource = MainController.currentSource;
        self.currentDatabaseId = null;
        Semantizer_DataInput.currentDatabaseColumnsByTable = null;
        Lineage_sources.loadedSources = {};
        UI.initMenuBar(function () {
            // the source beside Change source, as in MappingModeler
            Lineage_sources.loadSources(self.currentSource, function (error) {
                if (error) {
                    return MainController.errorAlert(error);
                }
                $("#Lineage_graphEditionButtons").hide();
            });
            // the graph takes the width the tool buttons of the other tools take
            $("#rightControlPanelDiv").empty().hide();
            $("#graphDiv").html(
                "<div style='display: flex; flex-direction: column; height: 100%'><div id='semantizer_tabs' class='semantizer-tabs'></div>" +
                    "<div id='" +
                    self.graphDivId +
                    "' style='flex: 1; min-height: 0; width: 100%'></div></div>",
            );
            self.drawWorkflowTabs();
            SemantizerChat.mount();
            $("#lateralPanelDiv").load("./modules/tools/semantizer/html/semantizerLeftPanel.html", function () {
                self.initCardDialog();
                $("#semantizer_deleteAllButton").on("click", self.deleteSemantizer);
                Semantizer_DataInput.loadMappingDataSources(function (error) {
                    if (error) {
                        return self.showHelpMessage("Mapping of " + self.currentSource + " not read: " + common.getErrorText(error));
                    }
                    Semantizer_DataInput.loadDataSourcesJstree();
                    var databaseIds = Object.keys(self.databaseSources);
                    if (databaseIds.length == 0) {
                        return self.showHelpMessage(
                            "The mapping of " +
                                self.currentSource +
                                " holds no data source yet: right-click databaseSources to add the database the AI reads, or sqlSchemaFiles to add a SQL schema file.",
                        );
                    }
                    if (databaseIds.length == 1) {
                        return Semantizer_DataInput.openDatabase(databaseIds[0]);
                    }
                    self.showHelpMessage("Click the database the AI reads.");
                });
            });
        });
    };

    // the entities of the proposals of a step: the master data of step 1, the core reference data of step 2, the orchestration classes of step 3
    self.getStepEntities = function (stepProposals) {
        var stepEntities = stepProposals.entities;
        return stepEntities;
    };

    // a database added without a name shows its id
    self.getDatabaseName = function (databaseId) {
        var databaseName = self.databaseSources[databaseId].name || databaseId;
        return databaseName;
    };

    // a step is reached once the step before it has its proposals: an undecided class goes on with its alternatives
    self.isStepReached = function (stepIndex) {
        // the keys of the database are still read
        if (!self.semantizerState) {
            return false;
        }
        if (stepIndex == 0) {
            return true;
        }
        // the ontology step proposes nothing: the step after it waits for the proposals before it
        var isReached = Boolean(self.semantizerState[self.getLastProposedStepBefore(stepIndex).aiProposalsKey]);
        return isReached;
    };

    self.getLastProposedStepBefore = function (stepIndex) {
        var stepsBefore = self.workflowSteps.slice(0, stepIndex);
        var proposedStepsBefore = stepsBefore.filter((workflowStep) => workflowStep.aiProposalsKey);
        var lastProposedStep = proposedStepsBefore[proposedStepsBefore.length - 1];
        return lastProposedStep;
    };

    // the ontology and build steps read the proposals of the last step before them
    self.getStepAiProposalsKey = function (stepIndex) {
        var proposingStep = self.workflowSteps[stepIndex].aiProposalsKey ? self.workflowSteps[stepIndex] : self.getLastProposedStepBefore(stepIndex);
        return proposingStep.aiProposalsKey;
    };

    // a class step: { entities: [{ label, definition, reason, readings, decision, evidence }], classificationByClass }
    self.getCurrentStepProposals = function () {
        var currentStepProposals = self.semantizerState[self.getStepAiProposalsKey(self.currentStepIndex)];
        return currentStepProposals;
    };

    // a step reached is chosen by its tab, the next one is not reachable yet
    self.drawWorkflowTabs = function () {
        var tabsDiv = $("#semantizer_tabs");
        tabsDiv.empty();
        self.workflowSteps.forEach(function (workflowStep, stepIndex) {
            var stepTab = $("<button type='button' class='semantizer-tab'>").text(stepIndex + 1 + " " + workflowStep.label);
            stepTab.toggleClass("semantizer-selectedTab", stepIndex == self.currentStepIndex);
            if (!self.isStepReached(stepIndex)) {
                var lastProposedStep = self.getLastProposedStepBefore(stepIndex);
                var notReachedText = lastProposedStep ? "Propose the " + lastProposedStep.label.toLowerCase() + " first" : "The keys of the database are still read";
                stepTab.prop("disabled", true).attr("title", notReachedText);
            }
            stepTab.on("click", function () {
                self.showStep(stepIndex);
            });
            tabsDiv.append(stepTab);
        });
        var nextStepTab = $("<button type='button' class='semantizer-tab' disabled>").text(self.workflowSteps.length + 1);
        nextStepTab.attr("title", "Next step, not reached yet");
        tabsDiv.append(nextStepTab);
    };

    self.unload = function () {
        self.endAiWait("");
        self.currentDatabaseId = null;
        Semantizer_DataInput.currentDatabaseColumnsByTable = null;
        SemantizerChat.unmount();
        $("#semantizer_card").dialog("destroy").remove();
    };

    // the card lives in a dialog of its own, created again at each opening of the tool; closing it empties it, which the
    // redraws after a change read as no card open
    self.initCardDialog = function () {
        // the dialog of the card, in pixels and as a share of the window height
        var cardDialogWidth = 560;
        var cardDialogMaxHeightRatio = 0.85;
        var formerCardDiv = $("#semantizer_card");
        if (formerCardDiv.hasClass("ui-dialog-content")) {
            formerCardDiv.dialog("destroy");
        }
        formerCardDiv.remove();
        $("<div id='semantizer_card'>").dialog({
            autoOpen: false,
            width: cardDialogWidth,
            maxHeight: $(window).height() * cardDialogMaxHeightRatio,
            close: () => $("#semantizer_card").empty(),
        });
    };

    self.openCard = function (title) {
        var cardDiv = $("#semantizer_card");
        cardDiv.dialog("option", "title", title);
        if (!cardDiv.dialog("isOpen")) {
            cardDiv.dialog("open");
        }
        cardDiv.dialog("moveToTop");
    };

    // the named fields of a card, the empty ones left out; a value is a text of the model or of the server, never read as
    // html, or a control of the card
    self.getCardFieldsTable = function (fields) {
        var fieldsTable = $("<table class='semantizer-cardFields'>");
        fields.forEach(function ([fieldName, fieldValue]) {
            if (!fieldValue) {
                return;
            }
            var valueCell = fieldValue instanceof jQuery ? $("<td>").append(fieldValue) : $("<td>").text(fieldValue);
            fieldsTable.append($("<tr>").append($("<td class='semantizer-cardFieldName'>").text(fieldName), valueCell));
        });
        return fieldsTable;
    };

    self.closeCard = function () {
        Semantizer_Classes.currentClassCard = null;
        Semantizer_RelationCard.currentRelationCard = null;
        Semantizer_MappingCard.currentMappingCard = null;
        var cardDiv = $("#semantizer_card");
        cardDiv.empty();
        if (cardDiv.dialog("isOpen")) {
            cardDiv.dialog("close");
        }
    };

    // what the chat sees of the screen: the database and the card open, with the choices shown on it
    self.getChatContext = function () {
        var screen = {
            database: self.getDatabaseName(self.currentDatabaseId),
            step: self.getStepAiProposalsKey(self.currentStepIndex),
            openCard: null,
        };
        var card = Semantizer_Classes.currentClassCard;
        if (card && $("#semantizer_card").children().length > 0) {
            var cardEntity = Semantizer_Classes.getEntity(card.proposalId);
            var classification = Semantizer_Classes.getReadingClassification(cardEntity, card.selectedReadingId);
            var superClassOptions = classification.superClassOptions || [];
            var chosenSuperClassOption = superClassOptions.find((superClassOption) => superClassOption.superClassId == card.selectedSuperClassId);
            screen.openCard = {
                entity: cardEntity.label,
                readingSelected: Semantizer_Classes.getReading(cardEntity, card.selectedReadingId).label,
                superClassSelected: chosenSuperClassOption ? chosenSuperClassOption.superClassLabel : null,
                decisionSaved: cardEntity.decision || null,
            };
        }
        if (Semantizer_RelationCard.currentRelationCard && $("#semantizer_card").children().length > 0) {
            var cardRelation = Semantizer_Relations.getRelation(Semantizer_RelationCard.currentRelationCard.relationId);
            var decisionPropertyIri = cardRelation.decision ? cardRelation.decision.propertyIri : null;
            var decidedOption = cardRelation.propertyOptions.find((option) => option.propertyIri == decisionPropertyIri);
            screen.openCard = {
                relation: Semantizer_Relations.getRelationLabel(cardRelation),
                propertySelected: decidedOption ? decidedOption.propertyLabel : null,
            };
        }
        if (Semantizer_MappingCard.currentMappingCard && $("#semantizer_card").children().length > 0) {
            var cardClassMapping = Semantizer_MappingCard.getClassMapping(Semantizer_MappingCard.currentMappingCard.classId);
            screen.openCard = {
                classMapping: cardClassMapping.classLabel,
                instancePicked: Semantizer_MappingCard.currentMappingCard.instance,
                optionIdPickedByColumns: Semantizer_MappingCard.currentMappingCard.optionIdByColumns,
                userOptionPickedByColumns: Semantizer_MappingCard.currentMappingCard.userOptionByColumns,
                applied: Boolean(cardClassMapping.decision),
            };
        }
        var chatContext = { source: self.currentSource, databaseId: self.currentDatabaseId, screen: screen, clientSocketId: Config.clientSocketId };
        return chatContext;
    };

    // the keys, the proposals with their decisions and the chat of the database go, then the AI reads it again from scratch
    self.deleteSemantizer = function () {
        var databaseId = self.currentDatabaseId;
        if (!databaseId) {
            return;
        }
        var databaseName = self.getDatabaseName(databaseId);
        var confirmationText =
            "Delete everything the AI found and decided on " +
            databaseName +
            ": its keys, master data, core reference data, orchestration classes, relations, every decision taken and the chat?\nThe AI starts again from scratch, which takes several minutes.";
        if (!confirm(confirmationText)) {
            return;
        }
        self.requestProposals(
            databaseId,
            function (error) {
                if (error) {
                    return MainController.errorAlert(common.getErrorText(error));
                }
                Semantizer_DataInput.openDatabase(databaseId);
                self.showAiWaitStep("Everything deleted on " + databaseName + ", the AI starts again");
            },
            "DELETE",
        );
    };

    // starts the database analysis and the master data proposals of a database whose mapping holds none yet, and prepares the
    // upper ontologies the proposals classify the master data in; callback(error), for the chat, once they are prepared
    self.prepareSource = function (databaseId, callback) {
        var payload = { source: self.currentSource, upperOntologies: Semantizer_GraphPopupMenu.getUpperOntologies(), databaseIds: [databaseId], clientSocketId: Config.clientSocketId };
        $.ajax({
            type: "POST",
            url: Config.apiUrl + "/semantizer/proposals",
            data: JSON.stringify(payload),
            contentType: "application/json",
            dataType: "json",
            success: function (result) {
                var schemaError = result.databaseErrors[databaseId] || null;
                if (schemaError) {
                    self.endAiWait("");
                    self.showHelpMessage("Schema not read: " + schemaError);
                }
                if (callback) {
                    callback(schemaError);
                }
            },
            error: function (error) {
                var preparationError = common.getErrorText(error);
                self.endAiWait("");
                MainController.errorAlert("Upper ontologies not prepared, the AI cannot classify: " + preparationError);
                if (callback) {
                    callback(preparationError);
                }
            },
        });
    };

    // callback(error, proposals) with the raw response; httpMethod is GET when not given, DELETE starts Semantizer again from
    // scratch on the database; the socket of the page follows the steps of a running database analysis
    self.requestProposals = function (databaseId, callback, httpMethod) {
        var proposalsParams = new URLSearchParams({ databaseId: databaseId, source: self.currentSource, clientSocketId: Config.clientSocketId || "" });
        $.ajax({
            type: httpMethod || "GET",
            url: Config.apiUrl + "/semantizer/proposals?" + proposalsParams.toString(),
            dataType: "json",
            success: function (proposals) {
                callback(null, proposals);
            },
            error: function (error) {
                callback(error);
            },
        });
    };

    self.readProposals = function (databaseId) {
        self.requestProposals(databaseId, function (error, proposals) {
            if (error) {
                return self.showHelpMessage("Proposals of the database not read: " + common.getErrorText(error));
            }
            // another database was opened meanwhile
            if (self.currentDatabaseId != databaseId) {
                return;
            }
            if (proposals.databaseAnalysisStatus == "failed") {
                self.endAiWait("");
                return self.showHelpMessage("The AI found no keys in this database: " + proposals.databaseAnalysisError);
            }
            var masterDataProposals = proposals.semantizerState ? proposals.semantizerState.masterData : null;
            if (proposals.databaseAnalysisStatus == "done" && masterDataProposals) {
                self.semantizerState = proposals.semantizerState;
                self.showStep(0);
                self.appendAnalysisWarnings(proposals.databaseAnalysisWarnings);
                return;
            }
            if (proposals.databaseAnalysisStatus == "done") {
                self.endAiWait("");
                self.showHelpMessage("The AI found the keys of this database but proposed no master data. Delete all starts the analysis again.");
                self.appendAnalysisWarnings(proposals.databaseAnalysisWarnings);
                return;
            }
            // running, or not started yet while the preparation is on its way: the end of the analysis comes by socket, see showDatabaseAnalysisStep
        });
    };

    // what the analysis could not do, under the help of the step
    self.appendAnalysisWarnings = function (analysisWarnings) {
        if (analysisWarnings.length == 0) {
            return;
        }
        var warningsNote = $("<div class='semantizer-note'><div>Not done by the analysis:</div></div>");
        analysisWarnings.forEach(function (analysisWarning) {
            warningsNote.append($("<div>").text("- " + analysisWarning));
        });
        $("#semantizer_helpPanel").append(warningsNote);
    };

    // databaseAnalysisStep: { databaseId, message }, isFinished at the end of the analysis, or relationsProposedAgainText once the
    // relations of a class decided by hand are proposed again
    self.showDatabaseAnalysisStep = function (databaseAnalysisStep) {
        if (databaseAnalysisStep.databaseId != self.currentDatabaseId) {
            return;
        }
        if (databaseAnalysisStep.relationsProposedAgainText) {
            return self.showRelationsProposedAgain(databaseAnalysisStep.databaseId, databaseAnalysisStep.relationsProposedAgainText);
        }
        if (databaseAnalysisStep.isFinished) {
            return self.readProposals(databaseAnalysisStep.databaseId);
        }
        self.showAiWaitStep(databaseAnalysisStep.message);
    };

    self.showRelationsProposedAgain = function (databaseId, relationsProposedAgainText) {
        self.requestProposals(databaseId, function (error, proposals) {
            if (self.currentDatabaseId != databaseId) {
                return;
            }
            if (error) {
                return UI.message(CommonBotFunctions.escapeHtml("Relations proposed again, not read: " + common.getErrorText(error)));
            }
            self.replaceStepProposals("relations", proposals.semantizerState);
            UI.message(CommonBotFunctions.escapeHtml(relationsProposedAgainText));
        });
    };

    // the step drawn as the KG builder draws its triples: a bar beside the message line, full in the share of the steps
    // done when the step tells its number, running otherwise, with the elapsed time
    self.showAiWaitStep = function (stepText) {
        // "Database analysis 5/6: ..." or "Orchestration classes: 2/4 ...": the step reached out of the steps of the operation
        var stepNumbersRegex = /(\d+)\/(\d+)/;
        if (!self.aiWaitMessage.startTime) {
            self.aiWaitMessage.startTime = Date.now();
            self.aiWaitMessage.elapsedTimeTimer = setInterval(self.showAiWaitMessage, 1000);
        }
        self.aiWaitMessage.stepText = stepText;
        var stepNumbers = stepText.match(stepNumbersRegex);
        var percent = stepNumbers ? Math.round(((stepNumbers[1] - 1) / stepNumbers[2]) * 100) : null;
        UI.showProgressBar(percent);
        self.showAiWaitMessage();
    };

    self.showAiWaitMessage = function () {
        var elapsedTime = MappingModeler.formatDuration(Date.now() - self.aiWaitMessage.startTime);
        UI.message(CommonBotFunctions.escapeHtml(self.aiWaitMessage.stepText + ", elapsed time " + elapsedTime));
    };

    // the bar goes, the message line tells how the operation ended
    self.endAiWait = function (endText) {
        clearInterval(self.aiWaitMessage.elapsedTimeTimer);
        self.aiWaitMessage.elapsedTimeTimer = null;
        self.aiWaitMessage.startTime = null;
        UI.hideProgressBar();
        UI.message(CommonBotFunctions.escapeHtml(endText), true);
    };

    // texts of the model or of the server, never read as html
    self.showHelpMessage = function (helpMessage) {
        $("#semantizer_helpPanel").empty().append($("<div class='semantizer-note'>").text(helpMessage));
    };

    // the proposals of a step, or the button generating them for a step without proposals yet
    self.showStep = function (stepIndex) {
        self.currentStepIndex = stepIndex;
        self.closeCard();
        self.drawWorkflowTabs();
        var workflowStep = self.workflowSteps[stepIndex];
        if (workflowStep.isBuildStep) {
            return Semantizer_MappingBuild.showBuildPanel();
        }
        if (workflowStep.isOntologyStep) {
            return Semantizer_OntologyBuild.showOntologyStep();
        }
        var stepProposals = self.semantizerState[workflowStep.aiProposalsKey];
        if (stepProposals) {
            return self.showStepProposals();
        }
        self.clearStepGraph();
        var runPanel = $("<div class='semantizer-panel'>");
        runPanel.append($("<div>").text(workflowStep.generationText), self.getStepRunButton("Propose the " + workflowStep.entryNoun, stepIndex));
        $("#semantizer_helpPanel").empty().append(runPanel);
    };

    // the graph drawn before, its legend kept
    self.destroyStepGraph = function () {
        if (self.stepGraph && self.stepGraph.network) {
            self.stepGraph.network.destroy();
        }
        self.stepGraph = null;
        PopupMenuWidget.hidePopup(self.graphTooltipDivId);
        PopupMenuWidget.hidePopup(Semantizer_Relations.relationEdgePopupDivId);
    };

    // a little off the mouse, so that the mouse reaches the popup by leaving the element; the popup already shown for the
    // element stays as it is
    self.showGraphHoverPopup = function (popupDivId, hoveredElementId, mouseEvent, getPopupContent) {
        // in screen pixels off the mouse
        var popupMouseOffset = 8;
        var popup = $("#" + popupDivId);
        if (popup.length == 0) {
            popup = $("<div class='semantizer-graphHoverPopup'>").attr("id", popupDivId).appendTo("body");
        }
        PopupMenuWidget.cancelPopupCloseOnMouseLeave(popupDivId);
        if (popup.is(":visible") && popup.data("hoveredElementId") == hoveredElementId) {
            return;
        }
        popup.empty().append(getPopupContent());
        popup.data("hoveredElementId", hoveredElementId);
        var popupPoint = { x: mouseEvent.clientX + popupMouseOffset, y: mouseEvent.clientY + popupMouseOffset };
        PopupMenuWidget.showPopup(popupPoint, popupDivId, { delayPopupOnMouseLeave: self.hoverPopupDelayOnMouseLeave });
    };

    // a popup never shown has no delay: PopupMenuWidget would hide it at once, dropping on the way the outside click close of
    // any other popup, on every mouse move over the canvas
    self.closeGraphHoverPopup = function (popupDivId) {
        if (!$("#" + popupDivId).is(":visible")) {
            return;
        }
        PopupMenuWidget.closePopupOnMouseLeave(popupDivId);
    };

    // vis.js hides the title of a node or an edge as soon as the mouse leaves it: data.hoverText shows in a popup the mouse can
    // reach
    self.addGraphTooltips = function (stepGraph) {
        var graphCanvas = $(stepGraph.network.canvas.frame.canvas);
        graphCanvas.on("mousemove", function (event) {
            // the menu of a right click opens under the mouse, where the tooltip would cover its items
            if ($("#popupMenuWidgetDiv").is(":visible")) {
                return;
            }
            var pointer = { x: event.offsetX, y: event.offsetY };
            // a node drawn over an edge takes the hover
            var hoveredElementId = stepGraph.network.getNodeAt(pointer);
            var hoveredElements = stepGraph.data.nodes;
            if (hoveredElementId === undefined) {
                hoveredElementId = stepGraph.network.getEdgeAt(pointer);
                hoveredElements = stepGraph.data.edges;
            }
            var hoveredElement = hoveredElementId === undefined ? null : hoveredElements.get(hoveredElementId);
            if (!hoveredElement || !hoveredElement.data || !hoveredElement.data.hoverText) {
                return self.closeGraphHoverPopup(self.graphTooltipDivId);
            }
            self.showGraphHoverPopup(self.graphTooltipDivId, hoveredElementId, event, function () {
                // as text, its line breaks kept
                return $("<div class='semantizer-graphTooltip'>").text(hoveredElement.data.hoverText);
            });
        });
        graphCanvas.on("mouseleave", function () {
            self.closeGraphHoverPopup(self.graphTooltipDivId);
        });
        graphCanvas.on("contextmenu", function () {
            PopupMenuWidget.hidePopup(self.graphTooltipDivId);
        });
    };

    self.clearStepGraph = function () {
        self.destroyStepGraph();
        LegendOverlayWidget.destroy(self.graphDivId);
    };

    // a step runs on the user's request; the steps before may still be reviewed
    self.getStepRunButton = function (buttonText, stepIndex, confirmationText) {
        var runButton = $("<button type='button' class='slsv-button-1'>").text(buttonText);
        runButton.on("click", function () {
            if (confirmationText && !confirm(confirmationText)) {
                return;
            }
            runButton.prop("disabled", true);
            self.generateStepProposals(stepIndex);
        });
        return runButton;
    };

    self.generateStepProposals = function (stepIndex) {
        var workflowStep = self.workflowSteps[stepIndex];
        var databaseId = self.currentDatabaseId;
        self.endAiWait("");
        self.showAiWaitStep("Proposing the " + workflowStep.entryNoun);
        var payload = { source: self.currentSource, databaseId: databaseId, clientSocketId: Config.clientSocketId };
        $.ajax({
            type: "POST",
            url: Config.apiUrl + "/semantizer/steps/" + workflowStep.aiProposalsKey,
            data: JSON.stringify(payload),
            contentType: "application/json",
            dataType: "json",
            success: function (result) {
                if (self.currentDatabaseId != databaseId) {
                    return;
                }
                self.semantizerState = result.semantizerState;
                if (result.droppedRelationsText) {
                    UI.message(CommonBotFunctions.escapeHtml(result.droppedRelationsText));
                }
                self.showStep(stepIndex);
            },
            error: function (error) {
                self.endAiWait("");
                self.showHelpMessage("The " + workflowStep.entryNoun + " are not proposed: " + common.getErrorText(error));
            },
        });
    };

    self.showStepProposals = function () {
        var workflowStep = self.workflowSteps[self.currentStepIndex];
        // proposals drawn at the end of an operation, not on a change of step
        if (self.aiWaitMessage.startTime) {
            var totalDuration = MappingModeler.formatDuration(Date.now() - self.aiWaitMessage.startTime);
            self.endAiWait(workflowStep.label + " proposed in " + totalDuration);
        }
        var helpPanel = $("<div class='semantizer-panel'>");
        // step 1 has no route of its own: the master data come with the database analysis, run again by the reset
        if (self.currentStepIndex > 0) {
            var confirmationText = "Propose the " + workflowStep.entryNoun + " again? Every decision of this step is lost.";
            // steps 2 and 3 carry to the next ones, the relations and the mapping carry to none
            var isCarriedToNextSteps = workflowStep.aiProposalsKey == "coreReferenceData" || workflowStep.aiProposalsKey == "orchestrations";
            if (isCarriedToNextSteps) {
                confirmationText +=
                    "\nThe next steps are kept: a class gone leaves them, a new class gets its relations if its tables are named, without property yet. The mapping of step 6 is not updated.";
            }
            helpPanel.append(self.getStepRunButton("Propose them again, their decisions are lost", self.currentStepIndex, confirmationText));
        }
        if (workflowStep.aiProposalsKey != "mapping") {
            var allProposalsTableButton = $("<button type='button' class='semantizer-cardButton'>").text("Everything the AI found");
            allProposalsTableButton.on("click", Semantizer_AllProposalsTable.showAllProposalsTable);
            helpPanel.append(allProposalsTableButton);
        }
        if (workflowStep.aiProposalsKey == "relations") {
            return Semantizer_Relations.showRelationsStep(helpPanel);
        }
        if (workflowStep.aiProposalsKey == "mapping") {
            return Semantizer_Mapping.showMappingStep(helpPanel);
        }
        var helpText = `
            <div>- Click: decide the class</div>
            <div>- Right click: change, rename, remove</div>
            <div>- Undecided: kept for later</div>
        `;
        helpPanel.prepend($("<div class='semantizer-note'>").html(helpText));
        helpPanel.append($("<div>").append($("<b>").text("Domain: "), $("<span>").text(self.semantizerState.masterData.domain)));
        $("#semantizer_helpPanel").empty().append(helpPanel);
        Semantizer_Classes.drawStepGraph();
        SemantizerChat.show();
    };

    // the semantizer as decided once the chat or a card changed the proposals of the step of aiProposalsKey: the graph of the step
    // shown is drawn again, and the card open shows the change
    self.replaceStepProposals = function (aiProposalsKey, semantizerState) {
        var formerSemantizerState = self.semantizerState;
        self.semantizerState = semantizerState;
        self.drawWorkflowTabs();
        // Export.dataTable is shared: another datatable opened since may have replaced the all proposals table
        var isAllProposalsTableOpen = Export.dataTable && $(Export.dataTable.table().node()).is(".allProposals-table:visible");
        if (isAllProposalsTableOpen) {
            var proposalRows = Semantizer_AllProposalsTable.getAllProposalsTableRows();
            Export.dataTable.clear().rows.add(proposalRows).draw(false);
        }
        var changedStepIndex = self.workflowSteps.findIndex((workflowStep) => workflowStep.aiProposalsKey == aiProposalsKey);
        // a change of an earlier step may make the step shown outdated, or no longer reached
        if (changedStepIndex < self.currentStepIndex) {
            return self.showStep(self.isStepReached(self.currentStepIndex) ? self.currentStepIndex : 0);
        }
        if (changedStepIndex > self.currentStepIndex) {
            return;
        }
        Semantizer_Classes.drawStepGraph();
        if ($("#semantizer_card").children().length == 0) {
            return;
        }
        if (Semantizer_MappingCard.currentMappingCard) {
            return Semantizer_MappingCard.refreshMappingCard();
        }
        if (Semantizer_RelationCard.currentRelationCard) {
            return Semantizer_RelationCard.refreshRelationCard();
        }
        if (Semantizer_Classes.currentClassCard) {
            Semantizer_Classes.refreshClassCard(formerSemantizerState[aiProposalsKey]);
        }
    };

    // a change of the change_proposal tool of the chat, made by the user from the graph or a card; the proposals come back as
    // saved and is drawn as a change of the chat is
    self.changeProposalByHand = function (change, changeInput, callback) {
        var databaseId = self.currentDatabaseId;
        // a change of step 4 may decide an entity of steps 1 to 3, which names its step
        changeInput.step = changeInput.step || self.getStepAiProposalsKey(self.currentStepIndex);
        var payload = { source: self.currentSource, databaseId: databaseId, change: change, changeInput: changeInput, clientSocketId: Config.clientSocketId };
        // the server rewrites the whole semantizer: a second click would race the first; the card drawn again frees them
        var cardButtons = $("#semantizer_card button");
        cardButtons.prop("disabled", true);
        $.ajax({
            type: "PATCH",
            url: Config.apiUrl + "/semantizer/proposals",
            data: JSON.stringify(payload),
            contentType: "application/json",
            dataType: "json",
            success: function (result) {
                if (self.currentDatabaseId != databaseId) {
                    return;
                }
                self.replaceStepProposals(result.step, result.semantizerState);
                UI.message(CommonBotFunctions.escapeHtml(result.summary));
                if (callback) {
                    callback();
                }
            },
            error: function (error) {
                cardButtons.prop("disabled", false);
                MainController.errorAlert(common.getErrorText(error));
            },
        });
    };

    // a decision taken on the card goes through the server as the changes of the chat, which carries it to the next steps
    // classStep names the step of the entity when it is not the step shown
    self.applyClassDecision = function (entity, decision, classStep, callback) {
        var reading = Semantizer_Classes.getReading(entity, decision.readingId);
        var decideInput = {
            step: classStep,
            entity: entity.label,
            reading: reading.label,
            superClass: decision.superClassId,
            isLeftToRelations: Boolean(decision.isLeftToRelations),
            isChosenInRelations: Boolean(decision.isChosenInRelations),
        };
        self.changeProposalByHand("apply_decision", decideInput, callback);
    };

    // the option of highest probability; equal ones are told apart by getTieBreakValue, never by the order of the answer
    self.getMostProbableOption = function (options, getTieBreakValue) {
        var mostProbableOption = null;
        options.forEach(function (option) {
            var isMoreProbable = !mostProbableOption || option.probability > mostProbableOption.probability;
            var isEquallyProbable = Boolean(mostProbableOption) && option.probability == mostProbableOption.probability;
            if (isMoreProbable || (isEquallyProbable && getTieBreakValue(option) < getTieBreakValue(mostProbableOption))) {
                mostProbableOption = option;
            }
        });
        return mostProbableOption;
    };

    return self;
})();

export default Semantizer;
window.Semantizer = Semantizer;
