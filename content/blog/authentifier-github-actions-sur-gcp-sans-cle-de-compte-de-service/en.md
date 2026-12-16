---
title: "Authenticating GitHub Actions to GCP without a service account key"
slug: authenticating-github-actions-to-gcp-without-a-service-account-key
date: 2027-01-07
author: "Nicolas Rouanne"
cover: "cover-en.jpg"
excerpt: "Workload Identity Federation in practice: three issuers, three tokens, and the filter that decides which workflow gets which account."
---

During a security review of a client's CI, we found the most common setup for GitHub Actions on Google Cloud: the JSON key of a service account, stored as a repository secret and used by every workflow. This account was `roles/owner` on the project, and the pull request workflows used it too. Anyone who reads the key, through a step that prints it, a compromised dependency or a branch that edits a workflow, holds the whole project, with no time limit.

[Workload Identity Federation](https://cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines) removes the key. The job proves who it is with a token signed by GitHub, and Google gives it in exchange a one-hour token for one service account. A PR on the client's repo prepares the switch without flipping it yet. Here is how the exchange works, and where it needs care.

## Three issuers, three tokens

![The job asks GitHub for an OIDC token, exchanges it at Google STS for a federated token, then at IAM Credentials for a one-hour access token, the only one GCP accepts](ci-gcp-en.png "From the job to GCP: only the last token carries rights")

1. **GitHub** issues an OIDC token to the job, a JWT it signs, if the workflow asks for `id-token: write`. It says who the job is: `repository_id`, `repository_owner_id`, `ref`, `event_name`, and `job_workflow_ref`, the workflow file and the ref it was read from. It's an identity card, it grants nothing.
2. **Google STS** checks the signature with GitHub's public keys, applies the provider's condition, and returns a federated token. Google now recognises the job, which still has no rights.
3. **IAM Credentials** receives a `generateAccessToken` call for a given service account. It checks that the federated identity has `roles/iam.workloadIdentityUser` on that account, and returns an access token valid for one hour. That's the only token GCP accepts.

Then come the usual checks: the account's IAM roles, and on GKE, Kubernetes RBAC then the admission policies.

In the workflow, [`google-github-actions/auth`](https://github.com/google-github-actions/auth) does steps 2 and 3, and writes a credentials file that `gcloud`, Terraform and Docker read:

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

## The filter is in the provider

Which GitHub tokens STS accepts, and what it turns them into, is decided by the pool's provider. Here is the Terraform, with the repository renamed:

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

The condition compares the numeric ids of the repository and the organization, not their names. A name can be taken again: if the repo is deleted and recreated under the same name, it gets new ids and inherits nothing. The third clause requires the workflow file to live in the repo itself, not to be a reusable workflow from another repository.

The mapping computes one attribute, `workflow_scope`: the file name of the workflow, prefixed with `main/` or `any/`. `main/` takes three conditions: the ref is `main`, the run comes from a push or a manual dispatch, and the workflow file itself was read from `main`. Everything else is `any/`.

Each service account then trusts a list of scopes:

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

One account per use: preview for pull request environments, staging, production for deploys from `main` only, terraform for applies. A workflow that isn't on any list gets nothing, even with `id-token: write`.

## What the filter doesn't see

The filter checks a workflow's name and ref, not its content. `any/deploy.yml` means a file called `deploy.yml`, on any branch, and a branch can edit that file. So anyone who can push a branch can run any code with the preview and staging accounts. That's only acceptable if these accounts reach nothing that matters: here, the namespaces of the PR environments and of staging, held by Kubernetes RBAC and admission policies.

`main/` is protected by something else, the rules of the `main` branch. Required reviews and no direct pushes are what make `main/deploy.yml` a file someone has read. Without them, `main/` protects no more than `any/`.

## Pods do the same exchange

In GKE, [Workload Identity](https://cloud.google.com/kubernetes-engine/docs/concepts/workload-identity) runs the same exchange for pods. A pod whose Kubernetes service account carries the `iam.gke.io/gcp-service-account` annotation asks the node's metadata server for a token. The server gets a JWT for the Kubernetes account from the API server, exchanges it at STS, then at IAM Credentials for the Google account.

![The pod asks the metadata server, which gets a JWT for the Kubernetes account from the API server, exchanges it at Google STS, then at IAM Credentials for a one-hour Google account token](pod-gcp-en.png "From a pod to GCP: the same chain, run by the metadata server")

The pod never sees a key either. The federated identity is `<project>.svc.id.goog[namespace/ksa]`, and that's where one of the traps below comes from.

## Classic traps

Once the key is gone, a few things often still leave a door open:

- **Mutable image tags.** If a non-production account can write to the registry production pulls from, a branch can push an image under a production tag, and production runs it the next time it pulls that tag. Deploy by digest, or keep production images in a repository only the production account writes to.
- **A GKE role at project level.** `roles/container.developer` granted on the project covers every cluster and every namespace. Give the CI a narrow IAM role to reach the cluster, and its real rights through RBAC, namespace by namespace.
- **One identity pool for every cluster.** All the clusters of a project share the `<project>.svc.id.goog` pool: the same namespace and the same Kubernetes account in two clusters are one identity. A binding meant for staging also works from production. Bind on the cluster's `principalSet` rather than on `[namespace/ksa]`, or split the projects.
- **A workflow added later.** It copies an older one, keeps `credentials_json` and the key secret, and the key lives on. Once the switch is done, delete the key in Google, not just the GitHub secret.

## Switching without flipping

All workflows go through one composite action, and the mode depends on a repository variable. As long as `GCP_WORKLOAD_IDENTITY_PROVIDER` is empty, the action uses the old key; once it's set, federation:

```yaml
- uses: google-github-actions/auth@v3
  with:
    workload_identity_provider: ${{ inputs.workload_identity_provider }}
    service_account: ${{ inputs.workload_identity_provider && inputs.service_account || '' }}
    credentials_json: ${{ !inputs.workload_identity_provider && inputs.gcp_credentials || '' }}
```

Deleting the variable is the rollback. The Terraform for the identities is applied by hand, by a project owner: the CI doesn't create the accounts it then uses. At the client, the variable isn't set yet. Once it is and the deploys have run on federation, the last step is to delete the key.
