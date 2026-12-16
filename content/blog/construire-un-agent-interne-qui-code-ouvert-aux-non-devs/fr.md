---
title: "Construire un agent interne qui code, ouvert aux non-devs"
slug: construire-un-agent-interne-qui-code-ouvert-aux-non-devs
date: 2027-01-07
author: "Nicolas Rouanne"
cover: "cover-fr.jpg"
excerpt: "Les CSM, les sales et le support posent à l'équipe tech des questions auxquelles seul le code sait répondre. Comment leur donner un agent qui a le code, dans Slack ou dans un chat web, sans lui confier les clés de la prod."
---

Prenez une boîte SaaS B2B, avec une petite équipe de devs et beaucoup de CSM et de sales. Tous les jours, les non-devs remontent trois sortes de demandes à l'équipe tech :

- « Est-ce que c'est normal ? » : un comportement du produit mal compris ou mal documenté.
- Les faux bugs : une mauvaise configuration, une mauvaise utilisation.
- Les vrais bugs mal déclarés : il manque des infos, et il faut trois allers-retours pour les avoir.

Un Claude d'équipe branché aux données par un serveur MCP répond sur les données, pas sur le comportement du produit, parce qu'il n'a pas le code. Un dev qui a le code ouvert dans un worktree répond à presque tout. Et il n'a pas besoin d'une base de connaissance pour ça : le code, l'historique git, les PR et les issues sont déjà la connaissance. « C'est voulu, une PR l'a changé le 12 mars » est la réponse type, et un agent la trouve aussi bien qu'un dev.

L'idée, c'est donc de donner aux non-devs un agent qui a le code.

![Trois sortes de questions, un agent qui a le code, et un dev qui relit ce qui en sort.](schema-questions-fr.png "Trois sortes de questions, un agent qui a le code, et un dev qui relit ce qui en sort.")

## Commencer sans le code

La première étape n'a besoin d'aucun accès au code : une skill de déclaration de bug. Claude qualifie la demande, cherche si la réponse existe déjà (la doc, Slack), pose les questions manquantes, reformule et crée l'issue. Le formulaire de bug demande « qu'est-ce que Claude t'a répondu ? », pour que le réflexe s'installe. Ce qu'on en attend : moins de tickets, mieux renseignés, et moins de doublons.

La deuxième étape, c'est l'agent qui a le code, dans un bac à sable. Il reçoit la question et enquête seul : le code, l'historique, une copie de test de l'app lancée en local. Il répond par un diagnostic. Si c'est un vrai bug, il le déclare, et il peut préparer une PR draft. La personne qui a demandé suit tout l'échange.

Cette deuxième étape a trois risques. Le biais de confirmation : à qui on demande « est-ce un bug ? », l'agent finit par valider un bug qui n'en est pas un. La charge qui glisse vers les CSM, qui doivent maintenant lire les enquêtes de l'agent. Et la perte de visibilité, quand une question se règle entre une personne et un agent sans que personne dans l'équipe ne la voie. La parade est la même pour les trois : avancer pas à pas, faire relire par un humain, et mesurer deux choses, la qualité des tickets et le temps passé à relire.

Une partie tourne déjà chez nous. Un agent [part d'une alerte Sentry et ouvre une PR de fix](/blog/de-l-alerte-sentry-a-la-pr-de-fix-un-cloudflare-worker-une-routine-claude-et-un-workflow-github) sans que personne ne lance rien, et nos agents de code [tournent dans des worktrees sur un hôte dédié](/blog/ship-my-laptop-sortir-claude-code-de-mon-ordi). Ce qui manque, c'est la porte d'entrée pour les gens qui n'ouvriront jamais un terminal. Il y a deux façons de la construire.

## Dans Slack : un bot sur l'Agent SDK

Le plus court chemin pour donner Claude Code à des gens qui n'ouvriront jamais un terminal, sur un Chromebook ou chez un prestataire, c'est un bot Slack.

![Un bot Slack : un bridge sur l'Agent SDK, une session par utilisateur et par canal, des skills qui appellent des scripts.](schema-slack-fr.png "Un bot Slack : un bridge sur l'Agent SDK, une session par utilisateur et par canal, des skills qui appellent des scripts.")

L'app Slack tourne en [Socket Mode](https://api.slack.com/apis/socket-mode) : elle ouvre une WebSocket sortante, donc aucune URL publique à exposer. Derrière, un petit bridge écrit avec le [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview), qui a les mêmes options que le CLI (serveurs MCP, outils, permissions).

Chaque couple (utilisateur, canal) a sa session Claude, avec les N derniers messages du canal en contexte. L'autre option, c'est une session par fil de discussion : chaque sujet a son propre contexte, mais il faut que les gens répondent dans les fils, ce que tout le monde ne fait pas dans Slack. Par canal, ça colle à une équipe qui discute ; par fil, à un canal de support où chaque demande est un ticket.

Quelques détails comptent dès que les gens s'en servent :

- **La progression** : le bot ajoute une réaction emoji pour chaque outil appelé. On voit l'agent avancer, plutôt que d'attendre sans savoir s'il a planté.
- **Les accès personnels** : le mail et l'agenda de la personne sont branchés en MCP au démarrage de sa session, pour qu'un mail parte de sa propre adresse.
- **Des skills qui appellent des scripts** plutôt que de laisser le modèle improviser : moins de tokens, et le même résultat à chaque fois.
- **L'apprentissage** : des logs et une FAQ versionnés à côté des skills, et les utilisateurs améliorent une procédure depuis le chat.

Les limites viennent de l'endroit où ça tourne. Tout se passe sur un hôte qui a un shell, donc interdire des outils au modèle ne tient pas : un shell contourne n'importe quelle règle. Les credentials qui ne sont pas personnels sont communs à tous. Et par défaut, le SDK [lit les mêmes réglages que le CLI](https://code.claude.com/docs/en/agent-sdk/claude-code-features) : les settings de l'utilisateur, son `CLAUDE.md`, ses skills. Sur un hôte partagé, on fixe `settingSources` explicitement et on donne au bridge sa propre `HOME`, parce que certains fichiers, comme `~/.claude.json`, sont lus quoi qu'on mette.

## Dans un chat web : un worktree par conversation

Quand l'agent doit lancer l'app et ses tests, et proposer du code, Slack devient étroit. Un chat web donne à chaque conversation sa propre copie du repo.

![Un chat web : un SSO, un gateway sur l'Agent SDK, un worktree par conversation, des PR draft via une GitHub App. La prod est hors d'atteinte.](schema-web-fr.png "Un chat web : un SSO, un gateway sur l'Agent SDK, un worktree par conversation, des PR draft via une GitHub App. La prod est hors d'atteinte.")

**L'accès.** Un [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/), donc aucun port entrant, et [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/policies/access/) devant, avec le Google Workspace de l'entreprise comme fournisseur d'identité, restreint à son domaine. Le gateway vérifie quand même le JWT d'Access à chaque requête : quelqu'un qui atteindrait l'origine par un autre chemin n'obtient rien.

**Le gateway**, en Node/TypeScript sur l'Agent SDK, sert le front du chat, garde l'historique, les budgets et l'audit. Il lance une session par conversation et envoie ses événements au navigateur en SSE : le texte, les appels d'outils, et les demandes d'accord que l'utilisateur valide dans la page.

**L'isolation.** Une conversation, c'est un worktree et une branche. La stack de l'app y tourne isolée (Docker, une base de démo), et ne démarre que si l'agent en a besoin : la plupart des questions se règlent en lisant le code.

**L'identité GitHub.** Une GitHub App dédiée, avec un [token d'installation](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app) qui expire au bout d'une heure, un par session. La PR porte « Demandé par X via l'agent ».

**La clé Anthropic.** Une clé API de l'entreprise, pas un abonnement : la [doc de l'Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview) demande aux produits construits dessus de s'authentifier par clé API (ou via Bedrock ou Vertex AI), pas avec un login claude.ai.

**La reprise par un dev.** Un bouton « passer la main ». Le dev ouvre le worktree et lance `claude --resume <id>` : il reprend la conversation là où l'agent l'a laissée, avec tout ce qu'il a lu.

Pourquoi pas un assistant du commerce ? L'offre a bougé. Sur les plans Team et Enterprise, [Claude Tag](https://claude.com/docs/claude-tag/overview) permet à n'importe qui dans un canal Slack de confier du travail à Claude, qui clone les repos dans un bac à sable cloud et pousse une branche ou une PR. Si ça couvre le besoin, autant commencer par là. Construire le sien vaut le coup quand on veut choisir la machine et son réseau, lancer la stack de l'app avec sa base de démo exactement comme les devs, donner à chacun sa propre identité et son budget, et garder l'audit dans sa propre base.

## Les garde-fous

C'est la partie qui compte le plus : l'agent exécute du code pour des gens qui ne savent pas lire ce qu'il écrit.

![Ce que l'agent touche, et ce qu'il ne touche jamais.](schema-guardrails-fr.png "Ce que l'agent touche, et ce qu'il ne touche jamais.")

**Des PR draft seulement, jamais de merge.** Une protection de branche avec review humaine obligatoire, et `gh pr merge` refusé à l'agent.

**Aucun credential de prod sur la machine de l'agent.** Les questions sur les données de prod passent par un serveur MCP en lecture seule, avec les données personnelles masquées, pas par l'agent qui code.

**La CI est une porte vers la prod.** Si les workflows de PR exécutent le code de la branche avec des secrets de déploiement, une injection de prompt peut les faire fuir. Donc la GitHub App n'a pas la permission `workflows`, un hook refuse toute écriture dans `infra/` et `.github/`, et côté CI, les déploiements passent par OIDC et des environnements protégés.

Dans le gateway, les options de la session portent l'essentiel de ces règles :

```typescript
const offLimits = async (input) => {
  const path = input.tool_input?.file_path ?? ''
  if (!/(^|\/)(infra|\.github)\//.test(path)) return {}

  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: 'infra/ and .github/ are reviewed by humans only',
    },
  }
}

const session = query({
  prompt,
  options: {
    cwd: worktreePath, // le worktree de la conversation
    settingSources: ['project'], // le CLAUDE.md du repo, pas les réglages de l'hôte
    maxBudgetUsd: 3, // par tour
    includePartialMessages: true, // relayé au navigateur en SSE
    hooks: { PreToolUse: [{ matcher: 'Write|Edit', hooks: [offLimits] }] },
  },
})
```

Ce hook ne voit que les outils `Write` et `Edit` : un `sed -i` lancé dans Bash passe à côté. Il rattrape les erreurs de l'agent, pas une injection. Ce qui protège vraiment `.github/`, c'est la GitHub App sans la permission `workflows`, qui ne peut pas pousser de modification d'un fichier de workflow ; et ce qui protège le déploiement se passe côté CI.

**Ne pas compter sur les consignes données au modèle.** Un shell contourne tout. On isole (un worktree, une VM dédiée), on n'interdit pas.

**Un budget à trois étages** : un plafond par tour (`maxBudgetUsd`), un plafond mensuel par personne vérifié avant chaque tour, et la limite de dépense du workspace API comme butée dure.

**La traçabilité** : qui a demandé quoi (la base du gateway, un hook `PostToolUse`), les traces LLM de chaque tour, et le nom du demandeur dans la PR. Parce que c'est [l'humain qui reste responsable de ce qu'il fait faire](/blog/avec-l-ia-l-humain-reste-responsable-de-ce-qu-il-produit), pas l'agent.

## Ce que ça coûte

Ce sont des estimations, aux prix du jour, à refaire avec les vôtres.

- Autour de 1,5 $ par demande en moyenne avec un modèle haut de gamme : une question coûte quelques dizaines de centimes, une enquête 1 à 3 $, un correctif avec sa PR 3 à 8 $.
- Les tokens dominent la facture. Envoyer les simples questions à un modèle moins cher la divise à peu près par deux.
- Une machine fait tourner environ 3 stacks applicatives en parallèle. [Combien de sessions tient une VM](/blog/combien-de-sessions-claude-code-tient-une-vm-et-a-quel-prix) et [ce que coûte un hôte par dev](/blog/un-hote-orca-pour-chaque-dev-sur-ovh-ou-gcp-ce-que-ca-coute-et-ce-qui-change) donnent les ordres de grandeur côté machine.
