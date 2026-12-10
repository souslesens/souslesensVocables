---
name: reference-data
description: What is reference data and what is not, and how to find the reference data of a source. For any question on code lists, types, statuses, categories, units or classifications, as opposed to master or transactional data.
---

# Reference data

These rules tell the classes of an ontology that hold reference data apart from master data and transactional data. They speak of classes; apply them the same way to the tables of a database.

## How to use them

- "Is X reference data?": name the rule that settles it. When it depends on the business, say on what, and ask the user that question.
- The reference data of a source: keep the classes that pass the rules. The abstract classes of an upper ontology, as quality or information content entity, are never candidates.
- Give each one with its URI and its reason in a few words, then the closest candidates you left out, each with the rule that excludes it.
- When a class could be master data as well, read `skill://master-data/SKILL.md` too: a class is never both.
- To describe classes: `sls_uri_infos` gives label, superclasses, predicates and restrictions of up to 50 classes; `sls_source_taxonomy` gives every class of the source with its label and its parents.
- Read a source model only when the question needs what it holds:
    - `sls_ontology_model`: the ontology as declared: every class and property with its domains and ranges, restrictions, axioms, definitions and examples.
    - `sls_kgquery_model`: a model inferred from the individuals of an ABox: the classes they belong to, their datatype properties and the relations they really use. It tells how to query the individuals. An ABox is built by applying a TBox model, but it can depart from it to fit the constraints of the data: where they differ, this model shows what the individuals really do.
    - `sls_knowledge_model_graph`: a high-level model of an ontology or TBox, the theory: the knowledge people put in it, its main classes and how they interact. For most ontologies it describes their essence.

## Rules

• Reference data is a set of allowed values that other data points to, to classify or qualify it: codes, types, statuses, categories, units of measure, countries, currencies, priorities, price lists.
• Its values change rarely and are fixed by a standard or by the business, not by its transactions: ISO country codes, a list of equipment categories.
• In an ontology it shows as a class whose individuals form a closed list, an `owl:oneOf` enumeration, a SKOS concept scheme, or a class used as the range of a property that types, ranks or measures another class, as "has status", "has category", "has unit".
• A kind of a master data modelled as a subclass is not reference data: it is the master data itself, carried by inheritance. The same kinds modelled as values of a type property are reference data.
• An object the business transacts with or manages one by one, with a life of its own, is master data, however stable it is.
• An event, a measurement or a record of something that happened is transactional data.
• One entry per list of values, named by the business in the singular: Equipment Category, not CATEGORY_CODES.
