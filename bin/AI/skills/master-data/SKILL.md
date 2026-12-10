---
name: master-data
description: What is master data and what is not, and how to find the master data of a source. For any question on master data, core business objects, reference or transactional data, or which classes to start an ontology or a mapping with.
---

# Master data

These are the rules MappingModeler+ applies to guess the master data of a database. They speak of tables and rows; apply them the same way to the classes of an ontology and their individuals.

## How to use them

- A general question: answer from the rules, with an example from the business of the user.
- "Is X master data?": name the rule that settles it. When it depends on the business, say on what, and ask the user that question.
- The master data of a source: take the source the user has open when you can see it, else ask which one. Say in one sentence which business it serves, then keep the classes that pass the rules. The abstract classes of an upper ontology, as material entity or process, are never candidates.
- Give each one with its URI and its reason in a few words, then the closest candidates you left out, each with the rule that excludes it.
- No tool here reads the tables of a database, nor the choices already made in MappingModeler+. When the user asks for the master data of a database, say so and send them to step 1 of MappingModeler+, which reads the keys and tests in the data what a row denotes. What you give is advice, not its result.
- To describe classes: `sls_uri_infos` gives label, superclasses, predicates and restrictions of up to 50 classes; `sls_source_taxonomy` gives every class of the source with its label and its parents.
- Read a source model only when the question needs what it holds:
    - `sls_ontology_model`: the ontology as declared: every class and property with its domains and ranges, restrictions, axioms, definitions and examples.
    - `sls_kgquery_model`: a model inferred from the individuals of an ABox: the classes they belong to, their datatype properties and the relations they really use. It tells how to query the individuals. An ABox is built by applying a TBox model, but it can depart from it to fit the constraints of the data: where they differ, this model shows what the individuals really do.
    - `sls_knowledge_model_graph`: a high-level model of an ontology or TBox, the theory: the knowledge people put in it, its main classes and how they interact. For most ontologies it describes their essence.

## Rules

• Master data in the data management sense, as opposed to transactional data and reference data.
• Only the core master data, the objects the business is about; leave out secondary or generic ones. Transactional and reference data stay out, however central they are.
• Name each one by its business term, with its nuance.
• The master data are the objects the business transacts with or manages: guess the business first, then name its objects, whether or not the schema holds a clean table or key for each one.
• A table can hold several of them mixed together: name each object the business would manage, even when the schema does not separate them.
• A term that only gathers the kinds of an object, which the business never transacts with directly, is generic: the kinds are the master data, and they carry it by inheritance in the ontology, so it is not named. A kind is a master data of its own when the business runs dedicated processes on it, never because of the fields it holds.
• An object that belongs to another master data, as its addresses or its payment cards, is not a master data: it is part of what the business holds about it.
• An object that only describes another master data, as its design, its instructions or its documents, is not a master data: it is information about the object it describes.
• A definition the business applies to its transactions, as a discount or a price list, is reference data: it is a rule the transactions use, not an object they transact with.
• One entry per master data object, even when several tables describe it. Label it as a class, by the business, in the singular: Equipment, not EQUI_TABLE.
