---
title: "Intégrer Twenty pour un client : un CRM B2B en quelques jours"
slug: integrer-twenty-pour-un-client-un-crm-b2b-en-quelques-jours
date: 2027-01-07
author: "Nicolas Rouanne"
cover: "cover-fr.jpg"
excerpt: "Un client B2B voulait savoir si Twenty pouvait porter son processus commercial. On a fait le prototype sous forme d'app Twenty, en code, déployée à chaque merge : ce qu'elle fait, et là où Twenty demande encore de cliquer."
---

Un client B2B qui quitte Salesforce voulait savoir si [Twenty](https://twenty.com) pouvait porter son processus commercial. Ce processus n'est pas celui que Twenty propose de base : une affaire se vend en direct ou via un revendeur, parfois un revendeur et un distributeur, et chaque affaire porte plusieurs offres chiffrées. Les account managers tiennent une note de statut sur chaque affaire, que leurs managers lisent chaque semaine. Et une affaire vendue via un partenaire n'est sûre que si ce partenaire a un contrat en cours au moment de la signature.

On est partenaires de Twenty, et on a fait le prototype en quelques jours de travail, sous forme d'**app Twenty** : le modèle de données, les règles, les automatisations et un peu d'interface, tout est déclaré dans un repo TypeScript et installé sur le workspace Twenty Cloud du client à chaque merge. Le client n'héberge rien, et le code est à lui.

## Pourquoi Twenty

Twenty est un CRM open source. Il tourne sur le cloud de Twenty ou sur vos propres serveurs, et les données restent au client : une API GraphQL et REST sur chaque objet, y compris ceux qu'on ajoute. L'interface est moderne et rapide, ce qui compte pour un outil que les account managers ouvrent vingt fois par jour.

Ce qui a changé récemment, c'est la façon de l'étendre. Avant, on personnalisait Twenty en cliquant dans les Settings, ou en le forkant. Il a maintenant des [apps](https://docs.twenty.com/developers/extend/apps/getting-started/quick-start) : un repo construit avec `twenty-sdk`, où chaque morceau du CRM est un fichier. Un objet, un champ, une relation, une règle de validation, une vue, une fonction déclenchée par un événement sur un enregistrement ou par un cron, un composant React affiché sur la fiche d'un enregistrement. La CLI `twenty` synchronise le repo avec un workspace pendant le développement, et le publie comme une app versionnée.

Pour un client, ça veut dire que la configuration du CRM vit dans Git, passe en revue dans des pull requests et se teste comme n'importe quel code. Pour nous, ça veut dire qu'un agent peut travailler dessus.

## Le modèle de données

Twenty a déjà Company et Opportunity. L'app les étend plutôt que de les dupliquer, et ajoute deux objets à elle : l'Offer (l'offre) et le Status History (l'historique des notes de statut).

![Le modèle de données de l'app : Company et Opportunity de Twenty étendus, plus Offer et Status History](model-fr.png "En gris, les objets standard de Twenty. En bleu, ce que l'app ajoute")

Une affaire a un **Channel** (Direct, Reseller ou Distributor) et jusqu'à trois entreprises : son client dans le champ Company de Twenty, son revendeur et son distributeur. Les partenaires sont des entreprises comme les autres, gérées comme n'importe quel compte. Chaque offre recopie les trois entreprises de son affaire, pour que la liste des offres se filtre par partenaire.

Les règles du processus sont des **règles de validation** : une affaire via revendeur a besoin de son revendeur, une affaire via distributeur de son distributeur, toute affaire d'une Company et d'un Channel. Chacune est un fichier :

```typescript
export default defineValidationRule({
  universalIdentifier: RESELLER_REQUIRED_RULE_UNIVERSAL_IDENTIFIER,
  objectUniversalIdentifier: STANDARD_OBJECT.opportunity.universalIdentifier,
  name: 'Reseller is required for Reseller and Distributor deals',
  expression: 'not (channel in ["RESELLER", "DISTRIBUTOR"]) or isDefined(reseller)',
  message: "Reseller and Distributor deals need a Reseller: the company that sells to the deal's Company.",
  errorFieldUniversalIdentifier: OPPORTUNITY_RESELLER_FIELD_UNIVERSAL_IDENTIFIER,
});
```

Twenty les vérifie à chaque enregistrement, dans l'interface, via l'API et dans les imports, et affiche le message sous le champ. C'est ce qu'une règle dans un formulaire ne fait pas : un import depuis l'ancien CRM passe par les mêmes contrôles qu'un clic.

## Ce qui tourne tout seul

Le reste, ce sont des **logic functions**, des fonctions TypeScript que Twenty exécute sur ses propres serveurs.

**Les références.** Une nouvelle affaire reçoit `OPP-0042`, ses offres `OPP-0042-01`, `OPP-0042-02`. La fonction se déclenche à la création, par lots (un import crée des centaines d'affaires d'un coup), et les numérote après la plus haute référence déjà donnée. Le champ Reference est unique : quand deux exécutions lisent le même numéro au même moment, la deuxième écriture est refusée, et l'exécution prend le numéro suivant au lieu de donner deux fois le même.

**La note de statut.** Sur la fiche d'une affaire, un onglet Status est un composant React fait avec `twenty-ui`, les composants de Twenty, pour qu'il ressemble au reste du CRM. *Publish note* enregistre la note dans le Status History avec un résumé de ce qui a changé depuis la précédente ; *No change* note seulement que l'affaire a été revue. Le résumé est écrit par l'IA du workspace, appelée depuis la fonction sans clé d'API à gérer :

```typescript
const result = await ai.generate({
  instructions: INSTRUCTIONS,
  input: `Previous status note:\n${previous}\n\nNew status note:\n${current}`,
  responseFormat: RESPONSE_FORMAT, // { summary, hasSubstantiveChange }
});
```

Si l'IA ne répond pas, la note est publiée sans son résumé : la publication n'échoue jamais à cause d'elle.

**Les contrats partenaires.** Le statut et la date de fin du contrat d'un partenaire sont deux champs sur sa Company : Twenty n'a pas d'objet contrat, et le prototype n'avait pas besoin de l'historique des contrats passés. Chaque lundi matin, une fonction passe sur les affaires ouvertes via revendeur ou distributeur, et donne à chaque affaire à risque une tâche pour son responsable : pas de contrat signé, ou un contrat qui se termine avant la signature de l'affaire. Le déclencheur est un cron, dans la définition de la fonction :

```typescript
cronTriggerSettings: { pattern: '0 6 * * 1', spreadMs: 60 * 60 * 1000 },
```

Le même contrôle tourne quand une affaire ou le contrat d'un partenaire change. Une affaire a au plus une tâche ouverte, réécrite quand le risque change et terminée quand il disparaît.

**Les rôles.** Un account manager modifie ses affaires, mais pas la référence, la date de revue, le contrat d'un partenaire ni la validation d'une entreprise : ça reste aux admins. Dans Twenty, chaque champ de chaque objet peut être ouvert ou fermé à un rôle.

L'app suggère aussi des entreprises : un client saisi en texte libre est cherché sur le web et proposé comme entreprise en attente, qu'un admin valide.

## Comment on a travaillé

Chaque changement est passé par une pull request, et chaque merge sur `main` publie et installe la nouvelle version sur le workspace du client :

```yaml
- name: Publish
  run: twenty app publish --private

- name: Install
  run: twenty app install
```

Pour que ce soit sûr, les tests tournent contre un vrai Twenty. La CI lance l'image de dev de Twenty dans Docker, avec sa base en cache d'un run à l'autre, installe l'app, et lance des tests d'intégration qui créent des affaires, enfreignent les règles, publient des notes et se connectent en account manager. De notre côté, chaque worktree git a sa propre instance de Twenty, avec son port et ses données : plusieurs agents travaillent sur des fonctionnalités différentes en même temps, sans se marcher sur les données.

Les données de démo sont chargées par une GitHub Action, et la vidéo de démo est enregistrée par Playwright depuis une autre : quand une fonctionnalité change, on la réenregistre au lieu de refaire la vidéo à la main.

## Là où Twenty demande encore de cliquer

**Les rôles des utilisateurs.** Une app déclare le rôle de ses propres fonctions, pas les rôles des gens qui utilisent le CRM. Les clés d'API ne peuvent pas gérer les rôles non plus, donc le déploiement non plus. Le rôle Account Manager se crée à la main dans les Settings, à partir d'une checklist dans le README, et un test d'intégration vérifie qu'il fait ce que dit la checklist. Le rôle Admin de Twenty, lui, n'est pas modifiable.

**Les règles de validation demandent un plan payant.** Twenty ne les applique que sur son plan Organization, ou avec une clé Enterprise. En dev et en CI on utilise la clé de dev publique de Twenty ; pour tester les règles sans serveur, on passe leurs expressions dans l'évaluateur de Twenty lui-même, copié dans le repo.

**Les fonctions agissent en tant qu'utilisateur.** Une fonction déclenchée par un membre tourne avec ses droits par défaut. Quand un account manager publie une note, la fonction écrit la date de revue et le Status History, qu'il ne peut pas modifier lui-même : ces écritures passent par un client qui agit en tant qu'app (`runAs: 'application'`).

**Twenty bouge vite.** On a commencé en 2.65 et fini en 2.72, deux semaines plus tard. Entre les deux, les noms de classes de `twenty-ui` ont changé, et nos boutons s'affichaient en texte brut : les composants embarquent maintenant la feuille de style de la version avec laquelle ils ont été construits. La CLI avait parfois une version de retard sur le SDK, et `publish` refuse une version qui n'est pas strictement supérieure à celle installée, donc le déploiement incrémente d'abord la version de patch. Rien de difficile à corriger, mais une app se met à jour comme une dépendance : souvent.

Le résultat, c'est un CRM que le client peut prendre en main avec son propre modèle de données et ses règles, et dont toute la configuration est un repo qui lui appartient. S'il va plus loin, l'étape suivante est l'import de ses vraies données, et les règles sont déjà là pour les vérifier.
