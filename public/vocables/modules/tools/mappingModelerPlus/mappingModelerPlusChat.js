import AIColumnClassSuggestion from "../aiMappingModeler/aiColumnClassSuggestion.js";
import ChatBotInterface from "../../shared/chatBotInterface.js";

// the conversation about the master data guess and the data of the database, under the graph
var MappingModelerPlusChat = (function () {
    var self = {};
    // the conversation as the chat route takes it
    self.messages = [];
    self.isWaitingForAnswer = false;
    // the question on its way, null when none waits for an answer; its events are read while it is the current one:
    // {
    //   abortController,        the Stop button and a reset cut the request with it
    //   context,                the body sent, saved with the conversation once answered
    //   liveTurn, liveText,     the turn the model is writing and its text so far, null before the first text
    //   hasAnswered,            the answer event came
    //   streamError,            the error event of the server, null without one
    //   isSourcePreparedAgain,  the question was already sent again after the source was prepared again, once at most
    // }
    self.currentRequest = null;
    self.toolCallsMessages = {
        run_sql: "Reading the database",
        search_upper_ontologies: "Searching the upper ontologies",
        get_upper_ontology_terms: "Reading upper ontology terms",
        change_guess: "Changing the guess",
    };
    // set at the first question, the conversation is saved under it after each answer
    self.conversationId = null;
    // the conversations store of the revision agents keeps these ones under their database id, one kind per chat
    // (conversationKinds in bin/AI/ontologyFromDb/revision/revisionConversations.js):
    //   "ontology"    sls-virtual-db-creator, revision of a generated ontology
    //   "mapping"     sls-virtual-db-creator, revision of its mappings
    //   "masterData"  this chat, every step of MappingModeler+ despite its name
    self.conversationKind = "masterData";

    self.mount = function () {
        self.hide();
        var chatActions = { send: self.send, stop: self.stopByUser, reset: self.reset, openHistory: self.openHistoryMenu };
        ChatBotInterface.mountUnderGraph(chatActions, function () {
            $("#chatBotInterface-input").attr("placeholder", "Ask about the master data, their classes, or the data of the database…");
            $(".chatBotInterface-hint").text("Enter to send, Shift+Enter for a new line. A query read in the database is shown as a table.");
        });
    };

    self.unmount = function () {
        self.stopRequest();
        ChatBotInterface.unmountUnderGraph();
    };

    // shown once the guess of a database is drawn, a new conversation for each database
    self.show = function () {
        ChatBotInterface.setShownUnderGraph(true);
        self.reset();
    };

    // the conversation belongs to the database it was about: another database starts a new one
    self.hide = function () {
        self.reset();
        ChatBotInterface.setShownUnderGraph(false);
    };

    // the answer on its way is dropped: it would land in the conversation that follows
    self.stopRequest = function () {
        ChatBotInterface.setWorking(false);
        if (!self.currentRequest) {
            return;
        }
        self.currentRequest.abortController.abort();
        self.currentRequest = null;
        self.isWaitingForAnswer = false;
        ChatBotInterface.setSendButtonStop(false);
    };

    // the question left unanswered goes out of the conversation, the model never saw an answer to it
    self.stopByUser = function () {
        var stoppedRequest = self.currentRequest;
        if (stoppedRequest && stoppedRequest.liveTurn) {
            stoppedRequest.liveTurn.remove();
        }
        self.stopRequest();
        self.messages.pop();
        ChatBotInterface.appendEntry($("<div class='chatBotInterface-turn-error'>").text("Stopped"));
    };

    self.reset = function () {
        self.stopRequest();
        self.messages = [];
        self.conversationId = null;
        ChatBotInterface.clearUnderGraph();
    };

    // resultTableEvent: { purpose, sql, columns, rows }, values of the database, never read as html
    self.showResultTable = function (resultTableEvent) {
        var resultTableTurn = $("<div class='chatBotInterface-turn-assistant'>");
        resultTableTurn.append($("<p>").text(resultTableEvent.purpose));
        var resultTable = $("<table class='masterData-evidenceTable'>");
        var headerCells = resultTableEvent.columns.map((column) => $("<th>").text(column));
        resultTable.append($("<tr>").append(headerCells));
        resultTableEvent.rows.forEach(function (resultRow) {
            var valueCells = resultRow.map((value) => $("<td>").text(value));
            resultTable.append($("<tr>").append(valueCells));
        });
        resultTableTurn.append($("<div class='masterData-evidence'>").append(resultTable));
        var sqlDetails = $("<details>").append($("<summary>").text("SQL"), $("<pre>").append($("<code>").text(resultTableEvent.sql)));
        resultTableTurn.append(sqlDetails);
        ChatBotInterface.appendEntry(resultTableTurn);
    };

    self.handleStreamEvent = function (streamEvent, requestState) {
        if (streamEvent.type == "textDelta") {
            return ChatBotInterface.writeLiveTurn(requestState, streamEvent.text);
        }
        // the text written before a query stays as it was streamed, the next turn writes below the table
        if (streamEvent.type == "toolCall" || streamEvent.type == "answer") {
            var streamedTurn = requestState.liveTurn;
            requestState.liveTurn = null;
            if (streamEvent.type == "answer" && streamedTurn) {
                streamedTurn.remove();
            }
        }
        if (streamEvent.type == "toolCall") {
            ChatBotInterface.setWorking(true, self.toolCallsMessages[streamEvent.name] || streamEvent.name);
        } else if (streamEvent.type == "toolResult") {
            if (streamEvent.isError) {
                var failedToolLine = $("<div class='chatBotInterface-tool-event'>").append($("<span class='chatBotInterface-tool-outcome-error'>").text(streamEvent.name + " " + streamEvent.outcome));
                ChatBotInterface.appendEntry(failedToolLine);
            }
            ChatBotInterface.setWorking(true, "Thinking");
        } else if (streamEvent.type == "guessChange") {
            ChatBotInterface.appendEntry($("<div class='chatBotInterface-version-event'>").text(streamEvent.summary));
            MappingModelerPlus.replaceGuess(streamEvent.guessKey, streamEvent.guess, streamEvent.nextGuesses);
        } else if (streamEvent.type == "resultTable") {
            self.showResultTable(streamEvent);
        } else if (streamEvent.type == "answer") {
            requestState.hasAnswered = true;
            // the tool calls of the answer go back to the model with the next question
            streamEvent.toolTurns.forEach((toolTurn) => self.messages.push(toolTurn));
            self.messages.push({ role: "assistant", content: streamEvent.text });
            ChatBotInterface.appendEntry(ChatBotInterface.assistantTurnHtml(streamEvent.text));
        } else if (streamEvent.type == "error") {
            requestState.streamError = streamEvent.error;
        }
    };

    self.send = function () {
        var inputElement = $("#chatBotInterface-input");
        var messageText = inputElement.val().trim();
        if (!messageText || self.isWaitingForAnswer) {
            return;
        }
        inputElement.val("");
        ChatBotInterface.growInput();
        ChatBotInterface.closeHistoryMenu();
        // not crypto.randomUUID: it exists in a secure context only, and a server may be reached over http
        if (!self.conversationId) {
            var randomDigits = Math.random().toString(36);
            self.conversationId = Date.now().toString(36) + "-" + randomDigits.substring(2);
        }
        self.messages.push({ role: "user", content: messageText });
        ChatBotInterface.openTranscriptUnderGraph();
        ChatBotInterface.appendEntry(ChatBotInterface.userTurnHtml(messageText, true));
        self.isWaitingForAnswer = true;
        ChatBotInterface.setSendButtonStop(true);
        ChatBotInterface.setWorking(true, "Thinking");
        var requestState = { hasAnswered: false, streamError: null, liveTurn: null, liveText: "", isSourcePreparedAgain: false, abortController: new AbortController() };
        self.currentRequest = requestState;
        var requestBody = MappingModelerPlus.getChatContext();
        requestBody.messages = self.messages;
        requestState.context = requestBody;
        var onStreamEvent = function (streamEvent) {
            // a request stopped by another database or a new conversation
            if (self.currentRequest !== requestState) {
                return;
            }
            self.handleStreamEvent(streamEvent, requestState);
        };
        var onStreamEnd = function (errorText, errorBody) {
            if (self.currentRequest !== requestState) {
                return;
            }
            // a restart of the server forgets the ontologies of the source: prepared again, the question goes again, once
            if (errorBody && errorBody.isSourceNotPrepared && !requestState.isSourcePreparedAgain) {
                requestState.isSourcePreparedAgain = true;
                ChatBotInterface.setWorking(true, "Preparing the ontologies of the source");
                return MappingModelerPlus.prepareSource(requestBody.databaseId, function (prepareError) {
                    if (self.currentRequest !== requestState) {
                        return;
                    }
                    if (prepareError) {
                        return onStreamEnd("the ontologies of the source are not prepared: " + prepareError);
                    }
                    self.postStream("/ai/mappingModelerPlus/chat", requestBody, requestState.abortController.signal, onStreamEvent, onStreamEnd);
                });
            }
            self.currentRequest = null;
            self.isWaitingForAnswer = false;
            ChatBotInterface.setSendButtonStop(false);
            ChatBotInterface.setWorking(false);
            var stopError = errorText || requestState.streamError || (requestState.hasAnswered ? null : "the conversation ended without an answer");
            if (!stopError) {
                return self.saveConversation(requestState.context);
            }
            if (requestState.liveTurn) {
                requestState.liveTurn.remove();
            }
            ChatBotInterface.appendEntry($("<div class='chatBotInterface-turn-error'>").text(stopError));
            // the unanswered message goes back to the input, to be sent again
            self.messages.pop();
            inputElement.val(messageText);
            ChatBotInterface.growInput();
        };
        self.postStream("/ai/mappingModelerPlus/chat", requestBody, requestState.abortController.signal, onStreamEvent, onStreamEnd);
    };

    // the tables of the answers are not kept, their text is
    self.saveConversation = function (chatContext) {
        var conversation = { conversationId: self.conversationId, kind: self.conversationKind, versionNames: [chatContext.databaseId], messages: self.messages };
        $.ajax({
            type: "POST",
            url: Config.apiUrl + "/ai/ontologyFromDb/conversations",
            data: JSON.stringify({ source: chatContext.source, conversation: conversation }),
            contentType: "application/json",
            dataType: "json",
            error: function (error) {
                UI.message("the conversation could not be saved: " + AIColumnClassSuggestion.getErrorText(error));
            },
        });
    };

    // the conversations about the database open, last updated first
    self.openHistoryMenu = function () {
        var chatContext = MappingModelerPlus.getChatContext();
        var query = { source: chatContext.source, kind: self.conversationKind, versionName: chatContext.databaseId };
        $.ajax({
            type: "GET",
            url: Config.apiUrl + "/ai/ontologyFromDb/conversations?" + $.param(query),
            dataType: "json",
            success: function (result) {
                var historyItems = result.conversations.map(function (conversation) {
                    var firstUserMessage = conversation.messages.find((message) => message.role == "user");
                    var historyItem = {
                        title: firstUserMessage ? firstUserMessage.content : "Conversation",
                        timeText: new Date(conversation.updatedAt).toLocaleString(),
                        isActive: conversation.conversationId == self.conversationId,
                        open: function () {
                            self.openConversation(conversation);
                        },
                    };
                    return historyItem;
                });
                ChatBotInterface.showHistoryMenu(historyItems);
            },
            error: function (error) {
                UI.message(AIColumnClassSuggestion.getErrorText(error));
            },
        });
    };

    // the conversation goes on where it stopped, its tables are not drawn again
    self.openConversation = function (conversation) {
        self.reset();
        self.conversationId = conversation.conversationId;
        self.messages = conversation.messages;
        ChatBotInterface.openTranscriptUnderGraph();
        conversation.messages.forEach(function (message) {
            // a tool turn holds content blocks, the page shows only the text of the questions and the answers
            if (typeof message.content != "string") {
                return;
            }
            if (message.role == "user") {
                return ChatBotInterface.appendEntry(ChatBotInterface.userTurnHtml(message.content, false));
            }
            ChatBotInterface.appendEntry(ChatBotInterface.assistantTurnHtml(message.content));
        });
    };

    // the route answers one JSON event per line; an error met before it started answers plain JSON
    self.postStream = function (route, requestBody, abortSignal, onStreamEvent, onStreamEnd) {
        fetch(Config.apiUrl + route, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(requestBody),
            signal: abortSignal,
        })
            .then(function (response) {
                if (!response.ok) {
                    return response.text().then(function (errorText) {
                        var errorMessage = errorText;
                        var errorBody = null;
                        // the route answers { error }, the request validation { errors: [...] }
                        try {
                            errorBody = JSON.parse(errorText);
                            errorMessage = errorBody.error || JSON.stringify(errorBody.errors);
                        } catch (_parseError) {
                            errorMessage = errorText;
                        }
                        onStreamEnd("could not start: " + errorMessage, errorBody);
                    });
                }
                return self.readStreamEvents(response.body.getReader(), new TextDecoder(), "", onStreamEvent, onStreamEnd);
            })
            .catch(function (error) {
                onStreamEnd(error.message);
            });
    };

    self.readStreamEvents = function (reader, decoder, pendingText, onStreamEvent, onStreamEnd) {
        return reader.read().then(function (chunk) {
            if (chunk.done) {
                return onStreamEnd(null);
            }
            var receivedText = pendingText + decoder.decode(chunk.value, { stream: true });
            var lines = receivedText.split("\n");
            // the last line may be cut in the middle, it waits for the next chunk
            var unfinishedLine = lines.pop();
            lines.forEach(function (line) {
                if (line) {
                    onStreamEvent(JSON.parse(line));
                }
            });
            return self.readStreamEvents(reader, decoder, unfinishedLine, onStreamEvent, onStreamEnd);
        });
    };

    return self;
})();

export default MappingModelerPlusChat;
window.MappingModelerPlusChat = MappingModelerPlusChat;
