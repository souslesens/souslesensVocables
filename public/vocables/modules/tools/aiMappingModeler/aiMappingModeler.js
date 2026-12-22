import Axiom_activeLegend from "../axioms/axiom_activeLegend.js";

import SourceSelectorWidget from "../../uiWidgets/sourceSelectorWidget.js";
import VisjsGraphClass from "../../graph/VisjsGraphClass.js";
import Axioms_graph from "../axioms/axioms_graph.js";
import Axioms_suggestions from "../axioms/axioms_suggestions.js";
import CommonBotFunctions from "../../bots/_commonBotFunctions.js";
import CreateRestriction_bot from "../../bots/createRestriction_bot.js";
import common from "../../shared/common.js";
import Sparql_OWL from "../../sparqlProxies/sparql_OWL.js";
import Clipboard from "../../shared/clipboard.js";

import SimpleListSelectorWidget from "../../uiWidgets/simpleListSelectorWidget.js";
import JstreeWidget from "../../uiWidgets/jstreeWidget.js";
import OntologyModels from "../../shared/ontologyModels.js";
import AIMappingsDetails from "./aiMappingsDetails.js";
import Sparql_common from "../../sparqlProxies/sparql_common.js";
import AIDataSourceManager from "./aiDataSourcesManager.js";
import AIUIcontroller from "./aiUiController.js";
import AIMappingModeler_bot from "./aiMappingModeler_bot.js";
import "./aiMappingModeler_lookups_bot.js";
import PlantUmlTransformer from "../../graph/plantUmlTransformer.js";
import aiMappingModeler from "./aiMappingModeler.js";
import aiMappingColumnsGraph from "./aiMappingColumnsGraph.js";
import Lineage_sources from "../lineage/lineage_sources.js";
import MainController from "../../shared/mainController.js";
import aiDataSourcesManager from "./aiDataSourcesManager.js";
import AIMappingColumnsGraph from "./aiMappingColumnsGraph.js";
import authentication from "../../shared/authentification.js";
import AIColumnClassSuggestion from "./aiColumnClassSuggestion.js";
import AIColumnRestrictionSuggestion from "./aiColumnRestrictionSuggestion.js";
import AIKeyClassPropagation from "./aiKeyClassPropagation.js";

/**
 * AIMappingModeler module.
 * The AIMappingModeler tool helps creating new mappings from sources, and visualising and editing these mappings.
 * @module AIMappingModeler
 * @see [Tutorial: Overview]{@tutorial overview}
 */
var AIMappingModeler = (function () {
    var self = {};
    self.skipStats = false;

    self.maxItemsInJstreePerSource = 250;
    // self.maxItemsInJstree =400;
    /**
     * ID of the tree container.
     * @type {string}
     * @memberof module:AIMappingModeler
     */
    self.jstreeDivId = "mappingModeler_dataSourcesJstreeDiv";
    self.columnsMappingsObjects = ["Column", "RowIndex", "VirtualColumn", "URI", "Class"];
    self.currentTable = null;
    // object properties already restricted in the model between the two columns of the relation being drawn,
    // keyed by property URI : {restrictionType, cardinality}. These are the ones highlighted in yellow.
    self.currentRelationModelRestrictionsMap = {};
    /**
     * ID of the legend container.
     * @type {string}
     * @memberof module:AIMappingModeler
     */
    self.legendGraphDivId = "nodeInfosAxioms_activeLegendDiv";

    /**
     * Array defining the legend items for the graph.
     * Each item includes label, color, shape, and size properties.
     * @type {Array<{label: string, color: string, shape: string, size: number}>}
     * @memberof module:AIMappingModeler
     */
    self.legendItemsArray = [
        //{ label: "Table", color: "#a8da83", shape: "ellipse" },
        { label: "Column", color: "#cb9801", shape: "box", size: 14 },
        { label: "RowIndex", color: "#cb9801", shape: "triangle" },
        { label: "VirtualColumn", color: "#cb9801", shape: "square" },
        { label: "URI", color: "#bc7dec", shape: "square" },

        { label: "Class", color: "#00afef", shape: "box" },
    ];

    self.propertyColor = "#409304";
    // 10 minutes without modifying the graph
    self.accessDelayTimeout = 10 * 60;

    /**
     * Initializes the AIMappingModeler module.
     *
     * This method performs the following steps in sequence:
     * 1. Sets up the current source and initializes the UI menu bar.
     * 2. Loads the source configuration using `AIDataSourceManager`.
     * 3. Loads the HTML structure for the graph container.
     * 4. Initializes an empty VisJS graph canvas.
     * 5. Loads the VisJS mapping graph with data.
     * 6. Loads and sets up the lateral panel with tabs and the data source tree.
     *
     * @function onLoaded
     * @memberof module:AIMappingModeler
     * @returns {void}
     * @throws {Error} If any step in the initialization sequence fails.
     */
    self.onLoaded = function () {
        // A read only source can also arrive from the url or from a tool switch, not only from a click in the source selector.
        if (SourceSelectorWidget.refuseReadOnlySourceForMappingModeler(MainController.currentSource, "AIMappingModeler")) {
            return SourceSelectorWidget.showSourceDialog(true);
        }

        var tableStatsMap = {};
        var loadingSteps = [
            function (callbackSeries) {
                //reinitialize config (Change Source and reload after modification)
                AIDataSourceManager.currentConfig = {};
                AIDataSourceManager.rawConfig = {};
                self.currentTable = null;
                return callbackSeries();
            },
            function (callbackSeries) {
                AIMappingModeler.currentSLSsource = MainController.currentSource;
                Lineage_sources.loadedSources = {};
                UI.initMenuBar(function () {
                    self.loadSource(function () {
                        self.initResourcesMap(AIMappingModeler.currentSLSsource);
                        return callbackSeries();
                    });
                });
            },

            function (callbackSeries) {
                $("#graphDiv").load("./modules/tools/aiMappingModeler/html/aiMappingModeler_graphDiv.html", function (err) {
                    //$("#mainDialogDiv").dialog("open");
                    return callbackSeries();
                });
            },
            //init visjsGraph
            function (callbackSeries) {
                var visjsData = { nodes: [], edges: [] };
                AIMappingColumnsGraph.drawGraphCanvas(AIMappingColumnsGraph.graphDiv, visjsData, function () {
                    callbackSeries();
                });
            },
            //load visjs mapping graph

            function (callbackSeries) {
                AIMappingColumnsGraph.loadVisjsGraph(function (err) {
                    if (err) {
                        return callbackSeries();
                    }
                    return callbackSeries();
                });
            },
            // refuse access if another lastUpdate.user is too recent on mappingFile
            // concurencial access
            function (callbackSeries) {
                /*
                    if (aiDataSourcesManager?.currentConfig?.lastUpdate && authentication?.currentUser?.identifiant) {
                        if (aiDataSourcesManager.currentConfig.lastUpdate.user != authentication?.currentUser?.identifiant) {
                            var currentTime = new Date();
                            var lastUpdateDate = new Date(aiDataSourcesManager.currentConfig.lastUpdate?.date);
                            if (currentTime && lastUpdateDate) {
                                const diffMs = currentTime - lastUpdateDate;
                                const diffSeconds = diffMs / 1000;
                                if (diffSeconds && diffSeconds < self.accessDelayTimeout) {
                                    alert("Sorry another user is already editing the mapping,please come back later");
                                    window.location.href = "/";
                                }
                            }
                        }
                    }*/
                return callbackSeries();
            },
            //load visjs mapping graph
            function (callbackSeries) {
                $("#rightControlPanelDiv").load("./modules/tools/aiMappingModeler/html/mappingsGraphButtons.html", function (err) {
                    return callbackSeries();
                });
            },
            function (callbackSeries) {
                AIDataSourceManager.currentSlsvSource = AIMappingModeler.currentSLSsource;
                AIDataSourceManager.getSlsvSourceConfig(AIMappingModeler.currentSLSsource, function (err, result) {
                    if (err) {
                        return callbackSeries(err);
                    }

                    return callbackSeries();
                });
            },
            function (callbackSeries) {
                return callbackSeries();
                AIMappingColumnsGraph.drawClassesGraph();
                return callbackSeries();
            },
            function (callbackSeries) {
                // Non-blocking stats: paint tree instantly from in-memory cache, refresh in background after tree loads.
                if (self.skipStats) {
                    return callbackSeries();
                }
                var cachedStats = AIDataSourceManager.statsMapBySource[AIDataSourceManager.currentSlsvSource];
                if (cachedStats) {
                    tableStatsMap = cachedStats;
                    AIDataSourceManager.statsMap = cachedStats;
                }
                return callbackSeries();
            },
            function (callbackSeries) {
                $("#lateralPanelDiv").load("./modules/tools/aiMappingModeler/html/aiMappingModelerLeftPanel.html", function (err) {
                    $("#MappingModeler_leftTabs").tabs({
                        activate: function (event, ui) {
                            var tabId = $(ui.newPanel).attr("id");
                            AIUIcontroller.onActivateLeftPanelTab(tabId);
                            //  AIUIcontroller.activateRightPanel($(ui.newTab).text());
                        },
                    });
                    $($("#MappingModeler_leftTabs").children()[0]).css("border-radius", "0px");

                    /*
                        $($('#MappingModeler_leftTabs').children()[0]).find("*").removeAttr("class");
                        
                       
                        $($('#MappingModeler_leftTabs').children()[0]).find("li").addClass('lineage-tabDiv');
                        $($('#MappingModeler_leftTabs').children()[0]).find("a").css('text-decoration','none');*/
                    AIDataSourceManager.loaDataSourcesJstree(self.jstreeDivId, tableStatsMap, function (err) {
                        // Background stats refresh (non-blocking): self-heals from any change source (mapping modeler, SPARQL, other tools).
                        if (!self.skipStats) {
                            AIDataSourceManager.getTriplesStats(AIDataSourceManager.currentSlsvSource, function (statsErr, freshStats) {
                                if (statsErr) {
                                    return;
                                }
                                AIDataSourceManager.updateTreeStats(freshStats);
                                UI.message("Triple stats loaded");
                            });
                        }
                        return callbackSeries();
                    });
                    /*  $('#rightControlPanelDiv').load("./modules/tools/lineage/html/whiteBoardButtons.html", function () {
                            UI.resetWindowSize();
                        });*/
                });
            },
            // add the MappingModeler_currentDataSource div to set table message in topBar
            function (callbackSeries) {
                $("#MappingModeler_currentDataSourceDiv").remove();
                var datasourceDiv = `
                    <div class='w3-bar-item' style='display:flex' id="MappingModeler_currentDataSourceDiv">
                    <span style="font-weight: bold; font-size: 13px;margin-top:15px" id="MappingModeler_currentDataSource"></span>&nbsp;
                    </div>`;
                var topControlParent = $("#index_topContolPanel").parent();
                $(datasourceDiv).insertAfter(topControlParent);
                AIColumnClassSuggestion.prepare();
                return callbackSeries();
            },
        ];
        // a tool opened while this one still loads shares the same panels: the remaining steps would draw over it
        var stepsStoppedOnToolChange = loadingSteps.map(function (loadingStep) {
            return function (callbackSeries) {
                if (MainController.currentTool != "AIMappingModeler") {
                    return callbackSeries("AIMappingModeler left while loading");
                }
                loadingStep(callbackSeries);
            };
        });
        async.series(stepsStoppedOnToolChange, function (err) {
            if (err) {
                return err;
            }
        });
    };
    self.activateRightPanel = function (PanelLabel) {
        $(".mappingModeler_rightPanel").css("display", "none");

        if (PanelLabel == "Data Sources") {
            $("#mappingModeler_structuralPanel").css("display", "block");
        } else if (PanelLabel == "Mappings") {
            // $("#mappingModeler_mappingsPanel").css("display","block")
            $("#mappingModeler_structuralPanel").css("display", "block");
        } else if (PanelLabel == "Triples") {
            $("#mappingModeler_genericPanel").css("display", "block");
        } else {
            $("#mappingModeler_genericPanel").css("display", "block");
        }
    };

    /**
     *
     *  //manages number of items that can be shown in the tree or need a filter before added
     * @param resources
     * @return map[countItems,mappingClasses]
     */
    self.initSourcesMap = function (resources) {
        {
            const sourcesMap = {};
            resources.forEach(function (item) {
                if (!sourcesMap[item.source]) {
                    sourcesMap[item.source] = {
                        countItems: 0,
                        mappingClasses: {},
                    };
                }
                sourcesMap[item.source].countItems += 1;
            });

            var graphNodes = AIMappingColumnsGraph.visjsGraph.data.nodes.get();
            graphNodes.forEach(function (node) {
                if (node.data && node.data.type == "Class" && sourcesMap[node.data.source]) {
                    sourcesMap[node.data.source].mappingClasses[node.data.id] = 1;
                }
            });

            self.sourcesMap = sourcesMap;
        }
    };

    self.columnColor = "#cb9801";
    self.keyTextColor = "#888";
    self.aiWarningColor = "#c0392b";
    self.aiRejectedColor = "#d35400";

    // a column of the proposal tree with its keys, declared or found by the AI, the reason of an AI key on hover, and the
    // foreign keys the AI rejected, their reasons on hover
    self.getColumnNodeText = function (column) {
        var columnKeyText = AIDataSourceManager.getColumnKeyText(self.currentTable.name, column);
        var columnNodeText = $("<span>").css("color", self.columnColor).text(column)[0].outerHTML;
        if (columnKeyText) {
            var keySpan = $("<span>")
                .css({ color: self.keyTextColor, "font-size": "10px", "font-weight": "bold" })
                .attr("title", AIDataSourceManager.getColumnAiKeyReason(self.currentTable.name, column))
                .text(columnKeyText);
            columnNodeText += " " + keySpan[0].outerHTML;
        }
        var rejectedPairs = AIDataSourceManager.getColumnRejectedPairs(self.currentTable.name, column);
        if (rejectedPairs.length > 0) {
            var rejectedPairTexts = rejectedPairs.map(function (rejectedPair) {
                return "-> " + rejectedPair.referencedTable + "." + rejectedPair.referencedColumn + ": " + rejectedPair.reason;
            });
            var rejectedSpan = $("<span>").css({ color: self.aiRejectedColor, "font-size": "10px", "font-weight": "bold" }).attr("title", rejectedPairTexts.join("\n")).text("AI FK rejected");
            columnNodeText += " " + rejectedSpan[0].outerHTML;
        }
        return columnNodeText;
    };

    // the Columns title, followed by a warning when the AI found no column identifying the object of the table, its reason on
    // hover, or gave no decision on the table
    self.getColumnsNodeText = function () {
        var titleText = "<span style='font-weight:bold;font-size:large;color:" + self.columnColor + "'>Columns</span>";
        if (!self.currentTable) {
            return titleText;
        }
        var tableWithoutIdentifier = AIDataSourceManager.getTableWithoutIdentifier(self.currentTable.name);
        var warningSpan = $("<span>").css({ color: self.aiWarningColor, "font-size": "10px", "font-weight": "bold" });
        if (tableWithoutIdentifier) {
            var togetherText = tableWithoutIdentifier.columns.length > 0 ? ", " + tableWithoutIdentifier.columns.join(" + ") + " together" : "";
            warningSpan.attr("title", tableWithoutIdentifier.reason).text("AI: no identifier column, create a virtual column" + togetherText);
        } else if (AIDataSourceManager.isTableUndecided(self.currentTable.name)) {
            warningSpan.text("AI: no decision on the identifier of this table");
        } else {
            return titleText;
        }
        var columnsNodeText = titleText + " " + warningSpan[0].outerHTML;
        return columnsNodeText;
    };

    // the keys found by the AI arrive after the tree: the column nodes shown take them where they stand
    self.updateColumnNodeTexts = function () {
        var proposalTree = $("#suggestionsSelectJstreeDiv").jstree(true);
        var columnsNode = proposalTree ? proposalTree.get_node("Columns") : null;
        if (!columnsNode || !self.currentTable) {
            return;
        }
        proposalTree.rename_node("Columns", self.getColumnsNodeText());
        columnsNode.children.forEach(function (columnNodeId) {
            proposalTree.rename_node(columnNodeId, self.getColumnNodeText(columnNodeId));
        });
    };

    /**
     * Loads and initializes a suggestion tree in the specified container.
     * @function
     * @name loadSuggestionSelectJstree
     * @memberof module:AIMappingModeler
     * @param {Array<Object>} objects - The objects to populate the tree with.
     * @param {string} parentName - The name of the parent node.
     */
    self.loadSuggestionSelectJstree = function (objects, parentName, callback) {
        if ($("#suggestionsSelectJstreeDiv").jstree()) {
            try {
                $("#suggestionsSelectJstreeDiv").jstree().empty();
            } catch {}
        }
        self.filterSuggestionList = null;

        var options = {
            openAll: true,

            contextMenu: function (node, x) {
                var items = {};

                if (self.currentResourceType == "Column") {
                    items.showSampleData = {
                        label: "showSampleData",
                        action: function (_e) {
                            AIMappingModeler.showSampleData();
                        },
                    };
                }

                if (node.data && node.data.resourceType == "aiClassSuggestion") {
                    // the title of the readings and a value describe no resource
                    if (node.data.describedResource) {
                        items.nodeInfos = {
                            label: "Node Infos",
                            action: function (_e) {
                                AIColumnClassSuggestion.popupMenuResource = node.data.describedResource;
                                AIColumnClassSuggestion.showPopupMenuResourceInfos();
                            },
                        };
                    }
                    return items;
                }

                if (self.currentResourceType == "Class") {
                    if (node.data && node.data.resourceType != "searchClass") {
                        // only for classses
                        if (node.parents && node.parents.length > 2) {
                            if (node.parent && Lineage_sources.isSourceEditableForUser(node.parent)) {
                                items.showSampleData = {
                                    label: "deleteClass",
                                    action: function (_e) {
                                        // the class may come from an editable import, listed under its own source
                                        var classSource = node.parent;
                                        NodeInfosWidget.currentNode = node;
                                        NodeInfosWidget.currentNodeId = node.id;
                                        NodeInfosWidget.currentNode.data.source = classSource;
                                        NodeInfosWidget.currentSource = classSource;
                                        NodeInfosWidget.deleteNode(function () {
                                            NodeInfosWidget.currentNode = null;
                                            NodeInfosWidget.currentNodeId = null;
                                            NodeInfosWidget.currentSource = null;
                                            $("#suggestionsSelectJstreeDiv").jstree("delete_node", node.id);
                                            // the Classes tree is rebuilt from this list each time it opens
                                            self.allClasses = self.allClasses.filter(function (ontologyClass) {
                                                return ontologyClass.id != node.id;
                                            });
                                            delete self.allResourcesMap[node.id];
                                        });
                                    },
                                };
                            }
                        }
                    }
                }
                return items;
            },
            selectTreeNodeFn: self.onSuggestionsSelect,
        };
        var jstreeData = [];

        self.sourcesMap = {};
        var color = "#333";
        if (parentName == "Columns") {
            color = self.columnColor;
        } else if (parentName == "Classes") {
            color = "#00afef";
        } else if (parentName == "Properties") {
            color = self.propertyColor;
        }
        jstreeData.push({
            id: parentName,
            parent: "#", // AIMappingModeler.currentTable,
            text: parentName == "Columns" ? self.getColumnsNodeText() : "<span style='font-weight:bold;font-size:large;color:" + color + "'>" + parentName + "</span>",
            data: {
                id: parentName,
                label: parentName,
            },
        });

        if (parentName == "Classes" || parentName == "Properties") {
            var uniqueSources = {};
            var searchDone = {};

            self.initSourcesMap(objects);

            objects.forEach(function (item, index) {
                if (item.source) {
                    if (!uniqueSources[item.source]) {
                        uniqueSources[item.source] = jstreeData.length;

                        jstreeData.push({
                            id: item.source,
                            parent: parentName,
                            text: "<span style='font-size:larger;color:" + color + "'>" + item.source + "</span>",
                            data: {
                                id: item.source,
                                label: item.source,
                            },
                        });
                    }
                    if (self.sourcesMap[item.source].countItems < self.maxItemsInJstreePerSource || self.sourcesMap[item.source].mappingClasses[item.id]) {
                        jstreeData.push({
                            id: item.id,
                            parent: item.source,
                            text: "<span  style='color:" + color + ";background-color:" + (item?.highlight ?? "") + "'>" + item.label.split(":")[1] + "</span>",
                            data: {
                                id: item.id,
                                text: item.label.split(":")[1],
                                resourceType: item.resourceType,
                            },
                        });
                    } else if (!searchDone[item.source]) {
                        searchDone[item.source] = 1;
                        jstreeData.push({
                            id: common.getRandomHexaId(5),
                            parent: item.source,
                            text: "<span  style='font-weight:bold;color:" + color + "'> SEARCH...</span>",
                            data: {
                                resourceType: "search" + item.resourceType,
                                source: item.source,
                            },
                        });
                    }
                } else {
                    jstreeData.push({
                        id: item.id,
                        parent: parentName,
                        text: "<span  style='color:" + color + "'>" + item.label + "</span>",
                        data: {
                            id: item.id,
                            text: item.label,
                        },
                    });
                }
            });
            var sourceOrderArray = [AIMappingModeler.currentSLSsource];
            sourceOrderArray = sourceOrderArray.concat(Config.sources[AIMappingModeler.currentSLSsource].imports);
            if (parentName == "Classes") {
                CommonBotFunctions.addSearchClassNodes(jstreeData, sourceOrderArray, parentName, color, uniqueSources);
            }
            var startIndex = 2;
            if (parentName == "Properties") {
                startIndex = 7;
            }
            var index = 0;
            sourceOrderArray.forEach(function (source) {
                if (uniqueSources[source]) {
                    var jstreeIndex = uniqueSources[source];
                    common.array.moveItem(jstreeData, jstreeIndex + index, startIndex + index);
                    index++;
                }
            });
        } else {
            objects.forEach(function (item) {
                if (item != "" && item != "#") {
                    var itemText = parentName == "Columns" ? self.getColumnNodeText(item) : "<span  style='color:" + color + "'>" + item + "</span>";
                    jstreeData.push({
                        id: item,
                        parent: parentName,
                        text: itemText,
                        data: {
                            id: item,
                            label: item,
                        },
                    });
                }
            });
        }

        /*
        if (sourceIndex > -1) {
            if (parentName == "Properties") {
                common.array.moveItem(jstreeData, sourceIndex, 5);
            } else {
                common.array.moveItem(jstreeData, sourceIndex, 2);
            }
        }*/

        JstreeWidget.loadJsTree("suggestionsSelectJstreeDiv", jstreeData, options, function () {
            $("#suggestionsSelectJstreeDiv").css("overflow", "unset");
            if (callback) {
                callback();
            }
        });
    };

    /**
     * Initializes the active legend for a given container.
     * @function
     * @name initActiveLegend
     * @memberof module:AIMappingModeler
     * @param {string} divId - The ID of the container where the legend will be displayed.
     */
    self.initActiveLegend = function (divId, callback) {
        var options = {
            onLegendNodeClick: self.onLegendNodeClick,
            showLegendGraphPopupMenu: self.showLegendGraphPopupMenu,
            // xOffset: 300,
            horizontal: true,
        };
        Axiom_activeLegend.isLegendActive = true;
        self.legendItems = {};
        self.legendItemsArray.forEach(function (item) {
            self.legendItems[item.label] = item;
        });

        Axiom_activeLegend.drawLegend("nodeInfosAxioms_activeLegendDiv", self.legendItemsArray, options, function () {
            $("#nodeInfosAxioms_activeLegendDiv").find("canvas").addClass("coloredContainerImportant");
            if (callback) {
                callback();
            }
        });
    };

    /**
     * Hides specific resources in the legend based on the resource type.
     * @function
     * @name hideForbiddenResources
     * @memberof module:AIMappingModeler
     * @param {string} resourceType - The type of resource to hide.
     */
    self.hideForbiddenResources = function (resourceType) {
        var hiddenNodes = [];
        if (resourceType == "Table") {
            hiddenNodes.push("ObjectProperty");
            hiddenNodes.push("Class");
            hiddenNodes.push("Connective");
        }
        self.hideLegendItems(hiddenNodes);
    };

    /**
     * Handles the selection of a suggestion from the tree.
     * @function
     * @name onSuggestionsSelect
     * @memberof module:AIMappingModeler
     * @param {Object} event - The selection event object.
     * @param {Object} obj - The selected tree node object.
     */
    self.onSuggestionsSelect = function (event, obj) {
        if (obj.event && obj.event.type == "contextmenu") {
            return;
        }

        if (!AIDataSourceManager.currentConfig.currentDataSource) {
            return alert("Select a data source");
        }
        var resourceUri = obj.node.id;
        var newResource = null;
        var id = common.getRandomHexaId(8);
        if (resourceUri == "createClass") {
            return self.showCreateResourceBot("Class", null);
        } else if (resourceUri == "createObjectProperty") {
            return self.showCreateResourceBot("ObjectProperty", null);
        } else if (resourceUri == "function") {
            return self.predicateFunctionShowDialog();
        } else if (resourceUri == "valuesOfColumn") {
            return self.showValuesOfColumnPredicateDialog();
        } else if (self.currentResourceType == "Column") {
            if (AIMappingColumnsGraph.findColumnNode(self.currentTable.name, resourceUri)) {
                return alert("Column already exists in the graph");
            }
            newResource = AIMappingColumnsGraph.getVisjsColumnNode(self.currentTable.name, resourceUri);
            AIMappingColumnsGraph.drawResource(newResource, null, function () {
                AIMappingColumnsGraph.visjsGraph.data.edges.add(AIMappingColumnsGraph.getTableColumnEdge(self.currentTable.name, newResource.id));
            });
            AIColumnClassSuggestion.suggest(newResource);

            //  AIMappingColumnsGraph.graphActions. showColumnDetails(newResource)
            setTimeout(function () {
                self.onLegendNodeClick({ id: "Class" });
            }, 500);
        } else if (obj.node.data && obj.node.data.resourceType == "searchClass") {
            var word = prompt("class starts with... ");
            if (!word) {
                return;
            }
            word = word.toLowerCase();
            var jstreeData = [];
            var source = obj.node.data.source;
            var color = "#00afef";
            if (OntologyModels.isAboveMaxClasses(source)) {
                return CommonBotFunctions.addSearchClassMatches("suggestionsSelectJstreeDiv", source, word, color, function (matchingClass) {
                    // same label as the classes listed by getAllClasses
                    var prefixedLabel = self.getClassLabelInTool(source, matchingClass.label);
                    self.allResourcesMap[matchingClass.id] = { id: matchingClass.id, label: prefixedLabel, source: source, resourceType: "Class" };
                });
            }
            for (var resourceUri in self.allResourcesMap) {
                var item = self.allResourcesMap[resourceUri];
                var itemLabel = item.label.toLowerCase();
                var startWith = true;
                if (word.startsWith("*") || word.startsWith("%")) {
                    word = word.substring(1);
                    startWith = false;
                }
                if (item.resourceType == "Class" && item.source == source) {
                    var label = item.label;
                    if (label.split(":").length == 2) {
                        label = label.split(":")[1];
                    }
                    //  console.log(label)

                    if ((startWith && label.toLowerCase().indexOf(word) == 0) || (!startWith && label.toLowerCase().indexOf(word) > -1)) {
                        jstreeData.push({
                            id: item.id,
                            parent: item.source,
                            text: "<span  style='color:" + color + "'>" + label + "</span>",
                            data: {
                                id: item.id,
                                text: label,
                                resourceType: item.resourceType,
                            },
                        });
                    }
                }
            }
            if (jstreeData.length == 0) {
                return alert("no Match");
            }
            if (jstreeData.length > self.maxItemsInJstree) {
                return alert("to many matches");
            }

            JstreeWidget.addNodesToJstree("suggestionsSelectJstreeDiv", source, jstreeData, { positionLast: true });
        } else if (obj.node.data && obj.node.data.resourceType == "aiClassSuggestion") {
            AIColumnClassSuggestion.onTreeNodeSelect(obj.node.data);
        } else if (self.currentResourceType == "Class") {
            var classifiedNode = AIMappingColumnsGraph.currentGraphNode;
            AIColumnClassSuggestion.clearColumn(classifiedNode.id);
            var resource = self.allResourcesMap[resourceUri];
            newResource = {
                id: resourceUri,
                label: resource.label,
                shape: self.legendItems[self.currentResourceType].shape,
                color: self.legendItems[self.currentResourceType].color,
                data: {
                    id: resourceUri,
                    label: resource.label,
                    type: "Class",
                    source: resource.source,
                },
            };

            AIMappingColumnsGraph.drawResource(newResource);
            AIColumnRestrictionSuggestion.suggest(classifiedNode);
            AIKeyClassPropagation.proposeClassPropagation(classifiedNode, newResource);

            setTimeout(function () {
                self.onLegendNodeClick({ id: "Column" });
            }, 500);
        } else if (self.currentResourceType == "RowIndex") {
            var nodeInVisjsGraph = AIMappingColumnsGraph.visjsGraph.data.nodes.get().filter(function (node) {
                return node.data.dataTable == self.currentTable.name && node.data.type == "RowIndex";
            });
            if (nodeInVisjsGraph.length > 0) {
                return alert("Row index already exists in the graph");
            }
            newResource = {
                id: id,
                label: "#",
                shape: self.legendItems[self.currentResourceType].shape,
                color: self.legendItems[self.currentResourceType].color,
                size: 12,
                data: {
                    id: id,
                    label: "#",

                    type: self.currentResourceType,
                    dataTable: self.currentTable.name,
                    datasource: AIDataSourceManager.currentConfig.currentDataSource.id,
                },
            };
            AIMappingColumnsGraph.drawResource(newResource);
            setTimeout(function () {
                self.onLegendNodeClick({ id: "Class" });
            }, 500);
        } else if (self.currentResourceType == "VirtualColumn") {
            // Verify that he not already exists
            var nodeInVisjsGraph = AIMappingColumnsGraph.visjsGraph.data.nodes.get().filter(function (node) {
                return node.data.dataTable == self.currentTable.name && node.data.type == "VirtualColumn" && resourceUri == node.label;
            });
            if (nodeInVisjsGraph.length > 0) {
                return alert("Column already exists in the graph");
            }
            newResource = {
                id: id,
                label: resourceUri,
                shape: self.legendItems[self.currentResourceType].shape,
                color: self.legendItems[self.currentResourceType].color,
                size: 12,

                data: {
                    id: resourceUri,
                    label: resourceUri,
                    type: self.currentResourceType,
                    dataTable: self.currentTable.name,
                    datasource: AIDataSourceManager.currentConfig.currentDataSource.id,
                },
            };
            AIMappingColumnsGraph.drawResource(newResource, null, function (err) {
                var edge = {
                    to: id,
                    from: self.currentTable.name,
                };
                AIMappingColumnsGraph.visjsGraph.data.edges.add(edge);
            });
            setTimeout(function () {
                self.onLegendNodeClick({ id: "Class" });
            }, 500);
        } else if (self.currentResourceType == "ObjectProperty") {
            var smooth = null;
            var property = self.allResourcesMap[resourceUri];
            if (self.currentRelation) {
                self.currentRelation.data = { type: "Objectproperty", propId: resourceUri };

                var color = self.propertyColor;
                var arrowType = null;
                // ObjectProperty
                if (self.allResourcesMap[resourceUri]) {
                    self.currentRelation.label = self.allResourcesMap[resourceUri].label;
                    arrowType = "diamond";
                } else {
                    //other
                    smooth = { type: "curvedCW" };
                    self.currentRelation.label = resourceUri;
                    color = "#333";
                }

                var isBothClasses = AIMappingColumnsGraph.isClassColumn(self.currentRelation.from) && AIMappingColumnsGraph.isClassColumn(self.currentRelation.to);

                var createEdge = function (restrictionType, cardinality) {
                    var edge = AIMappingColumnsGraph.getVisjsObjectPropertyEdge(
                        self.currentRelation.from.id,
                        self.currentRelation.to.id,
                        self.currentRelation.label,
                        arrowType,
                        property,
                        resourceUri,
                        color,
                        restrictionType,
                        cardinality,
                    );
                    AIMappingColumnsGraph.addEdge([edge]);
                    self.currentRelation = null;
                    self.currentRelationModelRestrictionsMap = {};
                    AIMappingColumnsGraph.relationMessage();
                    JstreeWidget.empty("suggestionsSelectJstreeDiv");
                };

                var modelRestriction = self.currentRelationModelRestrictionsMap[resourceUri];
                if (isBothClasses && modelRestriction) {
                    createEdge(modelRestriction.restrictionType, modelRestriction.cardinality);
                } else if (isBothClasses) {
                    self.promptRestrictionType(self.currentSLSsource, self.currentRelation.from.classId, resourceUri, function (err, restrictionType, cardinality) {
                        createEdge(restrictionType, cardinality);
                    });
                } else {
                    createEdge(null, null);
                }
            }
        }
    };

    self.promptRestrictionType = function (source, fromClassId, propertyUri, callback) {
        var botParams = {
            source: source,
            currentNode: { id: fromClassId },
            objectPropertyUri: propertyUri,
        };
        CreateRestriction_bot.start(CreateRestriction_bot.workflowChooseConstraintTypeFn, botParams, function (err) {
            if (err) return callback(err);
            var restrictionType = CreateRestriction_bot.params.constraintType ? CreateRestriction_bot.params.constraintType.trim() : "http://www.w3.org/2002/07/owl#someValuesFrom";
            var cardinality = null;
            if (restrictionType.indexOf("ardinality") > -1) {
                cardinality = {
                    type: restrictionType,
                    value: CreateRestriction_bot.params.cardinality,
                };
            }
            callback(null, restrictionType, cardinality);
        });
    };

    /**
     * Handles a click on a legend node to perform specific actions based on the node type.
     * @function
     * @name onLegendNodeClick
     * @memberof module:AIMappingModeler
     * @param {Object} node - The legend node clicked, containing its ID and properties.
     * @param {Object} event - The click event triggering the action.
     *
     * @description
     * Performs actions such as:
     * - Creating a specific URI resource.
     * - Loading suggestions for columns, classes, or properties.
     * - Managing virtual columns or row indices.
     */
    self.onLegendNodeClick = function (node, event) {
        $("#mappingModeler_relationInfos").html("");
        if (!node) {
            return;
        }

        self.currentResourceType = node.id;
        if (self.currentResourceType == "URI") {
            var params = {
                title: "Create SpecificURI",
            };

            AIMappingModeler_bot.start(AIMappingModeler_bot.workflowCreateSpecificResource, params, function (err, result) {
                var params = AIMappingModeler_bot.params;

                var graphUri = Config.sources[AIMappingModeler.currentSLSsource].graphUri;
                var uri = common.getURI(params.rdfsLabel, AIMappingModeler.currentSLSsource, params.uriType, null);
                if (params.rdfsLabel) {
                    var newResource = {
                        id: uri,
                        label: params.rdfsLabel,
                        shape: self.legendItems[self.currentResourceType].shape,
                        color: self.legendItems[self.currentResourceType].color,
                        level: 0,
                        data: {
                            id: uri,
                            label: params.rdfsLabel,
                            rdfsLabel: params.rdfsLabel,
                            type: "URI",
                            rdfType: params.rdfType,
                            uriType: "fromLabel",
                            dataTable: self.currentTable.name,
                            datasource: self.currentDataSource,
                        },
                    };

                    AIMappingColumnsGraph.drawResource(newResource);
                }
            });
        } else if (self.currentResourceType == "Column") {
            self.loadSuggestionSelectJstree(self.currentTable.columns, "Columns");
            AIColumnClassSuggestion.onColumnsListed();
            //common.fillSelectOptions("axioms_legend_suggestionsSelect", self.currentTable.columns, false);
        } else if (self.currentResourceType == "Class") {
            var newObject = { id: "createClass", label: "_Create new Class_" };
            self.getAllClasses(AIMappingModeler.currentSLSsource, function (err, classes) {
                if (err) {
                    return MainController.errorAlert(err);
                }

                var classesCopy = JSON.parse(JSON.stringify(classes));
                classesCopy.unshift(newObject);
                self.loadSuggestionSelectJstree(classesCopy, "Classes", AIColumnClassSuggestion.showInTree);
            });
        } else if (self.currentResourceType == "ObjectProperty") {
            var newObjects = [
                { id: "createObjectProperty", label: "_Create new ObjectProperty_" },
                { id: "function", label: "function" },
                { id: "valuesOfColumn", label: "values Of column" },
                { id: "rdfs:member", label: "_rdfs:member_" },
                { id: "rdf:type", label: "_rdf:type_" },
                { id: "rdfs:subClassOf", label: "_rdfs:subClassOf_" },
                { id: "rdf:type", label: "_rdf:type_" },
            ];
            var options = { includesnoConstraintsProperties: true };
            var fromLabel = AIMappingColumnsGraph.visjsGraph.data.nodes.get(self.currentRelation.from.id).label;
            var toLabel = AIMappingColumnsGraph.visjsGraph.data.nodes.get(self.currentRelation.to.id).label;
            //Axioms_suggestions.getValidPropertiesForClasses(AIMappingModeler.currentSLSsource, self.currentRelation.from.classId, self.currentRelation.to.classId, options, function (err, properties) {
            AIMappingColumnsGraph.relationMessage(fromLabel, toLabel);

            var fromClassId = self.currentRelation.from.classId;
            var toClassId = self.currentRelation.to.classId;
            var fromClassIsUri = fromClassId && fromClassId.startsWith("http");
            var toClassIsUri = toClassId && toClassId.startsWith("http");
            if (!fromClassIsUri || !toClassIsUri) {
                var missingClassLabels = [];
                if (!fromClassIsUri) {
                    missingClassLabels.push('"' + fromLabel + '"');
                    fromClassId = null;
                }
                if (!toClassIsUri) {
                    missingClassLabels.push('"' + toLabel + '"');
                    toClassId = null;
                }
                alert(
                    "Warning: column" +
                        (missingClassLabels.length > 1 ? "s " : " ") +
                        missingClassLabels.join(" and ") +
                        " ha" +
                        (missingClassLabels.length > 1 ? "ve" : "s") +
                        " no associated class. No constraint help is available - all properties will be shown.",
                );
            }

            OntologyModels.getAllowedPropertiesBetweenNodes(AIMappingModeler.currentSLSsource, fromClassId, toClassId, { keepSuperClasses: true }, function (err, result) {
                if (err) {
                    return MainController.errorAlert(err);
                }
                var properties = [];
                for (var group in result.constraints) {
                    for (var propId in result.constraints[group]) {
                        properties.push({
                            id: propId,
                            label: result.constraints[group][propId].label,
                            source: result.constraints[group][propId].source,
                            resourceType: "ObjectProperty",
                        });
                    }
                }
                properties = common.array.distinctValues(properties, "id");
                properties = common.array.sort(properties, "label");
                properties.forEach(function (item) {
                    if (!item.label) {
                        item.label = Sparql_common.getLabelFromURI(item.id);
                    }
                    item.label = self.getClassLabelInTool(item.source, item.label);
                });
                properties = common.array.sort(properties, "label");
                //To add NewObjects only one time
                var propertiesCopy = JSON.parse(JSON.stringify(properties));
                propertiesCopy.unshift(...newObjects);

                AIMappingModelerRelations.listPossibleRelations(function (err, jstreeData) {
                    if (err) {
                        MainController.errorAlert(err);
                    }
                    self.currentRelationModelRestrictionsMap = {};
                    jstreeData.forEach(function (item) {
                        if (item?.data?.fromColumn?.id == self.currentRelation.from.id && item?.data?.toColumn?.id == self.currentRelation.to.id) {
                            var restrictionProperty = propertiesCopy.filter(function (prop) {
                                return prop.id == item?.data?.property?.id;
                            });
                            if (restrictionProperty.length > 0) {
                                restrictionProperty[0].highlight = "yellow";
                                // property already restricted in the model : its constraint type and cardinality
                                // will be reused as is when the user picks it, without asking anything.
                                // a same property can carry several restrictions between the two classes, the
                                // cardinality one is the most specific so it wins
                                var alreadyMappedRestriction = self.currentRelationModelRestrictionsMap[item.data.property.id];
                                if (!alreadyMappedRestriction || !alreadyMappedRestriction.cardinality) {
                                    self.currentRelationModelRestrictionsMap[item.data.property.id] = {
                                        restrictionType: item.data.restrictionType,
                                        cardinality: item.data.cardinality,
                                    };
                                }
                            }
                        }
                    });

                    self.loadSuggestionSelectJstree(propertiesCopy, "Properties");
                });

                //self.setSuggestionsSelect(properties, false, newObjects);
            });
        } else if (self.currentResourceType == "RowIndex") {
            self.onSuggestionsSelect(null, { node: { id: "RowIndex" } });
        } else if (self.currentResourceType == "VirtualColumn") {
            var columnName = prompt("Virtual column name");
            if (columnName) {
                self.onSuggestionsSelect(null, { node: { id: columnName } });
            }
        }
    };

    /**
     * Displays the legend graph popup menu (TO DO).
     * @function
     * @name showLegendGraphPopupMenu
     * @memberof module:AIMappingModeler
     */
    self.showLegendGraphPopupMenu = function () {};

    /**
     * Retrieves all classes from the specified source or the current source if none is provided.
     * Caches the result to avoid redundant API calls.
     *
     * @function
     * @name get    AllClasses
     * @memberof module:AIMappingModeler
     * @param {string} source - The source to retrieve classes from. Defaults to `self.currentSource` if not provided.
     * @param {function} callback - Callback function to handle the result. Receives two arguments: error and result.
     *
     * @description
     * - If the classes are already cached in `self.allClasses`, returns the cached list.
     * - Otherwise, fetches all classes using `CommonBotFunctions.listSourceAllClasses`.
     * - Filters out duplicate class IDs and formats labels with source prefixes.
     * - The resulting class list is sorted alphabetically by label.
     * - Calls the callback with the formatted list or an error if the API call fails.
     */
    self.getAllClasses = function (source, callback) {
        if (!source) {
            source = AIMappingModeler.currentSLSsource;
        }
        if (!self.allClasses) {
            CommonBotFunctions.listSourceAllClasses(source, false, [], function (err, result) {
                if (err) {
                    return callback(err.responseText);
                }
                self.allClasses = [];
                var uniqueIds = {};
                result.forEach(function (item) {
                    if (!uniqueIds[item.id]) {
                        uniqueIds[item.id] = 1;
                        item.label = item.label; //.replace(/ /g, "_");
                        item.resourceType = "Class";
                        self.allClasses.push(item);
                    }
                });
                self.allClasses.forEach(function (item) {
                    if (item.source) {
                        item.label = self.getClassLabelInTool(item.source, item.label);
                    }
                });
                self.allClasses = common.array.sort(self.allClasses, "label");
                common.array.sort(self.allClasses, "label");
                if (callback) {
                    return callback(null, self.allClasses);
                }
                return self.allClasses;
            });
        } else {
            if (callback) {
                return callback(null, self.allClasses);
            }
            return self.allClasses;
        }
    };

    self.clearSourceClasses = function (source, callback) {
        // the class lists are rebuilt from the model once it is reloaded from the triple store
        OntologyModels.clearOntologyModelCache(source, function (err) {
            if (err) {
                return MainController.errorAlert(err);
            }
            self.initResourcesMap(source, function (err) {
                if (err) {
                    return MainController.errorAlert(err);
                }
                if (callback) {
                    callback();
                }
            });
        });
    };

    /**
     * Retrieves all object properties from the specified source or the current source if none is provided.
     * Caches the result to avoid redundant API calls.
     *
     * @function
     * @name getAllProperties
     * @memberof module:AIMappingModeler
     * @param {string} source - The source to retrieve properties from. Defaults to `self.currentSource` if not provided.
     * @param {function} callback - Callback function to handle the result. Receives two arguments: error and result.
     *
     * @description
     * - If the properties are already cached in `self.allProperties`, returns the cached list.
     * - Otherwise, fetches all object properties using `CommonBotFunctions.listSourceAllObjectProperties`.
     * - Filters out duplicate property IDs and prepares labels for each property.
     * - Sorts the resulting property list alphabetically by label.
     * - Calls the callback with the formatted list or an error if the API call fails.
     *
     * @example
     * self.getAllProperties("mySource", function(err, properties) {
     *     if (err) {
     *         console.error(err);
     *     } else {
     *         console.log(properties);
     *     }
     * });
     */
    self.getAllProperties = function (source, callback) {
        if (!source) {
            source = AIMappingModeler.currentSLSsource;
        }

        if (!self.allProperties) {
            CommonBotFunctions.listSourceAllObjectProperties(source, null, function (err, result) {
                if (err) {
                    return callback(err.responseText);
                }
                self.allProperties = [];
                var uniqueIds = {};
                result.forEach(function (item) {
                    if (!uniqueIds[item.id]) {
                        uniqueIds[item.id] = item.label;

                        item.label = item.label; //,.replace(/ /g, "_");
                        item.resourceType = "ObjectProperty";
                        self.allProperties.push(item);
                    } else {
                        // in case there label is different from label calculated from uri, we keep the true label get from rdfs:label
                        var labelFromUri = Sparql_common.getLabelFromURI(item.id);
                        if (labelFromUri != item.label && labelFromUri == uniqueIds[item.id]) {
                            self.allProperties.find(function (prop) {
                                return prop.id == item.id;
                            }).label = item.label;
                        }
                    }
                });
                common.array.sort(self.allProperties, "label");
                if (callback) {
                    return callback(null, self.allProperties);
                }
                return self.allProperties;
            });
        } else {
            if (callback) {
                return callback(null, self.allProperties);
            }
            return self.allProperties;
        }
    };

    /**
     * Hides or shows legend items based on the provided list of nodes to keep visible.
     *
     * @function
     * @name hideLegendItems
     * @memberof module:AIMappingModeler
     * @param {Array} hiddenNodes - Array of node IDs to keep visible. If not provided, all legend items are hidden.
     *
     * @description
     * - Retrieves all legend node IDs from `Axiom_activeLegend.data.nodes`.
     * - Iterates through each node ID, marking them as `hidden` if they are not in the `hiddenNodes` list.
     * - Updates the visibility of legend items using `self.updateNode`.
     *
     * @example
     * self.hideLegendItems(["node1", "node2"]);
     */
    self.hideLegendItems = function (hiddenNodes) {
        var legendNodes = Axiom_activeLegend.data.nodes.getIds();
        var newNodes = [];
        legendNodes.forEach(function (nodeId) {
            var hidden = !hiddenNodes || hiddenNodes.indexOf(nodeId) > -1;
            newNodes.push({ id: nodeId, hidden: hidden });
        });
        self.updateNode(newNodes);
    };

    /*
       if unique, filters exiting nodes in graph before showing list
       *
        */
    self.setSuggestionsSelect = function (items, unique, newOptions, drawGraphFn) {
        if (unique) {
            var existingNodeIds = AIMappingColumnsGraph.visjsGraph.data.nodes.getIds();
            var filteredItems = [];
            items.forEach(function (item) {
                if (existingNodeIds.indexOf(item.id) < 0) {
                    filteredItems.push(item);
                }
            });
        } else {
            filteredItems = items;
        }
        if (newOptions) {
            if (!Array.isArray(newOptions)) {
                newOptions = [newOptions];
            }
            newOptions.forEach(function (newOption, index) {
                filteredItems.splice(index, 0, newOption);
            });
        }
        common.fillSelectOptions("axioms_legend_suggestionsSelect", filteredItems, false, "label", "id");
    };

    /**
     * Initializes a map containing all classes and properties for a given source.
     *
     * @function
     * @name initResourcesMap
     * @memberof module:AIMappingModeler
     * @param {string} source - The data source from which resources are fetched.
     * @param {function} callback - Callback function invoked after resources are initialized. Receives two arguments: error and result.
     *
     * @description
     * - Initializes `self.allResourcesMap` as an empty object.
     * - Resets `self.allClasses` and `self.allProperties` to `null`.
     * - Calls `self.getAllClasses` to fetch all classes, adding each to the `self.allResourcesMap` by ID.
     * - Calls `self.getAllProperties` to fetch all properties, adding each to the `self.allResourcesMap` by ID.
     * - If a callback is provided, it is invoked after all resources are processed.
     *
     * @example
     * self.initResourcesMap("mySource", function(err, result) {
     *     if (err) {
     *         console.error(err);
     *     } else {
     *         console.log("Resources initialized:", self.allResourcesMap);
     *     }
     * });
     */
    self.initResourcesMap = function (source, callback) {
        self.allResourcesMap = {};
        self.allClasses = null;
        self.allProperties = null;

        self.getAllClasses(source, function (err, result) {
            if (err) {
                return callback(err);
            }
            result.forEach(function (item) {
                self.allResourcesMap[item.id] = item;
            });
            self.getAllProperties(source, function (err, result) {
                if (err) {
                    return callback(err);
                }
                result.forEach(function (item) {
                    self.allResourcesMap[item.id] = item;
                });
                if (callback) {
                    return callback(err, result);
                }
            });
        });
    };

    /**
     * Clears the current graph mappings and resets the graph canvas.
     *
     * @function
     * @name clearMappings
     * @memberof module:AIMappingModeler
     *
     * @description
     * - Clears the `visjsGraph` object, which contains the graph visualization data.
     * - Removes all content from the graph's HTML container using its ID.
     * - Resets `self.visjsGraph` to `null`.
     * - Reinitializes an empty graph canvas using `self.drawGraphCanvas` with empty nodes and edges.
     *
     * @example
     * self.clearMappings();
     */
    self.clearMappings = function () {
        if (aiMappingColumnsGraph.visjsGraph.isGraphNotEmpty()) {
            if (!confirm("Warning ! if you continue all mappings for this source will be permanently  lost")) {
                return;
            }
        }
        $("#" + AIMappingColumnsGraph.graphDivId).html("");
        AIMappingColumnsGraph.clearGraph();
    };

    self.restartMappings = function () {
        if (!confirm("Do you want to delete all mappings ")) {
            return;
        }
        if (!confirm("Are you sure")) {
            return;
        }
        AIColumnClassSuggestion.clearAll();
        var visjsData = { nodes: [], edges: [] };
        AIMappingColumnsGraph.visjsGraph.data = visjsData;
        AIMappingColumnsGraph.saveVisjsGraph(function () {
            AIMappingColumnsGraph.loadVisjsGraph();
        });
    };
    /**
     * Displays the create resource bot and starts the resource creation workflow based on the provided resource type.
     *
     * @function
     * @name showCreateResourceBot
     * @memberof module:AIMappingModeler
     *
     * @param {string} resourceType - The type of resource to create ("Class" or "ObjectProperty").
     * @param {Array} filteredUris - The URIs to filter the resource creation process.
     *
     * @description
     * - Initializes the workflow for creating a new resource based on the resource type.
     * - If the resource type is "Class", it uses the `workflowNewClass` workflow, otherwise, if it's "ObjectProperty", it uses the `workflowNewObjectProperty` workflow.
     * - Updates internal data structures (`allClasses`, `allProperties`, `allResourcesMap`) with the newly created resource.
     * - Adds the new resource to a suggestion list displayed in a jsTree widget.
     * - If the resource type is invalid, it alerts the user.
     *
     * @example
     * self.showCreateResourceBot("Class", filteredUris);
     */
    self.showCreateResourceBot = function (resourceType, filteredUris) {
        var botWorkFlow;
        if (resourceType == "Class") {
            botWorkFlow = CreateAxiomResource_bot.workflowNewClass;
            // Axiom_manager.allClasses=null;
        } else if (resourceType == "ObjectProperty") {
            botWorkFlow = CreateAxiomResource_bot.workflowNewObjectProperty;
            //  Axiom_manager.allProperties=null;
        } else {
            return alert("no valid resourceType");
        }
        var params = { source: AIMappingModeler.currentSLSsource, filteredUris: filteredUris };
        return CreateAxiomResource_bot.start(botWorkFlow, params, function (err, result) {
            if (err) {
                return MainController.errorAlert(err);
            }
            self.registerCreatedResource(resourceType, CreateAxiomResource_bot.params.newObject);
        });
    };

    // the start of the source name, or the whole name when another source of the mapping starts the same: sully-iof-2 and
    // sully_table_schema would both be "sul"
    self.getClassLabelInTool = function (source, label) {
        var shortPrefix = source.substring(0, 3);
        var currentSource = MainController.currentSource;
        var currentSourceConfig = Config.sources[currentSource] || {};
        var mappingSources = [currentSource].concat(currentSourceConfig.imports || []);
        var isShortPrefixShared = mappingSources.some((mappingSource) => mappingSource && mappingSource != source && mappingSource.startsWith(shortPrefix));
        var sourcePrefix = isShortPrefixShared ? source : shortPrefix;
        var classLabel = sourcePrefix + ":" + label;
        return classLabel;
    };

    self.registerCreatedResource = function (resourceType, newObject) {
        var previousLabel = newObject.label;
        newObject.label = self.getClassLabelInTool(AIMappingModeler.currentSLSsource, newObject.label);
        // update Axiom_manager
        newObject.source = AIMappingModeler.currentSLSsource;
        if (resourceType == "Class") {
            self.allClasses.push(newObject);
        } else if (resourceType == "ObjectProperty") {
            self.allProperties.push(newObject);
        }
        self.allResourcesMap[newObject.id] = newObject;
        // update suggestion select jsTree
        var jstreeData = Object.values($("#suggestionsSelectJstreeDiv").jstree()._model.data);
        jstreeData.push({
            id: newObject.id,
            text: previousLabel,
            parent: AIMappingModeler.currentSLSsource,
            data: {
                id: newObject.id,
                text: newObject.label,
                resourceType: "Class",
            },
        });
        if (!$("#suggestionsSelectJstreeDiv").jstree().get_node(AIMappingModeler.currentSLSsource)) {
            jstreeData.push({
                id: AIMappingModeler.currentSLSsource,
                text: AIMappingModeler.currentSLSsource,
                parent: resourceType == "Class" ? "Classes" : "Properties",
                data: {
                    id: AIMappingModeler.currentSLSsource,
                    text: AIMappingModeler.currentSLSsource,
                },
            });
        }
        JstreeWidget.updateJstree("suggestionsSelectJstreeDiv", jstreeData, { openAll: true });
    };

    /**
     * Sends a request to generate and display sample triples based on the provided mappings.
     *
     * @function
     * @name viewSampleTriples
     * @memberof module:AIMappingModeler
     *
     * @param {Object} mappings - The mappings to be applied as a filter when generating the sample triples.
     *
     * @description
     * - Constructs a payload with the current source, data source, table name, and options.
     * - Sends a POST request to the server to generate sample triples based on the provided mappings.
     * - Displays the generated triples in a data table using `AITripleFactory.showTriplesInDataTable`.
     * - Shows a dialog with the generated triples and allows the user to close the dialog.
     * - If an error occurs during the request, an alert is shown with the error message.
     *
     * @example
     * self.viewSampleTriples(mappings);
     */
    self.viewSampleTriples = function (mappings) {
        var options = {};
        if (Config.clientSocketId) {
            options.clientSocketId = Config.clientSocketId;
        }
        options.deleteOldGraph = false;
        options.sampleSize = 500;
        options.mappingsFilter = mappings;
        UI.message("creating triples...");
        var payload = {
            source: AIMappingModeler.currentSLSsource,
            datasource: AIMappingModeler.currentDataSource,
            table: AIMappingModeler.currentTable.name,
            options: JSON.stringify(options),
        };
        $.ajax({
            type: "POST",
            url: `${Config.apiUrl}/kg/triples`,
            data: payload,
            dataType: "json",
            success: function (result, _textStatus, _jqXHR) {
                AITripleFactory.showTriplesInDataTable(result);
                $("#mainDialogDiv").parent().css("z-index", 1);
                $("#mainDialogDiv").dialog({
                    close: function (event, ui) {
                        $("#mainDialogDiv").parent().css("z-index", "unset");
                    },
                });
                UI.message("", true);
            },
            error(err) {
                if (callback) {
                    return callback(err.responseText);
                }
                MainController.errorAlert(err);
                return err;
            },
        });
    };

    /**
     * Filters the suggestion tree based on the input keyword.
     *
     * @function
     * @name filterSuggestionTree
     * @memberof module:AIMappingModeler
     *
     * @description
     * - Retrieves the input keyword from the filter field and converts it to lowercase.
     * - Checks if the suggestion tree data exists and creates a copy of it if necessary.
     * - Filters the nodes in the suggestion tree, only including leaf nodes whose text contains the keyword.
     * - Updates the jstree with the filtered nodes using `JstreeWidget.updateJstree`.
     *
     * @example
     * self.filterSuggestionTree();
     */
    self.filterSuggestionTree = function () {
        var keyword = $("#mappingModeler_suggestionsnput").val();
        var data = $("#suggestionsSelectJstreeDiv").jstree()._model.data;
        /*if(!keyword){
            return;
        }*/
        if (!data) {
            return;
        }
        if (!self.filterSuggestionList) {
            self.filterSuggestionList = JSON.parse(JSON.stringify(data));
        }
        keyword = keyword.toLowerCase();

        // the AI readings change after the copy: taken as they are now, first under Classes
        var newData = self.currentResourceType == "Class" ? AIColumnClassSuggestion.getTreeNodes() : [];
        Object.keys(self.filterSuggestionList).forEach(function (nodeId) {
            var node = self.filterSuggestionList[nodeId];
            if (node.data && node.data.resourceType == "aiClassSuggestion") {
                return;
            }
            // We filter only last leafs of jstree
            if (node.children.length == 0) {
                var node_text = node.text.toLowerCase();
                if (node_text.includes(keyword)) {
                    newData.push(node);
                }
            } else {
                newData.push(node);
            }
        });

        JstreeWidget.updateJstree("suggestionsSelectJstreeDiv", newData, { openAll: true });
    };

    /**
     * Opens a dialog displaying a function from an external HTML file.
     *
     * @function
     * @name predicateFunctionShowDialog
     * @memberof module:AIMappingModeler
     *
     * @description
     * - Loads the HTML content from `functionDialog.html` into the `#smallDialogDiv` element.
     * - Opens the dialog to display the loaded content.
     *
     * @example
     * self.predicateFunctionShowDialog();
     */
    self.predicateFunctionShowDialog = function () {
        $("#smallDialogDiv").load("./modules/tools/aiMappingModeler/html/functionDialog.html", function () {
            UI.openDialog("smallDialogDiv", { title: " Mapping Function" });
            UI.clampAndCenterDialog("smallDialogDiv");
        });
    };

    self.showValuesOfColumnPredicateDialog = function () {
        var loadFn = function (callback) {
            var data = [];
            AIMappingModeler.currentTable.columns.forEach(function (column) {
                data.push({ id: column, label: column, parent: "#" });
            });
            return callback(data);
        };

        SimpleListSelectorWidget.showDialog(null, loadFn, function (value) {
            if (value) {
                var edge = {
                    from: self.currentRelation.from.id,
                    to: self.currentRelation.to.id,
                    label: "_valuesOfColumn_" + value,
                    arrows: {
                        to: {
                            enabled: true,
                            type: "diamond",
                        },
                    },

                    data: {
                        id: "_valuesOfColumn_" + value,
                        type: "valuesOfColumn",
                        column: value,
                        source: self.currentSLSsource,
                    },
                    color: "#375521",
                };
            }
            AIMappingColumnsGraph.addEdge([edge]);
            $("#smallDialogDiv").dialog("close");
        });

        return;

        /*  var html="<div style='width:350px;heigth:500px;overflow:auto'>" +
              "<div id='mappingModeler_columnsJstreeDiv'></div>"+
              "</div>" +
              "<div>" +
              "<button onclick=' AIMappingModeler.validateValuesOfColumnPredicateDialog()'>OK</button>" +
              "</div>"
          $("#smallDialogDiv").html(html)
          $("#smallDialogDiv").dialog("option","title","Choose ")
          $("#smallDialogDiv").dialog("open")
          JstreeWidget.loadJsTree("mappingModeler_columnsJstreeDiv",jstreeData,{withCheckboxes:true,openAll: true})*/
    };

    self.validateValuesOfColumnPredicateDialog = function () {};

    /**
     * Adds a predicate function edge to the current graph.
     *
     * @function
     * @name addPredicateFunction
     * @memberof module:AIMappingModeler
     *
     * @description
     * - Creates an edge with a label "_function_" and a diamond-shaped arrow pointing to the target node.
     * - The edge's data contains the function body retrieved from the `#MappingModeler_fnBody` input field.
     * - Adds the edge to the graph and then closes the dialog displaying the function input.
     *
     * @example
     * self.addPredicateFunction();
     */
    self.addPredicateFunction = function () {
        var edge = {
            from: self.currentRelation.from.id,
            to: self.currentRelation.to.id,
            label: "_function_",
            arrows: {
                to: {
                    enabled: true,
                    type: "diamond",
                },
            },

            data: {
                id: "function{" + $("#MappingModeler_fnBody").val() + "}",
                type: "function",
                source: "function",
            },
            color: "#375521",
        };
        AIMappingColumnsGraph.addEdge([edge]);
        $("#smallDialogDiv").dialog("close");
    };

    /**
     * Loads the current source data and hides the graph edition buttons.
     *
     * @function
     * @name loadSource
     * @memberof module:AIMappingModeler
     *
     * @param {Function} callback - The function to be executed once the source is loaded successfully.
     *
     * @description
     * - Uses `Lineage_sources.loadSources` to load the current source specified in `MainController.currentSource`.
     * - On success, hides the graph edition buttons and calls the provided callback function.
     * - If an error occurs during the loading process, an alert is displayed with the error message.
     *
     * @example
     * self.loadSource(function() {
     *   console.log("Source loaded successfully");
     * });
     */
    self.loadSource = function (callback) {
        Lineage_sources.loadSources(MainController.currentSource, function (err) {
            if (err) {
                return MainController.errorAlert(err);
            }
            $("#Lineage_graphEditionButtons").hide();
            return callback();
        });
    };

    /**
     * Displays sample data for the selected node with the specified columns.
     *
     * @function
     * @name showSampleData
     * @memberof module:AIMappingModeler
     *
     * @param {Object} [node] - The clicked node: a data sources tree node (table or csvSource) or a graph Column node. Defaults to the current table.
     * @param {Array|string} columns - The specific columns to display, can be an array or a single column name.
     * @param {Function} callback - A callback function to be executed after showing the data (optional).
     *
     * @description
     * - Resolves the data source and the table from the node itself, never from the last selection,
     *   because a right click does not initialize the current table.
     * - Fetches and displays sample data from either a database or CSV source.
     * - Displays the data in a table with the specified columns.
     *
     * @example
     * self.showSampleData(node, ['column1', 'column2'], function() {
     *   console.log("Sample data displayed");
     * });
     */

    self.showSampleData = function (node, columns, callback) {
        var dataSourceId = null;
        var table = null;
        if (!node) {
            dataSourceId = AIDataSourceManager.currentConfig.currentDataSource?.id;
            table = self.currentTable?.name;
        } else if (node.data.type == "Column") {
            dataSourceId = node.data.datasource;
            table = node.data.dataTable;
        } else if (node.data.type == "csvSource") {
            dataSourceId = node.id;
            table = node.id;
        } else if (node.data.type == "table") {
            dataSourceId = node.data.datasource;
            table = node.data.id;
        }
        if (!dataSourceId || !table) {
            return alert("no Table selected");
        }

        if (!columns) {
            var hasColumn = false;
        } else {
            if (Array.isArray(columns) && columns.length > 0) {
                var hasColumn = true;
            } else {
                if (columns != "") {
                    var hasColumn = true;
                    columns = [columns];
                }
            }
        }

        function showTable(data) {
            var headers = [];
            var tableCols = [];
            data.forEach(function (item) {
                for (var key in item)
                    if (headers.indexOf(key) < 0) {
                        headers.push(key);
                        tableCols.push({ title: key, defaultContent: "", width: "15%" });
                    }
            });
            if (hasColumn) {
                tableCols = tableCols.filter(function (col) {
                    return columns.includes(col.title);
                });
            }

            var lines = [];
            data.forEach(function (item) {
                var line = [];
                headers.forEach(function (column) {
                    if (!hasColumn) {
                        line.push(item[column] || "");
                    } else {
                        if (columns.includes(column)) {
                            line.push(item[column] || "");
                        }
                    }
                });
                lines.push(line);
            });

            Export.showDataTable("smallDialogDiv", tableCols, lines);
            return;
        }

        self.getTableSampleRows(dataSourceId, table, null, function (error, rows) {
            if (error) {
                return MainController.errorAlert(error);
            }
            showTable(rows);
        });
    };

    self.getTableSampleRows = function (dataSourceId, table, rowLimit, callback) {
        if (AIDataSourceManager.currentConfig.csvSources[dataSourceId]) {
            var payload = {
                fileName: table,
                dir: "CSV/" + AIDataSourceManager.currentSlsvSource,
                options: JSON.stringify({ lines: rowLimit || 100 }),
            };
            $.ajax({
                type: "GET",
                url: Config.apiUrl + "/data/csv",
                data: payload,
                dataType: "json",
                success: function (result, _textStatus, _jqXHR) {
                    callback(null, result.data[0]);
                },
                error(err) {
                    callback(err);
                },
            });
        } else {
            const params = new URLSearchParams({
                dbName: dataSourceId,
                tableName: table,
            });
            if (rowLimit) {
                params.set("limit", rowLimit);
            }

            $.ajax({
                type: "GET",
                url: Config.apiUrl + "/kg/data?" + params.toString(),
                dataType: "json",

                success: function (data, _textStatus, _jqXHR) {
                    callback(null, data.rows);
                },
                error(err) {
                    callback(err);
                },
            });
        }
    };

    self.visjsDataToClassDiagram = function (visjsData) {
        if (!visjsData) {
            visjsData = {
                nodes: AIMappingColumnsGraph.visjsGraph.data.nodes.get(),
                edges: AIMappingColumnsGraph.visjsGraph.data.edges.get(),
            };
        }
        PlantUmlTransformer.visjsDataToClassDiagram(visjsData);
    };
    self.refreshSourceOntologyModel = function (callback) {
        OntologyModels.unRegisterSourceModel();
        JstreeWidget.clear("mappingModelerRelations_jstreeDiv");
        self.initResourcesMap(AIMappingModeler.currentSLSsource, function () {
            if (self?.currentResourceType == "Class" || self?.currentResourceType == "Property") {
                self.onLegendNodeClick({
                    id: self.currentResourceType,
                });
            }
            if (callback) callback();
        });
    };

    /**
     * Refreshes the source ontology model and redraws the Column Mappings classes tree, so classes
     * created elsewhere (e.g. in lineage) appear without reloading the whole page. Forces the
     * Classes view then delegates the model refresh and single redraw to refreshSourceOntologyModel.
     * @function
     * @name refreshColumnsClassesTree
     * @memberof module:AIMappingModeler
     */
    self.refreshColumnsClassesTree = function () {
        self.currentResourceType = "Class";
        self.refreshSourceOntologyModel();
    };

    // self.socketMessage = function (message) {
    //     if (typeof message == "string") {
    //         UI.message(message);
    //     } else {
    //         var percent = Math.round((message.processedRecords / message.tableTotalRecords) * 100);
    //         var messageStr = percent + "% :";

    //         if (message.operation == "records") {
    //             return;
    //             messageStr += message.processedRecords + " records loaded from table " + message.table + " on " + message.tableTotalRecords + " in " + message.operationDuration + "msec";
    //         } else if (message.operation == "buildTriples") {
    //             return;
    //             messageStr += message.batchTriples + " triples created in " + message.operationDuration + "msec";
    //         } else if (message.operation == "writeTriples") {
    //             messageStr += message.batchTriples + " triples writen in " + message.operationDuration + "msec. totalTriples created " + message.totalTriples;
    //         } else if (message.operation == "finished") {
    //             messageStr += message.totalTriples + " triples writen in " + message.totalDuration + "msec";
    //         }
    //         UI.message(messageStr);
    //     }
    // };

    self.recreateSource = null;
    self.recreateTotalTables = 0;
    self.recreateProcessedTables = 0;
    self.recreateTotalTriples = 0;
    self.recreateIndexAfter = false;

    self.formatDuration = function (ms) {
        var totalSeconds = Math.round(ms / 1000);
        var minutes = Math.floor(totalSeconds / 60);
        var seconds = totalSeconds % 60;

        if (minutes <= 0) {
            return seconds + "s";
        }
        return minutes + "m " + seconds + "s";
    };

    // the steps of the key detection; its end is read by the polling of setTableKeys
    self.showDatabaseAnalysisStep = function (databaseAnalysisStep) {
        if (databaseAnalysisStep.isFinished) {
            return;
        }
        AIDataSourceManager.showKeyDetectionStep(databaseAnalysisStep);
    };

    self.socketMessage = function (message) {
        if (typeof message == "string") {
            UI.message(message);
            return;
        }

        var processed = 0;
        if (message.operation == "deleteTriples") {
            processed = message.totalSize || 0;
        } else {
            processed = message.processedRecords || 0;
        }

        var percent = 0;
        if (message.tableTotalRecords && message.tableTotalRecords > 0) {
            percent = Math.round((processed / message.tableTotalRecords) * 100);
        }

        var hasTotalRecords = message.tableTotalRecords && message.tableTotalRecords > 0;

        if (
            message.operation == "records" ||
            message.operation == "buildTriples" ||
            message.operation == "writeTriples" ||
            message.operation == "finished" ||
            (message.operation == "deleteTriples" && hasTotalRecords)
        ) {
            var progressBar = document.getElementById("progressBar");
            if (!progressBar) {
                var messageDiv = $("#messageDiv");
                var waitImgDiv = $("#waitImg");
                if (messageDiv.length == 0 || waitImgDiv.length == 0) {
                    messageDiv = $("#KGquery_messageDiv");
                    waitImgDiv = $("#KGquery_waitImg");
                }

                if (messageDiv.length > 0) {
                    var wrapper = $("#progressWrapper");
                    if (wrapper.length == 0) {
                        messageDiv.wrap('<div id="progressWrapper" style="display:inline-flex; align-items:center; gap:8px;"></div>');
                        wrapper = $("#progressWrapper");
                    }

                    $('<progress id="progressBar" max="100" value="0" style="width:200px; display:none;"></progress>').prependTo(wrapper);

                    progressBar = document.getElementById("progressBar");
                }
            }

            if (progressBar) {
                progressBar.style.display = "block";
                progressBar.value = percent;

                var waitImgEl = document.getElementById("waitImg") || document.getElementById("KGquery_waitImg");
                if (waitImgEl) {
                    waitImgEl.style.display = "none";
                }
            }

            if (!self.mappingStartTime && percent > 0 && percent < 100) {
                self.mappingStartTime = Date.now();
            }
        }

        var messageStr = "";

        if (message.operation == "records") {
            return;
        } else if (message.operation == "buildTriples") {
            return;
        } else if (message.operation == "writeTriples") {
            var elapsedText = "";
            var remainingText = "";

            if (self.mappingStartTime && percent > 0 && percent < 100) {
                var now = Date.now();
                var elapsed = now - self.mappingStartTime;
                var estimatedTotal = (elapsed * 100) / percent;
                var remaining = Math.max(0, estimatedTotal - elapsed);

                elapsedText = " - elapsed time: " + self.formatDuration(elapsed);
                remainingText = " - remaining time: " + self.formatDuration(remaining);
            }

            var writeLabel = message.table || self.recreateSource || null;
            var writeTriplesPrefix = writeLabel ? "[" + writeLabel + "] " : "";
            messageStr = writeTriplesPrefix + "Triples created " + message.totalTriples + elapsedText + remainingText;
        } else if (message.operation == "deleteTriples") {
            if (!hasTotalRecords) {
                var waitImgEl0 = document.getElementById("waitImg") || document.getElementById("KGquery_waitImg");
                if (waitImgEl0) {
                    waitImgEl0.style.display = "block";
                }
                messageStr = "0 triples to delete";
                self.mappingStartTime = null;
            } else {
                var elapsedTextDelete = "";
                var remainingTextDelete = "";

                if (self.mappingStartTime && percent > 0 && percent < 100) {
                    var nowDel = Date.now();
                    var elapsedDel = nowDel - self.mappingStartTime;
                    var estimatedTotalDel = (elapsedDel * 100) / percent;
                    var remainingDel = Math.max(0, estimatedTotalDel - elapsedDel);

                    elapsedTextDelete = " - elapsed time: " + self.formatDuration(elapsedDel);
                    remainingTextDelete = " - remaining time: " + self.formatDuration(remainingDel);
                }

                var deletedSoFar = message.totalSize || 0;

                var deleteLabel = message.table || self.recreateSource || null;
                var sourcePrefix = deleteLabel ? "[" + deleteLabel + "] " : "";
                messageStr = sourcePrefix + "triples deleted " + deletedSoFar + " / " + (message.tableTotalRecords || 0) + elapsedTextDelete + remainingTextDelete;

                if (percent >= 100) {
                    var pb = document.getElementById("progressBar");
                    if (pb) {
                        pb.style.display = "none";
                    }
                    self.mappingStartTime = null;

                    var waitImgEl2 = document.getElementById("waitImg") || document.getElementById("KGquery_waitImg");
                    if (waitImgEl2) {
                        waitImgEl2.style.display = "block";
                    }
                }
            }
        } else if (message.operation == "finished") {
            var finishedLabel = message.table || self.recreateSource || null;
            var finishedPrefix = finishedLabel ? "[" + finishedLabel + "] " : "";
            messageStr = finishedPrefix + "totalTriples created " + message.totalTriples + " - total duration: " + self.formatDuration(message.totalDuration);

            if (self.recreateSource) {
                self.recreateProcessedTables++;
                self.recreateTotalTriples += message.totalTriples || 0;

                if (self.recreateProcessedTables >= self.recreateTotalTables) {
                    if (self.recreateTotalTables === 1) {
                        alert("created triples :" + self.recreateTotalTriples + " in datasource :" + finishedLabel);
                    } else {
                        alert("created triples :" + self.recreateTotalTriples + " in source :" + self.recreateSource);
                    }
                    var recreatedSource = self.recreateSource;
                    var indexAfterRecreate = self.recreateIndexAfter;
                    self.recreateSource = null;
                    self.recreateTotalTables = 0;
                    self.recreateProcessedTables = 0;
                    self.recreateTotalTriples = 0;
                    self.recreateIndexAfter = false;

                    if (indexAfterRecreate) {
                        AITripleFactory.indexSourceGraph(recreatedSource, function (err) {
                            if (err) {
                                return MainController.errorAlert(err);
                            }
                        });
                    }
                }
            }

            var progressBar2 = document.getElementById("progressBar");
            if (progressBar2) {
                progressBar2.style.display = "none";
            }
            self.mappingStartTime = null;
            var waitImgEl3 = document.getElementById("waitImg") || document.getElementById("KGquery_waitImg");
            if (waitImgEl3) {
                waitImgEl3.style.display = "block";
            }
            setTimeout(function () {
                UI.message("");
            }, 10000);
        }

        if (messageStr) {
            UI.message(messageStr);
        }
    };

    return self;
})();

export default AIMappingModeler;
window.AIMappingModeler = AIMappingModeler;
