import Export from "../../shared/export.js";
import CommonBotFunctions from "../../bots/_commonBotFunctions.js";
import AIMappingModeler from "../aiMappingModeler/aiMappingModeler.js";
import AIColumnClassSuggestion from "../aiMappingModeler/aiColumnClassSuggestion.js";
import SemantizerChat from "./semantizerChat.js";
import LegendOverlayWidget from "../../uiWidgets/legendOverlayWidget.js";
import AIMappingBuild from "./aiMappingBuild.js";
import Semantizer_DataInput from "./semantizer_DataInput.js";
import Semantizer_Classes from "./semantizer_Classes.js";
import Semantizer_Relations from "./semantizer_Relations.js";
import Semantizer_RelationCard from "./semantizer_RelationCard.js";
import Semantizer_AllGuessesTable from "./semantizer_AllGuessesTable.js";
import Semantizer_Mapping from "./semantizer_Mapping.js";
import Semantizer_MappingCard from "./semantizer_MappingCard.js";
import Semantizer_GraphPopupMenu from "./semantizer_GraphPopupMenu.js";

/**
 * Semantizer module.
 * Opens a database of the mapping of a source and shows, step after step, as a graph, the entries the AI guessed in it, master data then important classes, with their
 * classes and possible superclasses in the upper ontologies; the left panel explains the graph and holds the decisions.
 * @module Semantizer
 */
var Semantizer = (function () {
    var self = {};

    self.graphDivId = "semantizer_graphDiv";
    self.tableKeysPollTimer = null;
    // the operation under way, told beside the message line: its last step, its start, the timer of its elapsed time
    self.progressStepText = "";
    self.progressStartTime = null;
    self.progressTimer = null;
    // the trees of the graph, one per entry, in canvas pixels: one superclass slot per option, wider than the longest
    // superclass label
    self.superClassSpacing = 280;

    self.currentSource = null;
    // { databaseId: { name, ... } }, the databases of the mapping of the source
    self.databaseSources = {};
    self.currentDatabaseId = null;
    // the AI keys of the database opened, holding the guess of each step
    self.currentAiKeys = null;
    // the guess of the step shown
    self.currentGuess = null;
    self.guessGraph = null;
    // per node of the graph, the guess entry it draws
    self.entryByNodeId = {};
    // the decisions on the entry whose card is shown: { entry, readings, readingIndex, superClassId }
    self.entryCard = null;
    // the steps of the workflow, in their order, each one reached once the one before is guessed, decided or not; the next
    // one is shown by its number only. chatStep names the guess for the change_guess tool of the chat, guessRoute the
    // route guessing it, runText what the run button tells
    self.workflowSteps = [
        { label: "Master data", guessKey: "masterDataGuess", chatStep: "masterData", entryLegend: "Master data", entryNoun: "master data", reasonLabel: "Why master data" },
        {
            label: "Important classes",
            guessKey: "importantClassesGuess",
            chatStep: "importantClasses",
            guessRoute: "importantClasses",
            runText: "The AI now guesses the important classes of the business around the master data, reads what their rows denote and classifies them: a few minutes.",
            entryLegend: "Important class",
            entryNoun: "important classes",
            reasonLabel: "Why important",
        },
        {
            label: "Orchestration classes",
            guessKey: "eventsGuess",
            chatStep: "events",
            guessRoute: "events",
            runText:
                "The AI now guesses the orchestration classes of the business joining the classes of steps 1 and 2 (orders, notifications, assignments, contracts), held by tables or implicit in columns, and classifies them: a few minutes.",
            entryLegend: "Orchestration class",
            entryNoun: "orchestration classes",
            reasonLabel: "Why",
        },
        {
            label: "Semantic relations",
            guessKey: "linksGuess",
            chatStep: "links",
            guessRoute: "links",
            runText:
                "The AI now proposes the properties of the upper ontologies for the relations between the classes of steps 1 to 3, for each alternative of a class still undecided: a few minutes.",
            entryLegend: "Class",
            entryNoun: "relations",
            reasonLabel: "Why",
        },
        // no guess of its own: it writes the domain ontology of steps 1 to 4 in the source, before the mapping
        { label: "Ontology", chatStep: "links", isOntologyStep: true },
        {
            label: "Mapping",
            guessKey: "mappingGuess",
            chatStep: "mapping",
            guessRoute: "mapping",
            runText:
                "The AI now reads the columns of the table of each class of steps 1 to 3 and proposes how one row gives one instance, then what each column becomes: an existing or new property, a code list, an implicit class, an instant of an event, or nothing. About a minute per class.",
            entryLegend: "Class",
            entryNoun: "class mappings",
            reasonLabel: "Why",
        },
        // no guess of its own: it writes the mapping of MappingModeler from the steps before
        { label: "Build", chatStep: "mapping", isBuildStep: true },
    ];
    self.currentStepIndex = 0;
    // step 4: the link open on the card
    self.currentLinkCard = null;

    self.onLoaded = function () {
        self.currentSource = MainController.currentSource;
        self.currentDatabaseId = null;
        self.currentGuess = null;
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
                $("#semantizer_deleteAllButton").on("click", self.deleteAllAiKeys);
                Semantizer_DataInput.readMappingDatabases(function (error) {
                    if (error) {
                        return self.showExplanation("Mapping of " + self.currentSource + " not read: " + AIColumnClassSuggestion.getErrorText(error));
                    }
                    Semantizer_DataInput.loadDataSourcesJstree();
                    var databaseIds = Object.keys(self.databaseSources);
                    if (databaseIds.length == 0) {
                        return self.showExplanation(
                            "The mapping of " +
                                self.currentSource +
                                " holds no data source yet: right-click databaseSources to add the database the AI reads, or sqlSchemaFiles to add a SQL schema file.",
                        );
                    }
                    if (databaseIds.length == 1) {
                        return Semantizer_DataInput.openDatabase(databaseIds[0]);
                    }
                    self.showExplanation("Click the database the AI reads.");
                });
            });
        });
    };

    // the entries of a guess: the master data of step 1, the important classes of step 2, the event classes of step 3
    self.getGuessEntries = function (guess) {
        var guessEntries = guess.masterData || guess.importantClasses || guess.eventClasses;
        return guessEntries;
    };

    // a step is reached once the step before it is guessed: an undecided class goes on with its alternatives
    self.isStepReached = function (stepIndex) {
        // the keys of the database are still read
        if (!self.currentAiKeys) {
            return false;
        }
        if (stepIndex == 0) {
            return true;
        }
        // the ontology step guesses nothing: the step after it waits for the guess before it
        var isReached = Boolean(self.currentAiKeys[self.getLastGuessedStepBefore(stepIndex).guessKey]);
        return isReached;
    };

    self.getLastGuessedStepBefore = function (stepIndex) {
        var stepsBefore = self.workflowSteps.slice(0, stepIndex);
        var guessedStepsBefore = stepsBefore.filter((workflowStep) => workflowStep.guessKey);
        var lastGuessedStep = guessedStepsBefore[guessedStepsBefore.length - 1];
        return lastGuessedStep;
    };

    // a step reached is chosen by its tab, the next one is not reachable yet
    self.drawWorkflowTabs = function () {
        var tabsDiv = $("#semantizer_tabs");
        tabsDiv.empty();
        self.workflowSteps.forEach(function (workflowStep, stepIndex) {
            var stepTab = $("<button type='button' class='semantizer-tab'>").text(stepIndex + 1 + " " + workflowStep.label);
            stepTab.toggleClass("semantizer-selectedTab", stepIndex == self.currentStepIndex);
            if (!self.isStepReached(stepIndex)) {
                var lastGuessedStep = self.getLastGuessedStepBefore(stepIndex);
                var notReachedText = lastGuessedStep ? "Guess the " + lastGuessedStep.label.toLowerCase() + " first" : "The keys of the database are still read";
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
        clearTimeout(self.tableKeysPollTimer);
        self.endProgress("");
        self.currentDatabaseId = null;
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

    self.closeCard = function () {
        var cardDiv = $("#semantizer_card");
        cardDiv.empty();
        if (cardDiv.dialog("isOpen")) {
            cardDiv.dialog("close");
        }
    };

    // what the chat sees of the screen: the database and the card open, with the choices shown on it
    self.getChatContext = function () {
        var screen = {
            database: self.databaseSources[self.currentDatabaseId].name || self.currentDatabaseId,
            step: self.workflowSteps[self.currentStepIndex].chatStep,
            openCard: null,
        };
        var card = self.entryCard;
        if (card && $("#semantizer_card").children().length > 0) {
            var classification = Semantizer_Classes.getClassification(card.entry, card.readingIndex);
            var parentOptions = classification.parentOptions || [];
            var chosenParent = parentOptions.find((parentOption) => parentOption.parentId == card.superClassId);
            screen.openCard = {
                entry: card.entry.label,
                readingSelected: card.readings[card.readingIndex].label,
                superClassSelected: chosenParent ? chosenParent.parentLabel : null,
                decisionSaved: card.entry.decision || null,
            };
        }
        if (self.currentLinkCard && $("#semantizer_card").children().length > 0) {
            var decisionPropertyIri = self.currentLinkCard.link.decision ? self.currentLinkCard.link.decision.propertyIri : null;
            var decidedOption = self.currentLinkCard.link.propertyOptions.find((option) => option.propertyIri == decisionPropertyIri);
            screen.openCard = {
                link: self.currentLinkCard.link.fromClass + " -> " + self.currentLinkCard.link.toClass,
                propertySelected: decidedOption ? decidedOption.propertyLabel : null,
            };
        }
        if (Semantizer_MappingCard.currentMappingCard && $("#semantizer_card").children().length > 0) {
            screen.openCard = {
                classMapping: Semantizer_MappingCard.currentMappingCard.classMapping.classLabel,
                instancePicked: Semantizer_MappingCard.currentMappingCard.instance,
                optionIndexPickedByColumns: Semantizer_MappingCard.currentMappingCard.optionIndexByColumns,
                userOptionPickedByColumns: Semantizer_MappingCard.currentMappingCard.userOptionByColumns,
                applied: Boolean(Semantizer_MappingCard.currentMappingCard.classMapping.decision),
            };
        }
        var chatContext = { source: self.currentSource, databaseId: self.currentDatabaseId, screen: screen };
        return chatContext;
    };

    // the keys, the guesses with their decisions and the chat of the database go, then the AI reads it again from scratch
    self.deleteAllAiKeys = function () {
        var databaseId = self.currentDatabaseId;
        if (!databaseId) {
            return;
        }
        var databaseName = self.databaseSources[databaseId].name || databaseId;
        var confirmationText =
            "Delete everything the AI found and decided on " +
            databaseName +
            ": its keys, master data, important classes, orchestration classes, relations, every decision taken and the chat?\nThe AI starts again from scratch, which takes several minutes.";
        if (!confirm(confirmationText)) {
            return;
        }
        $.ajax({
            type: "DELETE",
            url: self.getTableKeysUrl(databaseId),
            dataType: "json",
            success: function () {
                Semantizer_DataInput.openDatabase(databaseId);
                self.showProgressStep("Everything deleted on " + databaseName + ", the AI starts again");
            },
            error: function (error) {
                MainController.errorAlert(AIColumnClassSuggestion.getErrorText(error));
            },
        });
    };

    // starts the key detection and the master data guess of a database whose mapping holds none yet, and prepares the upper
    // ontologies the guess classifies the master data in; callback(error), for the chat, once they are prepared
    self.prepareSource = function (databaseId, callback) {
        var payload = { source: self.currentSource, upperOntologies: Semantizer_GraphPopupMenu.getUpperOntologies(), databaseIds: [databaseId], clientSocketId: Config.clientSocketId };
        $.ajax({
            type: "POST",
            url: Config.apiUrl + "/ai/aiMappingModeler/preparation",
            data: JSON.stringify(payload),
            contentType: "application/json",
            dataType: "json",
            success: function (result) {
                var schemaError = result.databaseErrors[databaseId] || null;
                if (schemaError) {
                    self.endProgress("Schema not read: " + schemaError);
                }
                if (callback) {
                    callback(schemaError);
                }
            },
            error: function (error) {
                var preparationError = AIColumnClassSuggestion.getErrorText(error);
                self.endProgress("Preparation failed: " + preparationError);
                if (callback) {
                    callback(preparationError);
                }
            },
        });
    };

    // the socket of the page follows the steps of a running key detection
    self.getTableKeysUrl = function (databaseId) {
        var tableKeysParams = new URLSearchParams({ databaseId: databaseId, source: self.currentSource, clientSocketId: Config.clientSocketId || "" });
        var tableKeysUrl = Config.apiUrl + "/ai/aiMappingModeler/tableKeys?" + tableKeysParams.toString();
        return tableKeysUrl;
    };

    self.readTableKeys = function (databaseId) {
        // between two readings of the keys while the AI detects them and guesses the master data
        var tableKeysPollDelay = 5000;
        $.ajax({
            type: "GET",
            url: self.getTableKeysUrl(databaseId),
            dataType: "json",
            success: function (tableKeys) {
                // another database was opened meanwhile
                if (self.currentDatabaseId != databaseId) {
                    return;
                }
                if (tableKeys.aiKeysStatus == "failed") {
                    self.endProgress("");
                    return self.showExplanation("The AI found no keys in this database: " + tableKeys.aiKeysError);
                }
                var masterDataGuess = tableKeys.aiKeys ? tableKeys.aiKeys.masterDataGuess : null;
                if (tableKeys.aiKeysStatus == "done" && masterDataGuess) {
                    self.currentAiKeys = tableKeys.aiKeys;
                    return self.showStep(0);
                }
                if (tableKeys.aiKeysStatus == "done") {
                    self.endProgress("");
                    return self.showExplanation("The AI found the keys of this database but guessed no master data: open it again to retry the guess.");
                }
                // running, or not started yet while the preparation is on its way
                self.tableKeysPollTimer = setTimeout(function () {
                    self.readTableKeys(databaseId);
                }, tableKeysPollDelay);
            },
            error: function (error) {
                self.showExplanation("Keys of the database not read: " + AIColumnClassSuggestion.getErrorText(error));
            },
        });
    };

    // keyDetectionStep: { databaseId, message }
    self.showKeyDetectionStep = function (keyDetectionStep) {
        if (keyDetectionStep.databaseId != self.currentDatabaseId) {
            return;
        }
        self.showProgressStep(keyDetectionStep.message);
    };

    // the step drawn as the KG builder draws its triples: a bar beside the message line, full in the share of the steps
    // done when the step tells its number, running otherwise, with the elapsed time
    self.showProgressStep = function (stepText) {
        // "AI keys 5/6: ..." or "Events: 2/4 ...": the step reached out of the steps of the operation
        var stepNumbersRegex = /(\d+)\/(\d+)/;
        if (!self.progressStartTime) {
            self.progressStartTime = Date.now();
            self.progressTimer = setInterval(self.showProgressMessage, 1000);
        }
        self.progressStepText = stepText;
        var stepNumbers = stepText.match(stepNumbersRegex);
        var percent = stepNumbers ? Math.round(((stepNumbers[1] - 1) / stepNumbers[2]) * 100) : null;
        UI.showProgressBar(percent);
        self.showProgressMessage();
    };

    self.showProgressMessage = function () {
        var elapsedTime = AIMappingModeler.formatDuration(Date.now() - self.progressStartTime);
        UI.message(CommonBotFunctions.escapeHtml(self.progressStepText + ", elapsed time " + elapsedTime));
    };

    // the bar goes, the message line tells how the operation ended
    self.endProgress = function (endText) {
        clearInterval(self.progressTimer);
        self.progressTimer = null;
        self.progressStartTime = null;
        UI.hideProgressBar();
        UI.message(CommonBotFunctions.escapeHtml(endText), true);
    };

    // texts of the model or of the server, never read as html
    self.showExplanation = function (explanationText) {
        $("#semantizer_explanation").empty().append($("<div class='masterData-note'>").text(explanationText));
    };

    // the guess of a step, or the button running it for a step not guessed yet
    self.showStep = function (stepIndex) {
        self.currentStepIndex = stepIndex;
        self.entryCard = null;
        self.currentLinkCard = null;
        Semantizer_MappingCard.currentMappingCard = null;
        self.closeCard();
        self.drawWorkflowTabs();
        var workflowStep = self.workflowSteps[stepIndex];
        if (workflowStep.isBuildStep) {
            return AIMappingBuild.showBuildPanel();
        }
        if (workflowStep.isOntologyStep) {
            return AIMappingBuild.showOntologyPanel();
        }
        var guess = self.currentAiKeys[workflowStep.guessKey];
        if (guess) {
            return self.showGuess(guess);
        }
        self.clearGuessGraph();
        var runPanel = $("<div class='masterData-panel'>");
        runPanel.append($("<div>").text(workflowStep.runText), self.getStepRunButton("Guess the " + workflowStep.entryNoun, stepIndex));
        $("#semantizer_explanation").empty().append(runPanel);
    };

    self.clearGuessGraph = function () {
        if (self.guessGraph && self.guessGraph.network) {
            self.guessGraph.network.destroy();
        }
        self.guessGraph = null;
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
            self.guessStep(stepIndex);
        });
        return runButton;
    };

    self.guessStep = function (stepIndex) {
        var workflowStep = self.workflowSteps[stepIndex];
        var databaseId = self.currentDatabaseId;
        self.endProgress("");
        self.showProgressStep("Guessing the " + workflowStep.entryNoun);
        var payload = { source: self.currentSource, databaseId: databaseId, clientSocketId: Config.clientSocketId };
        $.ajax({
            type: "POST",
            url: Config.apiUrl + "/ai/semantizer/" + workflowStep.guessRoute,
            data: JSON.stringify(payload),
            contentType: "application/json",
            dataType: "json",
            success: function (result) {
                if (self.currentDatabaseId != databaseId) {
                    return;
                }
                self.currentAiKeys[workflowStep.guessKey] = result[workflowStep.guessKey];
                // the next steps the server kept up with a step guessed again
                Object.entries(result.nextGuesses || {}).forEach(([nextGuessKey, nextGuess]) => (self.currentAiKeys[nextGuessKey] = nextGuess));
                self.showStep(stepIndex);
            },
            error: function (error) {
                self.endProgress("");
                self.showExplanation("The " + workflowStep.entryNoun + " are not guessed: " + AIColumnClassSuggestion.getErrorText(error));
            },
        });
    };

    // guess: { masterData | importantClasses | eventClasses: [{ label, definition, reason, readings, decision, evidence }], classificationByClass }
    self.showGuess = function (guess) {
        var workflowStep = self.workflowSteps[self.currentStepIndex];
        self.currentGuess = guess;
        // a guess drawn at the end of an operation, not on a change of step
        if (self.progressStartTime) {
            var totalDuration = AIMappingModeler.formatDuration(Date.now() - self.progressStartTime);
            self.endProgress(workflowStep.label + " guessed in " + totalDuration);
        }
        var explanation = $("<div class='masterData-panel'>");
        // step 1 has no route of its own: the master data come with the key detection, run again by the reset
        if (self.currentStepIndex > 0) {
            var confirmationText = "Guess the " + workflowStep.entryNoun + " again? Every decision of this step is lost.";
            // steps 2 and 3 carry to the next ones, the relations and the mapping carry to none
            var isCarriedToNextSteps = workflowStep.guessKey == "importantClassesGuess" || workflowStep.guessKey == "eventsGuess";
            if (isCarriedToNextSteps) {
                confirmationText +=
                    "\nThe next steps are kept: a class gone leaves them, a new class gets its relations if its tables are named, without property yet. The mapping of step 6 is not updated.";
            }
            explanation.append(self.getStepRunButton("Guess them again, their decisions are lost", self.currentStepIndex, confirmationText));
        }
        if (workflowStep.guessKey != "mappingGuess") {
            var findingsButton = $("<button type='button' class='masterData-applyButton'>").text("Everything the AI found");
            findingsButton.on("click", Semantizer_AllGuessesTable.showAiFindings);
            explanation.append(findingsButton);
        }
        if (workflowStep.guessKey == "linksGuess") {
            return Semantizer_Relations.showLinksExplanation(explanation);
        }
        if (workflowStep.guessKey == "mappingGuess") {
            return Semantizer_Mapping.showMappingExplanation(explanation);
        }
        explanation.prepend(
            $("<div class='masterData-note'>").append(
                $("<div>").text("- Click: decide the class"),
                $("<div>").text("- Right click: change, rename, remove"),
                $("<div>").text("- Undecided: kept for later"),
            ),
        );
        explanation.append($("<div>").append($("<b>").text("Domain: "), $("<span>").text(self.currentAiKeys.masterDataGuess.domain)));
        $("#semantizer_explanation").empty().append(explanation);
        Semantizer_Classes.drawGuessGraph();
        SemantizerChat.show();
    };

    // the guess of a step the chat changed on the user's request: the graph of the step shown is drawn again, and the card
    // open shows the change
    self.replaceGuess = function (guessKey, guess, nextGuesses) {
        self.currentAiKeys[guessKey] = guess;
        // the next steps the server carried the change to
        Object.entries(nextGuesses || {}).forEach(([nextGuessKey, nextGuess]) => (self.currentAiKeys[nextGuessKey] = nextGuess));
        self.drawWorkflowTabs();
        // Export.dataTable is shared: another datatable opened since may have replaced the findings
        var isFindingsTableOpen = Export.dataTable && $(Export.dataTable.table().node()).is(".aiFindings-table:visible");
        if (isFindingsTableOpen) {
            var findingRows = Semantizer_AllGuessesTable.getAiFindingRows();
            Export.dataTable.clear().rows.add(findingRows).draw(false);
        }
        var changedStepIndex = self.workflowSteps.findIndex((workflowStep) => workflowStep.guessKey == guessKey);
        // a change of an earlier step may make the step shown outdated, or no longer reached
        if (changedStepIndex < self.currentStepIndex) {
            return self.showStep(self.isStepReached(self.currentStepIndex) ? self.currentStepIndex : 0);
        }
        if (changedStepIndex > self.currentStepIndex) {
            return;
        }
        self.currentGuess = guess;
        Semantizer_Classes.drawGuessGraph();
        if ($("#semantizer_card").children().length == 0) {
            return;
        }
        if (Semantizer_MappingCard.currentMappingCard) {
            var savedClassMapping = guess.classMappings.find((classMapping) => classMapping.classLabel == Semantizer_MappingCard.currentMappingCard.classMapping.classLabel);
            if (!savedClassMapping) {
                return self.closeCard();
            }
            Semantizer_MappingCard.currentMappingCard = Semantizer_MappingCard.getMappingCardState(savedClassMapping);
            return Semantizer_MappingCard.renderMappingCard();
        }
        if (self.currentLinkCard) {
            var savedLink = (guess.links || []).find((candidateLink) => candidateLink.id == self.currentLinkCard.link.id);
            if (!savedLink) {
                return self.closeCard();
            }
            var arrowLinks = Object.values(Semantizer_Relations.linksByEdgeId).find((edgeLinks) => edgeLinks.indexOf(savedLink) > -1);
            self.currentLinkCard = { link: savedLink, edgeLinks: arrowLinks, assumption: self.currentLinkCard.assumption };
            return Semantizer_RelationCard.renderLinkCard();
        }
        var card = self.entryCard;
        if (!card) {
            return;
        }
        var changedEntry = self.getGuessEntries(guess).find((guessEntry) => guessEntry.label == card.entry.label);
        if (!changedEntry) {
            return self.closeCard();
        }
        // an undecided card keeps the superclass picked on it, not applied yet; an undone decision opens the options again
        var pickedSuperClassId = card.entry.decision ? null : card.superClassId;
        var decision = changedEntry.decision || { readingIndex: card.readingIndex, superClassId: pickedSuperClassId };
        self.entryCard = { entry: changedEntry, readings: Semantizer_Classes.getReadings(changedEntry), readingIndex: decision.readingIndex, superClassId: decision.superClassId };
        Semantizer_Classes.renderEntryCard();
    };

    // a change of the change_guess tool of the chat, made by the user from the graph or a card; the guess comes back as
    // saved and is drawn as a change of the chat is
    self.changeGuessByHand = function (change, changeInput, callback) {
        var databaseId = self.currentDatabaseId;
        // a change of step 4 may decide an entry of steps 1 to 3, which names its step
        changeInput.step = changeInput.step || self.workflowSteps[self.currentStepIndex].chatStep;
        var payload = { source: self.currentSource, databaseId: databaseId, change: change, changeInput: changeInput };
        // the server rewrites the whole guess: a second click would race the first; the card drawn again frees them
        var cardButtons = $("#semantizer_card button");
        cardButtons.prop("disabled", true);
        $.ajax({
            type: "POST",
            url: Config.apiUrl + "/ai/semantizer/guessChange",
            data: JSON.stringify(payload),
            contentType: "application/json",
            dataType: "json",
            success: function (result) {
                if (self.currentDatabaseId != databaseId) {
                    return;
                }
                self.replaceGuess(result.guessKey, result.guess, result.nextGuesses);
                UI.message(CommonBotFunctions.escapeHtml(result.summary));
                if (callback) {
                    callback();
                }
            },
            error: function (error) {
                cardButtons.prop("disabled", false);
                MainController.errorAlert(AIColumnClassSuggestion.getErrorText(error));
            },
        });
    };

    // a decision taken on the card goes through the server as the changes of the chat, which carries it to the next steps
    // classStep names the step of the entry when it is not the step shown
    self.applyDecision = function (guessEntry, decision, classStep, callback) {
        var reading = Semantizer_Classes.getReadings(guessEntry)[decision.readingIndex];
        var decideInput = {
            step: classStep,
            entry: guessEntry.label,
            reading: reading.label,
            superClass: decision.superClassId,
            isLeftToLinks: Boolean(decision.isLeftToLinks),
            isChosenInLinks: Boolean(decision.isChosenInLinks),
        };
        self.changeGuessByHand("apply_decision", decideInput, callback);
    };

    return self;
})();

export default Semantizer;
window.Semantizer = Semantizer;
