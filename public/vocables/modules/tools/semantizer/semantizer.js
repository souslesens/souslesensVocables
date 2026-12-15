import Export from "../../shared/export.js";
import JstreeWidget from "../../uiWidgets/jstreeWidget.js";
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

/**
 * Semantizer module.
 * Opens a database of the mapping of a source and shows, step after step, as a graph, the entries the AI guessed in it, master data then important classes, with their
 * classes and possible superclasses in the upper ontologies; the left panel explains the graph and holds the decisions.
 * @module Semantizer
 */
var Semantizer = (function () {
    var self = {};

    self.graphDivId = "semantizer_graphDiv";
    // between two readings of the keys while the AI detects them and guesses the master data
    self.tableKeysPollDelay = 5000;
    self.tableKeysPollTimer = null;
    // the operation under way, told beside the message line: its last step, its start, the timer of its elapsed time
    self.progressStepText = "";
    self.progressStartTime = null;
    self.progressTimer = null;
    // "AI keys 5/6: ..." or "Events: 2/4 ...": the step reached out of the steps of the operation
    self.stepNumbersRegex = /(\d+)\/(\d+)/;
    // the trees of the graph, one per entry, in canvas pixels: one superclass slot per option, wider than the longest
    // superclass label
    self.superClassSpacing = 280;
    // the dialog of the card, in pixels and as a share of the window height
    self.cardDialogWidth = 560;
    self.cardDialogMaxHeightRatio = 0.85;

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
        var formerCardDiv = $("#semantizer_card");
        if (formerCardDiv.hasClass("ui-dialog-content")) {
            formerCardDiv.dialog("destroy");
        }
        formerCardDiv.remove();
        $("<div id='semantizer_card'>").dialog({
            autoOpen: false,
            width: self.cardDialogWidth,
            maxHeight: $(window).height() * self.cardDialogMaxHeightRatio,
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
        var payload = { source: self.currentSource, upperOntologies: self.getUpperOntologies(), databaseIds: [databaseId], clientSocketId: Config.clientSocketId };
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
                }, self.tableKeysPollDelay);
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
        if (!self.progressStartTime) {
            self.progressStartTime = Date.now();
            self.progressTimer = setInterval(self.showProgressMessage, 1000);
        }
        self.progressStepText = stepText;
        var stepNumbers = stepText.match(self.stepNumbersRegex);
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

    // the right click on an entry of the graph, or on a link of step 4: the changes the user makes by hand
    self.showGraphPopupMenu = function (nodeOrEdge, point, event) {
        self.popupMenuEntry = nodeOrEdge ? self.entryByNodeId[nodeOrEdge.id] || null : null;
        // on an arrow drawing several links, the one open on the card, else the first
        var edgeLinks = nodeOrEdge ? Semantizer_Relations.linksByEdgeId[nodeOrEdge.id] || [] : [];
        var cardLink = self.currentLinkCard ? self.currentLinkCard.link : null;
        self.popupMenuLink = edgeLinks.indexOf(cardLink) > -1 ? cardLink : edgeLinks[0] || null;
        self.popupMenuArrowId = nodeOrEdge ? nodeOrEdge.id : null;
        var guessKey = self.workflowSteps[self.currentStepIndex].guessKey;
        var html = "";
        if (self.popupMenuEntry) {
            html += '    <span class="popupMenuItem" onclick="Semantizer.showClassChoiceDialog()">Choose the class</span>';
            html += '    <span class="popupMenuItem" onclick="Semantizer_Classes.renameEntry()">Rename</span>';
            html += '    <span class="popupMenuItem" onclick="Semantizer.showDefinitionDialog()">Definition</span>';
            html += '    <span class="popupMenuItem" onclick="Semantizer.showEntryTablesDialog()">Tables</span>';
            html += '    <span class="popupMenuItem" onclick="Semantizer.showAddReadingDialog()">Add a reading</span>';
            if (Semantizer_Classes.getReadings(self.popupMenuEntry).length > 1) {
                html += '    <span class="popupMenuItem" onclick="Semantizer.showRemoveReadingDialog()">Remove a reading</span>';
            }
            html += '    <span class="popupMenuItem" onclick="Semantizer_Classes.removeEntry()">Remove</span>';
        } else if (self.popupMenuLink) {
            html += '    <span class="popupMenuItem" onclick="Semantizer.showLinkPropertyDetails()">Property details</span>';
            html += '    <span class="popupMenuItem" onclick="Semantizer.showPropertyChoiceDialog()">Choose the property</span>';
            html += '    <span class="popupMenuItem" onclick="Semantizer.removeLink()">Remove</span>';
        } else if (guessKey == "linksGuess") {
            html += '    <span class="popupMenuItem" onclick="Semantizer.showAddLinkDialog(false)">Add a relation on a key</span>';
            html += '    <span class="popupMenuItem" onclick="Semantizer.showAddLinkDialog(true)">Add a relation on a row</span>';
        } else if (guessKey != "mappingGuess") {
            html += '    <span class="popupMenuItem" onclick="Semantizer.showAddEntryDialog()">Add ' + (guessKey == "eventsGuess" ? "an orchestration class" : "a class") + "</span>";
            html += '    <span class="popupMenuItem" onclick="Semantizer.showAddLocalClassDialog()">Add a local class above classes</span>';
        } else {
            return;
        }
        $("#popupMenuWidgetDiv").html(html);
        point.x = event.x;
        point.y = event.y;
        PopupMenuWidget.showPopup(point, "popupMenuWidgetDiv");
    };

    self.showLinkPropertyDetails = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var linkArrow = Semantizer_Relations.linkArrows.find((shownArrow) => shownArrow.id == self.popupMenuArrowId);
        self.entryCard = null;
        self.currentLinkCard = { link: self.popupMenuLink, edgeLinks: Semantizer_Relations.linksByEdgeId[linkArrow.id], assumption: linkArrow.assumption };
        Semantizer_RelationCard.renderLinkCard();
    };

    self.removeLink = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var link = self.popupMenuLink;
        if (!confirm("Remove the relation " + link.fromClass + " -> " + link.toClass + " from the guess?")) {
            return;
        }
        self.changeGuessByHand("remove_link", { link: link.id });
    };

    // a form in the small dialog, its values given to onValidate by field name. A field is { name, label, kind, value,
    // options }: kind "text", "textarea", "select" (options, or getOptions(values) read again when another select
    // changes), or "tables", an ordered list of tables, the main one first
    self.showFormDialog = function (title, fields, onValidate) {
        var form = $("<div style='display: flex; flex-direction: column; gap: 8px; min-width: 420px'>");
        var tablesByField = {};
        var inputsByName = {};
        var readValues = function () {
            var values = {};
            fields.forEach(function (field) {
                values[field.name] = field.kind == "tables" ? tablesByField[field.name].slice() : inputsByName[field.name].val();
            });
            return values;
        };
        var fillSelect = function (field, values) {
            var select = inputsByName[field.name];
            var selectedValue = select.val() || field.value;
            var options = field.getOptions ? field.getOptions(values) : field.options;
            select.empty();
            options.forEach((option) => select.append($("<option>").val(option).text(option)));
            select.val(options.indexOf(selectedValue) > -1 ? selectedValue : options[0]);
        };
        fields.forEach(function (field) {
            var row = $("<label style='display: flex; flex-direction: column'>").append($("<span>").text(field.label));
            if (field.kind == "tables") {
                tablesByField[field.name] = (field.value || []).slice();
                var tablesList = $("<div>");
                var drawTables = function () {
                    tablesList.empty();
                    tablesByField[field.name].forEach(function (table, tableIndex) {
                        var removeButton = $("<button type='button' class='slsv-invisible-button'>").text(" x");
                        removeButton.on("click", function () {
                            tablesByField[field.name].splice(tableIndex, 1);
                            drawTables();
                        });
                        tablesList.append($("<div>").append($("<span>").text((tableIndex == 0 ? "main: " : "") + table), removeButton));
                    });
                };
                var tableSelect = $("<select>");
                field.options.forEach((option) => tableSelect.append($("<option>").val(option).text(option)));
                var addButton = $("<button type='button' class='slsv-button-1'>").text("Add the table");
                addButton.on("click", function () {
                    if (tablesByField[field.name].indexOf(tableSelect.val()) < 0) {
                        tablesByField[field.name].push(tableSelect.val());
                    }
                    drawTables();
                });
                drawTables();
                row.append(tablesList, $("<div style='display: flex; gap: 4px'>").append(tableSelect, addButton));
            } else if (field.kind == "select") {
                inputsByName[field.name] = $("<select>");
                row.append(inputsByName[field.name]);
            } else {
                inputsByName[field.name] = field.kind == "textarea" ? $("<textarea rows='4'>") : $("<input type='text'>");
                inputsByName[field.name].val(field.value || "");
                row.append(inputsByName[field.name]);
            }
            form.append(row);
        });
        var selectFields = fields.filter((field) => field.kind == "select");
        selectFields.forEach((field) => fillSelect(field, readValues()));
        // a select depending on another one follows its change
        selectFields.forEach(function (field) {
            inputsByName[field.name].on("change", function () {
                selectFields.forEach(function (otherField) {
                    if (otherField != field && otherField.getOptions) {
                        fillSelect(otherField, readValues());
                    }
                });
            });
        });
        var validateButton = $("<button type='button' class='slsv-button-1'>").text("OK");
        validateButton.on("click", function () {
            onValidate(readValues());
        });
        form.append(validateButton);
        $("#smallDialogDiv").empty().append(form);
        UI.openDialog("smallDialogDiv", { title: title });
        UI.clampAndCenterDialog("smallDialogDiv");
    };

    // a class of steps 1 and 2 or an orchestration class of step 3 the AI missed, with its tables; its superclass is chosen after,
    // as for any entry
    self.showAddEntryDialog = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        Semantizer_DataInput.loadDatabaseColumns(function (error, columnsByTable) {
            if (error) {
                return MainController.errorAlert(error);
            }
            var tableNames = Object.keys(columnsByTable).sort();
            var fields = [
                { name: "newLabel", label: "Label", kind: "text" },
                { name: "definition", label: "Definition", kind: "textarea" },
                { name: "tables", label: "Tables holding its rows, the main one first", kind: "tables", options: tableNames },
            ];
            self.showFormDialog("Add " + self.workflowSteps[self.currentStepIndex].entryLegend.toLowerCase(), fields, function (values) {
                self.changeGuessByHand("add_entry", values, self.closeChoiceDialog);
            });
        });
    };

    // the tables of an entry: changed on step 3, the links of step 4 are computed again from them
    self.showEntryTablesDialog = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var guessEntry = self.popupMenuEntry;
        Semantizer_DataInput.loadDatabaseColumns(function (error, columnsByTable) {
            if (error) {
                return MainController.errorAlert(error);
            }
            var currentTables = Semantizer_Classes.getEntryDataNames(guessEntry).filter((dataName) => Object.hasOwn(columnsByTable, dataName));
            var fields = [
                { name: "tables", label: "Tables holding the rows of " + guessEntry.label + ", the main one first", kind: "tables", value: currentTables, options: Object.keys(columnsByTable).sort() },
            ];
            self.showFormDialog("Tables of " + guessEntry.label, fields, function (values) {
                self.changeGuessByHand("set_entry_tables", { entry: guessEntry.label, tables: values.tables }, self.closeChoiceDialog);
            });
        });
    };

    self.showDefinitionDialog = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var guessEntry = self.popupMenuEntry;
        var reading = Semantizer_Classes.getReadings(guessEntry)[Semantizer_Classes.getEntryReadingIndex(guessEntry)];
        var fields = [{ name: "definition", label: "Definition of the class of " + guessEntry.label, kind: "textarea", value: reading.definition || guessEntry.definition }];
        self.showFormDialog("Definition of " + guessEntry.label, fields, function (values) {
            self.changeGuessByHand("update_class", { entry: guessEntry.label, reading: reading.label, definition: values.definition }, self.closeChoiceDialog);
        });
    };

    // another reading of what one row of the entry denotes; its superclass is chosen after, as for any class
    self.showAddReadingDialog = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var guessEntry = self.popupMenuEntry;
        var fields = [
            { name: "newLabel", label: "Label of the reading", kind: "text" },
            { name: "rowIs", label: "What one row is under this reading", kind: "textarea" },
            { name: "inData", label: "What in the data points to it", kind: "textarea" },
            { name: "definition", label: "Definition of its class", kind: "textarea" },
        ];
        self.showFormDialog("Add a reading to " + guessEntry.label, fields, function (values) {
            values.entry = guessEntry.label;
            self.changeGuessByHand("add_reading", values, self.closeChoiceDialog);
        });
    };

    self.showRemoveReadingDialog = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var guessEntry = self.popupMenuEntry;
        var readingLabels = Semantizer_Classes.getReadings(guessEntry).map((reading) => reading.label);
        var fields = [{ name: "reading", label: "Reading to remove", kind: "select", options: readingLabels }];
        self.showFormDialog("Remove a reading of " + guessEntry.label, fields, function (values) {
            self.changeGuessByHand("remove_reading", { entry: guessEntry.label, reading: values.reading }, self.closeChoiceDialog);
        });
    };

    // a local class of the ontology between an upper class and entries, as a client above reseller and individual customer:
    // its label, then its superclass in the tree of the upper ontologies
    self.showAddLocalClassDialog = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var fields = [
            { name: "newLabel", label: "Label", kind: "text" },
            { name: "definition", label: "Definition", kind: "textarea" },
        ];
        self.showFormDialog("Add a local class", fields, function (values) {
            var onSelect = function (event, selected) {
                var nodeData = selected.node.data || {};
                if (!nodeData.termIri) {
                    return;
                }
                values.superClassIri = nodeData.termIri;
                self.changeGuessByHand("add_local_class", values, self.closeChoiceDialog);
            };
            self.showChoiceDialog("Superclass of " + values.newLabel, [], "classes", "Classes", { selectTreeNodeFn: onSelect });
        });
    };

    // a link the AI missed between two classes of the graph, on a foreign key checked in the data or on a row holding both;
    // its property is chosen after, as for any link
    self.showAddLinkDialog = function (isOnRow) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        Semantizer_DataInput.loadDatabaseColumns(function (error, columnsByTable) {
            if (error) {
                return MainController.errorAlert(error);
            }
            var classLabels = Object.keys(Semantizer_Relations.linkNodeIdByLabel).sort();
            var tableNames = Object.keys(columnsByTable).sort();
            var fields = [
                { name: "fromClass", label: "From the class", kind: "select", options: classLabels },
                { name: "toClass", label: "To the class", kind: "select", options: classLabels },
            ];
            if (isOnRow) {
                fields.push({ name: "sameRowTable", label: "Table whose rows hold both", kind: "select", options: tableNames });
            } else {
                fields.push(
                    { name: "table", label: "Table of the key", kind: "select", options: tableNames },
                    { name: "column", label: "Its column", kind: "select", getOptions: (values) => columnsByTable[values.table] || [] },
                    { name: "referencedTable", label: "Table it points at", kind: "select", options: tableNames },
                    { name: "referencedColumn", label: "Column it points at", kind: "select", getOptions: (values) => columnsByTable[values.referencedTable] || [] },
                );
            }
            self.showFormDialog("Add a relation", fields, function (values) {
                var linkInput = { fromClass: values.fromClass, toClass: values.toClass };
                if (isOnRow) {
                    linkInput.sameRowTable = values.sameRowTable;
                } else {
                    linkInput.table = values.table;
                    linkInput.columns = [values.column];
                    linkInput.referencedTable = values.referencedTable;
                    linkInput.referencedColumns = [values.referencedColumn];
                }
                self.changeGuessByHand("add_link", linkInput, self.closeChoiceDialog);
            });
        });
    };

    // the upper ontologies the guesses are classified in: the imports of the source small enough to be read whole
    self.getUpperOntologies = function () {
        var upperOntologies = [];
        AIColumnClassSuggestion.getImportsSortedByAbstraction(self.currentSource).forEach(function (importSource) {
            var ontologyModel = Config.ontologiesVocabularyModels[importSource];
            if (!Config.sources[importSource] || (ontologyModel && ontologyModel.classesCount > AIColumnClassSuggestion.maxClassesPerOntology)) {
                return;
            }
            upperOntologies.push(importSource);
        });
        return upperOntologies;
    };

    // the tree of the Classes or Properties choice of the AI Mapping Modeler, in a dialog: the AI proposal with its
    // probabilities first, then the terms of each upper ontology, filtered by the search field
    self.showChoiceDialog = function (title, proposalNodes, termsKey, rootLabel, treeOptions) {
        var classColor = Semantizer_Classes.getLegendItem("Class").color;
        var getRootText = function (label) {
            var rootSpan = $("<span>").css({ "font-weight": "bold", color: classColor }).text(label);
            return rootSpan[0].outerHTML;
        };
        var jstreeData = [{ id: "aiProposal", parent: "#", text: getRootText("AI proposal"), data: {} }];
        jstreeData = jstreeData.concat(proposalNodes);
        jstreeData.push({ id: "terms", parent: "#", text: getRootText(rootLabel), data: {} });
        var upperOntologies = self.getUpperOntologies();
        // the page of the workflow loads no ontology model of its own
        OntologyModels.registerSourcesModel(upperOntologies, null, function (error) {
            if (error) {
                return MainController.errorAlert(error);
            }
            self.openChoiceTree(title, jstreeData, upperOntologies, termsKey, treeOptions);
        });
    };

    self.openChoiceTree = function (title, jstreeData, upperOntologies, termsKey, treeOptions) {
        var classColor = Semantizer_Classes.getLegendItem("Class").color;
        upperOntologies.forEach(function (upperOntology) {
            jstreeData.push({ id: upperOntology, parent: "terms", text: AIColumnClassSuggestion.getTreeNodeText(upperOntology, classColor), data: {} });
            var ontologyModel = Config.ontologiesVocabularyModels[upperOntology];
            var termsByIri = ontologyModel && ontologyModel[termsKey] ? ontologyModel[termsKey] : {};
            var terms = Object.values(termsByIri);
            terms.sort((term, otherTerm) => String(term.label).localeCompare(String(otherTerm.label)));
            terms.forEach(function (term) {
                jstreeData.push({
                    // one IRI may be listed by several upper ontologies
                    id: upperOntology + "|" + term.id,
                    parent: upperOntology,
                    text: AIColumnClassSuggestion.getTreeNodeText(term.label || term.id, classColor),
                    data: { termIri: term.id },
                });
            });
        });
        var treeDivId = "semantizer_choiceJstreeDiv";
        // the search bar of the Mapping Modeler class tree
        var searchInput = $("<input style='width: 280px; height: 33.5px; border-bottom-left-radius: 14px; border-top-left-radius: 14px'>");
        var searchButton = $("<button class='search-icon slsv-invisible-button' style='margin-top: 4px; height: 20px; width: 20px'></button>");
        var searchBar = $("<div class='input-group mb-3'>").append(
            $("<div class='input-group-prepend'>").append(searchInput),
            $("<div class='SearchButtonIconRight border-without-raduis-theme1' style='height: 33.5px; padding-left: 7px; padding-right: 5px'>").append(searchButton),
        );
        $("#smallDialogDiv").empty().append(searchBar, $("<div style='max-height: 60vh; overflow: auto'>").attr("id", treeDivId));
        // as in the Mapping Modeler class tree: every source open, the search keeps only the matching classes
        treeOptions.openAll = true;
        treeOptions.searchPlugin = { show_only_matches: true };
        // opened once the tree is drawn, or it is centered on its empty size
        JstreeWidget.loadJsTree(treeDivId, jstreeData, treeOptions, function () {
            UI.openDialog("smallDialogDiv", { title: title });
            UI.clampAndCenterDialog("smallDialogDiv");
        });
        var searchTree = function () {
            $("#" + treeDivId)
                .jstree(true)
                .search(searchInput.val());
        };
        searchInput.on("keyup", searchTree);
        searchButton.on("click", searchTree);
    };

    self.closeChoiceDialog = function () {
        $("#smallDialogDiv").dialog("close");
    };

    // the class of an entry, chosen in the AI proposal or among the classes of the upper ontologies: a class of the upper
    // ontologies is a superclass of the new class, or the class itself from the context menu
    self.showClassChoiceDialog = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var guessEntry = self.popupMenuEntry;
        var readingIndex = Semantizer_Classes.getEntryReadingIndex(guessEntry);
        var reading = Semantizer_Classes.getReadings(guessEntry)[readingIndex];
        var classification = Semantizer_Classes.getClassification(guessEntry, readingIndex);
        var classColor = Semantizer_Classes.getLegendItem("Class").color;
        var proposalNodes = [];
        if (classification.classKind == "existingClass") {
            var existingClassText = "is " + Semantizer_Classes.getClassLabel(classification.classSource, classification.classLabel);
            proposalNodes.push({ id: "aiProposal|existingClass", parent: "aiProposal", text: AIColumnClassSuggestion.getTreeNodeText(existingClassText, classColor), data: { isExistingClass: true } });
        }
        var parentOptions = classification.classKind == "newClass" ? classification.parentOptions : [];
        parentOptions.forEach(function (parentOption, parentIndex) {
            var parentText = "subclass of " + Semantizer_Classes.getClassLabel(parentOption.parentSource, parentOption.parentLabel) + AIColumnClassSuggestion.getProbabilityText(parentOption);
            proposalNodes.push({
                id: "aiProposal|" + parentIndex,
                parent: "aiProposal",
                text: AIColumnClassSuggestion.getTreeNodeText(parentText, classColor, parentOption.definition),
                data: { superClassId: parentOption.parentId },
            });
        });
        var decide = function (superClassId) {
            var decideInput = { entry: guessEntry.label, reading: reading.label, superClass: superClassId };
            self.changeGuessByHand("apply_decision", decideInput, self.closeChoiceDialog);
        };
        var takeAsTheClass = function (classIri) {
            self.changeGuessByHand("update_class", { entry: guessEntry.label, reading: reading.label, existingClassIri: classIri }, function () {
                decide(null);
            });
        };
        var onSelect = function (event, selected) {
            var nodeData = selected.node.data || {};
            if (nodeData.isExistingClass) {
                decide(null);
            } else if (nodeData.superClassId) {
                decide(nodeData.superClassId);
            } else if (nodeData.termIri && classification.classKind != "newClass") {
                // an imported or unclassified class takes no superclass: the class picked becomes the class itself
                takeAsTheClass(nodeData.termIri);
            } else if (nodeData.termIri) {
                var isOption = parentOptions.some((parentOption) => parentOption.parentId == nodeData.termIri);
                if (isOption) {
                    return decide(nodeData.termIri);
                }
                var optionInput = { entry: guessEntry.label, reading: reading.label, superClassIri: nodeData.termIri, probability: 0, impact: "chosen by the user" };
                self.changeGuessByHand("add_superclass_option", optionInput, function () {
                    decide(nodeData.termIri);
                });
            }
        };
        var contextMenu = function (treeNode) {
            var items = {};
            if (treeNode.data && treeNode.data.superClassId) {
                items.removeOption = {
                    label: "Remove this option",
                    action: function () {
                        self.changeGuessByHand("remove_superclass_option", { entry: guessEntry.label, reading: reading.label, superClass: treeNode.data.superClassId }, self.closeChoiceDialog);
                    },
                };
            }
            if (treeNode.data && treeNode.data.termIri) {
                items.isTheClass = {
                    label: "Is the class itself",
                    action: function () {
                        takeAsTheClass(treeNode.data.termIri);
                    },
                };
            }
            return items;
        };
        self.showChoiceDialog("Class of " + guessEntry.label, proposalNodes, "classes", "Classes", { selectTreeNodeFn: onSelect, contextMenu: contextMenu });
    };

    // the property of a link, chosen in the AI proposal or among the object properties of the upper ontologies, in the
    // direction of the link or, from the context menu, the other way
    self.showPropertyChoiceDialog = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var link = self.popupMenuLink;
        var propertyColor = AIMappingModeler.propertyColor;
        var proposalNodes = Semantizer_Relations.getVisibleLinkOptions(link).map(function (option, optionIndex) {
            var optionText =
                Semantizer_Relations.getAssumptionText(option) +
                Semantizer_Classes.getClassLabel(option.propertySource, option.propertyLabel) +
                (option.inverse ? " (inverse)" : "") +
                AIColumnClassSuggestion.getProbabilityText(option);
            var proposalNode = {
                id: "aiProposal|" + optionIndex,
                parent: "aiProposal",
                text: AIColumnClassSuggestion.getTreeNodeText(optionText, propertyColor, option.reason),
                data: { propertyIri: option.propertyIri },
            };
            return proposalNode;
        });
        var decide = function (propertyIri) {
            self.changeGuessByHand("apply_link_decision", { link: link.id, property: propertyIri }, self.closeChoiceDialog);
        };
        var chooseProperty = function (propertyIri, isInverse) {
            var existingOption = link.propertyOptions.find((option) => option.propertyIri == propertyIri);
            if (existingOption && existingOption.inverse == isInverse) {
                return decide(propertyIri);
            }
            var optionInput = { link: link.id, propertyIri: propertyIri, probability: 0, inverse: isInverse };
            var addOption = function () {
                self.changeGuessByHand("add_link_property_option", optionInput, function () {
                    decide(propertyIri);
                });
            };
            // an option takes one direction: the other one replaces it
            if (existingOption) {
                return self.changeGuessByHand("remove_link_property_option", { link: link.id, property: propertyIri }, addOption);
            }
            addOption();
        };
        var onSelect = function (event, selected) {
            var nodeData = selected.node.data || {};
            if (nodeData.propertyIri) {
                decide(nodeData.propertyIri);
            } else if (nodeData.termIri) {
                chooseProperty(nodeData.termIri, false);
            }
        };
        var contextMenu = function (treeNode) {
            var items = {};
            if (treeNode.data && treeNode.data.termIri) {
                items.inverse = {
                    label: "Choose, the other way",
                    action: function () {
                        chooseProperty(treeNode.data.termIri, true);
                    },
                };
            }
            return items;
        };
        self.showChoiceDialog("Property of " + link.fromClass + " -> " + link.toClass, proposalNodes, "properties", "Properties", { selectTreeNodeFn: onSelect, contextMenu: contextMenu });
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
