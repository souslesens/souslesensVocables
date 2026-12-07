---
name: association-class
description: What is an association class and what is not, and how to find the association classes of a source. For any question on classes that link two or more other classes, many to many links, assignments or memberships.
---

# Association classes

An association class turns a link between two or more classes into a class of its own, because the link carries data or has a life of its own. These rules tell it apart from the classes it links. They speak of classes; apply them the same way to the link tables of a database.

## How to use them

- "Is X an association class?": name the classes it links and the rule that settles it.
- The association classes of a source: read its model with `sls_kgquery_model`, or `sls_ontology_model` when it has none, with the object properties and restrictions of each class, then keep the classes that pass the rules. The abstract classes of an upper ontology are never candidates.
- Give each one with its URI, the classes it links and its reason in a few words, then the closest candidates you left out, each with the rule that excludes it.

## Rules

• An association class links two or more other classes, through object properties or restrictions that point at each of them, and carries something of its own about that link: a date, a role, a quantity, a status.
• Its identity is the link itself: without one of the classes it links, it means nothing. An assignment of a person to a team means nothing without the person or the team.
• Its name is often a noun of the relation: Assignment, Membership, Allocation, Installation, Ownership, Participation.
• A class that only points at another one, as an equipment at its location, is not an association class: it exists on its own, and the pointer is one of its properties.
• A link that carries nothing of its own is an object property, not an association class.
• An event that happens at a time and links its participants, as an order or a delivery, is transactional data: an association lasts as long as the link holds.
• A role a thing plays toward another, modelled as a class, is an association class when it links the two and carries data of its own.
