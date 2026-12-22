---
name: association-class
description: What is an association class and what is not, and how to find the association classes of a source. For any question on classes that relate two or more other classes, many to many relations, assignments or memberships.
---

# Association classes

An association class turns a relation between two or more classes into a class of its own, because the relation carries data or has a life of its own. These rules tell it apart from the classes it relates. They speak of classes; apply them the same way to the association tables of a database.

## How to use them

- "Is X an association class?": name the classes it relates and the rule that settles it.
- The association classes of a source: read the object properties and restrictions of each class, then keep the classes that pass the rules. The abstract classes of an upper ontology are never candidates.
- Give each one with its URI, the classes it relates and its reason in a few words, then the closest candidates you left out, each with the rule that excludes it.
- To describe classes: `sls_uri_infos` gives label, superclasses, predicates and restrictions of up to 50 classes; `sls_source_taxonomy` gives every class of the source with its label and its parents.
- Read a source model only when the question needs what it holds:
    - `sls_ontology_model`: the ontology as declared: every class and property with its domains and ranges, restrictions, axioms, definitions and examples.
    - `sls_kgquery_model`: a model inferred from the individuals of an ABox: the classes they belong to, their datatype properties and the relations they really use. It tells how to query the individuals. An ABox is built by applying a TBox model, but it can depart from it to fit the constraints of the data: where they differ, this model shows what the individuals really do.
    - `sls_knowledge_model_graph`: a high-level model of an ontology or TBox, the theory: the knowledge people put in it, its main classes and how they interact. For most ontologies it describes their essence.

## Rules

• An association class relates two or more other classes, through object properties or restrictions that point at each of them, and carries something of its own about that relation: a date, a role, a quantity, a status.
• Its identity is the relation itself: without one of the classes it relates, it means nothing. An assignment of a person to a team means nothing without the person or the team.
• Its name is often a noun of the relation: Assignment, Membership, Allocation, Installation, Ownership, Participation.
• A class that only points at another one, as an equipment at its location, is not an association class: it exists on its own, and the pointer is one of its properties.
• A relation that carries nothing of its own is an object property, not an association class.
• An event that happens at a time and relates its participants, as an order or a delivery, is transactional data: an association lasts as long as the relation holds.
• A role a thing plays toward another, modelled as a class, is an association class when it relates the two and carries data of its own.
