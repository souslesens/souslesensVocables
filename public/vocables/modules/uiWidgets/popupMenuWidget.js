var PopupMenuWidget = (function () {
    var self = {};
    self.initAndShow = function (html, popupDivId, options) {
        if (!options) {
            options = {};
        }
        var e = window.event;
        event.stopPropagation();

        $("#" + popupDivId).html(html);

        var point = { x: e.clientX, y: e.clientY };
        if (options.position && options.position == "Bottom") {
            point.y += 200;
        }
        //  var point={x:100,y:100}
        if (options.Button) {
            PopupMenuWidget.showPopup(point, popupDivId, options);
            $(options.Button).on("mouseleave", function () {
                PopupMenuWidget.hidePopup(popupDivId);
            });
        } else {
            PopupMenuWidget.showPopup(point, popupDivId);
            var clickedButton = $(e.currentTarget);

            $("#" + popupDivId)
                .off("mouseleave.popupMenu")
                .on("mouseleave.popupMenu", function (event) {
                    var toEl = event.toElement || event.relatedTarget;
                    if (toEl && ($(toEl).is(clickedButton) || $(toEl).closest(clickedButton).length)) {
                        return;
                    }
                    PopupMenuWidget.hidePopup(popupDivId);
                    $("#" + popupDivId).off("mouseleave.popupMenu");
                });

            setTimeout(function () {
                $(document)
                    .off("mousedown.popupMenuDismiss")
                    .on("mousedown.popupMenuDismiss", function (evt) {
                        if (!$(evt.target).closest("#" + popupDivId).length) {
                            PopupMenuWidget.hidePopup(popupDivId);
                            $(document).off("mousedown.popupMenuDismiss");
                        }
                    });
            }, 0);
        }
    };

    self.showPopup = function (point, popupDiv, options) {
        if (!options) {
            options = {};
        }
        if (!popupDiv) {
            popupDiv = "popupDiv";
        }
        if (options.Button) {
            var btnRect = options.Button.getBoundingClientRect ? options.Button.getBoundingClientRect() : $(options.Button)[0].getBoundingClientRect();
            point.x = btnRect.right + 13;
            point.y = btnRect.top - $(options.Button).height() - 13;
        }
        $("#" + popupDiv).addClass("popupMenuWidgetDiv");
        $("#" + popupDiv).css("display", "flex");
        var popupH = Math.min(300, $("#" + popupDiv).height());
        var popupW = Math.min(200, $("#" + popupDiv).width());
        var screenHeight = $(window).height();
        var screenWidth = $(window).width();
        var distanceToWindowH = screenHeight - point.y;
        var distanceToWindowW = screenWidth - point.x;
        if (distanceToWindowH >= popupH) {
            $("#" + popupDiv).css("top", point.y);
        } else {
            $("#" + popupDiv).css("top", point.y - popupH);
        }
        if (distanceToWindowW >= popupW) {
            $("#" + popupDiv).css("left", point.x);
        } else {
            $("#" + popupDiv).css("left", point.x - popupW);
        }
        // options.delayPopupOnMouseLeave, in ms: the mouse leaving the popup, or the element that opened it as its caller
        // tells with closePopupOnMouseLeave, closes the popup only that long after, time to travel between them
        var popupElement = $("#" + popupDiv);
        popupElement.off(".popupMenuDelayedClose");
        if (!options.delayPopupOnMouseLeave) {
            popupElement.removeData("delayPopupOnMouseLeave");
            return;
        }
        popupElement.data("delayPopupOnMouseLeave", options.delayPopupOnMouseLeave);
        popupElement.on("mouseenter.popupMenuDelayedClose", function () {
            self.cancelPopupCloseOnMouseLeave(popupDiv);
        });
        popupElement.on("mouseleave.popupMenuDelayedClose", function () {
            self.closePopupOnMouseLeave(popupDiv);
        });
    };

    // at once without delayPopupOnMouseLeave; a close already pending is not pushed back, so that the mouse moving on still
    // closes the popup
    self.closePopupOnMouseLeave = function (popupDiv) {
        var popupElement = $("#" + popupDiv);
        var delayPopupOnMouseLeave = popupElement.data("delayPopupOnMouseLeave");
        if (!delayPopupOnMouseLeave) {
            return self.hidePopup(popupDiv);
        }
        if (popupElement.data("pendingCloseOnMouseLeave")) {
            return;
        }
        var pendingClose = setTimeout(function () {
            self.hidePopup(popupDiv);
        }, delayPopupOnMouseLeave);
        popupElement.data("pendingCloseOnMouseLeave", pendingClose);
    };

    self.cancelPopupCloseOnMouseLeave = function (popupDiv) {
        var popupElement = $("#" + popupDiv);
        clearTimeout(popupElement.data("pendingCloseOnMouseLeave"));
        popupElement.removeData("pendingCloseOnMouseLeave");
    };
    self.hidePopup = function (popupDiv) {
        if (self.blockHidePopup) {
            return (self.blockHidePopup = false);
        } //one shot
        if (!popupDiv) {
            popupDiv = "popupMenuWidgetDiv";
        }
        self.cancelPopupCloseOnMouseLeave(popupDiv);
        $(document).off("mousedown.popupMenuDismiss");
        $("#" + popupDiv).off("mouseleave.popupMenu");
        $("#" + popupDiv).css("display", "none");
    };

    return self;
})();

export default PopupMenuWidget;
window.PopupMenuWidget = PopupMenuWidget;
