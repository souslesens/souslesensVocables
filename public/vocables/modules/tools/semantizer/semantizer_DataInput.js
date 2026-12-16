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
    // sets createApp, see mainapp/src/semantizer-upload-app.tsx
    import("/assets/semantizer_upload_app.js");
    // { databaseId, columnsByTable } of the database open, read by the popup menus of the user additions
    self.currentDatabaseColumns = null;
    // the database whose schema the dialog draws, whose tables show their sample rows from the graph
    self.schemaDialogDatabase = null;
    // { fileName: { ... } }, the CSV files of the mapping of the source
    self.csvSources = {};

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

    // the mapping file of the AI Mapping Modeler holds its databases in options.config
    self.readMappingDataSources = function (callback) {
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
    self.showAddDataSourceDialog = function (displayForm, title) {
        var unmountUploadApp = null;
        self.uploadFormData.displayForm = displayForm;
        self.uploadFormData.currentSource = Semantizer.currentSource;
        $("#smallDialogDiv").html("<div id='mount-semantizer-upload-app-here'></div>");
        $("#smallDialogDiv").dialog({
            open: function () {
                unmountUploadApp = self.createApp();
            },
            beforeClose: function () {
                unmountUploadApp();
                // the dialog serves the other tools: React leaves it, its handlers go
                $("#smallDialogDiv").dialog({ open: function () {}, beforeClose: function () {} });
            },
        });
        UI.openDialog("smallDialogDiv", { title: title });
        UI.clampAndCenterDialog("smallDialogDiv");
    };

    // the database picked in the dialog, called by the React app
    self.createDataBaseSourceMappings = function () {
        Semantizer_GraphPopupMenu.closeSmallDialog();
        var database = self.uploadFormData.selectedDatabase;
        self.addDataSourceToMapping("databaseSources", database.id, { name: database.name });
    };

    // the CSV file the dialog uploaded in data/CSV/<source>/, called by the React app
    self.createCsvSourceMappings = function () {
        Semantizer_GraphPopupMenu.closeSmallDialog();
        self.addDataSourceToMapping("csvSources", self.uploadFormData.selectedFiles[0], {});
    };

    // a plain SQL dump of a Postgres schema, read and saved by the server, then added to the mapping as a database whose rows
    // the steps never read
    self.showAddSqlSchemaFileDialog = function () {
        var schemaFileInput = $("<input type='file' accept='.sql'>");
        var submitButton = $("<button class='slsv-button-1' style='margin-top: 12px'>").text("Submit");
        var errorMessageDiv = $("<div style='color: #c0392b; margin-top: 8px'>");
        submitButton.on("click", function () {
            var schemaFile = schemaFileInput[0].files[0];
            if (!schemaFile) {
                return errorMessageDiv.text("Choose a .sql file first.");
            }
            var schemaFileReader = new FileReader();
            schemaFileReader.onload = function () {
                $.ajax({
                    type: "POST",
                    url: Config.apiUrl + "/ai/semantizer/schemaFile",
                    data: JSON.stringify({ source: Semantizer.currentSource, fileName: schemaFile.name, text: schemaFileReader.result }),
                    contentType: "application/json",
                    dataType: "json",
                    success: function (savedSchemaFile) {
                        Semantizer_GraphPopupMenu.closeSmallDialog();
                        self.addDataSourceToMapping("databaseSources", savedSchemaFile.id, { name: savedSchemaFile.name, schemaFile: savedSchemaFile.schemaFile });
                    },
                    error: function (error) {
                        errorMessageDiv.text("SQL schema file not read: " + AIColumnClassSuggestion.getErrorText(error));
                    },
                });
            };
            schemaFileReader.readAsText(schemaFile);
        });
        $("#smallDialogDiv").empty().append($("<div>").append(schemaFileInput), submitButton, errorMessageDiv);
        UI.openDialog("smallDialogDiv", { title: "Add SQL schema file" });
        UI.clampAndCenterDialog("smallDialogDiv");
    };

    // the data source is written in the mapping MappingModeler opens, where the server writes the keys the AI finds in a
    // database; one already there keeps its keys and proposals
    self.addDataSourceToMapping = function (dataSourceType, dataSourceId, dataSourceConfig) {
        self.readMappingFile(function (error, mapping) {
            if (error) {
                return Semantizer.showHelpMessage(error);
            }
            var currentSourceConfig = Config.sources[Semantizer.currentSource];
            // the mapping MappingModeler starts a source with
            var mappingToSave = mapping || {
                nodes: [],
                edges: [],
                context: {},
                positions: {},
                options: {
                    config: {
                        sparqlServerUrl: currentSourceConfig.sparql_server.url,
                        graphUri: currentSourceConfig.baseUri || currentSourceConfig.graphUri,
                        prefixes: {},
                        lookups: {},
                        databaseSources: {},
                        csvSources: {},
                        isConfigInMappingGraph: true,
                    },
                },
            };
            var mappingConfig = mappingToSave.options.config;
            if (!mappingConfig[dataSourceType]) {
                mappingConfig[dataSourceType] = {};
            }
            if (!mappingConfig[dataSourceType][dataSourceId]) {
                mappingConfig[dataSourceType][dataSourceId] = dataSourceConfig;
            }
            $.ajax({
                type: "POST",
                url: Config.apiUrl + "/data/file",
                data: { dir: "graphs/", fileName: self.getMappingFileName(), data: JSON.stringify(mappingToSave, null, 2) },
                dataType: "json",
                success: function () {
                    Semantizer.databaseSources = mappingConfig.databaseSources || {};
                    self.csvSources = mappingConfig.csvSources || {};
                    self.loadDataSourcesJstree();
                    if (dataSourceType == "databaseSources") {
                        self.openDatabase(dataSourceId);
                    }
                },
                error: function (saveError) {
                    Semantizer.showHelpMessage("Data source not added to the mapping: " + AIColumnClassSuggestion.getErrorText(saveError));
                },
            });
        });
    };

    // the data sources of the mapping, in the tree of MappingModeler with a third branch for the SQL schema files: a click
    // opens a database or a schema file, the menu of each branch adds one
    self.loadDataSourcesJstree = function () {
        var jstreeNodes = [
            { id: "databaseSources", text: "databaseSources", parent: "#", type: "databaseSources", data: { type: "sourceType" } },
            { id: "csvSources", text: "csvSources", parent: "#", type: "CSVS", data: { type: "sourceType" } },
            { id: "sqlSchemaFiles", text: "sqlSchemaFiles", parent: "#", type: "databaseSources", data: { type: "sourceType" } },
        ];
        Object.keys(Semantizer.databaseSources).forEach(function (databaseId) {
            var parentBranchId = Semantizer.databaseSources[databaseId].schemaFile ? "sqlSchemaFiles" : "databaseSources";
            jstreeNodes.push({ id: databaseId, text: Semantizer.databaseSources[databaseId].name || databaseId, parent: parentBranchId, data: { type: "databaseSource" } });
        });
        Object.keys(self.csvSources).forEach(function (csvFileName) {
            jstreeNodes.push({ id: csvFileName, text: csvFileName, parent: "csvSources", type: "CSV", data: { type: "csvSource" } });
        });
        // the tables of the database open only, as MappingModeler lists those of the database selected
        var isCurrentDatabaseColumnsRead = self.currentDatabaseColumns && self.currentDatabaseColumns.databaseId == Semantizer.currentDatabaseId;
        var currentDatabaseTables = isCurrentDatabaseColumnsRead ? Object.keys(self.currentDatabaseColumns.columnsByTable) : [];
        currentDatabaseTables.forEach(function (tableName) {
            var tableNodeId = Semantizer.currentDatabaseId + "|" + tableName;
            jstreeNodes.push({
                id: tableNodeId,
                text: tableName,
                parent: Semantizer.currentDatabaseId,
                type: "Table",
                data: { type: "table", id: tableName, datasource: Semantizer.currentDatabaseId },
            });
        });
        var jstreeOptions = {
            openAll: true,
            selectTreeNodeFn: function (event, jstreeSelection) {
                if (jstreeSelection.node.data.type == "csvSource") {
                    return Semantizer.showHelpMessage("The AI steps read a database or a SQL schema file, not a CSV file yet.");
                }
                if (jstreeSelection.node.data.type == "databaseSource" && jstreeSelection.node.id != Semantizer.currentDatabaseId) {
                    self.openDatabase(jstreeSelection.node.id);
                }
            },
            contextMenu: function (node) {
                var contextMenuItems = {};
                // a SQL schema file holds no rows
                var isTableWithRows = node.data.type == "table" && !Semantizer.databaseSources[node.data.datasource].schemaFile;
                if (node.id == "databaseSources") {
                    contextMenuItems.addDatabaseSource = { label: "addDatabaseSources", action: () => self.showAddDataSourceDialog("database", "Add DataBase") };
                } else if (node.id == "csvSources") {
                    contextMenuItems.addCsvSource = { label: "add Csv Sources", action: () => self.showAddDataSourceDialog("file", "Add CSV file") };
                } else if (node.id == "sqlSchemaFiles") {
                    contextMenuItems.addSchemaFile = { label: "add SQL schema file", action: self.showAddSqlSchemaFileDialog };
                } else if (node.data.type == "databaseSource") {
                    contextMenuItems.viewSchema = { label: "view schema", action: () => self.showDatabaseSchema(node.id) };
                } else if (node.data.type == "csvSource" || isTableWithRows) {
                    contextMenuItems.viewSampleData = { label: "view sample data", action: () => self.showSampleData(node) };
                }
                if (node.data.type == "table") {
                    contextMenuItems.viewTableSchema = { label: "view schema", action: () => self.showDatabaseSchema(node.data.datasource, node.data.id, false) };
                }
                return contextMenuItems;
            },
        };
        JstreeWidget.loadJsTree("semantizer_dataSourcesJstreeDiv", jstreeNodes, jstreeOptions, function () {
            // the tree is built again once a database opens, which clears its selection
            $("#semantizer_dataSourcesJstreeDiv").jstree(true).select_node(Semantizer.currentDatabaseId, true);
        });
    };

    // AIMappingModeler empties that config when it opens
    self.setAiDataSourceManagerConfig = function () {
        AIDataSourceManager.currentSlsvSource = Semantizer.currentSource;
        AIDataSourceManager.currentConfig = { csvSources: self.csvSources, currentDataSource: self.schemaDialogDatabase };
    };

    // the schema graph of the AI Mapping Modeler in a dialog: the tables, their declared keys and the keys the AI found;
    // focusTable centers it, isFocusTableOnly keeps that table and the tables its keys join, over the dialog opened
    self.showDatabaseSchema = function (databaseId, focusTable, isFocusTableOnly) {
        var schemaDatabase = { id: databaseId, schemaFile: Semantizer.databaseSources[databaseId].schemaFile, tables: null, columnTypes: null, proposals: null };
        async.series(
            [
                function (callbackSeries) {
                    self.readDatabaseSchema(databaseId, function (error, databaseSchema) {
                        if (error) {
                            return callbackSeries(error);
                        }
                        schemaDatabase.tables = databaseSchema.tables;
                        schemaDatabase.columnTypes = databaseSchema.columnTypes;
                        callbackSeries();
                    });
                },
                function (callbackSeries) {
                    Semantizer.requestProposals(databaseId, function (error, proposals) {
                        if (error) {
                            return callbackSeries(AIColumnClassSuggestion.getErrorText(error));
                        }
                        schemaDatabase.proposals = proposals;
                        callbackSeries();
                    });
                },
            ],
            function (error) {
                if (error) {
                    return MainController.errorAlert("Schema not read: " + error);
                }
                if (focusTable && !schemaDatabase.tables[focusTable]) {
                    return UI.message("No table " + focusTable + " in the database");
                }
                self.schemaDialogDatabase = schemaDatabase;
                self.setAiDataSourceManagerConfig();
                var schemaDialogDivId = isFocusTableOnly ? "smallDialogDiv" : "mainDialogDiv";
                var schemaGraphDivId = isFocusTableOnly ? "semantizer_tableSchemaGraphDiv" : "semantizer_schemaGraphDiv";
                var schemaGraphSizeStyle = isFocusTableOnly ? "width: 60vw; height: 60vh" : "width: 90vw; height: 80vh";
                $("#" + schemaDialogDivId).html("<div id='" + schemaGraphDivId + "' style='" + schemaGraphSizeStyle + "'></div>");
                var schemaTitle = isFocusTableOnly ? "Table " + focusTable + " and its keys" : "Schema of " + (Semantizer.databaseSources[databaseId].name || databaseId);
                UI.openDialog(schemaDialogDivId, { title: schemaTitle });
                AIDatabaseSchemaGraph.drawDatabaseSchema(schemaGraphDivId, focusTable, isFocusTableOnly);
            },
        );
    };

    // tableNode: a table of a database or a CSV file of the tree
    self.showSampleData = function (tableNode) {
        self.setAiDataSourceManagerConfig();
        AIMappingModeler.showSampleData(tableNode);
    };

    self.openDatabase = function (databaseId) {
        Semantizer.currentDatabaseId = databaseId;
        // read again, else the tree would be built again inside the click that opens the database
        self.currentDatabaseColumns = null;
        Semantizer.decidedSemantizer = null;
        Semantizer.currentStepProposals = null;
        Semantizer_Relations.relationEdges = [];
        Semantizer_Relations.classNodeIdByClassLabel = {};
        Semantizer.currentStepIndex = 0;
        Semantizer.drawWorkflowTabs();
        $("#semantizer_databaseName").text(Semantizer.databaseSources[databaseId].name || databaseId);
        Semantizer.endAiWait("");
        Semantizer.closeCard();
        Semantizer.showHelpMessage("The AI reads the database: its keys, then its master data and their classes in the upper ontologies.");
        Semantizer.clearStepGraph();
        SemantizerChat.hide();
        Semantizer.prepareSource(databaseId);
        Semantizer.readProposals(databaseId);
        self.loadCurrentDatabaseColumns(function (error) {
            if (error) {
                return UI.message("Tables of the database not read: " + error);
            }
            self.loadDataSourcesJstree();
        });
    };

    // databaseSchema: { tables: { table: [columns] }, columnTypes: { table: { column: type } } }
    self.readDatabaseSchema = function (databaseId, callback) {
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
                var databaseSchema = { tables: {}, columnTypes: columnTypesByTable };
                for (var table in columnTypesByTable) {
                    databaseSchema.tables[table] = Object.keys(columnTypesByTable[table]);
                }
                callback(null, databaseSchema);
            },
            error: function (error) {
                callback(AIColumnClassSuggestion.getErrorText(error));
            },
        });
    };

    // read once per database
    self.loadCurrentDatabaseColumns = function (callback) {
        if (self.currentDatabaseColumns && self.currentDatabaseColumns.databaseId == Semantizer.currentDatabaseId) {
            return callback(null, self.currentDatabaseColumns.columnsByTable);
        }
        var databaseId = Semantizer.currentDatabaseId;
        self.readDatabaseSchema(databaseId, function (error, databaseSchema) {
            if (error) {
                return callback(error);
            }
            // another database was opened meanwhile
            if (Semantizer.currentDatabaseId != databaseId) {
                return;
            }
            self.currentDatabaseColumns = { databaseId: databaseId, columnsByTable: databaseSchema.tables };
            callback(null, databaseSchema.tables);
        });
    };

    return self;
})();

export default Semantizer_DataInput;
window.Semantizer_DataInput = Semantizer_DataInput;
