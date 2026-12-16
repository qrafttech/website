---
title: "Authentifier GitHub Actions sur GCP sans clé de compte de service"
slug: authentifier-github-actions-sur-gcp-sans-cle-de-compte-de-service
date: 2027-01-07
author: "Nicolas Rouanne"
cover: "cover-fr.jpg"
excerpt: "Workload Identity Federation en pratique : trois émetteurs, trois jetons, et le filtre qui décide quel workflow obtient quel compte."
---

En faisant la revue sécurité de la CI d'un client, on est tombé sur le montage le plus courant pour GitHub Actions sur Google Cloud : la clé JSON d'un compte de service, rangée dans un secret du repo et utilisée par tous les workflows. Ce compte était `roles/owner` sur le projet, et les workflows de pull request s'en servaient aussi. Quiconque lit la clé, par une étape qui l'affiche, une dépendance compromise ou une branche qui modifie un workflow, a tout le projet, sans limite de temps.

[Workload Identity Federation](https://cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines) supprime la clé. Le job prouve qui il est avec un jeton signé par GitHub, et Google lui rend en échange un jeton d'une heure pour un seul compte de service. Une PR sur le repo du client prépare la bascule, sans la faire encore. Voici comment l'échange marche, et où il faut faire attention.

## Trois émetteurs, trois jetons

![Le job demande un jeton OIDC à GitHub, l'échange auprès de Google STS contre un jeton fédéré, puis auprès d'IAM Credentials contre un access token d'une heure, le seul que GCP accepte](ci-gcp-fr.png "Du job à GCP : seul le dernier jeton donne des droits")

1. **GitHub** délivre au job un jeton OIDC, un JWT qu'il signe, si le workflow demande `id-token: write`. Il dit qui est le job : `repository_id`, `repository_owner_id`, `ref`, `event_name`, et `job_workflow_ref`, le fichier du workflow et la ref d'où il a été lu. C'est une carte d'identité, il ne donne aucun droit.
2. **Google STS** vérifie la signature avec les clés publiques de GitHub, applique la condition du provider, et rend un jeton fédéré. Google reconnaît maintenant le job, qui n'a toujours aucun droit.
3. **IAM Credentials** reçoit un appel `generateAccessToken` pour un compte de service donné. Il vérifie que l'identité fédérée a `roles/iam.workloadIdentityUser` sur ce compte, et rend un access token valable une heure. C'est le seul jeton que GCP accepte.

Viennent ensuite les contrôles habituels : les rôles IAM du compte, et sur GKE le RBAC Kubernetes puis les admission policies.

Dans le workflow, [`google-github-actions/auth`](https://github.com/google-github-actions/auth) fait les étapes 2 et 3, et écrit un fichier d'identifiants que `gcloud`, Terraform et Docker lisent :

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

## Le filtre est dans le provider

C'est le provider du pool qui décide quels jetons GitHub STS accepte, et ce qu'il en fait. Voici le Terraform, avec le repo renommé :

```hcl
locals {
  workflows_prefix = "my-org/my-app/.github/workflows/"
  own_workflow     = "assertion.job_workflow_ref.startsWith('${local.workflows_prefix}')"
  workflow_file    = "(${local.own_workflow} ? assertion.job_workflow_ref.extract('${local.workflows_prefix}{file}@') : '')"
  main_deploy      = "assertion.ref == 'refs/heads/main' && assertion.event_name in ['push', 'workflow_dispatch'] && assertion.job_workflow_ref.endsWith('@refs/heads/main')"
}

resource "google_iam_workload_identity_pool_provider" "repository" {
  workload_identity_pool_id          = google_iam_workload_identity_pool.github.workload_identity_pool_id
  workload_identity_pool_provider_id = "my-app"

  attribute_condition = "assertion.repository_id == '${var.github_repository_id}' && assertion.repository_owner_id == '${var.github_repository_owner_id}' && ${local.own_workflow}"

  attribute_mapping = {
    "google.subject"           = "assertion.event_name + ':' + assertion.run_id + ':' + ${local.workflow_file}"
    "attribute.workflow_scope" = "(${local.main_deploy} ? 'main/' : 'any/') + ${local.workflow_file}"
  }

  oidc {
    issuer_uri = "https://token.actions.githubusercontent.com"
  }
}
```

La condition compare les ids numériques du repo et de l'organisation, pas leurs noms. Un nom peut être repris : un repo supprimé puis recréé sous le même nom a de nouveaux ids, et n'hérite de rien. La troisième clause exige que le fichier du workflow soit dans le repo lui-même, et pas un workflow réutilisable d'un autre repo.

Le mapping calcule un attribut, `workflow_scope` : le nom du fichier du workflow, préfixé par `main/` ou `any/`. `main/` demande trois conditions : la ref est `main`, le run vient d'un push ou d'un lancement manuel, et le fichier du workflow a lui-même été lu sur `main`. Tout le reste est `any/`.

Chaque compte de service fait ensuite confiance à une liste de scopes :

```hcl
federated_scopes = {
  preview    = flatten([for file in local.preview_workflows : ["any/${file}", "main/${file}"]])
  staging    = flatten([for file in local.deploy_workflows : ["any/${file}", "main/${file}"]])
  production = [for file in local.deploy_workflows : "main/${file}"]
  terraform  = ["main/terraform.yml"]
}

resource "google_service_account_iam_member" "federation" {
  for_each = local.federation_bindings

  service_account_id = local.ci_service_accounts[each.value.account].name
  role               = "roles/iam.workloadIdentityUser"
  member             = "principalSet://iam.googleapis.com/${google_iam_workload_identity_pool.github.name}/attribute.workflow_scope/${each.value.scope}"
}
```

Un compte par usage : preview pour les environnements de pull request, staging, production pour les déploiements depuis `main` seulement, terraform pour les applies. Un workflow qui n'est sur aucune liste n'obtient rien, même avec `id-token: write`.

## Ce que le filtre ne voit pas

Le filtre porte sur le nom du workflow et sa ref, pas sur son contenu. `any/deploy.yml` veut dire un fichier qui s'appelle `deploy.yml`, sur n'importe quelle branche, et une branche peut modifier ce fichier. Donc quiconque peut pousser une branche peut faire tourner n'importe quel code avec les comptes preview et staging. Ce n'est acceptable que si ces comptes n'atteignent rien d'important : ici, les namespaces des environnements de PR et de staging, tenus par le RBAC Kubernetes et les admission policies.

`main/` est protégé par autre chose, les règles de la branche `main`. Ce sont les reviews obligatoires et l'interdiction de pousser directement qui font de `main/deploy.yml` un fichier que quelqu'un a relu. Sans elles, `main/` ne protège pas plus que `any/`.

## Les pods font le même échange

Dans GKE, [Workload Identity](https://cloud.google.com/kubernetes-engine/docs/concepts/workload-identity) fait le même échange pour les pods. Un pod dont le compte de service Kubernetes porte l'annotation `iam.gke.io/gcp-service-account` demande un jeton au metadata server du nœud. Le serveur obtient de l'API server un JWT pour le compte Kubernetes, l'échange auprès de STS, puis auprès d'IAM Credentials contre le compte Google.

![Le pod demande au metadata server, qui obtient de l'API server un JWT pour le compte Kubernetes, l'échange auprès de Google STS, puis auprès d'IAM Credentials contre un jeton d'une heure du compte Google](pod-gcp-fr.png "D'un pod à GCP : la même chaîne, faite par le metadata server")

Le pod ne voit jamais de clé non plus. L'identité fédérée est `<projet>.svc.id.goog[namespace/ksa]`, et c'est de là que vient un des pièges plus bas.

## Les pièges classiques

Une fois la clé partie, quelques points laissent souvent encore une porte ouverte :

- **Les tags d'image modifiables.** Si un compte hors production peut écrire dans le registre d'où la production tire ses images, une branche peut pousser une image sous un tag de production, et la production la lance la prochaine fois qu'elle tire ce tag. Déployer par digest, ou garder les images de production dans un repository où seul le compte de production écrit.
- **Un rôle GKE au niveau du projet.** `roles/container.developer` donné sur le projet couvre tous les clusters et tous les namespaces. Donner à la CI un rôle IAM étroit pour atteindre le cluster, et ses vrais droits par le RBAC, namespace par namespace.
- **Un seul pool d'identité pour tous les clusters.** Tous les clusters d'un projet partagent le pool `<projet>.svc.id.goog` : le même namespace et le même compte Kubernetes dans deux clusters sont une seule identité. Un binding prévu pour le staging marche aussi depuis la production. Lier sur le `principalSet` du cluster plutôt que sur `[namespace/ksa]`, ou séparer les projets.
- **Un workflow ajouté plus tard.** Il copie un ancien workflow, garde `credentials_json` et le secret de la clé, et la clé continue de vivre. Une fois la bascule faite, supprimer la clé chez Google, pas seulement le secret GitHub.

## Préparer la bascule sans la faire

Tous les workflows passent par une même action composite, et le mode dépend d'une variable du repo. Tant que `GCP_WORKLOAD_IDENTITY_PROVIDER` est vide, l'action utilise l'ancienne clé ; dès qu'elle est remplie, la fédération :

```yaml
- uses: google-github-actions/auth@v3
  with:
    workload_identity_provider: ${{ inputs.workload_identity_provider }}
    service_account: ${{ inputs.workload_identity_provider && inputs.service_account || '' }}
    credentials_json: ${{ !inputs.workload_identity_provider && inputs.gcp_credentials || '' }}
```

Supprimer la variable, c'est le rollback. Le Terraform des identités est appliqué à la main, par un owner du projet : la CI ne crée pas les comptes qu'elle utilise ensuite. Chez le client, la variable n'est pas encore remplie. Une fois qu'elle le sera et que les déploiements auront tourné en fédération, il restera à supprimer la clé.
