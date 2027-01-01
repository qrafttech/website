---
title: "Authentifier GitHub Actions sur GCP sans clé de compte de service"
slug: authentifier-github-actions-sur-gcp-sans-cle-de-compte-de-service
date: 2027-01-18
author: "Nicolas Rouanne"
cover: "cover-fr.jpg"
excerpt: "La CI d'un client déployait sur Google Cloud avec une clé qui donnait accès à tout le projet, sans date d'expiration. Comment la remplacer par un jeton d'une heure, et choisir quel workflow a droit à quel compte."
---

En faisant la revue sécurité de la CI d'un client, on est tombé sur le montage le plus courant pour déployer depuis GitHub Actions sur Google Cloud. La CI se connecte avec un compte de service, c'est-à-dire un compte Google prévu pour une machine plutôt que pour une personne. Et pour s'y connecter, elle utilise la clé de ce compte, un fichier JSON rangé dans les secrets du repo, qui n'expire jamais.

Chez ce client, le compte était owner du projet (`roles/owner`), et tous les workflows se servaient de la même clé, ceux des pull requests compris. Quiconque lit la clé a donc tout le projet, pour toujours. Il suffit d'une étape qui l'affiche dans les logs, d'une dépendance compromise, ou d'une branche qui modifie un workflow pour l'envoyer ailleurs.

[Workload Identity Federation](https://cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines) supprime la clé. Au lieu de détenir un secret, le job prouve qui il est, et Google lui prête un compte pour une heure. On a préparé la bascule sur le repo du client, sans la faire encore. Voici comment ça marche, et où il faut faire attention.

## Le job prouve qui il est

GitHub sait quel repo, quelle branche et quel workflow font tourner chaque job. Si le workflow le demande (`id-token: write`), GitHub le met par écrit dans un jeton OIDC, un petit document JSON qu'il signe (un JWT). Ce jeton ne donne aucun droit, c'est une carte d'identité.

Côté Google, on déclare qu'on fait confiance à ces cartes d'identité, et à quelles conditions. Ça se fait dans un provider, rangé dans un pool d'identités. Le provider dit en substance « j'accepte les jetons signés par GitHub, s'ils viennent de tel repo ».

![Le job demande un jeton OIDC à GitHub, l'échange auprès de Google STS contre un jeton fédéré, puis auprès d'IAM Credentials contre un jeton d'accès d'une heure, le seul que GCP accepte](ci-gcp-fr.png "Du job à GCP : seul le dernier jeton donne des droits")

1. Le job demande son jeton OIDC à GitHub.
2. Il l'envoie à Google STS, le service qui échange un jeton venu d'ailleurs contre un jeton Google. STS vérifie la signature de GitHub et la condition du provider, et rend un jeton fédéré. Google reconnaît maintenant le job, mais ne lui donne toujours aucun droit.
3. Le job présente ce jeton fédéré à IAM Credentials, le service qui délivre les jetons des comptes de service, en demandant un compte précis. IAM Credentials vérifie que cette identité a le droit de se servir du compte (le rôle `roles/iam.workloadIdentityUser`), et rend un jeton d'accès valable une heure.
4. Le job appelle les API de Google avec ce jeton, le seul qu'elles acceptent. Il n'a que les rôles du compte, et sur GKE, que ce que les droits Kubernetes lui laissent.

Dans le workflow, tout ça tient en une étape. L'action [`google-github-actions/auth`](https://github.com/google-github-actions/auth) fait l'échange et laisse un fichier d'identifiants que `gcloud`, Terraform et Docker savent lire :

```yaml
permissions:
  contents: read
  id-token: write

steps:
  - uses: google-github-actions/auth@v3
    with:
      workload_identity_provider: ${{ vars.GCP_WORKLOAD_IDENTITY_PROVIDER }}
      service_account: ci-production@my-project.iam.gserviceaccount.com
```

Le repo ne garde plus que le nom du provider, qui n'a rien de secret.

## Quel workflow a droit à quel compte

Supprimer la clé ne suffit pas : si n'importe quel workflow peut demander le compte de production, une branche peut encore déployer en production. Le client a donc 4 comptes de service, un par usage : preview pour les environnements de pull request, staging, production, et terraform pour appliquer l'infrastructure.

Pour les départager, le provider lit le jeton GitHub et en tire une étiquette, `workflow_scope`. C'est le nom du fichier du workflow, précédé de `main/` si le run tourne sur la branche `main`, lancé par un push ou à la main, avec le fichier tel qu'il est sur `main`. Tout le reste est précédé de `any/`. Chaque compte liste ensuite les étiquettes qu'il accepte. En simplifiant :

```hcl
federated_scopes = {
  preview    = ["any/preview.yml", "main/preview.yml"]
  staging    = ["any/deploy.yml", "main/deploy.yml"]
  production = ["main/deploy.yml"]
  terraform  = ["main/terraform.yml"]
}
```

Un workflow absent de ces listes n'obtient rien, même s'il demande un jeton.

La condition du provider vérifie aussi que le jeton vient du bon repo. Elle compare les identifiants numériques du repo et de l'organisation, pas leurs noms : un nom peut être repris, alors qu'un repo supprimé puis recréé sous le même nom reçoit un nouvel identifiant, et n'hérite de rien.

## Ce que le filtre ne protège pas

L'étiquette dit comment s'appelle le workflow et d'où il a été lu, pas ce qu'il contient. `any/deploy.yml` veut dire un fichier nommé `deploy.yml`, sur n'importe quelle branche, et une branche peut modifier ce fichier. Quiconque peut pousser une branche peut donc faire tourner son propre code avec les comptes preview et staging. C'est acceptable parce que ces comptes n'atteignent rien d'important : ici, les namespaces Kubernetes des environnements de pull request et de staging.

`main/` tient grâce aux règles de la branche `main`, la review obligatoire et l'interdiction de pousser directement. Ce sont elles qui garantissent que quelqu'un a relu `main/deploy.yml`. Sans elles, `main/` ne protège pas plus que `any/`.

## Les pods font le même échange

Les applications qui tournent dans GKE, le Kubernetes de Google, ont le même besoin : appeler des API Google sans clé. Dans Kubernetes, chaque pod tourne sous un compte de service Kubernetes (KSA). [Workload Identity](https://cloud.google.com/kubernetes-engine/docs/concepts/workload-identity) lui fait utiliser un compte de service Google (GSA), celui qu'indique une annotation sur le KSA. L'échange est fait par le metadata server, un service présent sur chaque nœud, que les pods appellent pour obtenir leurs identifiants.

![Le pod demande au metadata server, qui obtient de l'API server un JWT pour le compte Kubernetes, l'échange auprès de Google STS, puis auprès d'IAM Credentials contre un jeton d'une heure du compte Google](pod-gcp-fr.png "D'un pod à GCP : la même chaîne, faite par le metadata server")

C'est la même chaîne, avec un jeton signé par le cluster plutôt que par GitHub. Le pod ne voit jamais de clé, et Google le reconnaît sous le nom `<projet>.svc.id.goog[namespace/ksa]`.

## Les pièges classiques

Une fois la clé partie, quelques portes restent souvent ouvertes :

- **Les images.** Si le compte de staging peut écrire dans le registre où la production prend ses images, une branche peut y pousser une image sous le tag qu'utilise la production. Déployer par digest, l'empreinte de l'image, qu'on ne peut pas réécrire.
- **Deux clusters, une seule identité.** Tous les clusters d'un projet partagent le même pool : un KSA du même nom, dans le même namespace, est la même identité pour Google en staging et en production. Un droit prévu pour le staging marche donc aussi depuis la production. Lier le droit au cluster, ou séparer les projets.
- **L'ancienne clé.** Un workflow ajouté plus tard, copié d'un ancien, garde la clé et la fait vivre. Une fois la bascule faite, supprimer la clé chez Google, pas seulement le secret GitHub.

## Basculer sans tout casser

Tous les workflows du client passent par une même action composite. Tant que la variable de repo `GCP_WORKLOAD_IDENTITY_PROVIDER` est vide, elle utilise l'ancienne clé ; dès qu'on la remplit, elle passe par la fédération. Vider la variable, c'est le retour arrière.

Les comptes et leurs droits sont créés par un Terraform appliqué à la main, par un owner du projet : la CI ne crée pas les comptes qu'elle utilise. Chez le client, la variable n'est pas encore remplie. Une fois qu'elle le sera et que les déploiements auront tourné sans clé, il restera à supprimer la clé.
