import Sparql_common from "../sparqlProxies/sparql_common.js";
import common from "./common.js";
import OntologyModels from "./ontologyModels.js";
import authentication from "./authentification.js";
import Clipboard from "./clipboard.js";
import Lineage_sources from "../tools/lineage/lineage_sources.js";
import Sparql_OWL from "../sparqlProxies/sparql_OWL.js";
import Sparql_SKOS from "../sparqlProxies/sparql_SKOS.js";
import SourceSelectorWidget from "../uiWidgets/sourceSelectorWidget.js";
import GraphLoader from "./graphLoader.js";
import UI from "../../modules/shared/UI.js";
import Authentification from "./authentification.js";
import UserDataWidget from "../uiWidgets/userDataWidget.js";

/** The MIT License
 Copyright 2020 Claude Fauconnet / SousLesens Claude.fauconnet@gmail.com

 Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

 The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

 THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 */

var MainController = (function () {
    var self = {};

    self.currentTool = null;
    self.currentSchemaType = null;
    self.currentSource = null;
    //self.toolsNeedSource = ["lineage", "KGquery", "KGcreator", "TimeLine"];

    self.initConfig = function (callback) {
        $.ajax({
            type: "GET",
            url: Config.apiUrl + "/config",
            dataType: "json",
            success: function (serverConfig, _textStatus, _jqXHR) {
                Config.default_lang = serverConfig.default_lang || "en";
                Config.sparql_server = serverConfig.sparql_server;
                Config.wiki = serverConfig.wiki;
                Config.sentryDsnJsFront = serverConfig.sentryDsnJsFront;
                Config.currentTopLevelOntology = serverConfig.currentTopLevelOntology;
                Config.tools_available = serverConfig.tools_available;
                Config.theme = serverConfig.theme;
                Config.slsPyApi = serverConfig.slsPyApi;
                //  Config.userTools = serverConfig.tools_available;

                // display version number
                $("#souslesensversion").html(serverConfig.version);

                return callback();
            },
            error: function (err) {
                return callback(err);
            },
        });
    };

    self.loadSources = function (sourcesFile, callback) {
        var _payload = {
            getSources: 1,
        };

        $.ajax({
            type: "GET",
            url: Config.apiUrl + "/sources",
            dataType: "json",
            success: function (data_, _textStatus, _jqXHR) {
                const data = data_.resources;
                for (var source in data) {
                    if (data[source].sparql_server && data[source].sparql_server.url == "_default") {
                        data[source].sparql_server.url = Config.sparql_server.url;
                    }
                }
                Config.sources = data;

                Config.sources["_defaultSource"] = Config._defaultSource;
                if (callback) {
                    return callback();
                }
            },
            error: function (err) {
                alert("cannot load sources");
                // eslint-disable-next-line no-console
                console.log(err);
                if (callback) {
                    return callback();
                }
            },
        });
    };
    self.loadProfiles = function (callback) {
        $.ajax({
            type: "GET",
            url: Config.apiUrl + "/profiles",
            dataType: "json",
            success: function (data, _textStatus, _jqXHR) {
                Config.profiles = data.resources;
                if (callback) {
                    return callback();
                }
            },
            error: function (err) {
                alert("cannot load profiles");
                // eslint-disable-next-line no-console
                console.log(err);
                if (callback) {
                    return callback();
                }
            },
        });
    };
    self.writeUserLog = function (user, tool, source, action = "") {
        var payload = {
            infos: `${user.identifiant},${tool},${source},${action}`,
        };
        $.ajax({
            type: "POST",
            url: Config.apiUrl + "/logs",
            data: payload,
            dataType: "json",

            success: function (_data, _textStatus, _jqXHR) {
                // Pass
            },
            error: function (err) {
                // eslint-disable-next-line no-console
                console.log(err);
            },
        });
    };

    function groupWithinCurrentProfile(valueCheckedAgainst) {
        return Object.entries(Config.profiles).filter(([_key, val]) => val.name === valueCheckedAgainst);
    }

    self.onAfterLogin = function (callback) {
        if (!authentication.currentUser) {
            return alert(" no user identified");
        }
        Config.clientCache = {};
        var groups = authentication.currentUser.groupes;

        MainController.loadProfiles(function (_err, _result) {
            //  Config.currentProfile=Config.profiles["reader_all"]
            groups.forEach(function (group) {
                if (groupWithinCurrentProfile(group).length) {
                    return (Config.currentProfile = groupWithinCurrentProfile(group)[0][1]);
                }
            });

            async.series(
                [
                    function (callbackSeries) {
                        var paramsMap = common.getUrlParamsMap();
                        if (paramsMap.sourcesFile) {
                            Config.currentProfile.sourcesFile = paramsMap.sourcesFile;
                        }
                        if (paramsMap.tool && paramsMap.source && Config.userTools[paramsMap.tool]) {
                            Config.userTools[paramsMap.tool].urlParam_source = paramsMap.source;
                        }
                        callbackSeries();
                    },

                    function (callbackSeries) {
                        MainController.loadSources(null, function (_err, _result) {
                            callbackSeries(_err);
                        });
                    },
                    function (callbackSeries) {
                        MainController.initControllers();
                        callbackSeries(_err);
                    },

                    function (callbackSeries) {
                        var sources = Object.keys(Config.ontologiesVocabularyModels);
                        // return callbackSeries();

                        OntologyModels.registerSourcesModel(sources, null, function (err) {
                            callbackSeries(err);
                        });
                    },
                    function (callbackSeries) {
                        $("#copyQueryBtn").bind("click", function (e) {
                            if (e.ctrlKey) {
                                Config.logQueries = true;
                            } else {
                                UI.copyCurrentQuery();
                                Config.logQueries = false;
                            }
                        });
                        callbackSeries();
                    },

                    function (callbackSeries) {
                        MainController.parseUrlParam(function () {
                            callbackSeries();
                        });
                    },

                    function (callbackSeries) {
                        // show special controls to admin profiles
                        if (Authentification.currentUser.groupes.indexOf("admin") > -1) {
                            $("#developerControls_logQueriesCBX").css("display", "inline");
                        }
                        callbackSeries();
                    },
                ],

                function (_err) {},
            );
            callback(_err);
        });
    };
    self.initControllers = function () {
        Object.keys(Config.sources)
            .sort()
            .forEach(function (sourceLabel) {
                if (!Config.sources[sourceLabel].controllerName) {
                    var controllerName = Config.sources[sourceLabel].controller;
                    Config.sources[sourceLabel].controllerName = controllerName;
                    Config.sources[sourceLabel].controller = window[controllerName];
                }
            });
    };
    self.initTool = function (toolId, callback) {
        UI.cancelCredits();
        $("#slsv-credits-logo").remove();
        MainController.writeUserLog(authentication.currentUser, self.currentTool, self.currentSource || "");
        var toolObj = Config.userTools[toolId];
        self.initControllers();
        Clipboard.clear();
        Lineage_sources.clearRegistrations();
        /*  if(!Config.userTools[toolId].controller)
                Config.userTools[toolId].controller= window[toolId]*/
        if (Config.userTools[toolId].controller.onLoaded) {
            Config.userTools[toolId].controller.onLoaded();
        } else {
            if (true) {
                var url = window.location.href;
                var p = url.indexOf("?");
                if (p > -1) {
                    url = url.substring(0, p);
                }
                url = url.replace("index_r.html", "");
                url += "?tool=" + toolId;
                window.location.href = url;
            }
        }
    };
    self.onUserMenuSelect = function (value) {
        if (value === "logout") {
            authentication.logout();
            return;
        }
        if (value === "usersettings") {
            self.onToolSelect("UserSettings");
            return;
        }
        console.error("unknown action");
    };
    self.onToolSelect = function (toolId, event, callback) {
        if (event) {
            var clickedElement = event.target;
            // if class
            // the row shows the label of the tool, its value attribute holds the id
            if (clickedElement.className == "Lineage_PopUpStyleDiv") {
                var toolId = $(clickedElement).children()[1].getAttribute("value");
            } else {
                if (clickedElement.id == "toolsSelect") {
                    return;
                } else if (clickedElement.innerHTML) {
                    toolId = clickedElement.getAttribute("value");
                } else {
                    toolId = clickedElement.nextSibling.getAttribute("value");
                }
            }
        }

        // outil non autorisé pour le profil : retour à la page d'accueil sans paramètres
        if (!Config.userTools[toolId]) {
            window.location.href = window.location.origin + window.location.pathname;
            return;
        }

        if (self.currentTool != null) {
            if (Config.userTools[self.currentTool].resetURLParamsDiv) {
                $("#" + Config.userTools[self.currentTool].resetURLParamsDiv).dialog("close");
            }
            if (Config.userTools[toolId].displayImports) {
                if (self.oldRegisterSource) {
                    Lineage_sources.registerSource = self.oldRegisterSource;
                }
            }
            if (Config.userTools[self.currentTool].controller.unload) {
                try {
                    Config.userTools[self.currentTool].controller.unload();
                } catch (e) {
                    console.log(e);
                }
            }
        }
        self.currentTool = toolId;

        if (!Config.userTools[toolId].displayImports && !Config.userTools[toolId].noSource) {
            self.oldRegisterSource = Lineage_sources.registerSource;
            Lineage_sources.registerSource = Lineage_sources.registerSourceWithoutDisplayingImports;
            $("#Lineage_graphEditionButtons").hide();
        }
        $("#currentToolTitle").html("");
        var toolLabel = Config.userTools[toolId].label || toolId;
        if (UI.currentTheme["@" + toolId + "-logo"]) {
            $("#currentToolTitle").prepend(`<button class="${toolId}-logo slsv-invisible-button" style="height:41px;width:41px;"> </button> <div style='margin-bottom:5px;'>${toolLabel} </div>`);
        } else {
            $("#currentToolTitle").html(toolLabel);
        }
        MainController.currentTool = toolId;

        if (!Config.userTools[toolId].noSource) {
            $("#rightControlPanelDiv").show();
            if (self.currentSource == null) {
                SourceSelectorWidget.showSourceDialog(true);
            } else {
                SourceSelectorWidget.initSource(self.currentSource);
            }
        } else {
            $("#rightControlPanelDiv").hide();
            UI.cleanPage();
            self.initTool(toolId);
            var homePageOptions = {};
            if (toolId != "ConfigEditor") {
                homePageOptions["notRefresh"] = true;
            }
            if (Config.userTools[toolId].resetURLParamsDiv) {
                $("#" + Config.userTools[toolId].resetURLParamsDiv).dialog({
                    close: function () {
                        UI.homePage(homePageOptions);
                    },
                });
            }

            //Config.userTools[self.currentTool].controller.unload=UI.homePage;
            self.currentSource = null;
        }

        // set or replace tool in url params
        const params = new URLSearchParams(document.location.search);
        if (toolId != "ConfigEditor" && toolId != "UserSettings") {
            params.delete("tab");
        }
        params.set("tool", toolId);
        if (self.currentSource) {
            params.set("source", self.currentSource);
        } else {
            params.delete("source");
        }

        window.history.replaceState(null, "", `?${params.toString()}`);

        if (callback) {
            callback();
        }
    };

    self.test = function () {
        //   bc.postMessage("bc")
    };
    /**
     * Derives the source name owning a node from its URI.
     * Convention: in http://.../<source>/<node>, the path segment preceding the node name
     * is the source label (case-insensitive). Falls back to matching the longest source
     * graphUri/baseUri that prefixes the node URI.
     * @function
     * @name getSourceFromNodeURI
     * @memberof MainController
     * @param {string} nodeURI - The full URI of the node.
     * @returns {string|null} The resolved source name, or null if none matches.
     */
    self.getSourceFromNodeURI = function (nodeURI) {
        if (!nodeURI) {
            return null;
        }
        // Primary: the path segment preceding the node name resolves to a known source
        var parts = nodeURI.split("/");
        if (parts.length >= 2) {
            var segment = parts[parts.length - 2];
            var bySegment = Object.keys(Config.sources).find(function (key) {
                return key.toLowerCase() === segment.toLowerCase();
            });
            if (bySegment) {
                return bySegment;
            }
        }
        // Fallback: the source whose graphUri/baseUri is the longest prefix of the node URI
        var matchedSource = null;
        var matchedLen = -1;
        Object.keys(Config.sources).forEach(function (key) {
            var graphUri = Config.sources[key].graphUri || Config.sources[key].baseUri;
            if (graphUri && nodeURI.indexOf(graphUri) === 0 && graphUri.length > matchedLen) {
                matchedSource = key;
                matchedLen = graphUri.length;
            }
        });
        return matchedSource;
    };
    /**
     * Displays the node infos panel for a node without launching any SousLeSens tool (action=nodeInfos).
     * Registers the owning source so ontology queries resolve, then renders the NodeInfosWidget
     * inline (no dialog) into the main content area on an otherwise bare page.
     * @function
     * @name showNodeInfosStandalone
     * @memberof MainController
     * @param {string} source - The source owning the node.
     * @param {string} nodeURI - The URI of the node to display.
     * @returns {void}
     */
    self.showNodeInfosStandalone = function (source, nodeURI) {
        if (!source || !nodeURI) {
            return;
        }
        // Bare page: clear content and suppress the credits logo so it doesn't overlap the panel
        $("#graphDiv").empty();
        $("#lateralPanelDiv").empty();
        $("#Lineage_graphEditionButtons").hide();
        $("#index_topContolPanel").hide();
        $("#rightControlPanelDiv").hide();
        UI.cancelCredits();
        $("#slsv-credits-logo").remove();

        Lineage_sources.registerSource(source, function (err) {
            if (err) {
                return MainController.errorAlert(err);
            }
            Lineage_sources.activeSource = source;
            self.currentSource = source;
            // Clean, reload-safe URL: nodeURI (human-readable) + action=nodeInfos, no tool
            window.history.replaceState(null, "", "?nodeURI=" + nodeURI + "&action=nodeInfos");
            // Render the standard node infos panel (dialog) for the familiar boxed look
            var node = { data: { id: nodeURI } };
            NodeInfosWidget.showNodeInfos(source, node, "mainDialogDiv", { hideModifyButtons: true });
        });
    };
    self.parseUrlParam = function (callback) {
        var paramsMap = common.getUrlParamsMap();

        var tool = paramsMap["tool"];
        var source = paramsMap["source"];
        var dataId = paramsMap["dataId"];
        var nodeURI = paramsMap["nodeURI"];
        var action = paramsMap["action"];

        // When a node URI is given without an explicit source, derive it from the URI
        if (!source && nodeURI) {
            source = self.getSourceFromNodeURI(nodeURI);
        }

        // Resolve source name case-insensitively against loaded Config.sources
        if (source) {
            var resolvedSource =
                Object.keys(Config.sources).find(function (key) {
                    return key.toLowerCase() === source.toLowerCase();
                }) || source;
            self.currentSource = resolvedSource;
            // Correct urlParam_source set in async step 1 before Config.sources was loaded
            if (tool && Config.userTools[tool]) {
                Config.userTools[tool].urlParam_source = resolvedSource;
            }
        }

        // Node URI flow: open the node infos directly. Works with or without a "tool" param.
        // action: "lineage" (default) -> whiteboard + node infos; "browse" -> Browse tool;
        //         "nodeInfos" -> node infos panel only, no tool launched.
        if (nodeURI && self.currentSource) {
            // "nodeInfos" action: render the node infos panel only, without launching any tool
            if (action === "nodeInfos") {
                self.showNodeInfosStandalone(self.currentSource, nodeURI);
                if (callback) {
                    callback();
                }
                return;
            }

            var targetTool;
            if (action) {
                targetTool = action === "browse" ? "Browse" : "lineage";
            } else if (tool === "Browse") {
                targetTool = "Browse";
            } else {
                targetTool = "lineage";
            }
            if (Config.userTools[targetTool]) {
                Config.userTools[targetTool].urlParam_source = self.currentSource;
                Config.userTools[targetTool].urlParam_nodeURI = nodeURI;
                MainController.onToolSelect(targetTool);
                if (callback) {
                    callback();
                }
                return;
            }
        }

        // Standard tool flow (no node URI)
        if (tool) {
            if (dataId) {
                UserDataWidget.loadUserDatabyId(dataId, function (err, userData) {
                    if (!err && userData) {
                        Config.pendingUserData = userData;
                        MainController.onToolSelect(tool);
                    } else {
                        console.error("Failed to load user data:", err);
                        MainController.onToolSelect(tool);
                    }
                });
            } else {
                MainController.onToolSelect(tool);
            }
        }
        if (callback) {
            callback();
        }
    };

    self.errorAlert = function (err) {
        var message = "";
        // rajouter le status de l'erreur
        if (typeof err == "object") {
            // Une réponse qui explique pourquoi elle refuse est écrite pour l'utilisateur :
            // la montrer telle quelle plutôt que le corps JSON précédé du code HTTP.
            var serverMessage = err.responseJSON ? err.responseJSON.message || err.responseJSON.error : null;
            message = serverMessage ? serverMessage : (err.status || "500") + " : " + (err.responseText || err.message);
        } else if (typeof err == "string") {
            message = err;
        } else {
            message = "An error occurred";
        }
        if (!message || message == "") {
            message = "An error occurred";
        }
        alert(message);
    };

    return self;
})();

export default MainController;
window.MainController = MainController;
