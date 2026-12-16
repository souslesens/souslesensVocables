import VisjsGraphClass from "../../graph/VisjsGraphClass.js";
import CommonBotFunctions from "../../bots/_commonBotFunctions.js";
import SemantizerChat from "./semantizerChat.js";
import AIMappingBuild from "./aiMappingBuild.js";

/**
 * Step 4 of Semantizer: the graph of the relations between the classes of steps 1 to 3, under the superclasses still open.
 * @module Semantizer_Relations
 */
var Semantizer_Relations = (function () {
    var self = {};

    // step 4: the links each edge of the links graph draws
    self.linksByEdgeId = {};
    self.linkNodeIdByLabel = {};
    // the arrows of the links graph with their full label, the class node each node of a tree belongs to, and the class
    // whose links are shown
    self.linkArrows = [];
    self.linkClassNodeIdByNodeId = {};
    self.highlightedLinkClassNodeId = null;
    self.colorByAssumptionKey = {};
    // the legend keys of each node of the links graph, for a legend of what is shown
    self.linkLegendKeysByNodeId = {};
    self.linkArrowStyle = { color: "#409304", fadedColor: "#b9d6a4", vagueColor: "#9e9e9e", decidedWidth: 3, proposedWidth: 1.5, oppositeRoundness: 0.2, labelBackground: "rgba(255,255,255,0.9)" };
    self.linkRingPositionByNodeId = {};
    // the superclass decided for each class drawn on the links graph, by class label: the options assuming another one drop out
    self.decidedSuperClassByClass = {};
    self.superClassOptionsByClass = {};
    self.superClassMenuClass = null;
    // a focused class moves the classes it reaches away until no labels overlap, the circle growing by a factor a few
    // times at most
    self.linkLabelSpread = { growthFactor: 1.3, maxAttempts: 6, pointStep: 8, tangentHalfSpan: 0.05 };
    // in canvas pixels, scaled with the zoom as the subclass button of KGquery_graph
    self.superClassButtonSize = 20;
    // between the label and its superclass button, and between the button and the border of the box
    self.superClassButtonGap = 5;

    // the explanation panel of the links step: the classes of steps 1 to 3 with their superclasses, the links between them
    self.showLinksExplanation = function (explanation) {
        explanation.prepend(
            $("<div class='masterData-note'>").append(
                $("<div>").text("- Click a class: it alone with its relations"),
                $("<div>").text("- Click outside: all classes again"),
                $("<div>").text("- Click a relation: its card"),
                $("<div>").text("- Right click a relation: change its property, remove it"),
                $("<div>").text("- Thick arrow: property chosen"),
            ),
        );
        explanation.append($("<div>").append($("<b>").text("Domain: "), $("<span>").text(Semantizer.decidedSemantizer.masterDataGuess.domain)));
        var classesWithoutTables = (Semantizer.decidedSemantizer.eventsGuess || {}).classesWithoutTables || [];
        if (classesWithoutTables.length > 0) {
            explanation.append($("<div class='masterData-note'>").text("No table of the database was found for " + classesWithoutTables.join(", ") + ": no relation reaches them."));
        }
        $("#semantizer_explanation").empty().append(explanation);
        Semantizer_Classes.drawGuessGraph();
        SemantizerChat.show();
    };

    // one node per class of steps 1 to 3, keyed by the class label the links of the server name, its decided superclass
    // under its label, on rings around the center (placeLinkClasses). The links between two classes under one superclass
    // assumption are one arrow, shown with its label when its class is clicked (highlightLinkClass): two classes get one
    // arrow per superclass one of them may still take. Its line tells its key
    self.drawLinksGraph = function () {
        var linkKeyDashes = { declared: false, ai: [8, 6], row: [2, 5] };
        // an arrow joining links on several kinds of key is drawn with the first kind of this order among them
        var linkKeyKindOrder = ["declared", "ai", "row"];
        // the orchestration classes join the other classes: they sit at the center, the master data around them, the core reference data
        // outside
        var linkRingOrder = ["eventsGuess", "masterDataGuess", "coreReferenceDataGuess"];
        var classLegendItem = Semantizer_Classes.getLegendItem("Class");
        var linkClasses = [];
        self.linkNodeIdByLabel = {};
        self.linksByEdgeId = {};
        Semantizer.entryByNodeId = {};
        self.decidedSuperClassByClass = {};
        self.superClassOptionsByClass = {};
        ["masterDataGuess", "coreReferenceDataGuess", "eventsGuess"].forEach(function (guessKey) {
            var stepGuess = Semantizer.decidedSemantizer[guessKey];
            if (!stepGuess) {
                return;
            }
            Semantizer.getGuessEntries(stepGuess).forEach(function (guessEntry) {
                var classification = Semantizer_Classes.getDecidedClassification(guessEntry, stepGuess);
                var classLabel = Semantizer_Classes.getDecidedClassLabel(guessEntry, stepGuess);
                // several entries may be taken as the same class: one tree
                if (self.linkNodeIdByLabel[classLabel]) {
                    return;
                }
                self.linkNodeIdByLabel[classLabel] = "class|" + classLabel;
                var parentOptions = classification.parentOptions || [];
                var decidedParent = guessEntry.decision ? parentOptions.find((parentOption) => parentOption.parentId == guessEntry.decision.superClassId) : null;
                if (decidedParent) {
                    self.decidedSuperClassByClass[classLabel] = decidedParent.parentLabel;
                }
                if (parentOptions.length > 0) {
                    var sortedParentOptions = parentOptions.slice();
                    sortedParentOptions.sort((parentA, parentB) => parentB.probability - parentA.probability || parentA.parentLabel.localeCompare(parentB.parentLabel));
                    self.superClassOptionsByClass[classLabel] = sortedParentOptions;
                }
                var nodeLabel = Semantizer_Classes.getClassLabel(classification.classKind == "existingClass" ? classification.classSource : Semantizer.currentSource, classLabel);
                linkClasses.push({
                    label: classLabel,
                    nodeLabel: decidedParent ? nodeLabel + "\nis a " + Semantizer_Classes.getClassLabel(decidedParent.parentSource, decidedParent.parentLabel) : nodeLabel,
                    isEvent: guessKey == "eventsGuess",
                    guessKey: guessKey,
                    ringRank: linkRingOrder.indexOf(guessKey),
                    // an entry left open until the links is undecided
                    isDecided: Boolean(guessEntry.decision) && !guessEntry.decision.isLeftToLinks,
                    definition: guessEntry.definition,
                });
            });
        });
        var links = (Semantizer.currentGuess.links || []).filter((link) => self.linkNodeIdByLabel[link.fromClass] && self.linkNodeIdByLabel[link.toClass]);
        var positionByClass = self.placeLinkClasses(linkClasses, links);

        var nodes = [];
        var edges = [];
        self.linkClassNodeIdByNodeId = {};
        self.linkLegendKeysByNodeId = {};
        linkClasses.forEach(function (linkClass) {
            var classNodeId = self.linkNodeIdByLabel[linkClass.label];
            self.linkClassNodeIdByNodeId[classNodeId] = classNodeId;
            var classKindKey = linkClass.isEvent ? "orchestrationClass" : linkClass.guessKey;
            self.linkLegendKeysByNodeId[classNodeId] = linkClass.isDecided ? [classKindKey] : [classKindKey, "undecidedClass"];
            var classPosition = positionByClass[linkClass.label];
            nodes.push({
                id: classNodeId,
                label: linkClass.nodeLabel,
                shape: classLegendItem.shape,
                color: Semantizer_Classes.classKindColors[linkClass.guessKey],
                x: classPosition.x,
                y: classPosition.y,
                borderWidth: linkClass.isEvent ? 3 : 1,
                // room for the superclass button right of the label, as the subclass button of KGquery_graph
                widthConstraint: self.superClassOptionsByClass[linkClass.label]
                    ? { minimum: self.getLabelWidth(linkClass.nodeLabel) + 2 * (self.superClassButtonGap + self.superClassButtonSize) }
                    : undefined,
                shapeProperties: { borderDashes: linkClass.isDecided ? false : [4, 4] },
                data: { id: classNodeId, label: linkClass.nodeLabel, type: "Class" },
                title: linkClass.definition,
            });
        });

        self.linkRingPositionByNodeId = {};
        nodes.forEach((node) => (self.linkRingPositionByNodeId[node.id] = { x: node.x, y: node.y }));

        // the links between the same two classes under the same superclass assumption make one arrow, labelled with its best
        // option and the number of its links; the arrows joining the same two classes, either way, each bend their own way
        var arrowIndex = { linkArrowById: {}, arrowIdsByClassPair: {} };
        links.forEach(function (link) {
            var decidedOption = link.decision ? (link.propertyOptions || []).find((option) => option.propertyIri == link.decision.propertyIri) : null;
            if (decidedOption) {
                return self.addLinkToArrow(arrowIndex, { link: link, option: decidedOption, assumption: self.getOpenAssumption(decidedOption), isDecided: true, isVague: false });
            }
            if (self.isLinkVague(link)) {
                return self.addLinkToArrow(arrowIndex, { link: link, option: null, assumption: null, isDecided: false, isVague: true });
            }
            var shownPossibilities = self.getShownLinkPossibilities(link);
            shownPossibilities.forEach((possibility) =>
                self.addLinkToArrow(arrowIndex, { link: link, option: possibility.option, assumption: possibility.assumption, isDecided: false, isVague: false }),
            );
        });
        self.linkArrows = Object.values(arrowIndex.linkArrowById);
        // several keys joining the same two classes may carry different relations: their arrows name their tables
        var linkCountByClassPair = {};
        links.forEach(function (link) {
            var classPair = [link.fromClass, link.toClass];
            classPair.sort();
            var classPairKey = classPair.join(">");
            linkCountByClassPair[classPairKey] = (linkCountByClassPair[classPairKey] || 0) + 1;
        });
        self.linkArrows.forEach(function (linkArrow) {
            var arrowLinks = self.linksByEdgeId[linkArrow.id];
            var labelOption = linkArrow.decidedOption || linkArrow.bestOption;
            var probabilityText = labelOption && !linkArrow.decidedOption ? " " + labelOption.probability + "%" : "";
            var proposalText = linkArrow.isVague ? "related to" : "no proposal";
            // a superclass still open names its arrow, its properties listed on hover
            var isOpenSuperClassArrow = Boolean(linkArrow.assumption) && !linkArrow.decidedOption;
            var propertyText = labelOption ? labelOption.propertyLabel + probabilityText : proposalText;
            if (isOpenSuperClassArrow) {
                propertyText = linkArrow.assumption.superClass;
            }
            var superClassText = linkArrow.assumption && !isOpenSuperClassArrow ? " (" + linkArrow.assumption.superClass + ")" : "";
            var classPair = [arrowLinks[0].fromClass, arrowLinks[0].toClass];
            classPair.sort();
            var isSharedClassPair = arrowLinks.length == 1 && linkCountByClassPair[classPair.join(">")] > 1;
            var isAgainstKey = linkArrow.from != self.linkNodeIdByLabel[arrowLinks[0].fromClass];
            var tablesText = isSharedClassPair ? "\n" + self.getLinkTablesText(arrowLinks[0], isAgainstKey) : "";
            linkArrow.label = propertyText + superClassText + (arrowLinks.length > 1 ? ", " + arrowLinks.length + " relations" : "") + tablesText;
            var keyKind = linkKeyKindOrder.find((orderedKeyKind) => linkArrow.keyKinds.indexOf(orderedKeyKind) > -1);
            linkArrow.keyKind = keyKind;
            edges.push({
                id: linkArrow.id,
                from: linkArrow.from,
                to: linkArrow.to,
                label: "",
                dashes: linkKeyDashes[keyKind],
                width: linkArrow.isEveryLinkDecided ? self.linkArrowStyle.decidedWidth : self.linkArrowStyle.proposedWidth,
                color: self.linkArrowStyle.fadedColor,
                arrows: { to: { enabled: true, type: "arrow" } },
                // the arrows of one pair of classes bend apart, each a little more than the one before
                smooth: linkArrow.pairArrowIds.length > 1 ? { type: "curvedCW", roundness: self.linkArrowStyle.oppositeRoundness * (linkArrow.pairArrowIds.indexOf(linkArrow.id) + 1) } : false,
                // along its line: the labels of the arrows of one pair of classes lie side by side, as their curves
                font: { color: self.linkArrowStyle.color, background: self.linkArrowStyle.labelBackground, align: "middle" },
                data: { id: linkArrow.id },
            });
        });
        if (Semantizer.guessGraph && Semantizer.guessGraph.network) {
            Semantizer.guessGraph.network.destroy();
        }
        var graphOptions = {
            visjsOptions: { physics: { enabled: false }, interaction: { hover: true } },
            onclickFn: Semantizer_RelationCard.showLinksCard,
            onRightClickFn: Semantizer_GraphPopupMenu.showGraphPopupMenu,
        };
        var guessGraph = new VisjsGraphClass(Semantizer.graphDivId, { nodes: nodes, edges: edges }, graphOptions);
        Semantizer.guessGraph = guessGraph;
        self.hideLinkArrowPopup();
        guessGraph.draw(function () {
            if (Semantizer.guessGraph != guessGraph) {
                return;
            }
            self.addSuperClassButtons();
            // vis hovers an arrow only on its line, never on its label
            $(guessGraph.network.canvas.frame.canvas).on("mousemove", function (event) {
                var hoveredArrowId = self.getShownLinkArrowAt({ x: event.offsetX, y: event.offsetY });
                var hoveredArrow = self.linkArrows.find((linkArrow) => linkArrow.id == hoveredArrowId);
                // a green arrow, both classes decided, is chosen by a click
                if (!hoveredArrow || !hoveredArrow.assumption) {
                    return self.scheduleLinkArrowPopupHide();
                }
                self.keepLinkArrowPopup();
                if (hoveredArrowId != self.linkArrowPopupArrowId) {
                    self.showLinkArrowPopup(hoveredArrowId, event);
                }
            });
            $(guessGraph.network.canvas.frame.canvas).on("mouseleave", self.scheduleLinkArrowPopupHide);
        });
        // a redraw after a choice keeps the links of the class shown: focused now, before draw calls back once drawn, so
        // that the whole graph never shows in between
        var classNodeId = self.linkClassNodeIdByNodeId[self.highlightedLinkClassNodeId] || null;
        self.highlightLinkClass(classNodeId, true);
    };

    self.addLinkToArrow = function (arrowIndex, { link, option, assumption, isDecided, isVague }) {
        // an arrow points the way its property reads, against the key for an inverse option
        var isInverse = Boolean(option) && option.inverse;
        var fromNodeId = self.linkNodeIdByLabel[isInverse ? link.toClass : link.fromClass];
        var toNodeId = self.linkNodeIdByLabel[isInverse ? link.fromClass : link.toClass];
        var arrowId =
            fromNodeId +
            ">" +
            toNodeId +
            (assumption ? "|" + assumption.class + "|" + assumption.superClass : "") +
            (option ? "|" + option.propertyIri + "|" + option.inverse : "") +
            (isVague ? "|vague" : "");
        if (!arrowIndex.linkArrowById[arrowId]) {
            var classPair = [fromNodeId, toNodeId];
            classPair.sort();
            var classPairKey = classPair.join(">");
            if (!arrowIndex.arrowIdsByClassPair[classPairKey]) {
                arrowIndex.arrowIdsByClassPair[classPairKey] = [];
            }
            arrowIndex.arrowIdsByClassPair[classPairKey].push(arrowId);
            arrowIndex.linkArrowById[arrowId] = {
                id: arrowId,
                from: fromNodeId,
                to: toNodeId,
                assumption: assumption,
                pairArrowIds: arrowIndex.arrowIdsByClassPair[classPairKey],
                isVague: isVague,
                keyKinds: [],
                decidedOption: null,
                bestOption: null,
                isEveryLinkDecided: true,
            };
            self.linksByEdgeId[arrowId] = [];
        }
        var linkArrow = arrowIndex.linkArrowById[arrowId];
        if (self.linksByEdgeId[arrowId].indexOf(link) < 0) {
            self.linksByEdgeId[arrowId].push(link);
            linkArrow.keyKinds.push(self.getLinkKeyKind(link));
        }
        if (!isDecided) {
            linkArrow.isEveryLinkDecided = false;
        }
        if (option && isDecided) {
            linkArrow.decidedOption = option;
        }
        if (option && !isDecided && (!linkArrow.bestOption || option.probability > linkArrow.bestOption.probability)) {
            linkArrow.bestOption = option;
        }
    };

    // the width of the longest line of a node label, in the default font of vis, as KGquery_graph measures it; bold, as
    // vis draws a selected node
    self.getLabelWidth = function (nodeLabel) {
        var canvasContext = document.createElement("canvas").getContext("2d");
        canvasContext.font = "bold 14px arial,verdana,sans-serif";
        var labelLines = nodeLabel.split("\n");
        var lineWidths = labelLines.map((labelLine) => canvasContext.measureText(labelLine).width);
        var labelWidth = Math.max(...lineWidths);
        return labelWidth;
    };

    // the button of each class with superclass options, right of its label, as the subclass button of KGquery_graph;
    // inside the frame of vis, so that the next graph drawn takes them away
    self.addSuperClassButtons = function () {
        var network = Semantizer.guessGraph.network;
        Object.keys(self.superClassOptionsByClass).forEach(function (classLabel) {
            var superClassButton = $("<button type='button' class='arrow-icon slsv slsv-invisible-button semantizer-superClassButton'>");
            superClassButton.data("classLabel", classLabel);
            // no padding: the button keeps the size of the room left for it in the box, at every zoom; no background: the
            // white of the button style shows as a frame on the colored box
            superClassButton.css({ position: "absolute", transform: "translate(0,-50%)", cursor: "pointer", padding: 0, backgroundColor: "transparent" });
            superClassButton.on("click", function (event) {
                event.stopPropagation();
                self.showSuperClassMenu(classLabel, event);
            });
            $(network.canvas.frame).append(superClassButton);
        });
        self.placeSuperClassButtons();
        network.on("afterDrawing", self.placeSuperClassButtons);
    };

    self.placeSuperClassButtons = function () {
        var network = Semantizer.guessGraph.network;
        var buttonSize = Math.round(self.superClassButtonSize * network.getScale());
        $(network.canvas.frame)
            .find(".semantizer-superClassButton")
            .each(function () {
                var superClassButton = $(this);
                var classNodeId = self.linkNodeIdByLabel[superClassButton.data("classLabel")];
                if (Semantizer.guessGraph.data.nodes.get(classNodeId).hidden) {
                    return superClassButton.hide();
                }
                var nodePosition = network.getPositions([classNodeId])[classNodeId];
                var labelWidth = self.getLabelWidth(Semantizer.guessGraph.data.nodes.get(classNodeId).label);
                var buttonPosition = network.canvasToDOM({ x: nodePosition.x + labelWidth / 2 + self.superClassButtonGap, y: nodePosition.y });
                superClassButton.show().css({ left: buttonPosition.x, top: buttonPosition.y, width: buttonSize, height: buttonSize, backgroundSize: "contain" });
            });
    };

    // the superclass options of a class with their probability, the decided one checked: a choice is a decision of the class,
    // and the arrows of its links are drawn again for it
    self.showSuperClassMenu = function (classLabel, event) {
        self.superClassMenuClass = classLabel;
        var decidedSuperClass = self.decidedSuperClassByClass[classLabel];
        var menuHtml = "";
        self.superClassOptionsByClass[classLabel].forEach(function (parentOption, parentIndex) {
            var checkText = parentOption.parentLabel == decidedSuperClass ? "&#10003; " : "";
            var optionText = CommonBotFunctions.escapeHtml(parentOption.parentLabel) + " " + parentOption.probability + "%";
            menuHtml += '<span class="popupMenuItem" onclick="Semantizer_Relations.chooseSuperClass(' + parentIndex + ')">' + checkText + optionText + "</span>";
        });
        var undecidedCheckText = decidedSuperClass ? "" : "&#10003; ";
        menuHtml += '<span class="popupMenuItem" onclick="Semantizer_Relations.chooseSuperClass(null)">' + undecidedCheckText + "Not decided</span>";
        $("#popupMenuWidgetDiv").html(menuHtml);
        PopupMenuWidget.showPopup({ x: event.clientX, y: event.clientY }, "popupMenuWidgetDiv");
    };

    self.chooseSuperClass = function (parentIndex) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var classLabel = self.superClassMenuClass;
        var parentOption = parentIndex == null ? null : self.superClassOptionsByClass[classLabel][parentIndex];
        var assumption = { class: classLabel, superClass: parentOption ? parentOption.parentLabel : null };
        self.applySuperClassDecision(assumption, function (error) {
            if (error) {
                return MainController.errorAlert(error);
            }
        });
    };

    // the center of each class tree, by class label: the most linked orchestration class at the center, then rings outward, a new
    // ring for each kind of linkRingOrder; each class at the mean angle of its neighbours placed on the rings before, the
    // ring spread evenly in that order
    self.placeLinkClasses = function (linkClasses, links) {
        // in canvas pixels, the distance between two rings of classes around the center, and the classes a ring holds per
        // ring of distance
        var linkRingSpacing = 500;
        var linkRingCapacityStep = 6;
        var neighboursByClass = {};
        linkClasses.forEach((linkClass) => (neighboursByClass[linkClass.label] = []));
        links.forEach(function (link) {
            if (link.fromClass == link.toClass) {
                return;
            }
            // a shared key gives several links between the same two classes: one neighbour
            if (neighboursByClass[link.fromClass].indexOf(link.toClass) > -1) {
                return;
            }
            neighboursByClass[link.fromClass].push(link.toClass);
            neighboursByClass[link.toClass].push(link.fromClass);
        });
        var ringRankByClass = {};
        linkClasses.forEach((linkClass) => (ringRankByClass[linkClass.label] = linkClass.ringRank));
        var classesInRingOrder = Object.keys(neighboursByClass);
        classesInRingOrder.sort(
            (classA, classB) => ringRankByClass[classA] - ringRankByClass[classB] || neighboursByClass[classB].length - neighboursByClass[classA].length || classA.localeCompare(classB),
        );
        // a ring closes when full or when the kind changes
        var classRings = [];
        classesInRingOrder.forEach(function (classLabel) {
            var lastRing = classRings[classRings.length - 1];
            var ringCapacity = Math.max(1, (classRings.length - 1) * linkRingCapacityStep);
            var isNewRing = !lastRing || lastRing.length >= ringCapacity || ringRankByClass[lastRing[0]] != ringRankByClass[classLabel];
            if (isNewRing) {
                classRings.push([classLabel]);
                return;
            }
            lastRing.push(classLabel);
        });
        var angleByClass = {};
        var positionByClass = {};
        classRings.forEach(function (ringClasses, ringIndex) {
            var ringRadius = ringIndex * linkRingSpacing;
            var preferredAngleByClass = {};
            ringClasses.forEach(function (classLabel, classIndex) {
                var placedNeighbours = neighboursByClass[classLabel].filter((neighbour) => angleByClass[neighbour] != null);
                var neighbourAngles = placedNeighbours.map((neighbour) => angleByClass[neighbour]);
                var sumX = neighbourAngles.reduce((sum, angle) => sum + Math.cos(angle), 0);
                var sumY = neighbourAngles.reduce((sum, angle) => sum + Math.sin(angle), 0);
                preferredAngleByClass[classLabel] = neighbourAngles.length > 0 ? Math.atan2(sumY, sumX) : (2 * Math.PI * classIndex) / ringClasses.length;
            });
            ringClasses.sort((classA, classB) => preferredAngleByClass[classA] - preferredAngleByClass[classB]);
            ringClasses.forEach(function (classLabel, classIndex) {
                var angle = preferredAngleByClass[ringClasses[0]] + (2 * Math.PI * classIndex) / ringClasses.length;
                // the center holds no angle: its neighbours on the first ring keep their own order
                if (ringRadius > 0) {
                    angleByClass[classLabel] = angle;
                }
                positionByClass[classLabel] = { x: ringRadius * Math.cos(angle), y: ringRadius * Math.sin(angle) };
            });
        });
        return positionByClass;
    };

    // one class alone with its arrows, labelled, and the trees of the classes they reach, zoomed on; no class shows every
    // arrow faded and unlabelled; a graph drawn again is zoomed on at once
    self.highlightLinkClass = function (classNodeId, isWithoutAnimation) {
        var linkFocusAnimation = { duration: 400 };
        // a clicked class gathers the classes its links reach on a circle around it, at least this far, back to their ring after
        var linkFocusRadius = 400;
        // the arrows of a focused class proposed under a superclass an undecided class may still take, one color each
        var superClassAssumptionColors = ["#d62828", "#0077b6", "#f77f00", "#6d597a", "#8d6e63", "#ff006e", "#00a6a6", "#bc6c25"];
        self.highlightedLinkClassNodeId = classNodeId;
        var shownClassNodeIds = classNodeId ? [classNodeId] : null;
        var legendKeys = new Set();
        // each superclass assumed by the arrows shown takes the next color, so that two undecided classes never share one
        var assumptionLegendItems = [];
        var colorByAssumptionKey = {};
        var shownArrows = [];
        // every superclass an undecided class of a shown arrow may take, drawn or not, so that its swatch matches its arrows
        self.linkArrows.forEach(function (linkArrow) {
            if (!self.isLinkArrowOfClass(linkArrow, classNodeId)) {
                return;
            }
            self.linksByEdgeId[linkArrow.id].forEach(function (link) {
                var openClass = self.getOpenClass(link);
                if (!openClass || self.isLinkVague(link)) {
                    return;
                }
                self.superClassOptionsByClass[openClass].forEach(function (parentOption) {
                    var assumption = { class: openClass, superClass: parentOption.parentLabel };
                    var assumptionKey = self.getAssumptionKey(assumption);
                    if (colorByAssumptionKey[assumptionKey]) {
                        return;
                    }
                    var colorRank = assumptionLegendItems.length % superClassAssumptionColors.length;
                    colorByAssumptionKey[assumptionKey] = superClassAssumptionColors[colorRank];
                    var legendText = self.getSuperClassProbabilityText(assumption) + " (" + assumption.class + ")";
                    assumptionLegendItems.push({ label: legendText, color: colorByAssumptionKey[assumptionKey], swatch: "line", cat: assumptionKey });
                });
            });
        });
        var arrowUpdates = self.linkArrows.map(function (linkArrow) {
            var fromClassNodeId = self.linkClassNodeIdByNodeId[linkArrow.from];
            var toClassNodeId = self.linkClassNodeIdByNodeId[linkArrow.to];
            var isOfClass = self.isLinkArrowOfClass(linkArrow, classNodeId);
            if (!classNodeId || isOfClass) {
                legendKeys.add(linkArrow.keyKind);
            }
            var arrowColor = self.linkArrowStyle.fadedColor;
            if (isOfClass) {
                shownClassNodeIds.push(fromClassNodeId, toClassNodeId);
                shownArrows.push(linkArrow);
                arrowColor = linkArrow.isVague ? self.linkArrowStyle.vagueColor : self.linkArrowStyle.color;
            }
            if (isOfClass && linkArrow.assumption) {
                arrowColor = colorByAssumptionKey[self.getAssumptionKey(linkArrow.assumption)];
            }
            var arrowUpdate = {
                id: linkArrow.id,
                hidden: Boolean(classNodeId) && !isOfClass,
                label: isOfClass ? linkArrow.label : "",
                color: arrowColor,
                font: { color: arrowColor },
            };
            return arrowUpdate;
        });
        // the trees reached, by their angle on the rings, spread evenly on the circle of the class
        var classCenter = classNodeId ? self.linkRingPositionByNodeId[classNodeId] : null;
        var reachedClassNodeIds = shownClassNodeIds
            ? shownClassNodeIds.filter((shownClassNodeId, shownIndex) => shownClassNodeId != classNodeId && shownClassNodeIds.indexOf(shownClassNodeId) == shownIndex)
            : [];
        reachedClassNodeIds.sort((classNodeIdA, classNodeIdB) => self.getLinkRingAngle(classNodeIdA, classCenter) - self.getLinkRingAngle(classNodeIdB, classCenter));
        var treeNodeIds = Object.keys(self.linkClassNodeIdByNodeId);
        var shownNodeIds = shownClassNodeIds ? treeNodeIds.filter((treeNodeId) => shownClassNodeIds.indexOf(self.linkClassNodeIdByNodeId[treeNodeId]) > -1) : treeNodeIds;
        var focusCircle = { classCenter: classCenter, reachedClassNodeIds: reachedClassNodeIds, treeNodeIds: treeNodeIds, shownNodeIds: shownNodeIds };
        self.colorByAssumptionKey = colorByAssumptionKey;
        Semantizer.guessGraph.data.edges.update(arrowUpdates);
        // a circle long enough for the trees side by side, one superClassSpacing each, then larger until no labels overlap
        var focusRadius = Math.max(linkFocusRadius, (reachedClassNodeIds.length * Semantizer.superClassSpacing) / Math.PI);
        self.placeOnFocusCircle(focusCircle, focusRadius);
        for (var spreadAttempt = 0; classNodeId && spreadAttempt < self.linkLabelSpread.maxAttempts && self.hasOverlappingLabels(shownArrows); spreadAttempt++) {
            focusRadius *= self.linkLabelSpread.growthFactor;
            self.placeOnFocusCircle(focusCircle, focusRadius);
        }
        Semantizer.guessGraph.network.fit({ nodes: shownNodeIds, animation: isWithoutAnimation ? false : linkFocusAnimation });
        shownNodeIds.forEach((shownNodeId) => self.linkLegendKeysByNodeId[shownNodeId].forEach((legendKey) => legendKeys.add(legendKey)));
        Semantizer_Classes.renderStepLegend(legendKeys, assumptionLegendItems);
        // a node left selected is deselected by the next click, and VisjsGraphClass then clears the whole selection: the
        // link clicked would read as a click outside
        Semantizer.guessGraph.network.unselectAll();
    };

    self.isLinkArrowOfClass = function (linkArrow, classNodeId) {
        var fromClassNodeId = self.linkClassNodeIdByNodeId[linkArrow.from];
        var toClassNodeId = self.linkClassNodeIdByNodeId[linkArrow.to];
        var isOfClass = Boolean(classNodeId) && (fromClassNodeId == classNodeId || toClassNodeId == classNodeId);
        return isOfClass;
    };

    self.getLinkRingAngle = function (reachedClassNodeId, classCenter) {
        var ringPosition = self.linkRingPositionByNodeId[reachedClassNodeId];
        var ringAngle = Math.atan2(ringPosition.y - classCenter.y, ringPosition.x - classCenter.x);
        return ringAngle;
    };

    // focusCircle: { classCenter, reachedClassNodeIds, treeNodeIds, shownNodeIds } of highlightLinkClass
    self.placeOnFocusCircle = function (focusCircle, focusRadius) {
        // in radians, canvas y downward: the whole circle from the top
        var linkFocusSector = { start: -Math.PI / 2, span: 2 * Math.PI };
        var treeShiftByClassNodeId = {};
        focusCircle.reachedClassNodeIds.forEach(function (reachedClassNodeId, reachedIndex) {
            var ringPosition = self.linkRingPositionByNodeId[reachedClassNodeId];
            var angle = linkFocusSector.start + (linkFocusSector.span * (reachedIndex + 0.5)) / focusCircle.reachedClassNodeIds.length;
            treeShiftByClassNodeId[reachedClassNodeId] = {
                x: focusCircle.classCenter.x + focusRadius * Math.cos(angle) - ringPosition.x,
                y: focusCircle.classCenter.y + focusRadius * Math.sin(angle) - ringPosition.y,
            };
        });
        var nodeUpdates = focusCircle.treeNodeIds.map(function (treeNodeId) {
            var ringPosition = self.linkRingPositionByNodeId[treeNodeId];
            var treeShift = treeShiftByClassNodeId[self.linkClassNodeIdByNodeId[treeNodeId]] || { x: 0, y: 0 };
            var nodeUpdate = { id: treeNodeId, hidden: focusCircle.shownNodeIds.indexOf(treeNodeId) < 0, x: ringPosition.x + treeShift.x, y: ringPosition.y + treeShift.y };
            return nodeUpdate;
        });
        Semantizer.guessGraph.data.nodes.update(nodeUpdates);
    };

    // the superclasses of the combination an option holds under, one per end undecided when it was proposed; a guess
    // saved before the combinations assumes one class
    self.getOptionAssumptions = function (option) {
        if (!option.assumes) {
            return [];
        }
        var optionAssumptions = Array.isArray(option.assumes) ? option.assumes : [option.assumes];
        return optionAssumptions;
    };

    // the options of a link still possible: an option assuming a superclass the user did not decide for its class drops out
    self.getVisibleLinkOptions = function (link) {
        var visibleOptions = (link.propertyOptions || []).filter(function (option) {
            var isPossible = self.getOptionAssumptions(option).every(function (assumption) {
                var decidedSuperClass = self.decidedSuperClassByClass[assumption.class];
                return !decidedSuperClass || decidedSuperClass == assumption.superClass;
            });
            return isPossible;
        });
        return visibleOptions;
    };

    // the superclass an option assumes for a class still undecided, null once all are decided
    self.getOpenAssumption = function (option) {
        var openAssumption = self.getOptionAssumptions(option).find((assumption) => !self.decidedSuperClassByClass[assumption.class]) || null;
        return openAssumption;
    };

    self.getSuperClassProbabilityText = function (assumption) {
        var parentOptions = self.superClassOptionsByClass[assumption.class] || [];
        var assumedParent = parentOptions.find((parentOption) => parentOption.parentLabel == assumption.superClass);
        var probabilityText = assumedParent ? " " + assumedParent.probability + "%" : "";
        var superClassProbabilityText = assumption.superClass + probabilityText;
        return superClassProbabilityText;
    };

    // shown on hover: every link of an arrow with the options its arrow draws, under the superclass of the arrow, each a
    // choice; texts of the model, never read as html
    self.showLinkArrowPopup = function (arrowId, mouseEvent) {
        // in screen pixels off the mouse
        var linkArrowPopupOffset = 8;
        var linkArrow = self.linkArrows.find((shownArrow) => shownArrow.id == arrowId);
        var arrowLinks = self.linksByEdgeId[arrowId];
        var assumption = linkArrow.assumption;
        var popup = $("#semantizer_arrowPopup");
        if (popup.length == 0) {
            popup = $("<div id='semantizer_arrowPopup' class='masterData-arrowPopup'>").appendTo("body");
            popup.on("mouseenter", self.keepLinkArrowPopup);
            popup.on("mouseleave", self.scheduleLinkArrowPopupHide);
        }
        popup.empty();
        if (assumption) {
            var assumptionColor = self.colorByAssumptionKey[self.getAssumptionKey(assumption)] || self.linkArrowStyle.color;
            var swatch = $("<span style='display:inline-block;width:10px;height:10px;margin-right:4px'>").css("background", assumptionColor);
            var superClassText = $("<b>").css("color", assumptionColor).text(self.getSuperClassProbabilityText(assumption));
            var classText = $("<span style='color:#777'>").text(" (" + assumption.class + ")");
            popup.append($("<div>").append(swatch, superClassText, classText));
        }
        arrowLinks.forEach(function (link) {
            popup.append($("<div style='margin-top:6px;font-weight:bold'>").text(link.fromClass + " → " + link.toClass), $("<div>").text(self.getLinkTablesText(link)));
            if (self.isLinkVague(link)) {
                popup.append($("<div>").text("Both superclasses undecided: decide one with the button of its class"));
                return;
            }
            var arrowOptions = self.getArrowLinkOptions(link, assumption);
            arrowOptions.forEach(function (option) {
                var isDecided = Boolean(link.decision) && link.decision.propertyIri == option.propertyIri;
                var readingText = option.inverse ? ", read from " + link.toClass : "";
                var optionText = (isDecided ? "✓ " : "") + option.propertyLabel + " " + option.probability + "%" + readingText;
                var optionButton = $("<button type='button' class='masterData-arrowPopupOption'>").text(optionText);
                optionButton.on("click", function () {
                    self.hideLinkArrowPopup();
                    Semantizer.entryCard = null;
                    Semantizer.currentLinkCard = null;
                    Semantizer.closeCard();
                    self.chooseLinkOption(link, option);
                });
                popup.append(optionButton);
            });
            if (arrowOptions.length == 0) {
                popup.append($("<div>").text("no proposal"));
            }
        });
        self.linkArrowPopupArrowId = arrowId;
        // a little off the mouse, so that it reaches the popup by leaving the arrow
        popup.css({ left: mouseEvent.clientX + linkArrowPopupOffset, top: mouseEvent.clientY + linkArrowPopupOffset, display: "block" });
    };

    // a hide already pending is not delayed again, so that the mouse moving off the arrows still hides it
    self.scheduleLinkArrowPopupHide = function () {
        // the milliseconds left to the mouse to reach the popup
        var linkArrowPopupHideDelay = 400;
        if (!self.linkArrowPopupArrowId || self.linkArrowPopupHideTimer) {
            return;
        }
        self.linkArrowPopupHideTimer = setTimeout(self.hideLinkArrowPopup, linkArrowPopupHideDelay);
    };

    self.keepLinkArrowPopup = function () {
        clearTimeout(self.linkArrowPopupHideTimer);
        self.linkArrowPopupHideTimer = null;
    };

    self.hideLinkArrowPopup = function () {
        self.keepLinkArrowPopup();
        self.linkArrowPopupArrowId = null;
        $("#semantizer_arrowPopup").css("display", "none");
    };

    // an option assuming a superclass still undecided decides it first, then the property
    self.chooseLinkOption = function (link, option) {
        var openAssumption = self.getOpenAssumption(option);
        if (!openAssumption) {
            return Semantizer_RelationCard.applyLinkDecision(link, { propertyIri: option.propertyIri });
        }
        var linkCard = Semantizer.currentLinkCard;
        self.applySuperClassDecision(openAssumption, function (error) {
            if (error) {
                return MainController.errorAlert(error);
            }
            // the step drawn again after the superclass closed the card
            Semantizer.currentLinkCard = linkCard;
            Semantizer_RelationCard.applyLinkDecision(link, { propertyIri: option.propertyIri });
        });
    };

    // the labels of the shown arrows, written along their line at its middle as vis.js draws them, each taken as points
    // a few pixels apart on its length: two labels overlap when points of both are closer than a label height, in canvas
    // pixels
    self.hasOverlappingLabels = function (linkArrows) {
        // the labels of vis.js edges, by default
        var linkLabelFont = "14px arial";
        var network = Semantizer.guessGraph.network;
        var measureContext = document.createElement("canvas").getContext("2d");
        measureContext.font = linkLabelFont;
        var shownLabels = linkArrows.map(function (linkArrow) {
            var edgeType = network.body.edges[linkArrow.id].edgeType;
            // the direction of the line at its middle, from two points on each side of it
            var labelCenter = edgeType.getPoint(0.5);
            var tangentStart = edgeType.getPoint(0.5 - self.linkLabelSpread.tangentHalfSpan);
            var tangentEnd = edgeType.getPoint(0.5 + self.linkLabelSpread.tangentHalfSpan);
            var tangentLength = Math.hypot(tangentEnd.x - tangentStart.x, tangentEnd.y - tangentStart.y) || 1;
            var labelLines = linkArrow.label.split("\n");
            var lineWidths = labelLines.map((labelLine) => measureContext.measureText(labelLine).width);
            var labelWidth = Math.max(...lineWidths);
            var labelPoints = [];
            for (var distanceFromStart = 0; distanceFromStart <= labelWidth; distanceFromStart += self.linkLabelSpread.pointStep) {
                var distanceFromCenter = distanceFromStart - labelWidth / 2;
                labelPoints.push({
                    x: labelCenter.x + (distanceFromCenter * (tangentEnd.x - tangentStart.x)) / tangentLength,
                    y: labelCenter.y + (distanceFromCenter * (tangentEnd.y - tangentStart.y)) / tangentLength,
                });
            }
            var shownLabel = { points: labelPoints, lineCount: labelLines.length };
            return shownLabel;
        });
        var hasOverlappingLabels = shownLabels.some(function (shownLabel, labelIndex) {
            var laterShownLabels = shownLabels.slice(labelIndex + 1);
            var isOverlapping = laterShownLabels.some((laterShownLabel) => self.areLabelsTooClose(shownLabel, laterShownLabel));
            return isOverlapping;
        });
        return hasOverlappingLabels;
    };

    // two labels keep apart by half the height of each
    self.areLabelsTooClose = function (shownLabel, otherShownLabel) {
        // the labels of vis.js edges, by default
        var linkLabelHeight = 20;
        var minimumDistance = (linkLabelHeight * (shownLabel.lineCount + otherShownLabel.lineCount)) / 2;
        var areTooClose = shownLabel.points.some((labelPoint) => otherShownLabel.points.some((otherPoint) => Math.hypot(labelPoint.x - otherPoint.x, labelPoint.y - otherPoint.y) < minimumDistance));
        return areTooClose;
    };

    self.isSuperClassOpen = function (classLabel) {
        var isSuperClassOpen = Boolean(self.superClassOptionsByClass[classLabel]) && !self.decidedSuperClassByClass[classLabel];
        return isSuperClassOpen;
    };

    // both ends undecided: too vague for a property, the link is drawn without one until a superclass is decided
    self.isLinkVague = function (link) {
        var isLinkVague = link.fromClass != link.toClass && self.isSuperClassOpen(link.fromClass) && self.isSuperClassOpen(link.toClass);
        return isLinkVague;
    };

    // whether the domain and range of the property of an option fit the superclasses each end may still take: the decided
    // one, else the one the option assumes, else any; a guess made before the pairs were kept, or a pair it did not read
    // as a superclass decided since, keeps the option
    self.isOptionFitting = function (link, option) {
        if (!link.fittingPropertiesByClassPair) {
            return true;
        }
        // an inverse option holds from the TO class to the FROM class
        var domainIris = self.getOptionEndIris(option, option.inverse ? link.toClass : link.fromClass);
        var rangeIris = self.getOptionEndIris(option, option.inverse ? link.fromClass : link.toClass);
        var classPairEntries = Object.entries(link.fittingPropertiesByClassPair);
        var readPairEntries = classPairEntries.filter(function ([classPairKey]) {
            var [domainIri, rangeIri] = classPairKey.split(" ");
            var isReadPair = (!domainIris || domainIris.includes(domainIri)) && (!rangeIris || rangeIris.includes(rangeIri));
            return isReadPair;
        });
        if (readPairEntries.length == 0) {
            return true;
        }
        var isOptionFitting = readPairEntries.some(([, fittingProperties]) => fittingProperties.includes(option.propertyIri));
        return isOptionFitting;
    };

    // the superclasses an end of an option may take, null for an end without superclass options
    self.getOptionEndIris = function (option, classLabel) {
        var parentOptions = self.superClassOptionsByClass[classLabel];
        if (!parentOptions) {
            return null;
        }
        var classAssumption = self.getOptionAssumptions(option).find((assumption) => assumption.class == classLabel);
        var assumedSuperClass = classAssumption ? classAssumption.superClass : null;
        var endSuperClass = self.decidedSuperClassByClass[classLabel] || assumedSuperClass;
        var endParentOptions = endSuperClass ? parentOptions.filter((parentOption) => parentOption.parentLabel == endSuperClass) : parentOptions;
        var endIris = endParentOptions.map((parentOption) => parentOption.parentId);
        return endIris;
    };

    // the options a link draws, fitting its decided superclasses; while an end is undecided, those assuming one of its
    // superclasses, an arrow each: the options assuming the other end were proposed with this one open. One per
    // property, way and open assumption
    self.getDrawnLinkOptions = function (link) {
        var visibleOptions = self.getVisibleLinkOptions(link);
        var fittingOptions = visibleOptions.filter((option) => self.isOptionFitting(link, option));
        var hasUndecidedEnd = self.isSuperClassOpen(link.fromClass) || self.isSuperClassOpen(link.toClass);
        var candidateOptions = hasUndecidedEnd ? fittingOptions.filter((option) => !option.assumes || self.getOpenAssumption(option)) : fittingOptions;
        // both ends decided: the same property may come from the options of each end
        var bestOptionByKey = {};
        candidateOptions.forEach(function (option) {
            var openAssumption = self.getOpenAssumption(option);
            var optionKey = option.propertyIri + "|" + option.inverse + "|" + (openAssumption ? openAssumption.class + "|" + openAssumption.superClass : "");
            var bestOption = bestOptionByKey[optionKey];
            // a tie between the options of the two ends goes to the first class by name, not to the order of the answer
            var isBetter =
                !bestOption ||
                option.probability > bestOption.probability ||
                (option.probability == bestOption.probability && self.getOptionAssumedClass(option) < self.getOptionAssumedClass(bestOption));
            if (isBetter) {
                bestOptionByKey[optionKey] = option;
            }
        });
        var drawnOptions = Object.values(bestOptionByKey);
        drawnOptions.sort(
            (optionA, optionB) => optionB.probability - optionA.probability || optionA.propertyLabel.localeCompare(optionB.propertyLabel) || Number(optionA.inverse) - Number(optionB.inverse),
        );
        return drawnOptions;
    };

    self.getOptionAssumedClass = function (option) {
        var optionAssumptions = self.getOptionAssumptions(option);
        var assumedClass = optionAssumptions.length > 0 ? optionAssumptions[0].class : "";
        return assumedClass;
    };

    // the link as its property reads: from the TO class for an inverse option
    self.getLinkTripleText = function (link, option) {
        var subjectClass = option.inverse ? link.toClass : link.fromClass;
        var objectClass = option.inverse ? link.fromClass : link.toClass;
        var linkTripleText = subjectClass + " " + option.propertyLabel + " " + objectClass;
        return linkTripleText;
    };

    self.getOpenClass = function (link) {
        var openClass = [link.fromClass, link.toClass].find((classLabel) => self.isSuperClassOpen(classLabel));
        return openClass;
    };

    self.getAssumptionKey = function (assumption) {
        var assumptionKey = assumption.class + "|" + assumption.superClass;
        return assumptionKey;
    };

    // the drawn options of a link grouped by the superclass of its undecided end they assume, best first, in the order of
    // the superclasses; the options assuming none, or a superclass the class no longer offers, in a last group without one
    self.getSuperClassHypotheses = function (link) {
        var drawnOptions = self.getDrawnLinkOptions(link);
        var openClass = self.getOpenClass(link);
        var parentOptions = openClass ? self.superClassOptionsByClass[openClass] : [];
        var superClassHypotheses = parentOptions.map(function (parentOption) {
            var assumedOptions = drawnOptions.filter((option) => self.getOpenAssumption(option) && self.getOpenAssumption(option).superClass == parentOption.parentLabel);
            var superClassHypothesis = { assumption: { class: openClass, superClass: parentOption.parentLabel }, options: assumedOptions };
            return superClassHypothesis;
        });
        var parentLabels = parentOptions.map((parentOption) => parentOption.parentLabel);
        var unassumedOptions = drawnOptions.filter((option) => !self.getOpenAssumption(option) || parentLabels.indexOf(self.getOpenAssumption(option).superClass) < 0);
        if (!openClass || unassumedOptions.length > 0) {
            superClassHypotheses.push({ assumption: null, options: unassumedOptions });
        }
        return superClassHypotheses;
    };

    // the arrows a link draws, at most maxShownLinkPossibilities: one per superclass its undecided end may take, its other
    // options listed on hover; with both ends decided, the best options in turn
    self.getShownLinkPossibilities = function (link) {
        var maxShownLinkPossibilities = 3;
        var superClassHypotheses = self.getSuperClassHypotheses(link);
        var shownPossibilities = superClassHypotheses.map((superClassHypothesis) => ({ option: superClassHypothesis.options[0] || null, assumption: superClassHypothesis.assumption }));
        var longestOptionCount = Math.max(...superClassHypotheses.map((superClassHypothesis) => superClassHypothesis.options.length));
        for (var optionRank = 1; optionRank < longestOptionCount; optionRank++) {
            var rankedHypotheses = superClassHypotheses.filter((superClassHypothesis) => !superClassHypothesis.assumption && superClassHypothesis.options[optionRank]);
            rankedHypotheses.forEach((superClassHypothesis) => shownPossibilities.push({ option: superClassHypothesis.options[optionRank], assumption: superClassHypothesis.assumption }));
        }
        var cappedPossibilities = shownPossibilities.slice(0, maxShownLinkPossibilities);
        return cappedPossibilities;
    };

    // the key a link rests on: a foreign key declared in the database, one the AI found in the data, or the row holding both
    // classes, an implicit event in its columns included
    self.getLinkKeyKind = function (link) {
        if (!link.foreignKey) {
            return "row";
        }
        var keyKind = link.foreignKey.foundInData ? "ai" : "declared";
        return keyKind;
    };

    self.getAssumptionText = function (option) {
        var assumptionTexts = self.getOptionAssumptions(option).map((assumption) => assumption.class + " is a " + assumption.superClass);
        var assumptionText = assumptionTexts.length > 0 ? "if " + assumptionTexts.join(" and ") + ": " : "";
        return assumptionText;
    };

    // what carries a link in the database, in one line: the join of a foreign key with whether the AI found its keys,
    // the row holding both classes, or the columns of the row carrying an implicit orchestration class
    self.getLinkKeyText = function (link) {
        if (link.sameRowTable) {
            return "same row of " + link.sameRowTable;
        }
        if (link.rowColumns) {
            return "columns " + link.rowColumns.join(", ") + " of the row of " + link.toClass;
        }
        var foreignKey = link.foreignKey;
        var columnMatches = foreignKey.columns.map((column, columnIndex) => foreignKey.table + "." + column + " = " + foreignKey.referencedTable + "." + foreignKey.referencedColumns[columnIndex]);
        var aiPrimaryKeys = (Semantizer.decidedSemantizer && Semantizer.decidedSemantizer.primaryKeys) || [];
        var isAiPrimaryKey = aiPrimaryKeys.some((primaryKey) => primaryKey.table == foreignKey.referencedTable && primaryKey.columns.join(",") == foreignKey.referencedColumns.join(","));
        var keyNature = (isAiPrimaryKey ? "AI PK" : "PK") + " / " + (foreignKey.foundInData ? "AI FK" : "FK");
        var keyText = columnMatches.join(", ") + " (" + keyNature + ")";
        return keyText;
    };

    // the tables a link joins, the key pointing from one to the other; written from the TO table on an arrow drawn
    // against the key
    self.getLinkTablesText = function (link, isAgainstKey) {
        if (!link.foreignKey) {
            return self.getLinkKeyText(link);
        }
        var foreignKey = link.foreignKey;
        var linkTablesText = isAgainstKey ? foreignKey.referencedTable + " ← " + foreignKey.table : foreignKey.table + " → " + foreignKey.referencedTable;
        return linkTablesText;
    };

    // the named fields of a card, the empty ones left out; texts of the model or of the server, never read as html
    self.getFieldsTable = function (fields) {
        var fieldsTable = $("<table class='masterData-fields'>");
        fields.forEach(function ([fieldName, fieldValue]) {
            if (!fieldValue) {
                return;
            }
            fieldsTable.append($("<tr>").append($("<td class='masterData-fieldName'>").text(fieldName), $("<td>").text(fieldValue)));
        });
        return fieldsTable;
    };

    // the options of a link its arrow draws: those assuming the open superclass of the arrow, or none; a vague link none
    self.getArrowLinkOptions = function (link, arrowAssumption) {
        if (self.isLinkVague(link)) {
            return [];
        }
        var arrowOptions = self.getDrawnLinkOptions(link).filter(function (option) {
            var openAssumption = self.getOpenAssumption(option);
            if (!arrowAssumption || !openAssumption) {
                return !arrowAssumption && !openAssumption;
            }
            var isArrowAssumption = openAssumption.class == arrowAssumption.class && openAssumption.superClass == arrowAssumption.superClass;
            return isArrowAssumption;
        });
        return arrowOptions;
    };

    // the labelled arrow of the class shown closest to a click, on its label or near its line; none outside a focus
    self.getShownLinkArrowAt = function (clickPoint) {
        // in screen pixels, how far from the line or the label of a shown link a click still takes it
        var linkClickTolerance = 12;
        if (!self.highlightedLinkClassNodeId || !clickPoint) {
            return null;
        }
        var network = Semantizer.guessGraph.network;
        var canvasPoint = network.DOMtoCanvas(clickPoint);
        var canvasTolerance = linkClickTolerance / network.getScale();
        var closestArrowId = null;
        var closestDistance = canvasTolerance;
        self.linkArrows.forEach(function (linkArrow) {
            var arrowEdge = network.body.edges[linkArrow.id];
            if (!arrowEdge || arrowEdge.options.hidden || !arrowEdge.connected) {
                return;
            }
            var labelBox = arrowEdge.labelModule.size;
            var isOnLabel =
                canvasPoint.x >= labelBox.left - canvasTolerance &&
                canvasPoint.x <= labelBox.left + labelBox.width + canvasTolerance &&
                canvasPoint.y >= labelBox.top - canvasTolerance &&
                canvasPoint.y <= labelBox.top + labelBox.height + canvasTolerance;
            var lineDistance = arrowEdge.edgeType.getDistanceToEdge(arrowEdge.from.x, arrowEdge.from.y, arrowEdge.to.x, arrowEdge.to.y, canvasPoint.x, canvasPoint.y);
            var arrowDistance = isOnLabel ? 0 : lineDistance;
            if (arrowDistance < closestDistance) {
                closestDistance = arrowDistance;
                closestArrowId = linkArrow.id;
            }
        });
        return closestArrowId;
    };

    // a property of step 4 chosen under a superclass assumption decides the superclass of the class too, in the step of
    // steps 1 to 3 holding its entry, as its card would; no superclass leaves the class open until the links. A superclass
    // chosen in step 4 is a trial: the next guess of step 4 proposes the relations under every superclass again
    self.applySuperClassDecision = function (assumption, callback) {
        var isDecisionApplied = false;
        AIMappingBuild.classGuessKeys.forEach(function (guessKey) {
            var classGuess = Semantizer.decidedSemantizer[guessKey];
            if (isDecisionApplied || !classGuess) {
                return;
            }
            var classEntry = Semantizer.getGuessEntries(classGuess).find((guessEntry) => Semantizer_Classes.getDecidedClassLabel(guessEntry, classGuess) == assumption.class);
            if (!classEntry) {
                return;
            }
            var parentOptions = Semantizer_Classes.getDecidedClassification(classEntry, classGuess).parentOptions || [];
            var assumedParent = parentOptions.find((parentOption) => parentOption.parentLabel == assumption.superClass) || null;
            if (assumption.superClass && !assumedParent) {
                return;
            }
            isDecisionApplied = true;
            var readingIndex = Semantizer_Classes.getDecidedReadingIndex(classEntry);
            var classStep = Semantizer.workflowSteps.find((workflowStep) => workflowStep.guessKey == guessKey);
            var decision = assumedParent
                ? { readingIndex: readingIndex, superClassId: assumedParent.parentId, isChosenInLinks: true }
                : { readingIndex: readingIndex, superClassId: null, isLeftToLinks: true };
            Semantizer.applyDecision(classEntry, decision, classStep.chatStep, callback);
        });
        if (!isDecisionApplied) {
            return callback(assumption.superClass + " is no longer a superclass option of " + assumption.class);
        }
    };

    return self;
})();

export default Semantizer_Relations;
window.Semantizer_Relations = Semantizer_Relations;
