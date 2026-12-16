import BotEngineClass from "./_botEngineClass.js";
import OntologyModels from "../shared/ontologyModels.js";
import SearchUtil from "../search/searchUtil.js";
import NodeInfosWidget from "../uiWidgets/nodeInfosWidget.js";
import PredicatesSelectorWidget from "../uiWidgets/predicatesSelectorWidget.js";
import Sparql_common from "../sparqlProxies/sparql_common.js";
import DateWidget from "../uiWidgets/dateWidget.js";
import Lineage_whiteboard from "../tools/lineage/lineage_whiteboard.js";

var Predicates_bot = (function () {
    var self = {};
    self.myBotEngine = new BotEngineClass();

    self.title = "Add Predicate";

    self.workflow = {
        choosePropertyFn: {
            chooseObjectFn: {},
        },
    };

    self.functionTitles = {
        choosePropertyFn: "choose property",
        chooseObjectFn: "choose Object",
    };

    /**
     * @function start
     * @name start
     * @memberof Predicates_bot
     * Opens the bot to add a predicate on the currently selected node.
     * @param {string} source - Active source label.
     * @param {Object} [editItem] - If provided, the bot runs in edit mode: {predicateId, property, object, objectType}
     */
    self.start = function (source, editItem) {
        self.myBotEngine.init(Predicates_bot, self.workflow, null, function () {
            self.params = {
                source: source,
                selectedProperty: editItem ? editItem.property : null,
                selectedObject: editItem ? editItem.object : null,
                editItem: editItem || null,
                enteredUri: false,
            };
            self.myBotEngine.nextStep();
        });
    };

    function setDialogTitle(title) {
        $("#botPanel").dialog("option", "title", title);
    }

    function sanitizeUri(uri) {
        if (!uri) {
            return uri;
        }
        return uri
            .trim()
            .replace(/\\/g, "")
            .replace(/\r/g, "")
            .replace(/\n/g, "")
            .replace(/\t/g, "")
            .replace(/\\xa0/g, "_")
            .replace(/\xa0/g, "_")
            .replace(/@/g, "_")
            .replace(/\$/g, "")
            .replace(/"/g, "")
            .replace(/'/g, "")
            .replace(/[<>{}|^`]/g, "")
            .replace(/\s+/g, "_");
    }

    function isLiteralRange(range) {
        if (!range) {
            return true;
        }
        if (range.startsWith("http://www.w3.org/2001/XMLSchema#")) {
            return true;
        }
        if (range === "http://www.w3.org/2000/01/rdf-schema#Literal") {
            return true;
        }
        if (range.indexOf("xsd:") === 0) {
            return true;
        }
        return false;
    }

    var owlObjectPropertyUri = "http://www.w3.org/2002/07/owl#ObjectProperty";
    var owlDatatypePropertyUri = "http://www.w3.org/2002/07/owl#DatatypeProperty";
    var rdfsResourceUri = "http://www.w3.org/2000/01/rdf-schema#Resource";

    /**
     * @function classifyPropertyAsObject
     * @name classifyPropertyAsObject
     * @memberof Predicates_bot
     * Decides whether a property takes a resource (object picker) or a literal (text input) as
     * object. Uses the explicit rdf:type captured in `model.propertyTypes` first
     * (owl:ObjectProperty / owl:DatatypeProperty), then the declared range.
     * @param {Object} model - A Config.ontologiesVocabularyModels entry.
     * @param {string} propertyId - Property URI.
     * @returns {boolean} `true` for an object property (resource), `false` for a datatype/annotation property (literal).
     */
    function classifyPropertyAsObject(model, propertyId) {
        var types = model.propertyTypes ? model.propertyTypes[propertyId] : null;
        var nonObjectEntry = model.nonObjectProperties ? model.nonObjectProperties[propertyId] : null;
        var range = nonObjectEntry ? nonObjectEntry.range : null;

        if (types && types[owlObjectPropertyUri]) {
            return true;
        }
        if (types && types[owlDatatypePropertyUri]) {
            return false;
        }
        // rdfs:Resource or no range admits a literal as well as a resource: the text field takes both,
        // formatObject saves an http value as a URI
        if (!range || range === rdfsResourceUri) {
            return false;
        }
        var isResourceRange = !isLiteralRange(range);
        return isResourceRange;
    }

    var knownLiteralProperties = [
        "http://purl.org/dc/elements/1.1/identifier",
        "http://purl.org/dc/elements/1.1/title",
        "http://purl.org/dc/elements/1.1/description",
        "http://purl.org/dc/elements/1.1/subject",
        "http://purl.org/dc/elements/1.1/creator",
        "http://purl.org/dc/elements/1.1/contributor",
        "http://purl.org/dc/elements/1.1/publisher",
        "http://purl.org/dc/elements/1.1/date",
        "http://purl.org/dc/elements/1.1/type",
        "http://purl.org/dc/elements/1.1/format",
        "http://purl.org/dc/elements/1.1/source",
        "http://purl.org/dc/elements/1.1/language",
        "http://purl.org/dc/elements/1.1/rights",
    ];

    function isLiteralProperty(property) {
        if (!property) {
            return false;
        }
        if (property.indexOf("xsd:") === 0) {
            return true;
        }
        if (knownLiteralProperties.indexOf(property) > -1) {
            return true;
        }
        for (var vocab in Config.ontologiesVocabularyModels) {
            var model = Config.ontologiesVocabularyModels[vocab];
            if (model && model.nonObjectProperties && model.nonObjectProperties[property]) {
                var range = model.nonObjectProperties[property].range;
                if (!range) {
                    if (model.properties && model.properties[property]) {
                        continue;
                    }
                    return true;
                }
                if (isLiteralRange(range)) {
                    return true;
                }
            }
        }
        return Sparql_common.isTripleObjectString(property);
    }

    function formatProperty(value) {
        if (!value) {
            return value;
        }
        if (value.indexOf("xsd:") === 0) {
            return "owl:hasValue";
        }
        if (value.indexOf("http") === 0) {
            return "<" + value + ">";
        }
        return value;
    }

    function isValidObjectUri(value) {
        if (!value) {
            return false;
        }
        if (value.indexOf("http://") === 0 || value.indexOf("https://") === 0) {
            return true;
        }
        if (/^[a-zA-Z][a-zA-Z0-9_]*:[^\s]+$/.test(value)) {
            return true;
        }
        return false;
    }

    function getNonObjectPropertyRange(property) {
        for (var vocab in Config.ontologiesVocabularyModels) {
            var model = Config.ontologiesVocabularyModels[vocab];
            if (model && model.nonObjectProperties && model.nonObjectProperties[property]) {
                return model.nonObjectProperties[property].range || null;
            }
        }
        return null;
    }

    var xsdNumericTypes = [
        "http://www.w3.org/2001/XMLSchema#integer",
        "http://www.w3.org/2001/XMLSchema#int",
        "http://www.w3.org/2001/XMLSchema#float",
        "http://www.w3.org/2001/XMLSchema#double",
        "http://www.w3.org/2001/XMLSchema#decimal",
        "xsd:integer",
        "xsd:int",
        "xsd:float",
        "xsd:double",
        "xsd:decimal",
    ];

    var xsdDateTypes = ["http://www.w3.org/2001/XMLSchema#date", "http://www.w3.org/2001/XMLSchema#dateTime", "xsd:date", "xsd:dateTime"];

    var xsdBooleanTypes = ["http://www.w3.org/2001/XMLSchema#boolean", "xsd:boolean"];

    function getLiteralWidgetType(property, propRange) {
        var range = propRange || getNonObjectPropertyRange(property) || property;
        if (xsdDateTypes.indexOf(range) > -1) {
            return "date";
        }
        if (xsdNumericTypes.indexOf(range) > -1) {
            return "number";
        }
        if (xsdBooleanTypes.indexOf(range) > -1) {
            return "boolean";
        }
        return "text";
    }

    function formatObject(property, value) {
        if (!value) {
            return value;
        }
        if (property && property.indexOf("xsd:") === 0) {
            return "'" + Sparql_common.formatStringForTriple(value) + "'^^" + property;
        }
        if (value.indexOf("http") === 0) {
            return "<" + value + ">";
        }
        if (Sparql_common.isTripleObjectString(property)) {
            return Sparql_common.formatStringForTriple(value);
        }
        var range = getNonObjectPropertyRange(property);
        if (range) {
            if (range.indexOf("xsd:") === 0 || range.startsWith("http://www.w3.org/2001/XMLSchema#")) {
                var xsdType = range.startsWith("http://www.w3.org/2001/XMLSchema#") ? "xsd:" + range.split("#")[1] : range;
                return "'" + Sparql_common.formatStringForTriple(value) + "'^^" + xsdType;
            }
        }
        return Sparql_common.formatStringForTriple(value);
    }

    /**
     * Builds a hierarchical jstree: "usual" group + one group per vocab source.
     * Properties are leaf children under their source group.
     * @param {Function} callback - callback(err, jstreeNodes, parentNodeIds)
     */
    function buildPropertyJstreeData(callback) {
        var nodes = [{ id: "__src__usual", text: "usual", parent: "#", data: { id: "__src__usual" } }];
        var parentNodeIds = ["__src__usual"];
        var seen = {};

        PredicatesSelectorWidget.usualProperties
            .filter(function (p) {
                return p !== "";
            })
            .forEach(function (p) {
                if (!seen[p]) {
                    seen[p] = true;
                    nodes.push({ id: p, text: p, parent: "__src__usual", data: { id: p } });
                }
            });

        var vocabs = Object.keys(Config.ontologiesVocabularyModels);
        vocabs.forEach(function (vocab) {
            nodes.push({ id: "__src__" + vocab, text: vocab, parent: "#", data: { id: "__src__" + vocab } });
            parentNodeIds.push("__src__" + vocab);
        });

        async.eachSeries(
            vocabs,
            function (vocab, callbackEach) {
                OntologyModels.registerSourcesModel([vocab], null, function (err) {
                    if (err) {
                        return callbackEach();
                    }
                    var model = Config.ontologiesVocabularyModels[vocab];
                    if (model) {
                        for (var objectKey in model.properties) {
                            var objectProperty = model.properties[objectKey];
                            if (seen[objectProperty.id]) {
                                continue;
                            }
                            // A predicate typed rdf:Property lands in BOTH model.properties and
                            // model.nonObjectProperties. classifyPropertyAsObject uses the explicit
                            // owl typing (then range) to tell object from datatype properties; skip
                            // here when it is a datatype/annotation property so the loop below adds it.
                            if (!classifyPropertyAsObject(model, objectProperty.id)) {
                                continue;
                            }
                            seen[objectProperty.id] = true;
                            nodes.push({ id: objectProperty.id, text: objectProperty.label || objectProperty.id, parent: "__src__" + vocab, data: { id: objectProperty.id, isObjectProperty: true } });
                        }
                        for (var nonObjectKey in model.nonObjectProperties) {
                            var nonObjectProperty = model.nonObjectProperties[nonObjectKey];
                            if (!seen[nonObjectProperty.id]) {
                                seen[nonObjectProperty.id] = true;
                                var nonObjectIsObject = classifyPropertyAsObject(model, nonObjectProperty.id);
                                nodes.push({
                                    id: nonObjectProperty.id,
                                    text: nonObjectProperty.label || nonObjectProperty.id,
                                    parent: "__src__" + vocab,
                                    data: { id: nonObjectProperty.id, isObjectProperty: nonObjectIsObject },
                                });
                            }
                        }
                    }
                    callbackEach();
                });
            },
            function () {
                callback(null, nodes, parentNodeIds);
            },
        );
    }

    self.rdfPropertyUri = "http://www.w3.org/1999/02/22-rdf-syntax-ns#Property";
    // the property types loaded in OntologyModels propertyTypes
    self.propertyTypeUris = [self.rdfPropertyUri, owlObjectPropertyUri, owlDatatypePropertyUri, "http://www.w3.org/2002/07/owl#AnnotationProperty"];

    /**
     * Builds a hierarchical jstree: "usual" group + one group per vocab source.
     * Classes are leaf children under their source group, or properties when the predicate range is a property type.
     * @param {boolean} showEnterUri - Adds the "enter URI" entry on top.
     * @param {string|null} propertyRange - Range of the predicate when it is a property type (rdfs:subPropertyOf, owl:inverseOf...), else null.
     * @param {Function} callback - callback(err, jstreeNodes, parentNodeIds)
     */
    function buildObjectJstreeData(showEnterUri, propertyRange, callback) {
        var nodes = [];
        if (showEnterUri) {
            nodes.push({ id: "__enter_uri__", text: "enter URI", parent: "#", data: { id: "__enter_uri__" } });
        }
        var parentNodeIds = [];
        var seen = {};

        // the usual group holds classes only
        if (!propertyRange) {
            nodes.push({ id: "__src__usual", text: "usual", parent: "#", data: { id: "__src__usual" } });
            parentNodeIds.push("__src__usual");
            PredicatesSelectorWidget.usualObjectClasses
                .filter(function (o) {
                    return o !== "";
                })
                .forEach(function (o) {
                    if (!seen[o]) {
                        seen[o] = true;
                        nodes.push({ id: o, text: o, parent: "__src__usual", data: { id: o } });
                    }
                });
        }

        var vocabs = Object.keys(Config.ontologiesVocabularyModels);
        vocabs.forEach(function (vocab) {
            nodes.push({ id: "__src__" + vocab, text: vocab, parent: "#", data: { id: "__src__" + vocab } });
            parentNodeIds.push("__src__" + vocab);
        });

        async.eachSeries(
            vocabs,
            function (vocab, callbackEach) {
                OntologyModels.registerSourcesModel([vocab], null, function (err) {
                    if (err) {
                        return callbackEach();
                    }
                    var model = Config.ontologiesVocabularyModels[vocab];
                    if (propertyRange) {
                        if (!model) {
                            return callbackEach();
                        }
                        for (var propertyId in model.propertyTypes) {
                            // rdf:Property admits object, datatype and annotation properties alike
                            var isAcceptedProperty = propertyRange === self.rdfPropertyUri || model.propertyTypes[propertyId][propertyRange];
                            if (seen[propertyId] || !isAcceptedProperty) {
                                continue;
                            }
                            seen[propertyId] = true;
                            var propertyEntry = model.properties[propertyId] || model.nonObjectProperties[propertyId];
                            var propertyLabel = Sparql_common.getLabelFromURI(propertyId);
                            if (propertyEntry && propertyEntry.label) {
                                propertyLabel = propertyEntry.label;
                            }
                            nodes.push({ id: propertyId, text: propertyLabel, parent: "__src__" + vocab, data: { id: propertyId } });
                        }
                        return callbackEach();
                    }
                    if (OntologyModels.isAboveMaxClasses(vocab)) {
                        nodes.push({
                            id: "__search__" + vocab,
                            text: "SEARCH...",
                            parent: "__src__" + vocab,
                            data: { resourceType: "searchClass", source: vocab },
                        });
                    }
                    if (model) {
                        for (var classId in model.classes) {
                            var c = model.classes[classId];
                            if (c && c.id && c.id.indexOf("http") === 0 && !seen[c.id]) {
                                seen[c.id] = true;
                                nodes.push({ id: c.id, text: c.label || c.id, parent: "__src__" + vocab, data: { id: c.id } });
                            }
                        }
                    }
                    callbackEach();
                });
            },
            function () {
                callback(null, nodes, parentNodeIds);
            },
        );
    }

    function executeSave() {
        var property = formatProperty(self.params.selectedProperty);
        var objectValue = formatObject(self.params.selectedProperty, self.params.selectedObject);

        if (!property || !objectValue) {
            return MainController.errorAlert("Missing property or object value");
        }

        if (!PredicatesSelectorWidget.validateLiteralValue(self.params.selectedProperty, self.params.selectedObject)) {
            return;
        }

        if ((self.params.isObjectProperty === true || self.params.enteredUri) && !isLiteralProperty(self.params.selectedProperty) && !isValidObjectUri(self.params.selectedObject)) {
            return MainController.errorAlert("Invalid URI: '" + self.params.selectedObject + "'. Expected http://... or prefix:localName");
        }

        function doSave() {
            NodeInfosWidget.addPredicate(property, objectValue, null, null, function (err) {
                if (err) {
                    return MainController.errorAlert(err);
                }
                self.myBotEngine.nextStep();
            });
        }

        if (self.params.editItem) {
            var oldObject = self.params.editItem.object;
            var oldObjectArg = oldObject;
            if (self.params.editItem.objectType === "literal") {
                oldObjectArg = { isString: true, value: oldObject };
            }
            var editedSuperClass = self.params.editItem.property.indexOf("subClassOf") > -1;
            // one parent is the rule, several the exception: on a subClassOf the user decides,
            // the previous superclass is never dropped silently
            if (editedSuperClass) {
                var deletePreviousSuperClass = confirm('Do you want to delete the previous superclass "' + Sparql_common.getLabelFromURI(oldObject) + '" ?');
                if (!deletePreviousSuperClass) {
                    return doSave();
                }
            }
            Sparql_generic.deleteTriples(self.params.source, NodeInfosWidget.currentNodeId, self.params.editItem.property, oldObjectArg, function (err) {
                if (err) {
                    return MainController.errorAlert(err);
                }
                // addPredicate draws the new edge, the deleted one would stay on the whiteboard
                if (editedSuperClass && Lineage_whiteboard.lineageVisjsGraph.isGraphNotEmpty()) {
                    Lineage_whiteboard.deleteEdge(NodeInfosWidget.currentNodeId, oldObject, self.params.editItem.property);
                }
                doSave();
            });
        } else {
            doSave();
        }
    }

    self.functions = {
        choosePropertyFn: function () {
            if (self.params.editItem) {
                self.myBotEngine.nextStep();
                return;
            }
            setDialogTitle("choose property");
            $("#botPanel").parent().find("#previousButtonBot").hide();
            buildPropertyJstreeData(function (err, jstreeData, parentNodeIds) {
                if (err) {
                    return MainController.errorAlert(err);
                }
                self.myBotEngine.showTree(jstreeData, null, { withCheckboxes: false, openAll: false, parentNodeIds: parentNodeIds }, null, function (selectedId, node) {
                    self.params.selectedProperty = selectedId;
                    self.params.selectedObject = null;
                    self.params.isObjectProperty = node && node.data && node.data.isObjectProperty !== undefined ? node.data.isObjectProperty : null;
                    self.myBotEngine.nextStep();
                });
            });
        },

        chooseObjectFn: function () {
            setDialogTitle("choose Object");
            $("#botPanel").parent().find("#previousButtonBot").show();

            var literalProp = isLiteralProperty(self.params.selectedProperty);
            if (!literalProp && self.params.isObjectProperty !== null && self.params.isObjectProperty !== undefined) {
                literalProp = !self.params.isObjectProperty;
            }

            if (literalProp) {
                var widgetType = getLiteralWidgetType(self.params.selectedProperty, null);

                if (widgetType === "date") {
                    self.myBotEngine.promptValue("select date", "selectedObject", self.params.selectedObject || "", null, function (value) {
                        self.params.selectedObject = value;
                        executeSave();
                    });
                    DateWidget.setDatePickerOnInput("botPromptInput", null, function () {
                        $("#botPromptInput").trigger(jQuery.Event("keyup", { keyCode: 13 }));
                    });
                } else if (widgetType === "boolean") {
                    self.myBotEngine.showList(
                        [
                            { id: "true", label: "true" },
                            { id: "false", label: "false" },
                        ],
                        "selectedObject",
                        null,
                        false,
                        function (value) {
                            self.params.selectedObject = value;
                            executeSave();
                        },
                    );
                } else {
                    var label = widgetType === "number" ? "enter number" : "enter value";
                    self.myBotEngine.promptTextarea(label, "selectedObject", self.params.selectedObject || "", function (valueSafe, rawValue) {
                        var raw = rawValue !== undefined ? rawValue : valueSafe;
                        self.params.selectedObject = raw.replace(/[\r\n]+/g, " ");
                        if (widgetType === "number" && isNaN(Number(self.params.selectedObject))) {
                            alert("Invalid value: a number is expected (e.g. 42, 3.14)");
                            self.functions.chooseObjectFn();
                            return false;
                        }
                        executeSave();
                    });
                }
                return;
            }

            var selectedPropertyRange = getNonObjectPropertyRange(self.params.selectedProperty);
            var propertyRange = null;
            if (self.propertyTypeUris.indexOf(selectedPropertyRange) > -1) {
                propertyRange = selectedPropertyRange;
            }
            buildObjectJstreeData(!isLiteralProperty(self.params.selectedProperty), propertyRange, function (err, jstreeData, parentNodeIds) {
                if (err) {
                    return MainController.errorAlert(err);
                }
                self.myBotEngine.showTree(jstreeData, null, { withCheckboxes: false, openAll: false, parentNodeIds: parentNodeIds }, null, function (selectedId, selectedNode) {
                    if (selectedId === "__enter_uri__") {
                        function promptEnterUri() {
                            self.myBotEngine.promptValue("enter URI", "selectedObject", self.params.selectedObject || "", null, function (value) {
                                var sanitized = sanitizeUri(value);
                                if (!isValidObjectUri(sanitized)) {
                                    alert("Invalid URI: '" + value + "'. Expected http://... or prefix:localName");
                                    promptEnterUri();
                                    return;
                                }
                                self.params.selectedObject = sanitized;
                                self.params.enteredUri = true;
                                executeSave();
                            });
                        }
                        promptEnterUri();
                        return;
                    }
                    if (selectedNode.data.resourceType == "searchClass") {
                        var word = prompt(OntologyModels.getTooManyClassesMessage(selectedNode.data.source));
                        if (!word) {
                            return;
                        }
                        return SearchUtil.searchClassesInIndex(selectedNode.data.source, word, function (err, classes, truncatedListMessage) {
                            if (err) {
                                return MainController.errorAlert(err);
                            }
                            if (classes.length == 0) {
                                return alert("no Match");
                            }
                            if (truncatedListMessage) {
                                alert(truncatedListMessage);
                            }
                            self.myBotEngine.showList(classes, "selectedObject", null, false, function () {
                                self.params.enteredUri = false;
                                executeSave();
                            });
                        });
                    }
                    self.params.enteredUri = false;
                    self.params.selectedObject = selectedId;
                    executeSave();
                });
            });
        },
    };

    return self;
})();

export default Predicates_bot;
window.Predicates_bot = Predicates_bot;
