import VisjsGraphClass from "../../graph/VisjsGraphClass.js";
import Export from "../../shared/export.js";
import JstreeWidget from "../../uiWidgets/jstreeWidget.js";
import CommonBotFunctions from "../../bots/_commonBotFunctions.js";
import AIMappingModeler from "../aiMappingModeler/aiMappingModeler.js";
import AIMappingColumnsGraph from "../aiMappingModeler/aiMappingColumnsGraph.js";
import AIColumnClassSuggestion from "../aiMappingModeler/aiColumnClassSuggestion.js";
import AIDatabaseSchemaGraph from "../aiMappingModeler/aiDatabaseSchemaGraph.js";
import SemantizerChat from "./semantizerChat.js";
import LegendOverlayWidget from "../../uiWidgets/legendOverlayWidget.js";
import AIMappingBuild from "./aiMappingBuild.js";
import Semantizer_DataInput from "./semantizer_DataInput.js";
import Semantizer_Classes from "./semantizer_Classes.js";
import Semantizer_Relations from "./semantizer_Relations.js";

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
    self.findingsDialogWidthRatio = 0.9;
    // the place of the finding target in a row of getAiFindingRows
    self.findingTargetIndex = 7;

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
    // step 6: the class whose mapping is open on the card, with the instance and the options picked on it, not applied yet
    self.currentMappingCard = null;
    // how the card names each kind of mapping of prompts/mapping_guess.md, and the kinds older guesses still hold
    self.mappingKindLabels = {
        existingProperty: "existing property",
        newProperty: "new property",
        subclassPerValue: "subclass per value",
        individualPerValue: "individual per value",
        implicitClass: "implicit class",
        eventInstant: "event instant",
        identifierClass: "identifier class",
        splitValue: "split value",
        unmapped: "left unmapped",
        other: "other",
    };
    self.mappingUriTypeLabels = { fromLabel: "from the Id", blankNode: "blank node", randomIdentifier: "random" };
    // the class graph in levels: the class, the Id of each table, every value column on one line, the groups below
    // the column line in three staggered rows, so a long label never meets its neighbour of the same row
    self.mappingGraphLayout = {
        classY: -330,
        keyY: -180,
        columnY: 0,
        columnRowCount: 3,
        columnRowOffset: 45,
        groupY: 220,
        columnSpacing: 75,
        groupGap: 70,
        tableGap: 120,
        labelCharWidth: 7,
        columnMargin: 20,
    };
    self.mappingValueColumnColor = "#dddddd";
    self.mappingGroupEdgeColor = "#b9b9b9";
    // the columns of a class grouped by the kind of value they give, in this order, the columns of another class and the
    // implicit classes last
    self.mappingGroupTitles = { text: "Text", dates: "Dates", numbers: "Numbers", booleans: "Yes / no", urls: "URLs", implicit: "Implicit classes" };
    self.mappingGroupOrder = ["text", "dates", "numbers", "booleans", "urls"];
    self.mappingGroupKeysByRange = {
        "xsd:date": "dates",
        "xsd:dateTime": "dates",
        "xsd:integer": "numbers",
        "xsd:int": "numbers",
        "xsd:decimal": "numbers",
        "xsd:float": "numbers",
        "xsd:double": "numbers",
        "xsd:boolean": "booleans",
        "xsd:anyURI": "urls",
    };
    // what Other offers beside the properties, the kinds of mapping_guess.md that need no property
    self.mappingOtherKinds = ["implicitClass", "subclassPerValue"];
    self.mappingOtherKindLabels = { implicitClass: "implicit class", subclassPerValue: "one subclass per value" };
    // what rows give for each choice of Other
    self.mappingKindExamples = {
        existingProperty: 'order 4000123 has description "Replace pump seal"',
        implicitClass: 'planner "SMITH" on 40 orders: one node SMITH, the 40 orders point to it',
        subclassPerValue: 'type "PM02" on 500 orders: a class PM02 under the class, the 500 orders are PM02',
        unmapped: "nothing written",
    };
    self.exampleValueMaxLength = 30;
    self.mappingRanges = ["xsd:string", "xsd:integer", "xsd:decimal", "xsd:boolean", "xsd:date", "xsd:dateTime"];
    // the date formats util.getDateFromSLSformat reads
    self.mappingDateFormats = ["FR", "ISO", "USA", "EUR", "ISO-time"];
    // the separators after which util.hasURISeparator adds no "-" to the prefix
    self.uriSeparators = ["/", "-", "_", "#", ":"];
    self.propertySearchResultCount = 8;
    self.shownSampleValueCount = 3;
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
        if (self.currentMappingCard && $("#semantizer_card").children().length > 0) {
            screen.openCard = {
                classMapping: self.currentMappingCard.classMapping.classLabel,
                instancePicked: self.currentMappingCard.instance,
                optionIndexPickedByColumns: self.currentMappingCard.optionIndexByColumns,
                userOptionPickedByColumns: self.currentMappingCard.userOptionByColumns,
                applied: Boolean(self.currentMappingCard.classMapping.decision),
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
        self.currentMappingCard = null;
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
            findingsButton.on("click", self.showAiFindings);
            explanation.append(findingsButton);
        }
        if (workflowStep.guessKey == "linksGuess") {
            return Semantizer_Relations.showLinksExplanation(explanation);
        }
        if (workflowStep.guessKey == "mappingGuess") {
            return self.showMappingExplanation(explanation);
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

    // the cardinalities the AI guessed as UML multiplicities, for a key it found in the data, where the schema guarantees nothing
    self.cardinalitySymbols = { one: "1", several: "0..*" };

    // every class and relation the AI proposed in steps 1 to 4 in one datatable, sorted by step; its search and CSV
    // export are those of Export.showDataTable
    self.showAiFindings = function () {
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
            { title: "Step", render: (stepIndex, renderType) => (renderType == "sort" ? stepIndex : self.workflowSteps[stepIndex].label) },
            { title: "Decision", render: textRender },
        ];
        // a class guessed without a definition or a reason leaves its cell empty
        columns.forEach((column) => (column.defaultContent = ""));
        var stepColumnIndex = columns.findIndex((column) => column.title == "Step");
        Export.showDataTable("mainDialogDiv", columns, findingRows);
        // the widths are measured again once the smaller font of the class applies
        $("#dataTableDivExport").addClass("aiFindings-table");
        Export.dataTable
            .order([[stepColumnIndex, "asc"]])
            .columns.adjust()
            .draw();
        $("#mainDialogDiv").dialog("option", { title: "Everything the AI found", width: $(window).width() * self.findingsDialogWidthRatio });
        Export.dataTable.columns.adjust();
        UI.clampAndCenterDialog("mainDialogDiv");
        $("#dataTableDivExport tbody").on("click", "td", function (event) {
            var findingCell = $(this);
            var rowCells = Export.dataTable.row(findingCell.closest("tr")).data();
            var findingTarget = rowCells[self.findingTargetIndex];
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
                return Semantizer_DataInput.showDatabaseSchema(self.currentDatabaseId, clickedChip.label, true);
            }
            if (findingCell.hasClass("aiFindings-suggestions")) {
                self.showFindingCard(findingTarget, clickedChip);
            }
        });
    };

    // the card of a class or a relation of the findings table, in its own step; a suggestion clicked is the choice
    // pointed in the card, to be validated there
    self.showFindingCard = function (findingTarget, suggestionChip) {
        if (self.currentStepIndex != findingTarget.stepIndex) {
            self.showStep(findingTarget.stepIndex);
        }
        if (findingTarget.link) {
            self.showLinkFindingCard(findingTarget.link, suggestionChip ? suggestionChip.option : null);
        } else {
            // the guess may have been read again since the table was drawn: the entry is found by its label
            var entryNodeIds = Object.keys(self.entryByNodeId);
            var entryNodeId = entryNodeIds.find((nodeId) => self.entryByNodeId[nodeId].label == findingTarget.guessEntry.label);
            if (!entryNodeId) {
                return UI.message(findingTarget.guessEntry.label + " is no longer in the guess");
            }
            Semantizer_Classes.showEntryCard({ id: entryNodeId });
            if (suggestionChip) {
                self.entryCard.superClassId = suggestionChip.parentId;
                self.entryCard.pointedSuperClassId = suggestionChip.parentId;
                Semantizer_Classes.renderEntryCard();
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
        var arrowsOfLink = Semantizer_Relations.linkArrows.filter((candidateArrow) => Semantizer_Relations.linksByEdgeId[candidateArrow.id].some((edgeLink) => edgeLink.id == link.id));
        var pointedArrow = !pointedOption
            ? null
            : arrowsOfLink.find(function (candidateArrow) {
                  var arrowLink = Semantizer_Relations.linksByEdgeId[candidateArrow.id].find((edgeLink) => edgeLink.id == link.id);
                  var arrowOptions = Semantizer_Relations.getArrowLinkOptions(arrowLink, candidateArrow.assumption);
                  var isPointedOptionArrow = arrowOptions.some((option) => option.propertyIri == pointedOption.propertyIri);
                  return isPointedOptionArrow;
              });
        var linkArrow = pointedArrow || arrowsOfLink[0];
        if (!linkArrow) {
            return UI.message(link.fromClass + " -> " + link.toClass + " is no longer in the guess");
        }
        Semantizer_Relations.highlightLinkClass(Semantizer_Relations.linkClassNodeIdByNodeId[linkArrow.from]);
        self.showLinksCard({ id: linkArrow.id });
        self.currentLinkCard.link = Semantizer_Relations.linksByEdgeId[linkArrow.id].find((edgeLink) => edgeLink.id == link.id);
        self.currentLinkCard.pointedPropertyIri = pointedOption ? pointedOption.propertyIri : null;
        self.renderLinkCard();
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
        var aiKeys = self.currentAiKeys;
        var findingRows = [];
        var classTables = (aiKeys.eventsGuess || {}).classTables || {};
        AIMappingBuild.classGuessKeys.forEach(function (guessKey) {
            var stepGuess = aiKeys[guessKey];
            if (!stepGuess) {
                return;
            }
            var stepIndex = self.workflowSteps.findIndex((candidateStep) => candidateStep.guessKey == guessKey);
            self.getGuessEntries(stepGuess).forEach(function (guessEntry) {
                var classLabel = Semantizer_Classes.getDecidedClassLabel(guessEntry, stepGuess);
                var entryTables = guessEntry.tables || classTables[classLabel] || [];
                var tableChips = entryTables.map((table) => ({ label: table }));
                var parentOptions = Semantizer_Classes.getDecidedClassification(guessEntry, stepGuess).parentOptions || [];
                var decidedParent = guessEntry.decision ? parentOptions.find((parentOption) => parentOption.parentId == guessEntry.decision.superClassId) : null;
                var parentChips = parentOptions.map((parentOption) => ({
                    label: parentOption.parentLabel,
                    probability: parentOption.probability,
                    isDecided: parentOption == decidedParent,
                    parentId: parentOption.parentId,
                }));
                var decisionText = guessEntry.decision ? (decidedParent ? "subClassOf " + decidedParent.parentLabel : "Decided") : "Not decided";
                var findingTarget = { stepIndex: stepIndex, guessEntry: guessEntry };
                findingRows.push([classLabel, tableChips, parentChips, guessEntry.reason, guessEntry.definition, stepIndex, decisionText, findingTarget]);
            });
        });
        var linksStepIndex = self.workflowSteps.findIndex((candidateStep) => candidateStep.guessKey == "linksGuess");
        ((aiKeys.linksGuess || {}).links || []).forEach(function (link) {
            var linkTables = link.foreignKey ? [link.foreignKey.table, link.foreignKey.referencedTable] : [link.sameRowTable].filter(Boolean);
            var tableChips = linkTables.map((table) => ({ label: table }));
            var propertyOptions = link.propertyOptions || [];
            var decidedOption = link.decision ? propertyOptions.find((option) => option.propertyIri == link.decision.propertyIri) : null;
            var propertyChips = propertyOptions.map((option) => ({
                label: Semantizer_Relations.getAssumptionText(option) + option.propertyLabel,
                probability: option.probability,
                isDecided: option == decidedOption,
                option: option,
            }));
            var relationLabel = link.fromClass + " -> " + link.toClass;
            var keyReason = "joined by " + Semantizer_Relations.getLinkKeyText(link);
            var findingTarget = { stepIndex: linksStepIndex, link: link };
            findingRows.push([relationLabel, tableChips, propertyChips, keyReason, "", linksStepIndex, decidedOption ? decidedOption.propertyLabel : "Not decided", findingTarget]);
        });
        return findingRows;
    };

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
        self.entryCard = null;
        self.currentLinkCard = { link: edgeLinks[0], edgeLinks: edgeLinks, assumption: clickedArrow.assumption };
        // a click on an arrow both of whose classes are decided chooses its property, its card on the right click
        var isChosenOnClick =
            Boolean(clickPoint) && !clickedArrow.assumption && !clickedArrow.isVague && Boolean(clickedArrow.bestOption) && edgeLinks.length == 1 && !Semantizer_Relations.getOpenClass(edgeLinks[0]);
        if (isChosenOnClick) {
            self.currentLinkCard = null;
            self.closeCard();
            return Semantizer_Relations.chooseLinkOption(edgeLinks[0], clickedArrow.bestOption);
        }
        self.renderLinkCard();
    };

    // the card of one link: the link as a sentence, its cardinality both ways, what carries it in the database, and the
    // property options of the upper ontologies, under each superclass of a class still undecided
    self.renderLinkCard = function () {
        var link = self.currentLinkCard.link;
        var arrowAssumption = self.currentLinkCard.assumption;
        var cardDiv = $("#semantizer_card");
        cardDiv.empty();
        var headerPanel = $("<div class='masterData-panel'>");
        var getClassChip = function (classLabel) {
            var isAssumedClass = arrowAssumption && arrowAssumption.class == classLabel;
            var classText = classLabel + (isAssumedClass ? " as " + arrowAssumption.superClass : "");
            return $("<span class='masterData-class'>").text(classText);
        };
        var foreignKey = link.foreignKey;
        var keyPanel = $("<div style='margin:8px 0;padding:8px 10px;border:1px solid #dde1e6;border-radius:8px;background:#fff'>");
        if (foreignKey) {
            var keyOriginText = foreignKey.foundInData ? "Foreign key found by the AI in the data" : "Foreign key declared in the database";
            var tableChipStyle = "flex:0 1 auto;min-width:0;overflow-wrap:anywhere;padding:3px 8px;border-radius:4px;background:#eef1f4;color:#333;font-size:0.85em;font-weight:600";
            var tableMultiplicity = foreignKey.multiplicities ? foreignKey.multiplicities.table : self.cardinalitySymbols[link.inverseCardinality] || "";
            var referencedTableMultiplicity = foreignKey.multiplicities ? foreignKey.multiplicities.referencedTable : self.cardinalitySymbols[link.cardinality] || "";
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
        var edgeLinks = self.currentLinkCard.edgeLinks || [link];
        var keysDiv = $("<div>");
        edgeLinks.forEach(function (edgeLink) {
            if (edgeLinks.length == 1) {
                return;
            }
            var keyButton = $("<button type='button' class='masterData-option'>")
                .toggleClass("masterData-selected", edgeLink == link)
                .text(Semantizer_Relations.getLinkTablesText(edgeLink));
            keyButton.on("click", function () {
                self.currentLinkCard = { link: edgeLink, edgeLinks: edgeLinks, assumption: self.currentLinkCard.assumption };
                self.renderLinkCard();
            });
            keysDiv.append(keyButton);
        });
        headerPanel.append($("<div class='masterData-optionTitle'>").append(getClassChip(link.fromClass), $("<span style='margin:0 8px'>").text("→"), getClassChip(link.toClass)), keysDiv, keyPanel);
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
            optionButton.toggleClass("masterData-pointed", option.propertyIri == self.currentLinkCard.pointedPropertyIri);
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
            self.changeGuessByHand("undo_link_decision", { link: link.id });
        });
        footer.append($("<div>").append($("<span class='masterData-writtenLabel'>").text("Will be written: "), $("<span>").text(writtenText)), undoButton);
        cardDiv.append(footer);
        self.openCard(link.fromClass + " -> " + link.toClass);
    };

    // the decision of a link goes in the keys of the database in the mapping, read again right before the write so
    // that nothing the server wrote meanwhile is lost, like applyDecision does
    self.applyLinkDecision = function (link, decision) {
        var databaseId = self.currentDatabaseId;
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
                    self.currentAiKeys.linksGuess = savedLinksGuess;
                    // a superclass decided just before replaced the guess drawn: the links come from the one saved
                    self.currentGuess = savedLinksGuess;
                    Semantizer_Relations.drawLinksGraph();
                    // a choice made on the graph opens no card
                    if (self.currentLinkCard) {
                        // the arrow is drawn again from the saved links: the card takes them, the keys of the arrow with it
                        var arrowLinks = Object.values(Semantizer_Relations.linksByEdgeId).find((edgeLinks) => edgeLinks.indexOf(savedLink) > -1);
                        self.currentLinkCard = { link: savedLink, edgeLinks: arrowLinks, assumption: self.currentLinkCard.assumption };
                        self.renderLinkCard();
                    }
                    self.drawWorkflowTabs();
                    UI.message(CommonBotFunctions.escapeHtml("Choice saved for the relation"));
                },
                error: function (saveError) {
                    MainController.errorAlert(saveError);
                },
            });
        });
    };

    self.showMappingExplanation = function (explanation) {
        var mappingGuess = self.currentGuess;
        explanation.prepend(
            $("<div class='masterData-note'>").append(
                $("<div>").text("- Click a class: check its mapping, then apply"),
                $("<div>").text("- Hover a column: what the data shows"),
                $("<div>").text("- Hover its ?: why the AI chose it"),
            ),
        );
        explanation.append($("<div>").append($("<b>").text("Domain: "), $("<span>").text(self.currentAiKeys.masterDataGuess.domain)));
        if (mappingGuess.classesWithoutTables.length > 0) {
            explanation.append($("<div class='masterData-note'>").text("No table of the database was found for " + mappingGuess.classesWithoutTables.join(", ") + ": they have no mapping."));
        }
        $("#semantizer_explanation").empty().append(explanation);
        Semantizer_Classes.drawGuessGraph();
        SemantizerChat.show();
    };

    // the list of the classes while none is open, the mapping of the class open otherwise
    self.drawMappingGraph = function () {
        if (self.currentMappingCard) {
            return self.drawMappingClassGraph();
        }
        if (self.guessGraph && self.guessGraph.network) {
            self.guessGraph.network.destroy();
        }
        self.guessGraph = null;
        // the class with the most columns to choose first
        var sortedMappings = self.currentGuess.classMappings.slice();
        sortedMappings.sort(
            (firstMapping, secondMapping) => secondMapping.columnMappings.length - firstMapping.columnMappings.length || firstMapping.classLabel.localeCompare(secondMapping.classLabel),
        );
        var headerCells = ["Class", "Columns to choose", "Table", "Mapping"].map((headerText) => $("<th>").text(headerText));
        var listTable = $("<table class='masterData-mappingList'>").append($("<tr>").append(headerCells));
        sortedMappings.forEach(function (classMapping) {
            var classRow = $("<tr>").append(
                $("<td>").append($("<span class='masterData-class'>").text(Semantizer_Classes.getClassLabel(self.currentSource, classMapping.classLabel))),
                $("<td>").text(classMapping.isImplicit ? "one per row" : classMapping.columnMappings.length),
                $("<td>").text(classMapping.table),
                $("<td>").text(classMapping.decision ? "applied" : "not applied"),
            );
            classRow.on("click", function () {
                self.showMappingCard({ data: { type: "Class", label: classMapping.classLabel } });
            });
            listTable.append(classRow);
        });
        $("#" + self.graphDivId).append($("<div id='semantizer_mappingList'>").append(listTable));
    };

    // the label of an option, its property or else its kind
    self.getMappingOptionName = function (option) {
        var propertyText = { existingProperty: Semantizer_Classes.getClassLabel(option.propertySource, option.propertyLabel), newProperty: option.newPropertyName }[option.kind];
        var optionName = propertyText || self.mappingKindLabels[option.kind];
        return optionName;
    };

    // the columns the card and the graph show, by table then by group: the columns of the class's own table, then the
    // columns another class maps onto it, read only there; the columns left out listed apart, the ones of kind other only
    // counted, the links of step 4 being among them
    self.getMappingTableViews = function (cardState) {
        var classMapping = cardState.classMapping;
        var tableViewByTable = {};
        var tableViews = [];
        var getTableView = function (table) {
            if (!tableViewByTable[table]) {
                tableViewByTable[table] = { table: table, keyColumns: [], groupByKey: {}, groups: [] };
                tableViews.push(tableViewByTable[table]);
            }
            return tableViewByTable[table];
        };
        var addMappingColumn = function (tableView, mappingColumn) {
            var groupKey = self.getMappingGroupKey(mappingColumn.option, classMapping.classLabel);
            if (!tableView.groupByKey[groupKey]) {
                var isOnOtherClass = groupKey.indexOf("on|") == 0;
                var groupTitle = isOnOtherClass ? "On " + Semantizer_Classes.getClassLabel(self.currentSource, mappingColumn.option.onClass) : self.mappingGroupTitles[groupKey];
                tableView.groupByKey[groupKey] = { groupKey: groupKey, title: groupTitle, mappingColumns: [] };
                tableView.groups.push(tableView.groupByKey[groupKey]);
            }
            var group = tableView.groupByKey[groupKey];
            // several classes of one table may map the same column the same way
            var optionName = self.getMappingOptionName(mappingColumn.option);
            var isShownAlready = group.mappingColumns.some((shownColumn) => shownColumn.columnsKey == mappingColumn.columnsKey && self.getMappingOptionName(shownColumn.option) == optionName);
            if (!isShownAlready) {
                group.mappingColumns.push(mappingColumn);
            }
        };
        var ownTableView = getTableView(classMapping.table);
        ownTableView.keyColumns = cardState.instance.identifierColumns;
        var otherKindCount = 0;
        var leftOutColumnsKeys = [];
        var mappedColumnsKeys = classMapping.columnMappings.map((columnMapping) => columnMapping.columns.join(", "));
        var userColumnsKeys = Object.keys(cardState.userOptionByColumns);
        var userOnlyColumnsKeys = userColumnsKeys.filter((columnsKey) => mappedColumnsKeys.indexOf(columnsKey) < 0);
        var cardColumnsKeys = mappedColumnsKeys.concat(userOnlyColumnsKeys);
        cardColumnsKeys.forEach(function (columnsKey) {
            var columnMapping = classMapping.columnMappings.find((candidateMapping) => candidateMapping.columns.join(", ") == columnsKey);
            var option = self.getPickedMappingOption(cardState, columnsKey, columnMapping);
            if (option.kind == "unmapped") {
                leftOutColumnsKeys.push(columnsKey);
                return;
            }
            if (option.kind == "other") {
                otherKindCount += 1;
                return;
            }
            addMappingColumn(ownTableView, { columnsKey: columnsKey, columnMapping: columnMapping, option: option, ownerClassLabel: null });
        });
        classMapping.unmappedColumns.forEach(function (unmappedColumn) {
            if (!cardState.userOptionByColumns[unmappedColumn.column]) {
                leftOutColumnsKeys.push(unmappedColumn.column);
            }
        });
        self.addForeignMappingColumns(classMapping.classLabel, getTableView, addMappingColumn);
        var getGroupRank = function (group) {
            var groupRank = self.mappingGroupOrder.indexOf(group.groupKey);
            if (groupRank > -1) {
                return groupRank;
            }
            var lastRank = group.groupKey == "implicit" ? self.mappingGroupOrder.length + 1 : self.mappingGroupOrder.length;
            return lastRank;
        };
        var shownTableViews = tableViews.filter((tableView) => tableView.groups.length > 0 || tableView == ownTableView);
        shownTableViews.forEach((tableView) => tableView.groups.sort((firstGroup, secondGroup) => getGroupRank(firstGroup) - getGroupRank(secondGroup)));
        var mappingView = { tableViews: shownTableViews, otherKindCount: otherKindCount, leftOutColumnsKeys: leftOutColumnsKeys };
        return mappingView;
    };

    // the columns other classes map onto this one, under their table, as their card picks them; a column of kind other
    // pointing to this class is how the rows of its table reach it, every such column kept, sorted
    self.addForeignMappingColumns = function (classLabel, getTableView, addMappingColumn) {
        self.currentGuess.classMappings.forEach(function (otherMapping) {
            if (otherMapping.classLabel == classLabel) {
                return;
            }
            otherMapping.columnMappings.forEach(function (columnMapping) {
                var option = columnMapping.options[columnMapping.decision ? columnMapping.decision.optionIndex : 0];
                if (!option || option.onClass != classLabel || option.kind == "unmapped") {
                    return;
                }
                var otherTableView = getTableView(otherMapping.table);
                if (option.kind != "other") {
                    addMappingColumn(otherTableView, { columnsKey: columnMapping.columns.join(", "), columnMapping: columnMapping, option: option, ownerClassLabel: otherMapping.classLabel });
                    return;
                }
                columnMapping.columns.forEach(function (column) {
                    if (otherTableView.keyColumns.indexOf(column) < 0) {
                        otherTableView.keyColumns.push(column);
                        otherTableView.keyColumns.sort();
                    }
                });
            });
        });
    };

    // the group of a column by the value it gives: its range for a property, implicit classes for a column becoming a thing
    self.getMappingGroupKey = function (option, classLabel) {
        var isProperty = option.kind == "existingProperty" || option.kind == "newProperty";
        if (!isProperty) {
            return "implicit";
        }
        if (option.onClass && option.onClass != classLabel) {
            return "on|" + option.onClass;
        }
        var groupKey = self.mappingGroupKeysByRange[option.range] || "text";
        return groupKey;
    };

    // the class open in levels, as the card groups it: the class, the Id of each table typed by it, every value column on
    // one line joined to its Id by its property, the groups of each table below; implicit classes are one node
    self.drawMappingClassGraph = function (cardMappingView) {
        var cardState = self.currentMappingCard;
        var classMapping = cardState.classMapping;
        var mappingView = cardMappingView || self.getMappingTableViews(cardState);
        var layout = self.mappingGraphLayout;
        var propertyColor = LegendOverlayWidget.defaultColors.edge.DatatypeProperty;
        var columnLegendItem = Semantizer_Classes.getLegendItem("Column");
        var rowIndexLegendItem = Semantizer_Classes.getLegendItem("RowIndex");
        var classEdgeColor = AIMappingColumnsGraph.getClassEdge("", "", "", "").color;
        var identifierColumnsKey = cardState.instance.identifierColumns.join(", ");
        var nodes = [];
        var edges = [];
        var keyNodes = [];
        var legendKeys = new Set(["rdfType", Semantizer_Classes.getClassKind(classMapping.classLabel)]);
        var classNodeId = "class|" + classMapping.classLabel;
        var nextX = 0;
        var columnIndex = 0;
        // the right edge of the last node of each row, a long label pushing the next node of its row further
        var rowRightXs = [];
        mappingView.tableViews.forEach(function (tableView) {
            var tableStartX = nextX;
            var tableEndX = nextX;
            var keyNodeId = "key|" + tableView.table;
            tableView.groups.forEach(function (group) {
                var groupNodeId = "group|" + tableView.table + "|" + group.groupKey;
                if (group.groupKey == "implicit") {
                    nodes.push({
                        id: groupNodeId,
                        label: group.title + ", " + group.mappingColumns.length,
                        shape: "ellipse",
                        color: self.mappingValueColumnColor,
                        shadow: true,
                        x: nextX + layout.groupGap,
                        y: layout.groupY,
                    });
                    tableEndX = nextX + layout.groupGap;
                    edges.push({ from: keyNodeId, to: groupNodeId, dashes: [2, 4], color: classEdgeColor });
                    legendKeys.add("valueGroup");
                    legendKeys.add("implicitClasses");
                    nextX += layout.columnSpacing + 2 * layout.groupGap;
                    return;
                }
                var groupColumnXs = [];
                group.mappingColumns.forEach(function (mappingColumn) {
                    var propertyName = self.getMappingOptionName(mappingColumn.option);
                    var propertyEdge = { from: keyNodeId, dashes: true, color: propertyColor, font: { color: propertyColor }, arrows: { to: { enabled: true, type: "arrow" } } };
                    // the Id column giving a property of its own instance
                    if (!mappingColumn.ownerClassLabel && mappingColumn.columnsKey == identifierColumnsKey) {
                        propertyEdge.to = keyNodeId;
                        propertyEdge.label = propertyName;
                        edges.push(propertyEdge);
                        legendKeys.add("datatypeProperty");
                        return;
                    }
                    // two classes may map one column of a table with two properties: one node each
                    var columnNodeId = "column|" + tableView.table + "|" + mappingColumn.columnsKey + "|" + columnIndex;
                    var columnTitle = mappingColumn.ownerClassLabel ? "chosen on the " + mappingColumn.ownerClassLabel + " card" : "";
                    var columnRow = columnIndex % layout.columnRowCount;
                    var columnHalfWidth = (Math.max(mappingColumn.columnsKey.length, propertyName.length) * layout.labelCharWidth) / 2;
                    var rowRightX = rowRightXs[columnRow] === undefined ? nextX : rowRightXs[columnRow] + columnHalfWidth + layout.columnMargin;
                    var columnX = Math.max(nextX, rowRightX);
                    rowRightXs[columnRow] = columnX + columnHalfWidth;
                    nodes.push({
                        id: columnNodeId,
                        label: mappingColumn.columnsKey + "\n<i>" + propertyName + "</i>",
                        title: columnTitle,
                        shape: "box",
                        color: self.mappingValueColumnColor,
                        font: { multi: "html", ital: { color: propertyColor } },
                        x: columnX,
                        y: layout.columnY + columnRow * layout.columnRowOffset,
                    });
                    propertyEdge.to = columnNodeId;
                    edges.push(propertyEdge);
                    edges.push({ from: columnNodeId, to: groupNodeId, color: self.mappingGroupEdgeColor });
                    groupColumnXs.push(columnX);
                    tableEndX = columnX;
                    columnIndex += 1;
                    nextX = columnX + layout.columnSpacing;
                });
                if (groupColumnXs.length == 0) {
                    return;
                }
                nodes.push({
                    id: groupNodeId,
                    label: group.title,
                    shape: "ellipse",
                    color: self.mappingValueColumnColor,
                    shadow: true,
                    x: (groupColumnXs[0] + groupColumnXs[groupColumnXs.length - 1]) / 2,
                    y: layout.groupY,
                });
                nextX += layout.groupGap;
                legendKeys.add("valueColumn");
                legendKeys.add("valueGroup");
                legendKeys.add("datatypeProperty");
            });
            // a table whose rows have no Id column gives one instance per row
            var hasKeyColumns = tableView.keyColumns.length > 0;
            var isOwnTable = tableView.table == classMapping.table;
            var keyText = hasKeyColumns ? tableView.keyColumns.join(", ") : isOwnTable ? "row" : "no column found";
            var keyLegendItem = hasKeyColumns || !isOwnTable ? columnLegendItem : rowIndexLegendItem;
            var keyNode = {
                id: keyNodeId,
                label: "<i>table " + tableView.table + "</i>\n<b>" + keyText + "</b>",
                title: isOwnTable ? self.getUriExample(cardState.instance, null) : "",
                shape: keyLegendItem.shape,
                color: keyLegendItem.color,
                font: { multi: "html" },
                x: (tableStartX + tableEndX) / 2,
                y: layout.keyY,
            };
            nodes.push(keyNode);
            keyNodes.push(keyNode);
            legendKeys.add(hasKeyColumns || !isOwnTable ? "mappingColumn" : "rowIndex");
            edges.push(AIMappingColumnsGraph.getClassEdge(keyNodeId, classNodeId, "", "rdf:type"));
            nextX += layout.tableGap;
        });
        var classX = (keyNodes[0].x + keyNodes[keyNodes.length - 1].x) / 2;
        nodes.push({
            id: classNodeId,
            label: Semantizer_Classes.getClassLabel(self.currentSource, classMapping.classLabel),
            shape: Semantizer_Classes.getLegendItem("Class").shape,
            color: Semantizer_Classes.getClassKindColor(classMapping.classLabel),
            x: classX,
            y: layout.classY,
        });
        if (self.guessGraph && self.guessGraph.network) {
            self.guessGraph.network.destroy();
        }
        $("#semantizer_mappingList").remove();
        var graphOptions = { visjsOptions: { physics: { enabled: false }, interaction: { hover: true } } };
        var guessGraph = new VisjsGraphClass(self.graphDivId, { nodes: nodes, edges: edges }, graphOptions);
        self.guessGraph = guessGraph;
        guessGraph.draw(function () {
            if (self.guessGraph != guessGraph) {
                return;
            }
            var backButton = $("<button type='button' id='semantizer_mappingBack' class='masterData-applyButton'>").text("Back to the classes");
            backButton.on("click", function () {
                self.currentMappingCard = null;
                self.closeCard();
                Semantizer_Classes.drawGuessGraph();
            });
            $("#semantizer_mappingBack").remove();
            $("#" + self.graphDivId).append(backButton);
            Semantizer_Classes.renderStepLegend(legendKeys);
        });
    };

    self.showMappingCard = function (node) {
        if (!node || !node.data || node.data.type != "Class") {
            return;
        }
        var classMapping = self.currentGuess.classMappings.find((candidateMapping) => candidateMapping.classLabel == node.data.label);
        self.currentMappingCard = self.getMappingCardState(classMapping);
        self.renderMappingCard();
    };

    // what the card shows picked: the applied mapping, else the proposal of the AI, its first option per column. An option
    // the user makes in Other waits in userOptionByColumns until Apply
    self.getMappingCardState = function (classMapping) {
        // a class the model failed on has no instance yet
        var emptyInstance = { identifierColumns: [], uriType: "fromLabel", prefixURI: "", suffixURI: "", labelColumn: null, reason: "" };
        var appliedInstance = classMapping.decision ? classMapping.decision.instance : classMapping.instance || emptyInstance;
        var optionIndexByColumns = {};
        classMapping.columnMappings.forEach(function (columnMapping) {
            optionIndexByColumns[columnMapping.columns.join(", ")] = columnMapping.decision ? columnMapping.decision.optionIndex : 0;
        });
        var cardState = {
            classMapping: classMapping,
            instance: JSON.parse(JSON.stringify(appliedInstance)),
            optionIndexByColumns: optionIndexByColumns,
            userOptionByColumns: {},
            openedColumnsKey: null,
        };
        return cardState;
    };

    // the option a column takes on the card: the one the user made, else the AI option picked
    self.getPickedMappingOption = function (cardState, columnsKey, columnMapping) {
        var userOption = cardState.userOptionByColumns[columnsKey];
        if (userOption) {
            return userOption;
        }
        var pickedOption = columnMapping ? columnMapping.options[cardState.optionIndexByColumns[columnsKey]] : null;
        return pickedOption;
    };

    // what the data shows of a column, as the server measured it
    self.getColumnEvidenceText = function (evidence) {
        if (!evidence) {
            return "";
        }
        if (evidence.isSchemaOnly) {
            return evidence.type + ", no rows read: the source is a SQL schema file";
        }
        var frequentTexts = evidence.frequentValues.map((frequentValue) => frequentValue.value + " (" + frequentValue.rowCount + ")");
        var shownSampleValues = evidence.sampleValues.slice(0, self.shownSampleValueCount);
        var evidenceText =
            evidence.type +
            ", " +
            evidence.filledCount +
            " of " +
            evidence.rowCount +
            " rows filled, " +
            evidence.distinctCount +
            " distinct" +
            (frequentTexts.length > 0 ? "; most frequent " + frequentTexts.join(", ") : "") +
            (shownSampleValues.length > 0 ? "; e.g. " + shownSampleValues.join(" | ") : "");
        return evidenceText;
    };

    // a select of the columns of the table, none included for an optional field
    self.getColumnSelect = function (tableColumns, selectedColumn, hasNoneOption) {
        var columnSelect = $("<select>");
        if (hasNoneOption) {
            columnSelect.append($("<option>").val("").text("none"));
        }
        tableColumns.forEach((tableColumn) => columnSelect.append($("<option>").val(tableColumn).text(tableColumn)));
        columnSelect.val(selectedColumn || "");
        return columnSelect;
    };

    // the URI one row gives, built as triplesMaker builds it: the graph, the prefix with a "-" when it ends with no
    // separator, the identifier value, the suffix
    self.getUriExample = function (instance, identifierEvidence) {
        if (instance.uriType == "blankNode") {
            return "_:b1";
        }
        var graphUri = Config.sources[self.currentSource].graphUri;
        var baseUri = graphUri.endsWith("/") ? graphUri : graphUri + "/";
        // its randomIdentifier branch returns an undefined blank node before building any URI
        if (instance.uriType == "randomIdentifier") {
            return "no URI: triplesMaker.js builds none for randomIdentifier today";
        }
        var uriExample = baseUri + self.getUriPrefixText(instance.prefixURI) + self.getUriSampleValue(instance, identifierEvidence) + (instance.suffixURI || "");
        return uriExample;
    };

    // the prefix of a URI with a "-" when it ends with no separator
    self.getUriPrefixText = function (prefixUri) {
        var prefix = prefixUri || "";
        var hasNoSeparator = prefix && self.uriSeparators.indexOf(prefix.slice(-1)) < 0;
        var prefixText = hasNoSeparator ? prefix + "-" : prefix;
        return prefixText;
    };

    // the value one row gives the URI, its Id columns named when the data shows no sample
    self.getUriSampleValue = function (instance, identifierEvidence) {
        var hasSample = identifierEvidence && identifierEvidence.sampleValues.length > 0;
        var sampleValue = hasSample ? common.formatStringForTriple(String(identifierEvidence.sampleValues[0]), true) : "{" + instance.identifierColumns.join(", ") + "}";
        return sampleValue;
    };

    // the card of one class: how one row gives one instance, then one line per column, the columns left out folded; what the
    // data shows and the reasons of the AI on hover
    self.renderMappingCard = function () {
        var cardState = self.currentMappingCard;
        var classMapping = cardState.classMapping;
        var cardDiv = $("#semantizer_card");
        cardDiv.empty();
        var headerPanel = $("<div class='masterData-panel'>");
        headerPanel.append(
            $("<div class='masterData-optionTitle'>").text(Semantizer_Classes.getClassLabel(self.currentSource, classMapping.classLabel)),
            $("<div>").text("Table " + classMapping.table + (classMapping.otherTables.length > 0 ? ", also " + classMapping.otherTables.join(", ") : "")),
        );
        if (classMapping.error) {
            headerPanel.append($("<div class='masterData-note'>").text("The model gave no mapping for this class: " + classMapping.error));
        }
        var applyButton = $("<button type='button' class='masterData-applyButton'>").text("Apply");
        applyButton.on("click", function () {
            var columnChoices = [];
            for (const [columnsKey, optionIndex] of Object.entries(cardState.optionIndexByColumns)) {
                if (!cardState.userOptionByColumns[columnsKey]) {
                    columnChoices.push({ columns: columnsKey, optionIndex: optionIndex });
                }
            }
            for (const [columnsKey, userOption] of Object.entries(cardState.userOptionByColumns)) {
                columnChoices.push({ columns: columnsKey, option: userOption });
            }
            self.changeGuessByHand("apply_class_mapping", { classLabel: classMapping.classLabel, instance: cardState.instance, columnChoices: columnChoices });
        });
        var undoButton = $("<button type='button' class='masterData-applyButton'>").text("Undo the choice");
        undoButton.prop("disabled", !classMapping.decision);
        undoButton.on("click", function () {
            self.changeGuessByHand("undo_class_mapping", { classLabel: classMapping.classLabel });
        });
        var writtenText = classMapping.decision ? "applied, " + classMapping.columnMappings.length + " columns chosen" : "nothing applied yet";
        var footer = $("<div class='masterData-footer'>");
        footer.append(
            $("<div>").append($("<span class='masterData-writtenLabel'>").text("Mapping"), $("<span>").text(writtenText)),
            $("<div class='masterData-footerButtons'>").append(undoButton, applyButton),
        );
        var mappingView = self.getMappingTableViews(cardState);
        cardDiv.append(headerPanel, self.getMappingInstanceDiv(cardState), self.getMappingColumnsDiv(cardState, mappingView), footer);
        self.drawMappingClassGraph(mappingView);
        self.openCard(classMapping.classLabel);
    };

    // the identifier, the URI and the label of the instance, each changeable before Apply; the URI reads as the row gives
    // it: the graph, the prefix typed, the value of the Id, the suffix
    self.getMappingInstanceDiv = function (cardState) {
        var classMapping = cardState.classMapping;
        var instance = cardState.instance;
        var instanceDiv = $("<div class='masterData-stepContent'>").append(
            $("<div class='masterData-step'>").append(
                $("<span>").text("Instance "),
                $("<span class='masterData-help'>")
                    .text("?")
                    .attr("title", instance.reason || ""),
            ),
        );
        if (classMapping.isImplicit) {
            instanceDiv.append($("<div>").text(instance.reason));
            return instanceDiv;
        }
        var evidenceByColumn = {};
        classMapping.columnMappings.forEach(function (columnMapping) {
            columnMapping.evidences.forEach((evidence) => (evidenceByColumn[evidence.column] = evidence));
        });
        classMapping.unmappedColumns.forEach((unmappedColumn) => (evidenceByColumn[unmappedColumn.column] = unmappedColumn.evidence));
        var tableColumns = Object.keys(evidenceByColumn);
        var identifierText = instance.identifierColumns.join(", ");
        var identifierSelect = self.getColumnSelect(tableColumns, identifierText, true);
        // a composite identifier stays as the AI or the applied mapping gave it
        if (instance.identifierColumns.length > 1) {
            identifierSelect.append($("<option>").val(identifierText).text(identifierText));
            identifierSelect.val(identifierText);
        }
        var identifierEvidence = evidenceByColumn[instance.identifierColumns[0]];
        identifierSelect.attr("title", self.getColumnEvidenceText(identifierEvidence));
        identifierSelect.on("change", function () {
            var selectedIdentifier = identifierSelect.val();
            instance.identifierColumns = selectedIdentifier ? selectedIdentifier.split(", ") : [];
            self.renderMappingCard();
        });
        var graphUri = Config.sources[self.currentSource].graphUri;
        var graphUriSegments = graphUri.split("/");
        var graphUriLastSegments = graphUriSegments.filter((uriSegment) => uriSegment);
        var uriBase = $("<span class='masterData-uriBase'>")
            .text(".../" + graphUriLastSegments[graphUriLastSegments.length - 1] + "/")
            .attr("title", graphUri);
        var prefixInput = $("<input type='text' size='10' placeholder='prefix'>").val(instance.prefixURI);
        var prefixSeparator = $("<span class='masterData-uriBase'>");
        var uriValue = $("<span class='masterData-uriValue'>")
            .css("background", Semantizer_Classes.getLegendItem("Column").color)
            .text(self.getUriSampleValue(instance, identifierEvidence))
            .attr("title", "value of " + identifierText);
        var suffixInput = $("<input type='text' size='6' placeholder='suffix'>").val(instance.suffixURI || "");
        var uriBuilder = $("<div class='masterData-uriBuilder'>").append(uriBase, prefixInput, prefixSeparator, uriValue, suffixInput);
        var otherUriText = $("<div class='masterData-uriExample'>");
        var uriTypeButtons = $("<div>");
        var showUri = function () {
            var isFromLabel = instance.uriType == "fromLabel";
            uriBuilder.toggle(isFromLabel);
            otherUriText.toggle(!isFromLabel).text(self.getUriExample(instance, identifierEvidence));
            var prefixText = self.getUriPrefixText(instance.prefixURI);
            prefixSeparator.text(prefixText.slice((instance.prefixURI || "").length));
            uriTypeButtons.children().each(function () {
                $(this).toggleClass("masterData-optionChipOpened", $(this).data("uriType") == instance.uriType);
            });
        };
        Object.keys(self.mappingUriTypeLabels).forEach(function (uriType) {
            var uriTypeButton = $("<button type='button' class='masterData-optionChip'>").text(self.mappingUriTypeLabels[uriType]).data("uriType", uriType);
            uriTypeButton.on("click", function () {
                instance.uriType = uriType;
                showUri();
            });
            uriTypeButtons.append(uriTypeButton);
        });
        prefixInput.on("input", function () {
            instance.prefixURI = prefixInput.val().trim();
            showUri();
        });
        suffixInput.on("input", function () {
            instance.suffixURI = suffixInput.val().trim();
            showUri();
        });
        showUri();
        var labelSelect = self.getColumnSelect(tableColumns, instance.labelColumn, true);
        labelSelect.attr("title", self.getColumnEvidenceText(evidenceByColumn[instance.labelColumn]));
        labelSelect.on("change", function () {
            instance.labelColumn = labelSelect.val() || null;
            self.renderMappingCard();
        });
        var instanceTable = $("<table class='masterData-fields'>");
        [
            ["Id", identifierSelect],
            ["Label", labelSelect],
            ["URI", $("<div>").append(uriBuilder, otherUriText, uriTypeButtons)],
        ].forEach(function ([fieldName, fieldControl]) {
            instanceTable.append($("<tr>").append($("<td class='masterData-fieldName'>").text(fieldName), $("<td>").append(fieldControl)));
        });
        instanceDiv.append(instanceTable);
        return instanceDiv;
    };

    // the columns by table then by group of values, each with the option it takes; the implicit classes in chips, decided
    // later; a column another class maps here shown read only, chosen on its card; the columns of kind other counted, the
    // columns left out folded
    self.getMappingColumnsDiv = function (cardState, mappingView) {
        var hasSeveralTables = mappingView.tableViews.length > 1;
        var columnsDiv = $("<div class='masterData-stepContent'>");
        mappingView.tableViews.forEach(function (tableView) {
            if (hasSeveralTables) {
                var keyText = tableView.keyColumns.length > 0 ? ", by " + tableView.keyColumns.join(", ") : "";
                columnsDiv.append($("<div class='masterData-tableTitle'>").text("table " + tableView.table + keyText));
            }
            tableView.groups.forEach(function (group) {
                var groupDiv = $("<div class='masterData-group'>").append(
                    $("<div class='masterData-groupTitle'>").append($("<span>").text(group.title), $("<span>").text(group.mappingColumns.length)),
                );
                if (group.groupKey == "implicit") {
                    groupDiv.append(self.getImplicitColumnChips(cardState, group));
                    columnsDiv.append(groupDiv);
                    return;
                }
                var groupTable = $("<table class='masterData-fields'>");
                group.mappingColumns.forEach(function (mappingColumn) {
                    var columnRows = mappingColumn.ownerClassLabel
                        ? self.getForeignColumnRow(cardState, mappingColumn)
                        : self.getMappingColumnRows(cardState, mappingColumn.columnsKey, mappingColumn.columnMapping);
                    groupTable.append(columnRows);
                });
                columnsDiv.append(groupDiv.append(groupTable));
            });
        });
        if (mappingView.otherKindCount > 0) {
            columnsDiv.append($("<div class='masterData-note'>").text(mappingView.otherKindCount + " columns of kind other, the links of step 4 among them"));
        }
        if (mappingView.leftOutColumnsKeys.length > 0) {
            var classMapping = cardState.classMapping;
            var unmappedTable = $("<table class='masterData-fields'>");
            mappingView.leftOutColumnsKeys.forEach(function (columnsKey) {
                var columnMapping = classMapping.columnMappings.find((candidateMapping) => candidateMapping.columns.join(", ") == columnsKey);
                unmappedTable.append(self.getMappingColumnRows(cardState, columnsKey, columnMapping));
            });
            var unmappedDetails = $("<details>").append($("<summary>").text(mappingView.leftOutColumnsKeys.length + " columns left out"), unmappedTable);
            unmappedDetails.prop("open", mappingView.leftOutColumnsKeys.indexOf(cardState.openedColumnsKey) > -1);
            columnsDiv.append(unmappedDetails);
        }
        return columnsDiv;
    };

    // what the data shows of a column, one value of each of its columns, and why the AI chose its options, a column left
    // out included
    self.getMappingColumnHelp = function (classMapping, columnsKey, columnMapping) {
        var getSampleText = function (evidence) {
            var hasSample = evidence && evidence.sampleValues.length > 0;
            var sampleText = hasSample ? '"' + String(evidence.sampleValues[0]).slice(0, self.exampleValueMaxLength) + '"' : "";
            return sampleText;
        };
        if (columnMapping) {
            var evidenceTexts = columnMapping.evidences.map((evidence) => evidence.column + ": " + self.getColumnEvidenceText(evidence));
            var sampleTexts = columnMapping.evidences.map(getSampleText);
            var mappedColumnHelp = { evidenceText: evidenceTexts.join("\n"), reason: columnMapping.reason, sampleText: sampleTexts.join(" + ") };
            return mappedColumnHelp;
        }
        var unmappedColumn = classMapping.unmappedColumns.find((candidateColumn) => candidateColumn.column == columnsKey);
        var columnHelp = {
            evidenceText: unmappedColumn ? self.getColumnEvidenceText(unmappedColumn.evidence) : "",
            reason: unmappedColumn ? unmappedColumn.reason : "",
            sampleText: unmappedColumn ? getSampleText(unmappedColumn.evidence) : "",
        };
        return columnHelp;
    };

    // the implicit classes in chips; one of this class opens its choices below the chips, one of another class names it
    self.getImplicitColumnChips = function (cardState, group) {
        var chipsDiv = $("<div>");
        var openedChooser = null;
        group.mappingColumns.forEach(function (mappingColumn) {
            var columnChip = $("<button type='button' class='masterData-optionChip'>").text(mappingColumn.columnsKey);
            if (mappingColumn.ownerClassLabel) {
                chipsDiv.append(columnChip.prop("disabled", true).attr("title", "chosen on the " + mappingColumn.ownerClassLabel + " card"));
                return;
            }
            var isOpened = cardState.openedColumnsKey == mappingColumn.columnsKey;
            columnChip.toggleClass("masterData-optionChipOpened", isOpened).attr("title", self.getMappingOptionText(mappingColumn.option, cardState.classMapping));
            columnChip.on("click", function () {
                cardState.openedColumnsKey = isOpened ? null : mappingColumn.columnsKey;
                self.renderMappingCard();
            });
            chipsDiv.append(columnChip);
            if (isOpened) {
                openedChooser = self.getMappingOptionChooser(cardState, mappingColumn.columnsKey, mappingColumn.columnMapping);
            }
        });
        if (openedChooser) {
            chipsDiv.append(openedChooser);
        }
        return chipsDiv;
    };

    // a column another class maps onto this one: what it gives, and the card where it is chosen
    self.getForeignColumnRow = function (cardState, mappingColumn) {
        var columnHelp = self.getMappingColumnHelp(cardState.classMapping, mappingColumn.columnsKey, mappingColumn.columnMapping);
        var columnChip = $("<span class='masterData-column'>")
            .css("background", Semantizer_Classes.getLegendItem("Column").color)
            .text(mappingColumn.columnsKey)
            .attr("title", columnHelp.evidenceText);
        var ownerButton = $("<button type='button' class='masterData-optionChip'>").text("on the " + Semantizer_Classes.getClassLabel(self.currentSource, mappingColumn.ownerClassLabel) + " card");
        ownerButton.on("click", function () {
            self.showMappingCard({ data: { type: "Class", label: mappingColumn.ownerClassLabel } });
        });
        var optionText = $("<span>").text(self.getMappingOptionName(mappingColumn.option) + " ");
        var foreignRow = $("<tr>").append($("<td class='masterData-fieldName'>").append(columnChip), $("<td>").append(optionText, ownerButton));
        return foreignRow;
    };

    // the row of a column, and below it its choices when it is open
    self.getMappingColumnRows = function (cardState, columnsKey, columnMapping) {
        var classMapping = cardState.classMapping;
        var columnHelp = self.getMappingColumnHelp(classMapping, columnsKey, columnMapping);
        var reason = columnHelp.reason;
        var columnChip = $("<span class='masterData-column'>").css("background", Semantizer_Classes.getLegendItem("Column").color).text(columnsKey).attr("title", columnHelp.evidenceText);
        var pickedOption = self.getPickedMappingOption(cardState, columnsKey, columnMapping);
        var isUserOption = Boolean(cardState.userOptionByColumns[columnsKey]);
        var optionChip = $("<button type='button' class='masterData-optionChip'>")
            .toggleClass("masterData-optionChipOpened", cardState.openedColumnsKey == columnsKey)
            .toggleClass("masterData-optionChipUser", isUserOption)
            .text(pickedOption ? self.getMappingOptionText(pickedOption, classMapping) : "unmapped")
            .attr("title", reason || "");
        optionChip.on("click", function () {
            cardState.openedColumnsKey = cardState.openedColumnsKey == columnsKey ? null : columnsKey;
            self.renderMappingCard();
        });
        var optionCell = $("<td>").append(optionChip);
        if (columnHelp.sampleText) {
            optionCell.append($("<div class='masterData-example'>").text("e.g. " + columnHelp.sampleText));
        }
        if (pickedOption && pickedOption.problem) {
            optionCell.append($("<div class='masterData-note'>").text(pickedOption.problem));
        }
        var columnRows = [$("<tr>").append($("<td class='masterData-fieldName'>").append(columnChip), optionCell)];
        if (cardState.openedColumnsKey == columnsKey) {
            columnRows.push($("<tr>").append($("<td colspan='2'>").append(self.getMappingOptionChooser(cardState, columnsKey, columnMapping))));
        }
        return columnRows;
    };

    // an option in one line: its property or kind, the other class it goes on, its range, its probability
    self.getMappingOptionText = function (option, classMapping) {
        var onClassText = option.onClass && option.onClass != classMapping.classLabel ? " on " + option.onClass : "";
        var rangeText = option.range ? " (" + option.range + ")" : "";
        var probabilityText = option.probability === null || option.probability === undefined ? ", by hand" : ", " + option.probability + "%";
        var optionText = self.getMappingOptionName(option) + onClassText + rangeText + probabilityText + (option.problem ? " ⚠" : "");
        return optionText;
    };

    // the options of the AI for a column, then Other: a property of the ontologies, a new property or another kind, its
    // range, date format and class set below once made
    self.getMappingOptionChooser = function (cardState, columnsKey, columnMapping) {
        var classMapping = cardState.classMapping;
        var chooserDiv = $("<div class='masterData-optionChooser'>");
        var aiOptions = columnMapping ? columnMapping.options : [];
        aiOptions.forEach(function (option, optionIndex) {
            var isSelected = !cardState.userOptionByColumns[columnsKey] && cardState.optionIndexByColumns[columnsKey] == optionIndex;
            var optionButton = $("<button type='button' class='masterData-option'>").toggleClass("masterData-selected", isSelected);
            var probabilityParts = [];
            if (option.probability !== null && option.probability !== undefined) {
                var probabilityFill = $("<div class='masterData-probabilityFill'>").css("width", option.probability + "%");
                probabilityParts.push(
                    $("<div class='masterData-probability'>").append($("<div class='masterData-probabilityBar'>").append(probabilityFill), $("<span>").text(option.probability + "%")),
                );
            }
            var onClassText = option.onClass != classMapping.classLabel ? ", on " + option.onClass : "";
            optionButton.append(
                $("<div class='masterData-optionTitle'>").append(
                    $("<span class='masterData-radio'>"),
                    $("<span>").text(self.getMappingOptionName(option) + onClassText),
                    $("<span class='masterData-badge'>").text(self.mappingKindLabels[option.kind]),
                    probabilityParts,
                ),
                Semantizer_Relations.getFieldsTable([
                    ["Range", option.range ? option.range + (option.dateFormat ? ", read as " + option.dateFormat : "") : null],
                    ["Gives", option.detail],
                ]),
            );
            if (option.problem) {
                optionButton.append($("<div class='masterData-note'>").text(option.problem));
            }
            optionButton.on("click", function () {
                delete cardState.userOptionByColumns[columnsKey];
                cardState.optionIndexByColumns[columnsKey] = optionIndex;
                self.renderMappingCard();
            });
            chooserDiv.append(optionButton);
        });
        chooserDiv.append(self.getMappingOtherDiv(cardState, columnsKey));
        return chooserDiv;
    };

    // Other: what the user picks becomes the option of the column, its range, date format and class then set here; under
    // each choice an example of what rows give
    self.getMappingOtherDiv = function (cardState, columnsKey) {
        var classMapping = cardState.classMapping;
        var classText = Semantizer_Classes.getClassLabel(self.currentSource, classMapping.classLabel);
        var getKindExample = function (kind) {
            var kindExample = $("<div class='masterData-example'>").text(self.mappingKindExamples[kind]);
            return kindExample;
        };
        var otherDiv = $("<div class='masterData-panel'>").append($("<div class='masterData-optionTitle'>").text("Something else: what should " + columnsKey + " become?"));
        var setUserOption = function (userOption) {
            userOption.onClass = classMapping.classLabel;
            cardState.userOptionByColumns[columnsKey] = userOption;
            self.renderMappingCard();
        };
        var propertySearch = $("<input type='text' placeholder='search a property of the ontologies'>").css("width", "100%");
        var propertyResults = $("<div>");
        var readSearchedText = function () {
            var typedText = propertySearch.val().trim();
            var searchedText = typedText.toLowerCase();
            return searchedText;
        };
        propertySearch.on("input", function () {
            var searchedText = readSearchedText();
            propertyResults.empty();
            if (searchedText.length < 2) {
                return;
            }
            self.loadMappingProperties(function (error, propertyByIri) {
                // the answer of a search typed over since
                if (readSearchedText() != searchedText) {
                    return;
                }
                if (error) {
                    return propertyResults.text(error);
                }
                propertyResults.empty();
                var matchingIris = Object.keys(propertyByIri).filter((propertyIri) => (propertyByIri[propertyIri].label + " " + propertyIri).toLowerCase().indexOf(searchedText) > -1);
                var shownIris = matchingIris.slice(0, self.propertySearchResultCount);
                shownIris.forEach(function (propertyIri) {
                    var property = propertyByIri[propertyIri];
                    var propertyText = Semantizer_Classes.getClassLabel(property.source, property.label) + (property.range ? " (" + property.range + ")" : "");
                    var propertyButton = $("<button type='button' class='masterData-optionChip'>").text(propertyText).attr("title", propertyIri);
                    propertyButton.on("click", function () {
                        setUserOption({ kind: "existingProperty", propertyIri: propertyIri, propertyLabel: property.label, propertySource: property.source, range: property.range || "xsd:string" });
                    });
                    propertyResults.append(propertyButton);
                });
            });
        });
        var newPropertyInput = $("<input type='text' placeholder='new property name' size='18'>");
        var newPropertyButton = $("<button type='button' class='masterData-optionChip'>").text("Create");
        newPropertyButton.on("click", function () {
            var newPropertyName = newPropertyInput.val().trim();
            if (!newPropertyName) {
                return;
            }
            setUserOption({ kind: "newProperty", newPropertyName: newPropertyName, range: "xsd:string" });
        });
        var kindButtons = self.mappingOtherKinds.map(function (kind) {
            var kindButton = $("<button type='button' class='masterData-otherKind'>").append($("<span>").text(self.mappingOtherKindLabels[kind]), getKindExample(kind));
            kindButton.on("click", function () {
                setUserOption({ kind: kind });
            });
            return kindButton;
        });
        var leaveOutButton = $("<button type='button' class='masterData-optionChip'>").text("Nothing, leave it out");
        leaveOutButton.on("click", function () {
            setUserOption({ kind: "unmapped" });
        });
        otherDiv.append(
            $("<div class='masterData-otherChoice'>").append(
                $("<b>").text("Keep it as a value of the " + classText),
                $("<div class='masterData-hint'>").text("text, a number or a date, through a property"),
                getKindExample("existingProperty"),
                propertySearch,
                propertyResults,
                $("<div>").append(newPropertyInput, " ", newPropertyButton),
            ),
            $("<div class='masterData-otherChoice'>").append(
                $("<b>").text("Make each value a node of its own"),
                $("<div class='masterData-hint'>").text("linked to the " + classText + ", work in progress"),
                kindButtons,
            ),
            $("<div class='masterData-otherChoice'>").append(leaveOutButton, getKindExample("unmapped")),
        );
        var userOption = cardState.userOptionByColumns[columnsKey];
        if (userOption) {
            otherDiv.append(self.getUserOptionFields(cardState, userOption));
        }
        return otherDiv;
    };

    // the class, range and date format of the option the user made, changeable before Apply
    self.getUserOptionFields = function (cardState, userOption) {
        var classMapping = cardState.classMapping;
        var rowClassLabels = [classMapping.classLabel].concat(classMapping.rowResources.map((rowResource) => rowResource.classLabel));
        var onClassSelect = $("<select>");
        rowClassLabels.forEach((rowClassLabel) => onClassSelect.append($("<option>").val(rowClassLabel).text(rowClassLabel)));
        onClassSelect.val(userOption.onClass).on("change", function () {
            userOption.onClass = onClassSelect.val();
            self.renderMappingCard();
        });
        var fields = [["On class", onClassSelect]];
        var isProperty = userOption.kind == "existingProperty" || userOption.kind == "newProperty";
        if (isProperty) {
            var rangeSelect = $("<select>");
            self.mappingRanges.forEach((range) => rangeSelect.append($("<option>").val(range).text(range)));
            // a range of the ontology outside the list stays as it is
            if (self.mappingRanges.indexOf(userOption.range) < 0) {
                rangeSelect.append($("<option>").val(userOption.range).text(userOption.range));
            }
            rangeSelect.val(userOption.range).on("change", function () {
                userOption.range = rangeSelect.val();
                self.renderMappingCard();
            });
            fields.push(["Range", rangeSelect]);
        }
        if (isProperty && userOption.range && userOption.range.indexOf("xsd:date") == 0) {
            var dateFormatSelect = $("<select>").append($("<option>").val("").text("as stored"));
            self.mappingDateFormats.forEach((dateFormat) => dateFormatSelect.append($("<option>").val(dateFormat).text(dateFormat)));
            dateFormatSelect.val(userOption.dateFormat || "").on("change", function () {
                userOption.dateFormat = dateFormatSelect.val() || null;
                self.renderMappingCard();
            });
            fields.push(["Date format", dateFormatSelect]);
        }
        var fieldsTable = $("<table class='masterData-fields'>");
        fields.forEach(function ([fieldName, fieldControl]) {
            fieldsTable.append($("<tr>").append($("<td class='masterData-fieldName'>").text(fieldName), $("<td>").append(fieldControl)));
        });
        return fieldsTable;
    };

    // the properties a column may take, read once per source
    self.loadMappingProperties = function (callback) {
        if (self.mappingProperties && self.mappingProperties.source == self.currentSource) {
            return callback(null, self.mappingProperties.propertyByIri);
        }
        var source = self.currentSource;
        $.ajax({
            type: "GET",
            url: Config.apiUrl + "/ai/semantizer/mappingProperties?" + new URLSearchParams({ source: source }).toString(),
            dataType: "json",
            success: function (result) {
                self.mappingProperties = { source: source, propertyByIri: result.propertyByIri };
                callback(null, result.propertyByIri);
            },
            error: function (error) {
                callback(AIColumnClassSuggestion.getErrorText(error));
            },
        });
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
            var findingRows = self.getAiFindingRows();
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
        if (self.currentMappingCard) {
            var savedClassMapping = guess.classMappings.find((classMapping) => classMapping.classLabel == self.currentMappingCard.classMapping.classLabel);
            if (!savedClassMapping) {
                return self.closeCard();
            }
            self.currentMappingCard = self.getMappingCardState(savedClassMapping);
            return self.renderMappingCard();
        }
        if (self.currentLinkCard) {
            var savedLink = (guess.links || []).find((candidateLink) => candidateLink.id == self.currentLinkCard.link.id);
            if (!savedLink) {
                return self.closeCard();
            }
            var arrowLinks = Object.values(Semantizer_Relations.linksByEdgeId).find((edgeLinks) => edgeLinks.indexOf(savedLink) > -1);
            self.currentLinkCard = { link: savedLink, edgeLinks: arrowLinks, assumption: self.currentLinkCard.assumption };
            return self.renderLinkCard();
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
        self.renderLinkCard();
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
