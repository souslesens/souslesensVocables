import Sparql_proxy from "../../sparqlProxies/sparql_proxy.js";
import Sparql_generic from "../../sparqlProxies/sparql_generic.js";
import sparql_common from "../../sparqlProxies/sparql_common.js";
import TriplesToManchester from "./triplesToManchester.js";

var AxiomExtractor = (function () {
    var self = {};
    self.basicAxioms = {};
    self.prefixes = "PREFIX owl: <http://www.w3.org/2002/07/owl#>" + " PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>" + "  PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>";

    // a named object of these predicates is a property, not a class
    self.objectPropertyAxiomPredicates = [
        "http://www.w3.org/2000/01/rdf-schema#subPropertyOf",
        "http://www.w3.org/2002/07/owl#equivalentProperty",
        "http://www.w3.org/2002/07/owl#propertyDisjointWith",
        "http://www.w3.org/2002/07/owl#inverseOf",
        "http://www.w3.org/2002/07/owl#propertyChainAxiom",
    ];
    self.domainAndRangePredicates = ["http://www.w3.org/2000/01/rdf-schema#domain", "http://www.w3.org/2000/01/rdf-schema#range"];

    self.getFromStr = function (source) {
        return Sparql_common.getFromStr(source);
    };

    var extractFns = [
        function getSubClasses(source, callback) {
            var query = self.prefixes + "SELECT distinct *  " + self.getFromStr(source) + "\n" + "WHERE { ?s rdfs:subClassOf ?o  bind( rdfs:subClassOf as ?p) }";
            self.execQuery(query, function (err, result) {
                if (err) {
                    return callback(err);
                }
                return callback(null, result);
            });
        },
        function getSubProperties(source, callback) {
            var query = self.prefixes + "SELECT distinct *  " + self.getFromStr(source) + "\n" + "WHERE { ?s rdfs:subPropertyOf ?o bind( rdfs:subPropertyOf as ?p) }";
            self.execQuery(query, function (err, result) {
                if (err) {
                    return callback(err);
                }
                return callback(null, result);
            });
        },
        function getEquivalentClasses(source, callback) {
            var query = self.prefixes + "SELECT distinct *  " + self.getFromStr(source) + "\n" + "WHERE { ?s owl:equivalentClass ?o  bind( owl:equivalentClass as ?p) }";
            self.execQuery(query, function (err, result) {
                if (err) {
                    return callback(err);
                }
                return callback(null, result);
            });
        },
        function getRestrictions(source, callback) {
            var query =
                self.prefixes +
                "SELECT distinct *  " +
                self.getFromStr(source) +
                "\n" +
                "WHERE { ?subject rdf:type owl:Restriction." +
                "  ?subject owl:onProperty ?prop .\n" +
                // the target may carry no type in the queried graphs, and a cardinality may have no target at all
                "optional {?subject ?constraintType ?object " +
                " FILTER (?constraintType in (owl:someValuesFrom,owl:allValuesFrom,owl:hasValue,owl:onClass,owl:onDataRange,owl:hasSelf))} " +
                "optional {?subject ?cardinalityType ?cardinalityValue " +
                " FILTER (?cardinalityType in (owl:maxCardinality,owl:minCardinality,owl:cardinality,owl:qualifiedCardinality,owl:maxQualifiedCardinality,owl:minQualifiedCardinality ))} " +
                " filter (bound(?constraintType) || bound(?cardinalityType)) " +
                " bind(if(bound(?object) && isLiteral(?object), 'literal', 'resource') as ?objectKind)" +
                " } ";
            self.execQuery(query, function (err, result) {
                if (err) {
                    return callback(err);
                }

                var restrictions = [];

                result.forEach(function (item) {
                    restrictions.push({
                        s: item.subject,
                        p: item.prop,
                        // quoted, as Axioms_graph and TriplesToManchester recognize a literal
                        o: item.objectKind == "literal" ? '"' + item.object + '"' : item.object,
                        type: "Restriction",
                        cardinalityType: item.cardinalityType,
                        cardinalityValue: item.cardinalityValue,
                        constraintType: item.constraintType,
                    });
                });
                return callback(null, restrictions);
            });
        },
        function getIntesections(source, callback) {
            var query = self.prefixes + "SELECT distinct *  " + self.getFromStr(source) + "\n" + "WHERE { ?s owl:intersectionOf  ?o bind( owl:intersectionOf as ?p) } ";
            self.execQuery(query, function (err, result) {
                if (err) {
                    return callback(err);
                }
                return callback(null, result);
            });
        },

        function getUnions(source, callback) {
            var query = self.prefixes + "SELECT distinct *  " + self.getFromStr(source) + "\n" + "WHERE { ?s owl:unionOf  ?o bind( owl:unionOf as ?p)} ";
            self.execQuery(query, function (err, result) {
                if (err) {
                    return callback(err);
                }
                return callback(null, result);
            });
        },
        function getInverses(source, callback) {
            var query = self.prefixes + "SELECT distinct *  " + self.getFromStr(source) + "\n" + "WHERE { ?s  owl:inverseOf  ?o bind( owl:inverseOf as ?p)} ";
            self.execQuery(query, function (err, result) {
                if (err) {
                    return callback(err);
                }
                return callback(null, result);
            });
        },

        function getObjectPropertyAxioms(source, callback) {
            var query =
                self.prefixes +
                "SELECT distinct *  " +
                self.getFromStr(source) +
                "\n" +
                "WHERE { ?s ?p ?o  VALUES ?p { owl:equivalentProperty owl:propertyDisjointWith owl:propertyChainAxiom rdfs:domain rdfs:range } ?s rdf:type owl:ObjectProperty }";
            self.execQuery(query, function (err, result) {
                if (err) {
                    return callback(err);
                }
                return callback(null, result);
            });
        },
        function getObjectPropertyCharacteristics(source, callback) {
            var characteristicUris = Object.keys(TriplesToManchester.objectPropertyCharacteristicLabels);
            var characteristicIris = characteristicUris.map(function (characteristicUri) {
                return "<" + characteristicUri + ">";
            });
            var characteristicsValues = characteristicIris.join(" ");
            var query =
                self.prefixes +
                "SELECT distinct *  " +
                self.getFromStr(source) +
                "\n" +
                "WHERE { ?s rdf:type ?o  VALUES ?o { " +
                characteristicsValues +
                " } ?s rdf:type owl:ObjectProperty bind( rdf:type as ?p) }";
            self.execQuery(query, function (err, result) {
                if (err) {
                    return callback(err);
                }
                return callback(null, result);
            });
        },

        function getDisjoints(source, callback) {
            var query = self.prefixes + "SELECT distinct *  " + self.getFromStr(source) + "\n" + "WHERE { ?s  owl:disjointWith  ?o bind( owl:disjointWith as ?p)} ";
            self.execQuery(query, function (err, result) {
                if (err) {
                    return callback(err);
                }
                return callback(null, result);
            });
        },

        function getComplements(source, callback) {
            var query = self.prefixes + "SELECT distinct *  " + self.getFromStr(source) + "\n" + "WHERE { ?s  owl:complementOf  ?o bind( owl:complementOf as ?p)} ";
            self.execQuery(query, function (err, result) {
                if (err) {
                    return callback(err);
                }
                return callback(null, result);
            });
        },

        function getFirsts(source, callback) {
            var query = self.prefixes + "SELECT distinct *  " + self.getFromStr(source) + "\n" + "WHERE { ?s rdf:first  ?o bind( rdf:first as ?p)}";
            self.execQuery(query, function (err, result) {
                if (err) {
                    return callback(err);
                }
                return callback(null, result);
            });
        },
        function getRests(source, callback) {
            var query = self.prefixes + "SELECT distinct *  " + self.getFromStr(source) + "\n" + "WHERE { ?s rdf:rest  ?o filter (?o !=rdf:nil) bind( rdf:rest as ?p) }";
            self.execQuery(query, function (err, result) {
                if (err) {
                    return callback(err);
                }
                return callback(null, result);
            });
        },
    ];

    self.getBasicAxioms = function (source, callback) {
        if (self.basicAxioms[source]) {
            return callback(null, self.basicAxioms[source]);
        }

        UI.message("loading axioms of source " + source);

        var basicAxioms = {};
        var labelsMap = {};
        Sparql_OWL.getLabelsMap(source, null, function (err, labelsMap) {
            if (err) {
                return callback(err);
            }

            async.eachSeries(
                extractFns,
                function (fn, callbackEach) {
                    fn(source, function (err, result) {
                        if (err) {
                            return callbackEach(err);
                        }
                        result.forEach(function (item) {
                            if (labelsMap[item.s]) {
                                item.sLabel = labelsMap[item.s];
                            }
                            if (labelsMap[item.p]) {
                                item.pLabel = labelsMap[item.p];
                            }
                            if (labelsMap[item.o]) {
                                item.oLabel = labelsMap[item.o];
                            }
                            if (!basicAxioms[item.s]) {
                                basicAxioms[item.s] = [];
                            }
                            basicAxioms[item.s].push(item);
                        });

                        callbackEach();
                    });
                },
                function (err) {
                    UI.message("", true);
                    if (err) {
                        return callback ? callback(err) : MainController.errorAlert(err);
                    }

                    self.basicAxioms[source] = basicAxioms;
                    return callback ? callback(null, basicAxioms) : "done";
                },
            );
        });
    };

    /**
     *
     * after inserting axiomstriples into tripleStore update basicAxioms map
     *
     * @param triples
     */
    self.addBasicAxioms = function (source, triples) {
        triples.forEach(function (triple) {
            if (!self.basicAxioms[source][triple.s]) {
                self.basicAxioms[source][triple.s] = [];
            }
            var alreadyExists = self.basicAxioms[source][triple.s].some(function (existingTriple) {
                return existingTriple.p === triple.p && existingTriple.o === triple.o;
            });
            if (!alreadyExists) {
                self.basicAxioms[source][triple.s].push(triple);
            }
        });
    };
    self.deleteBasicAxioms = function (source, triples) {
        triples.forEach(function (tripleToDelete) {
            if (!self.basicAxioms[source] || !self.basicAxioms[source][tripleToDelete.subject]) {
                return;
            }
            self.basicAxioms[source][tripleToDelete.subject] = self.basicAxioms[source][tripleToDelete.subject].filter(function (triple) {
                return !(triple.s == tripleToDelete.subject && triple.p == tripleToDelete.predicate && triple.o == tripleToDelete.object);
            });
        });
    };

    self.classAxiomTypesByPredicate = {
        "http://www.w3.org/2000/01/rdf-schema#subClassOf": "subClassOf",
        "http://www.w3.org/2002/07/owl#equivalentClass": "equivalentClass",
        "http://www.w3.org/2002/07/owl#disjointWith": "disjointWith",
    };

    self.listClassesWithAxioms = function (sourceLabel, callback) {
        AxiomExtractor.getBasicAxioms(sourceLabel, function (err, basicAxioms) {
            if (err) {
                return callback(err);
            }
            var classesWithAxioms = [];
            for (var classUri in basicAxioms) {
                var classAxioms = basicAxioms[classUri];
                var axiomTypes = [];
                classAxioms.forEach(function (axiom) {
                    var axiomType = self.classAxiomTypesByPredicate[axiom.p];
                    if (!axiomType || axiomTypes.indexOf(axiomType) > -1) {
                        return;
                    }
                    // a named superclass is taxonomy, not a logic axiom
                    if (axiomType == "subClassOf" && axiom.o.indexOf("http") == 0) {
                        return;
                    }
                    axiomTypes.push(axiomType);
                });
                if (axiomTypes.length == 0) {
                    continue;
                }
                var label = classAxioms[0].sLabel || Sparql_common.getLabelFromURI(classUri);
                classesWithAxioms.push({
                    class: classUri,
                    label: label,
                    data: {
                        id: classUri,
                        label: label,
                        axiomTypes: axiomTypes,
                    },
                });
            }
            return callback(null, classesWithAxioms);
        });
    };

    self.test = function (source, callback) {
        if (!source) {
            source = "IOF-CORE-202401";
            //  source="VaccineOntology"
        }

        self.getBasicAxioms(source, function (err, basicAxioms) {
            if (err) {
                return callback ? callback(err) : MainController.errorAlert(err);
            }
            self.basicAxioms[source] = basicAxioms;
            var classURI = "https://spec.industrialontologies.org/ontology/core/Core/BusinessProcess";
            var axioms = self.getClassAxioms(source, classURI, function (err, visjsData) {
                if (err) {
                    return MainController.errorAlert(err);
                }
                self.drawGraphCanvas("graphDiv", visjsData);
            });
        });
    };

    self.execQuery = function (query, callback) {
        var url = Config.sparql_server.url;
        Sparql_proxy.querySPARQL_GET_proxy(url, query, "", {}, function (err, result) {
            if (err) {
                return callback(err);
            }
            result.results.bindings.forEach(function (item) {
                for (var key in item) {
                    item[key] = item[key].value;
                }
            });

            return callback(null, result.results.bindings);
        });
    };

    self.getClassAxiomsTriples = function (source, classUri, callback) {
        self.getBasicAxioms(source, function (err, sourceBasicAxioms) {
            if (err) {
                return callback(err);
            }
            var rootNode = sourceBasicAxioms[classUri];
            if (!rootNode) {
                alert("classUri not found in axioms " + classUri);
                //return callback(null, []);
            }

            var triples = [];
            var distinctNodes = {};
            var rdfTypeUri = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
            var owlClassUri = "http://www.w3.org/2002/07/owl#Class";
            var owlObjectPropertyUri = "http://www.w3.org/2002/07/owl#ObjectProperty";

            // a list cell gives no hint of its members' type, it is inherited from the axiom holding the list
            function recurse(subject, level, namedNodeType) {
                var children = sourceBasicAxioms[subject];

                if (!children || !Array.isArray(children)) {
                    return;
                }
                children.forEach(function (child) {
                    if (child.type == "Restriction") {
                        triples.push({
                            subject: child.s,
                            predicate: "http://www.w3.org/1999/02/22-rdf-syntax-ns#type",
                            object: "http://www.w3.org/2002/07/owl#Restriction",
                        });

                        if (child.constraintType) {
                            triples.push({
                                subject: child.s,
                                predicate: child.constraintType,
                                object: child.o,
                            });
                        }
                        if (child.cardinalityType) {
                            triples.push({
                                subject: child.s,
                                predicate: child.cardinalityType,
                                object: child.cardinalityValue,
                            });
                        }

                        var isTargetResource = child.o && child.o.indexOf('"') != 0;
                        if (isTargetResource) {
                            triples.push({
                                subject: child.o,
                                predicate: "http://www.w3.org/1999/02/22-rdf-syntax-ns#type",
                                object: "http://www.w3.org/2002/07/owl#Class",
                            });
                        }

                        triples.push({
                            subject: child.s,
                            predicate: "http://www.w3.org/2002/07/owl#onProperty",
                            object: child.p,
                        });

                        if (isTargetResource) {
                            triples.push({
                                subject: child.o,
                                predicate: "http://www.w3.org/1999/02/22-rdf-syntax-ns#type",
                                object: "http://www.w3.org/2002/07/owl#Class",
                            });
                        }

                        if (!distinctNodes[child.p]) {
                            distinctNodes[child.p] = 1;
                            triples.push({
                                subject: child.p,
                                predicate: "http://www.w3.org/1999/02/22-rdf-syntax-ns#type",
                                object: "http://www.w3.org/2002/07/owl#ObjectProperty",
                            });
                            // an anonymous property, inverse of a named one
                            if (child.p.indexOf("http") < 0) {
                                recurse(child.p, level + 1, owlClassUri);
                            }
                        }
                        if (isTargetResource && !distinctNodes[child.o] && child.o.indexOf("http") < 0) {
                            recurse(child.o, level + 1, owlClassUri);
                        }
                    } else {
                        triples.push({
                            subject: child.s,
                            predicate: child.p,
                            object: child.o,
                        });
                        // a characteristic: its object is a vocabulary class, not a node of the axiom
                        if (child.p == rdfTypeUri) {
                            return;
                        }
                        var childNamedNodeType = self.objectPropertyAxiomPredicates.indexOf(child.p) > -1 ? owlObjectPropertyUri : namedNodeType;
                        // a domain or a range ties a property to a class expression
                        var isDomainOrRange = self.domainAndRangePredicates.indexOf(child.p) > -1;
                        var subjectNamedNodeType = isDomainOrRange ? owlObjectPropertyUri : childNamedNodeType;

                        // Axiom properties are assumed to be owl:ObjectProperty since axioms
                        // typically operate on object properties. Standard vocabulary properties
                        // (rdfs, owl, rdf) are excluded as they have their own defined types.
                        var standardNamespaces = ["http://www.w3.org/2000/01/rdf-schema#", "http://www.w3.org/2002/07/owl#", "http://www.w3.org/1999/02/22-rdf-syntax-ns#"];
                        var isStandardProperty = standardNamespaces.some(function (ns) {
                            return child.p.startsWith(ns);
                        });
                        if (!distinctNodes[child.p] && child.p.indexOf("http") == 0 && !isStandardProperty) {
                            distinctNodes[child.p] = 1;
                            triples.push({
                                subject: child.p,
                                predicate: "http://www.w3.org/1999/02/22-rdf-syntax-ns#type",
                                object: "http://www.w3.org/2002/07/owl#ObjectProperty",
                            });
                        }

                        if (!distinctNodes[child.o]) {
                            // on ne passe pas deux fois par le meme noeud
                            distinctNodes[child.o] = 1;
                            if (child.o.indexOf("http") == 0) {
                                //on recurse pas les classes de l'ontologie
                            } else {
                                // on ne recurse que les blanknodes
                                recurse(child.o, level + 1, childNamedNodeType);
                            }
                            if (child.o.indexOf("http") == 0) {
                                triples.push({
                                    subject: child.o,
                                    predicate: rdfTypeUri,
                                    object: childNamedNodeType,
                                });
                            }
                            if (child.s.indexOf("http") == 0) {
                                triples.push({
                                    subject: child.s,
                                    predicate: rdfTypeUri,
                                    object: subjectNamedNodeType,
                                });
                            }
                        }
                    }
                });
            }

            recurse(classUri, 0, owlClassUri);
            callback(null, triples);
        });
    };

    self.addTriplesToBasicAxioms = function (source, triples, callback) {
        var uris = {};
        triples.forEach(function (item) {
            if (!uris[item.subject]) {
                uris[item.subject] = 1;
            }
            if (!uris[item.predicate]) {
                uris[item.predicate] = 1;
            }
            if (!uris[item.object]) {
                uris[item.object] = 1;
            }
        });
        var options = {
            filter: Sparql_common.setFilter("id", Object.keys(uris)),
        };
        if (Object.keys(uris).length == 0) {
            options.noExecute = true;
        }

        Sparql_OWL.getLabelsMap(source, options, function (err, labelsMap) {
            if (err) return callback(err);
            triples.forEach(function (triple) {
                if (!self.basicAxioms[triple.subject]) {
                    self.basicAxioms[triple.subject] = [];
                }
                self.basicAxioms[triple.subject].push({
                    s: triple.subject,
                    p: triple.predicate,
                    o: triple.object,
                    sLabel: labelsMap[triple.subject] || sparql_common.getLabelFromURI(triple.subject),
                    pLabel: labelsMap[triple.predicate] || sparql_common.getLabelFromURI(triple.predicate),
                    oLabel: labelsMap[triple.object] || sparql_common.getLabelFromURI(triple.object),
                });
            });
            callback();
        });
    };

    return self;
})();

export default AxiomExtractor;
window.AxiomExtractor = AxiomExtractor;
