import JstreeWidget from "../../uiWidgets/jstreeWidget.js";
import AIMappingModeler from "../aiMappingModeler/aiMappingModeler.js";
import AIColumnClassSuggestion from "../aiMappingModeler/aiColumnClassSuggestion.js";
import AIDataSourceManager from "../aiMappingModeler/aiDataSourcesManager.js";
import AIDatabaseSchemaGraph from "../aiMappingModeler/aiDatabaseSchemaGraph.js";
import SemantizerChat from "./semantizerChat.js";

/**
 * Reads the mapping file of the source and its databases, and adds a database or a SQL schema file to it.
 * @module Semantizer_DataInput
 */
var Semantizer_DataInput = (function () {
    var self = {};

    // read and set by the React dialog a database is added with, as DataSourceManager.uploadFormData
    self.uploadFormData = { displayForm: "", currentSource: "", selectedDatabase: "", selectedFiles: [] };
    self.createApp = null;
    self.unmountUploadApp = null;
    // sets createApp, see mainapp/src/semantizer-upload-app.tsx
    import("/assets/semantizer_upload_app.js");
    // { databaseId, columnsByTable } of the database open, read by the forms of the changes made by hand
    self.databaseColumns = null;
    // the database whose schema the dialog draws, whose tables show their sample rows from the graph
    self.schemaDialogDataSource = null;

    // the mapping file of the AI Mapping Modeler holds its databases in options.config
    self.getMappingFileName = function () {
        var mappingFileName = "mappings_" + Semantizer.currentSource + "_ALL.json";
        return mappingFileName;
    };

    self.readMappingFile = function (callback) {
        $.ajax({
            type: "GET",
            url: Config.apiUrl + "/data/file",
            data: { dir: "graphs/", fileName: self.getMappingFileName() },
            dataType: "json",
            success: function (mappingText) {
                var mapping = null;
                try {
                    mapping = JSON.parse(mappingText);
                } catch (parseError) {
                    return callback(parseError.message);
                }
                callback(null, mapping);
            },
            error: function (error) {
                // a source never mapped has no file yet
                if (error.status == 404) {
                    return callback(null, null);
                }
                callback("Mapping not read: " + AIColumnClassSuggestion.getErrorText(error));
            },
        });
    };

    self.readMappingDatabases = function (callback) {
        self.readMappingFile(function (error, mapping) {
            if (error) {
                return callback(error);
            }
            var mappingConfig = mapping && mapping.options && mapping.options.config;
            Semantizer.databaseSources = (mappingConfig && mappingConfig.databaseSources) || {};
            self.csvSources = (mappingConfig && mappingConfig.csvSources) || {};
            callback();
        });
    };

    // the dialog MappingModeler adds a database ("database") or uploads a CSV file ("file") with
    self.showUploadDialog = function (displayForm, title) {
        self.uploadFormData.displayForm = displayForm;
        self.uploadFormData.currentSource = Semantizer.currentSource;
        $("#smallDialogDiv").html("<div id='mount-semantizer-upload-app-here'></div>");
        $("#smallDialogDiv").dialog({
            open: function () {
                self.unmountUploadApp = self.createApp();
            },
            beforeClose: function () {
                self.unmountUploadApp();
                // the dialog serves the other tools: React leaves it, its handlers go
                $("#smallDialogDiv").dialog({ open: function () {}, beforeClose: function () {} });
            },
        });
        UI.openDialog("smallDialogDiv", { title: title });
        UI.clampAndCenterDialog("smallDialogDiv");
    };

    // the database picked in the dialog, called by the React app
    self.createDataBaseSourceMappings = function () {
        $("#smallDialogDiv").dialog("close");
        var database = self.uploadFormData.selectedDatabase;
        self.addDataSourceToMapping("databaseSources", database.id, { name: database.name });
    };

    // the CSV file the dialog uploaded in data/CSV/<source>/, called by the React app
    self.createCsvSourceMappings = function () {
        $("#smallDialogDiv").dialog("close");
        self.addDataSourceToMapping("csvSources", self.uploadFormData.selectedFiles[0], {});
    };

    // a plain SQL dump of a Postgres schema, read and saved by the server, then added to the mapping as a database whose rows
    // the steps never read
    self.showSchemaFileDialog = function () {
        var schemaFileInput = $("<input type='file' accept='.sql'>");
        var submitButton = $("<button class='slsv-button-1' style='margin-top: 12px'>").text("Submit");
        var errorText = $("<div style='color: #c0392b; margin-top: 8px'>");
        submitButton.on("click", function () {
            var file = schemaFileInput[0].files[0];
            if (!file) {
                return errorText.text("Choose a .sql file first.");
            }
            var reader = new FileReader();
            reader.onload = function () {
                $.ajax({
                    type: "POST",
                    url: Config.apiUrl + "/ai/semantizer/schemaFile",
                    data: JSON.stringify({ source: Semantizer.currentSource, fileName: file.name, text: reader.result }),
                    contentType: "application/json",
                    dataType: "json",
                    success: function (savedSchemaFile) {
                        $("#smallDialogDiv").dialog("close");
                        self.addDataSourceToMapping("databaseSources", savedSchemaFile.id, { name: savedSchemaFile.name, schemaFile: savedSchemaFile.schemaFile });
                    },
                    error: function (error) {
                        errorText.text("SQL schema file not read: " + AIColumnClassSuggestion.getErrorText(error));
                    },
                });
            };
            reader.readAsText(file);
        });
        $("#smallDialogDiv").empty().append($("<div>").append(schemaFileInput), submitButton, errorText);
        UI.openDialog("smallDialogDiv", { title: "Add SQL schema file" });
        UI.clampAndCenterDialog("smallDialogDiv");
    };

    // the data source is written in the mapping MappingModeler opens, where the server writes the keys the AI finds in a
    // database; one already there keeps its keys and guesses
    self.addDataSourceToMapping = function (sourceType, dataSourceId, dataSourceConfig) {
        self.readMappingFile(function (error, mapping) {
            if (error) {
                return Semantizer.showExplanation(error);
            }
            var sourceConfig = Config.sources[Semantizer.currentSource];
            // the mapping MappingModeler starts a source with
            var savedMapping = mapping || {
                nodes: [],
                edges: [],
                context: {},
                positions: {},
                options: {
                    config: {
                        sparqlServerUrl: sourceConfig.sparql_server.url,
                        graphUri: sourceConfig.baseUri || sourceConfig.graphUri,
                        prefixes: {},
                        lookups: {},
                        databaseSources: {},
                        csvSources: {},
                        isConfigInMappingGraph: true,
                    },
                },
            };
            var mappingConfig = savedMapping.options.config;
            if (!mappingConfig[sourceType]) {
                mappingConfig[sourceType] = {};
            }
            if (!mappingConfig[sourceType][dataSourceId]) {
                mappingConfig[sourceType][dataSourceId] = dataSourceConfig;
            }
            $.ajax({
                type: "POST",
                url: Config.apiUrl + "/data/file",
                data: { dir: "graphs/", fileName: self.getMappingFileName(), data: JSON.stringify(savedMapping, null, 2) },
                dataType: "json",
                success: function () {
                    Semantizer.databaseSources = mappingConfig.databaseSources || {};
                    self.csvSources = mappingConfig.csvSources || {};
                    self.loadDataSourcesJstree();
                    if (sourceType == "databaseSources") {
                        self.openDatabase(dataSourceId);
                    }
                },
                error: function (saveError) {
                    Semantizer.showExplanation("Data source not added to the mapping: " + AIColumnClassSuggestion.getErrorText(saveError));
                },
            });
        });
    };

    // the data sources of the mapping, in the tree of MappingModeler with a third branch for the SQL schema files: a click
    // opens a database or a schema file, the menu of each branch adds one
    self.loadDataSourcesJstree = function () {
        var jstreeData = [
            { id: "databaseSources", text: "databaseSources", parent: "#", type: "databaseSources", data: { type: "sourceType" } },
            { id: "csvSources", text: "csvSources", parent: "#", type: "CSVS", data: { type: "sourceType" } },
            { id: "sqlSchemaFiles", text: "sqlSchemaFiles", parent: "#", type: "databaseSources", data: { type: "sourceType" } },
        ];
        Object.keys(Semantizer.databaseSources).forEach(function (databaseId) {
            var branchId = Semantizer.databaseSources[databaseId].schemaFile ? "sqlSchemaFiles" : "databaseSources";
            jstreeData.push({ id: databaseId, text: Semantizer.databaseSources[databaseId].name || databaseId, parent: branchId, data: { type: "databaseSource" } });
        });
        Object.keys(self.csvSources).forEach(function (csvFileName) {
            jstreeData.push({ id: csvFileName, text: csvFileName, parent: "csvSources", type: "CSV", data: { type: "csvSource" } });
        });
        // the tables of the database open only, as MappingModeler lists those of the database selected
        var isDatabaseColumnsRead = self.databaseColumns && self.databaseColumns.databaseId == Semantizer.currentDatabaseId;
        var openTables = isDatabaseColumnsRead ? Object.keys(self.databaseColumns.columnsByTable) : [];
        openTables.forEach(function (table) {
            var tableNodeId = Semantizer.currentDatabaseId + "|" + table;
            jstreeData.push({ id: tableNodeId, text: table, parent: Semantizer.currentDatabaseId, type: "Table", data: { type: "table", id: table, datasource: Semantizer.currentDatabaseId } });
        });
        var options = {
            openAll: true,
            selectTreeNodeFn: function (event, obj) {
                if (obj.node.data.type == "csvSource") {
                    return Semantizer.showExplanation("The AI steps read a database or a SQL schema file, not a CSV file yet.");
                }
                if (obj.node.data.type == "databaseSource" && obj.node.id != Semantizer.currentDatabaseId) {
                    self.openDatabase(obj.node.id);
                }
            },
            contextMenu: function (node) {
                var items = {};
                // a SQL schema file holds no rows
                var isTableWithRows = node.data.type == "table" && !Semantizer.databaseSources[node.data.datasource].schemaFile;
                if (node.id == "databaseSources") {
                    items.addDatabaseSource = { label: "addDatabaseSources", action: () => self.showUploadDialog("database", "Add DataBase") };
                } else if (node.id == "csvSources") {
                    items.addCsvSource = { label: "add Csv Sources", action: () => self.showUploadDialog("file", "Add CSV file") };
                } else if (node.id == "sqlSchemaFiles") {
                    items.addSchemaFile = { label: "add SQL schema file", action: self.showSchemaFileDialog };
                } else if (node.data.type == "databaseSource") {
                    items.viewSchema = { label: "view schema", action: () => self.showDatabaseSchema(node.id) };
                } else if (node.data.type == "csvSource" || isTableWithRows) {
                    items.viewSampleData = { label: "view sample data", action: () => self.showSampleData(node) };
                }
                if (node.data.type == "table") {
                    items.viewTableSchema = { label: "view schema", action: () => self.showDatabaseSchema(node.data.datasource, node.data.id, false) };
                }
                return items;
            },
        };
        JstreeWidget.loadJsTree("semantizer_dataSourcesJstreeDiv", jstreeData, options, function () {
            // the tree is built again once a database opens, which clears its selection
            $("#semantizer_dataSourcesJstreeDiv").jstree(true).select_node(Semantizer.currentDatabaseId, true);
        });
    };

    // the schema graph and the sample rows of the AI Mapping Modeler read their data source in its manager, which that tool
    // empties when it opens
    self.setAiMappingModelerDataSources = function () {
        AIDataSourceManager.currentSlsvSource = Semantizer.currentSource;
        AIDataSourceManager.currentConfig = { csvSources: self.csvSources, currentDataSource: self.schemaDialogDataSource };
    };

    // the schema graph of the AI Mapping Modeler in a dialog: the tables, their declared keys and the keys the AI found;
    // focusTable centers it, isFocusTableOnly keeps that table and the tables its keys join, over the dialog opened
    self.showDatabaseSchema = function (databaseId, focusTable, isFocusTableOnly) {
        var dataSource = { id: databaseId, schemaFile: Semantizer.databaseSources[databaseId].schemaFile, tables: null, columnTypes: null, tableKeys: null };
        async.series(
            [
                function (callbackSeries) {
                    self.readDatabaseColumns(databaseId, function (error, databaseColumns) {
                        if (error) {
                            return callbackSeries(error);
                        }
                        dataSource.tables = databaseColumns.tables;
                        dataSource.columnTypes = databaseColumns.columnTypes;
                        callbackSeries();
                    });
                },
                function (callbackSeries) {
                    $.ajax({
                        type: "GET",
                        url: Semantizer.getTableKeysUrl(databaseId),
                        dataType: "json",
                        success: function (tableKeys) {
                            dataSource.tableKeys = tableKeys;
                            callbackSeries();
                        },
                        error: function (error) {
                            callbackSeries(AIColumnClassSuggestion.getErrorText(error));
                        },
                    });
                },
            ],
            function (error) {
                if (error) {
                    return MainController.errorAlert("Schema not read: " + error);
                }
                if (focusTable && !dataSource.tables[focusTable]) {
                    return UI.message("No table " + focusTable + " in the database");
                }
                self.schemaDialogDataSource = dataSource;
                self.setAiMappingModelerDataSources();
                var schemaDialogDivId = isFocusTableOnly ? "smallDialogDiv" : "mainDialogDiv";
                var schemaGraphDivId = isFocusTableOnly ? "semantizer_tableSchemaGraphDiv" : "semantizer_schemaGraphDiv";
                var schemaGraphSize = isFocusTableOnly ? "width: 60vw; height: 60vh" : "width: 90vw; height: 80vh";
                $("#" + schemaDialogDivId).html("<div id='" + schemaGraphDivId + "' style='" + schemaGraphSize + "'></div>");
                var schemaTitle = isFocusTableOnly ? "Table " + focusTable + " and its keys" : "Schema of " + (Semantizer.databaseSources[databaseId].name || databaseId);
                UI.openDialog(schemaDialogDivId, { title: schemaTitle });
                AIDatabaseSchemaGraph.drawDatabaseSchema(schemaGraphDivId, focusTable, isFocusTableOnly);
            },
        );
    };

    // tableNode: a table of a database or a CSV file of the tree
    self.showSampleData = function (tableNode) {
        self.setAiMappingModelerDataSources();
        AIMappingModeler.showSampleData(tableNode);
    };

    self.openDatabase = function (databaseId) {
        clearTimeout(Semantizer.tableKeysPollTimer);
        Semantizer.currentDatabaseId = databaseId;
        // read again, else the tree would be built again inside the click that opens the database
        self.databaseColumns = null;
        Semantizer.currentAiKeys = null;
        Semantizer.currentGuess = null;
        Semantizer.entryCard = null;
        Semantizer.currentLinkCard = null;
        Semantizer_Relations.linksByEdgeId = {};
        Semantizer_Relations.linkNodeIdByLabel = {};
        Semantizer.currentStepIndex = 0;
        Semantizer.drawWorkflowTabs();
        $("#semantizer_databaseName").text(Semantizer.databaseSources[databaseId].name || databaseId);
        Semantizer.endProgress("");
        Semantizer.closeCard();
        Semantizer.showExplanation("The AI reads the database: its keys, then its master data and their classes in the upper ontologies.");
        Semantizer.clearGuessGraph();
        SemantizerChat.hide();
        Semantizer.prepareSource(databaseId);
        Semantizer.readTableKeys(databaseId);
        self.loadDatabaseColumns(function (error) {
            if (error) {
                return UI.message("Tables of the database not read: " + error);
            }
            self.loadDataSourcesJstree();
        });
    };

    // databaseColumns: { tables: { table: [columns] }, columnTypes: { table: { column: type } } }
    self.readDatabaseColumns = function (databaseId, callback) {
        var columnsUrl = null;
        if (Semantizer.databaseSources[databaseId].schemaFile) {
            var schemaFileParams = new URLSearchParams({ source: Semantizer.currentSource, databaseId: databaseId });
            columnsUrl = Config.apiUrl + "/ai/semantizer/schemaFile?" + schemaFileParams.toString();
        } else {
            var modelParams = new URLSearchParams({ name: databaseId, type: "sql", withTypes: true });
            columnsUrl = Config.apiUrl + "/databases/model?" + modelParams.toString();
        }
        $.ajax({
            type: "GET",
            url: columnsUrl,
            dataType: "json",
            success: function (columnTypesByTable) {
                var databaseColumns = { tables: {}, columnTypes: columnTypesByTable };
                for (var table in columnTypesByTable) {
                    databaseColumns.tables[table] = Object.keys(columnTypesByTable[table]);
                }
                callback(null, databaseColumns);
            },
            error: function (error) {
                callback(AIColumnClassSuggestion.getErrorText(error));
            },
        });
    };

    // the tables of the database open, with their columns, read once per database for the forms
    self.loadDatabaseColumns = function (callback) {
        if (self.databaseColumns && self.databaseColumns.databaseId == Semantizer.currentDatabaseId) {
            return callback(null, self.databaseColumns.columnsByTable);
        }
        var databaseId = Semantizer.currentDatabaseId;
        self.readDatabaseColumns(databaseId, function (error, databaseColumns) {
            if (error) {
                return callback(error);
            }
            // another database was opened meanwhile
            if (Semantizer.currentDatabaseId != databaseId) {
                return;
            }
            self.databaseColumns = { databaseId: databaseId, columnsByTable: databaseColumns.tables };
            callback(null, databaseColumns.tables);
        });
    };

    return self;
})();

export default Semantizer_DataInput;
window.Semantizer_DataInput = Semantizer_DataInput;
