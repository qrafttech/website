---
title: "Authenticating GitHub Actions to GCP without a service account key"
slug: authenticating-github-actions-to-gcp-without-a-service-account-key
date: 2027-01-18
author: "Nicolas Rouanne"
cover: "cover-en.jpg"
excerpt: "A client's CI deployed to Google Cloud with a key that opened the whole project and never expired. How to replace it with a one-hour token, and decide which workflow gets which account."
---

During a security review of a client's CI, we found the most common setup for deploying from GitHub Actions to Google Cloud. The CI signs in with a service account, a Google account meant for a machine rather than a person. And to sign in, it uses that account's key, a JSON file stored in the repository secrets, which never expires.

At this client, the account was owner of the project (`roles/owner`), and every workflow used the same key, pull request workflows included. So anyone who reads the key holds the whole project, for good. All it takes is a step that prints it in the logs, a compromised dependency, or a branch that edits a workflow to send it somewhere else.

[Workload Identity Federation](https://cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines) removes the key. Instead of holding a secret, the job proves who it is, and Google lends it an account for one hour. We prepared the switch on the client's repo, without flipping it yet. Here is how it works, and where it needs care.

## The job proves who it is

GitHub knows which repository, branch and workflow run each job. If the workflow asks for it (`id-token: write`), GitHub writes that down in an OIDC token, a small JSON document it signs (a JWT). The token grants nothing, it's an identity card.

On the Google side, you declare that you trust these identity cards, and on what conditions. That's done in a provider, inside an identity pool. The provider says, in short, "I accept tokens signed by GitHub, if they come from this repository".

![The job asks GitHub for an OIDC token, exchanges it at Google STS for a federated token, then at IAM Credentials for a one-hour access token, the only one GCP accepts](ci-gcp-en.png "From the job to GCP: only the last token carries rights")

1. The job asks GitHub for its OIDC token.
2. It sends it to Google STS, the service that exchanges a token from elsewhere for a Google token. STS checks GitHub's signature and the provider's condition, and returns a federated token. Google now recognises the job, but still grants it nothing.
3. The job hands this federated token to IAM Credentials, the service that issues tokens for service accounts, and asks for one specific account. IAM Credentials checks that this identity is allowed to use the account (the `roles/iam.workloadIdentityUser` role), and returns an access token valid for one hour.
4. The job calls Google's APIs with that token, the only one they accept. It only has the account's roles, and on GKE, only what Kubernetes permissions leave it.

In the workflow, all of this is one step. The [`google-github-actions/auth`](https://github.com/google-github-actions/auth) action does the exchange and leaves a credentials file that `gcloud`, Terraform and Docker can read:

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

The repository only keeps the provider's name, which is not a secret.

## Which workflow gets which account

Removing the key isn't enough: if any workflow can ask for the production account, a branch can still deploy to production. So the client has 4 service accounts, one per use: preview for pull request environments, staging, production, and terraform to apply the infrastructure.

To tell workflows apart, the provider reads the GitHub token and derives a label from it, `workflow_scope`. It's the workflow's file name, prefixed with `main/` if the run is on the `main` branch, started by a push or by hand, with the file as it is on `main`. Everything else is prefixed with `any/`. Each account then lists the labels it accepts. Simplified:

```hcl
federated_scopes = {
  preview    = ["any/preview.yml", "main/preview.yml"]
  staging    = ["any/deploy.yml", "main/deploy.yml"]
  production = ["main/deploy.yml"]
  terraform  = ["main/terraform.yml"]
}
```

A workflow that isn't on these lists gets nothing, even if it asks for a token.

The provider's condition also checks that the token comes from the right repository. It compares the numeric ids of the repository and the organization, not their names: a name can be taken again, whereas a repo deleted and recreated under the same name gets a new id, and inherits nothing.

## What the filter doesn't protect

The label says what the workflow is called and where it was read from, not what it contains. `any/deploy.yml` means a file named `deploy.yml`, on any branch, and a branch can edit that file. So anyone who can push a branch can run their own code with the preview and staging accounts. That's acceptable because these accounts reach nothing that matters: here, the Kubernetes namespaces of the pull request environments and of staging.

`main/` holds thanks to the rules of the `main` branch, required reviews and no direct pushes. They are what guarantee someone has read `main/deploy.yml`. Without them, `main/` protects no more than `any/`.

## Pods do the same exchange

Applications running in GKE, Google's Kubernetes, have the same need: calling Google APIs without a key. In Kubernetes, each pod runs as a Kubernetes service account (KSA). [Workload Identity](https://cloud.google.com/kubernetes-engine/docs/concepts/workload-identity) lets it use a Google service account (GSA), the one named by an annotation on the KSA. The exchange is done by the metadata server, a service on every node that pods call to get their credentials.

![The pod asks the metadata server, which gets a JWT for the Kubernetes account from the API server, exchanges it at Google STS, then at IAM Credentials for a one-hour Google account token](pod-gcp-en.png "From a pod to GCP: the same chain, run by the metadata server")

It's the same chain, with a token signed by the cluster instead of GitHub. The pod never sees a key, and Google knows it as `<project>.svc.id.goog[namespace/ksa]`.

## Classic traps

Once the key is gone, a few doors often stay open:

- **Images.** If the staging account can write to the registry production pulls its images from, a branch can push an image there under the tag production uses. Deploy by digest, the image's fingerprint, which can't be rewritten.
- **Two clusters, one identity.** All the clusters of a project share the same pool: a KSA with the same name, in the same namespace, is the same identity for Google in staging and in production. A permission meant for staging also works from production. Bind the permission to the cluster, or split the projects.
- **The old key.** A workflow added later, copied from an older one, keeps the key and keeps it alive. Once the switch is done, delete the key in Google, not just the GitHub secret.

## Switching without breaking anything

All the client's workflows go through one composite action. As long as the repository variable `GCP_WORKLOAD_IDENTITY_PROVIDER` is empty, it uses the old key; once it's set, it goes through federation. Clearing the variable is the rollback.

The accounts and their permissions are created by a Terraform applied by hand, by a project owner: the CI doesn't create the accounts it uses. At the client, the variable isn't set yet. Once it is and the deploys have run without the key, the last step is to delete the key.
