import common from "./common.js";
import RenderMarkdown from "./renderMarkdown.js";

// the chat UI common to MappingModelerPlus and to the sls-virtual-db-creator and sls-chatbot plugins: the ids are
// fixed, one chat is on screen at a time; what a chat sends, and the state of its conversation, stay in the chat
var ChatBotInterface = (function () {
    var self = {};
    // absolute: a plugin loads it from its own path
    self.htmlUrl = "/vocables/modules/shared/html/chatBotInterface.html";
    self.maxInputHeightPx = 180;
    self.openedHeight = "300px";
    self.minResizedHeightPx = 140;
    self.historyMenuMarginPx = 8;
    self.unfoldedHeight = null;
    self.workingTimer = null;
    self.workingStartMs = null;
    self.sendIconHtml = null;
    self.isSendButtonStop = false;
    self.stopIconHtml = '<svg class="chatBotInterface-icon chatBotInterface-icon-filled" viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2" /></svg>';

    /**
     * @param {string} containerSelector
     * @param {{send: function, stop?: function, reset: function, openHistory: function, fold?: function}} chatActions - stop: needed by a chat that calls setSendButtonStop;
     *   fold(isFolded): told after the fold button folded or unfolded the conversation
     * @param {function} callback
     */
    self.load = function (containerSelector, chatActions, callback) {
        // Lineage leaves the lateral panel, and the chat bot in it, to the next tool: the ids would find that one first
        $("#chatBotInterface-panel").remove();
        $(containerSelector).load(self.htmlUrl, function () {
            self.sendIconHtml = $("#chatBotInterface-sendButton").html();
            self.isSendButtonStop = false;
            $("#chatBotInterface-sendButton").on("click", function () {
                if (self.isSendButtonStop) {
                    return chatActions.stop();
                }
                chatActions.send();
            });
            $("#chatBotInterface-input").on("input", self.growInput);
            $("#chatBotInterface-input").on("keydown", function (keyEvent) {
                if (keyEvent.key == "Enter" && !keyEvent.shiftKey) {
                    keyEvent.preventDefault();
                    chatActions.send();
                }
            });
            $("#chatBotInterface-resetButton").on("click", chatActions.reset);
            $("#chatBotInterface-foldButton").on("click", function () {
                var isFolded = !$("#chatBotInterface-panel").hasClass("chatBotInterface-collapsed");
                self.setFolded(isFolded);
                if (chatActions.fold) {
                    chatActions.fold(isFolded);
                }
            });
            $("#chatBotInterface-historyButton").on("click", function (clickEvent) {
                clickEvent.stopPropagation();
                if (!$("#chatBotInterface-historyMenu").hasClass("chatBotInterface-history-menu-hidden")) {
                    return self.closeHistoryMenu();
                }
                chatActions.openHistory();
            });
            $("#chatBotInterface-historyMenu").on("click", function (clickEvent) {
                clickEvent.stopPropagation();
            });
            // namespaced: a chat mounted again replaces the handler instead of piling another one on document
            $(document).off("click.chatBotInterface").on("click.chatBotInterface", self.closeHistoryMenu);
            $("#chatBotInterface-thread").on("click", ".chatBotInterface-copy-button", function () {
                self.copyText($(this).attr("data-answer-text"));
            });
            $("#chatBotInterface-thread").on("click", ".chatBotInterface-copy-code-button", function () {
                self.copyText($(this).closest(".chatBotInterface-code-block").find("pre").text());
            });
            if (callback) {
                callback();
            }
        });
    };

    // graphDiv is shared with the other tools: it is wrapped in a column while the chat is open, unwrapped by unmountUnderGraph
    self.mountUnderGraph = function (chatActions, callback) {
        if ($("#chatBotInterface-graphColumn").length > 0) {
            return;
        }
        $("#graphDiv").wrap("<div id='chatBotInterface-graphColumn' style='display: flex; flex-direction: column; height: 100%'></div>");
        $("#graphDiv").css({ flex: "1", "min-height": "0", height: "auto" });
        $("#chatBotInterface-graphColumn").append("<div id='chatBotInterface-belowGraph' style='display: none; min-height: 0; padding-top: 6px; box-sizing: border-box'></div>");
        self.load("#chatBotInterface-belowGraph", chatActions, function () {
            $("#chatBotInterface-panel").addClass("chatBotInterface-composerOnly");
            $("#chatBotInterface-belowGraph").resizable({
                handles: "n",
                minHeight: self.minResizedHeightPx,
                resize: function (_event, resizeState) {
                    // a north handle moves the top, the chat stays in the column flow and the graph shrinks instead
                    resizeState.element.css("top", 0);
                },
            });
            self.setResizable(false);
            if (callback) {
                callback();
            }
        });
    };

    self.unmountUnderGraph = function () {
        self.setWorking(false);
        $(document).off("click.chatBotInterface");
        if ($("#chatBotInterface-graphColumn").length == 0) {
            return;
        }
        $("#chatBotInterface-belowGraph").remove();
        $("#graphDiv").css({ flex: "", "min-height": "", height: "100%" });
        $("#graphDiv").unwrap();
    };

    self.setShownUnderGraph = function (isShown) {
        $("#chatBotInterface-belowGraph").css("display", isShown ? "block" : "none");
    };

    // back to the composer alone, its north handle off until a conversation opens it
    self.clearUnderGraph = function () {
        self.closeHistoryMenu();
        self.setFolded(false);
        $("#chatBotInterface-thread").empty();
        $("#chatBotInterface-panel").addClass("chatBotInterface-composerOnly");
        $("#chatBotInterface-belowGraph").css("height", "auto");
        self.setResizable(false);
    };

    self.openTranscriptUnderGraph = function () {
        if (!$("#chatBotInterface-panel").hasClass("chatBotInterface-composerOnly")) {
            return;
        }
        $("#chatBotInterface-panel").removeClass("chatBotInterface-composerOnly");
        $("#chatBotInterface-belowGraph").css("height", self.openedHeight);
        self.setResizable(true);
    };

    // the html may still be loading when a chat opens a conversation
    self.setResizable = function (isResizable) {
        if ($("#chatBotInterface-belowGraph").resizable("instance")) {
            $("#chatBotInterface-belowGraph").resizable(isResizable ? "enable" : "disable");
        }
    };

    // the height a host or a drag gave the container is put aside while folded, the composer alone would float in it
    self.setFolded = function (isFolded) {
        var panel = $("#chatBotInterface-panel");
        if (panel.length == 0 || panel.hasClass("chatBotInterface-collapsed") == isFolded) {
            return;
        }
        var container = panel.parent();
        if (isFolded) {
            self.unfoldedHeight = container[0].style.height;
            container.css("height", "");
        } else {
            container.css("height", self.unfoldedHeight);
        }
        panel.toggleClass("chatBotInterface-collapsed", isFolded);
        var foldTitle = isFolded ? "Unfold the conversation" : "Fold the conversation";
        $("#chatBotInterface-foldButton").attr({ title: foldTitle, "aria-label": foldTitle, "aria-expanded": String(!isFolded) });
    };

    self.growInput = function () {
        var inputElement = document.getElementById("chatBotInterface-input");
        if (!inputElement) {
            return;
        }
        inputElement.style.height = "auto";
        inputElement.style.height = Math.min(inputElement.scrollHeight, self.maxInputHeightPx) + "px";
    };

    self.setSendButtonStop = function (isStop) {
        self.isSendButtonStop = isStop;
        var buttonTitle = isStop ? "Stop the answer" : "Send";
        $("#chatBotInterface-sendButton")
            .html(isStop ? self.stopIconHtml : self.sendIconHtml)
            .attr({ title: buttonTitle, "aria-label": buttonTitle });
    };

    self.appendEntry = function (entry) {
        $("#chatBotInterface-thread").append(entry);
        // the working row stays the last line of the thread
        $("#chatBotInterface-working").appendTo("#chatBotInterface-thread");
        var transcript = $("#chatBotInterface-transcript");
        transcript.scrollTop(transcript[0].scrollHeight);
    };

    /**
     * The row saying what the agent does and for how long: a run takes tens of seconds, most of them with nothing to print.
     * @param {boolean} isWorking
     * @param {string} [workingStep] - in bold
     * @param {string} [workingDetail] - a tool name, beside the step
     */
    self.setWorking = function (isWorking, workingStep, workingDetail) {
        if (!isWorking) {
            clearInterval(self.workingTimer);
            $("#chatBotInterface-working").remove();
            return;
        }
        if ($("#chatBotInterface-working").length == 0) {
            self.workingStartMs = Date.now();
            self.appendEntry(
                "<div id='chatBotInterface-working' class='chatBotInterface-working'><div class='chatBotInterface-working-spinner'></div>" +
                    "<div class='chatBotInterface-working-label'><span class='chatBotInterface-working-step'></span> <span class='chatBotInterface-working-detail'></span></div>" +
                    "<div class='chatBotInterface-working-elapsed'>0 s</div></div>",
            );
            clearInterval(self.workingTimer);
            self.workingTimer = setInterval(function () {
                $("#chatBotInterface-working .chatBotInterface-working-elapsed").text(Math.round((Date.now() - self.workingStartMs) / 1000) + " s");
            }, 1000);
        }
        var workingRow = $("#chatBotInterface-working").appendTo("#chatBotInterface-thread");
        workingRow.find(".chatBotInterface-working-step").text(workingStep);
        workingRow.find(".chatBotInterface-working-detail").text(workingDetail || "");
    };

    // requestState: { liveTurn, liveText } of the request on its way, the turn the model is writing
    self.writeLiveTurn = function (requestState, textDelta) {
        if (!requestState.liveTurn) {
            requestState.liveText = "";
            requestState.liveTurn = $("<div class='chatBotInterface-turn-assistant'>");
            self.appendEntry(requestState.liveTurn);
        }
        requestState.liveText += textDelta;
        requestState.liveTurn.html(RenderMarkdown.render(requestState.liveText));
        self.setWorking(true, "Writing");
        var transcript = $("#chatBotInterface-transcript");
        transcript.scrollTop(transcript[0].scrollHeight);
    };

    // a conversation opened again from its messages has no time of sending
    self.userTurnHtml = function (userText, isTimed) {
        var timeHtml = "";
        if (isTimed) {
            var now = new Date();
            timeHtml = "<div class='chatBotInterface-time'>" + String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0") + "</div>";
        }
        var userTurnHtml = timeHtml + "<div class='chatBotInterface-turn-user'>" + RenderMarkdown.escapeHtml(userText) + "</div>";
        return userTurnHtml;
    };

    // the copy button carries the Markdown: the rendered HTML is not what the user copies out
    self.assistantTurnHtml = function (answerText) {
        var assistantTurnHtml =
            "<div class='chatBotInterface-turn-assistant'>" +
            RenderMarkdown.render(answerText) +
            "</div><div class='chatBotInterface-turn-actions'><button class='chatBotInterface-icon-button chatBotInterface-copy-button' data-answer-text=\"" +
            RenderMarkdown.escapeHtml(answerText) +
            "\" title='Copy the answer'>" +
            RenderMarkdown.copyIconSvg +
            "Copy</button></div>";
        return assistantTurnHtml;
    };

    self.copyText = function (copiedText) {
        common.copyTextToClipboard(copiedText, function (copyError) {
            UI.message(copyError ? "copy failed" : "copied", true);
        });
    };

    /**
     * The last Config.chatHistoryLength conversations, opened above the history button.
     * @param {{title: string, timeText: string, isActive: boolean, open: function}[]} historyItems - last updated first
     */
    self.showHistoryMenu = function (historyItems) {
        var historyMenu = $("#chatBotInterface-historyMenu");
        historyMenu.empty();
        var lastHistoryItems = historyItems.slice(0, Config.chatHistoryLength);
        if (lastHistoryItems.length == 0) {
            historyMenu.append("<div class='chatBotInterface-history-empty'>No conversation yet.</div>");
        }
        lastHistoryItems.forEach(function (historyItem) {
            var historyItemElement = $("<div class='chatBotInterface-history-item'>").toggleClass("chatBotInterface-history-item-active", historyItem.isActive).attr("title", historyItem.title);
            historyItemElement.append($("<span class='chatBotInterface-history-item-title'>").text(historyItem.title));
            historyItemElement.append($("<span class='chatBotInterface-history-item-time'>").text(historyItem.timeText));
            historyItemElement.on("click", historyItem.open);
            historyMenu.append(historyItemElement);
        });
        // fixed: the panel clips what overflows it
        var buttonRect = $("#chatBotInterface-historyButton")[0].getBoundingClientRect();
        var menuLeft = Math.max(self.historyMenuMarginPx, Math.min(buttonRect.right - historyMenu.outerWidth(), window.innerWidth - historyMenu.outerWidth() - self.historyMenuMarginPx));
        historyMenu.css({ left: menuLeft, bottom: window.innerHeight - buttonRect.top + self.historyMenuMarginPx });
        historyMenu.removeClass("chatBotInterface-history-menu-hidden");
    };

    self.closeHistoryMenu = function () {
        $("#chatBotInterface-historyMenu").addClass("chatBotInterface-history-menu-hidden");
    };

    return self;
})();

export default ChatBotInterface;
window.ChatBotInterface = ChatBotInterface;
