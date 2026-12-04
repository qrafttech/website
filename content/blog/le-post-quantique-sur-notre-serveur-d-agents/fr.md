---
title: "Le post-quantique sur notre serveur d'agents"
slug: le-post-quantique-sur-notre-serveur-d-agents
date: 2026-12-04
author: "Nicolas Rouanne"
cover: "cover.jpg"
excerpt: "Comment savoir si une connexion est déjà post-quantique, ce qui l'était déjà sur notre serveur d'agents de code, et ce qu'on a changé."
---

Jeudi 3 décembre, [Matthew Prince](https://x.com/eastdakota), le CEO de Cloudflare, a posté ça :

[![Matthew Prince : ne pas ignorer ni sous-estimer, il est urgent de passer les systèmes chiffrés aux standards post-quantiques, en citant la déclaration commune d'Amazon, Anthropic, Apple, Cloudflare, Google, Microsoft, OpenAI, Oracle et SpaceX](tweet-eastdakota.jpg)](https://x.com/eastdakota/status/2128329678633287903)

La NSA venait de publier [un avis](https://media.defense.gov/2026/Dec/01/2004039413/-1/-1/0/CSA_Immediate_Actions_Push_Toward_PQC.PDF) dans le même sens, et [Octave Klaba](https://x.com/olesovhcom) [un guide](https://blog.ovhcloud.com/fr/posts/rsa-ecc-switch-paic-encryption/) sur le blog d'OVHcloud. On a regardé ce que ça voulait dire pour [orca-host](https://github.com/qrafttech/orca-host), le serveur où tournent nos agents de code.

## Ce qui compte

L'échange de clés, à cause du « harvest now, decrypt later » : un trafic enregistré aujourd'hui sera lisible le jour où un ordinateur quantique existe. La parade est un échange hybride, X25519 + ML-KEM-768, que le client et le serveur doivent proposer tous les deux.

## Vérifier une connexion

```bash
$ openssl s_client -connect api.anthropic.com:443 </dev/null 2>/dev/null | grep -E 'group|Temp Key'
Negotiated TLS1.3 group: X25519MLKEM768      # hybride

$ openssl s_client -connect github.com:443 </dev/null 2>/dev/null | grep -E 'group|Temp Key'
Peer Temp Key: X25519, 253 bits              # classique

$ ssh -v git@github.com 2>&1 | grep 'kex: algorithm'
debug1: kex: algorithm: mlkem768x25519-sha256
```

Il faut un OpenSSL 3.5 ou plus : un conteneur `debian:13-slim` suffit.

## Ce qu'on a changé

Claude Code, `gh` et nos sites étaient déjà hybrides. Le reste de l'image tournait sur Debian 12, donc sur OpenSSL 3.0, sans ML-KEM : curl, Python, Ruby et Node partaient en classique. On a vu la même chose chez un client, dont les appels vers OpenAI et Anthropic partent en classique à cause de l'image de base. La [PR #110](https://github.com/qrafttech/orca-host/pull/110) passe l'image en Debian 13 :

| | Debian 12 | Debian 13 |
|---|---|---|
| node, curl, Python, Ruby | OpenSSL 3.0 : X25519 | OpenSSL 3.5 : **X25519MLKEM768** |
| git en HTTPS | GnuTLS : classique | GnuTLS : classique |

git reste classique en HTTPS, mais le SSH de GitHub est hybride. La [PR #111](https://github.com/qrafttech/orca-host/pull/111) fait passer git en SSH, avec seulement les échanges post-quantiques autorisés. Elle est mergée, pas encore activée : la clé du serveur reste à créer.

```ssh-config
Host github.com
    KexAlgorithms mlkem768x25519-sha256,sntrup761x25519-sha512
```

Côté tailnet, Tailscale [1.106.3](https://tailscale.com/changelog) ajoute ML-KEM-768 au tunnel si les deux appareils sont à jour. L'image du serveur l'est, il reste le laptop et le téléphone.

## Ce qui reste classique

L'API de GitHub, Slack, Qonto et l'API d'OVH. Ça ne dépend pas de nous, et [Matteo Collina](https://x.com/matteocollina), du comité technique de Node.js, est arrivé au même constat :

[![Matteo Collina : j'ai essayé de migrer tout mon environnement de dev vers la crypto post-quantique, le chiffrement y est presque, mais GitHub et GnuPG laissent mon authentification SSH et mon identité de signature dans l'ère classique](tweet-matteocollina.jpg)](https://x.com/matteocollina/status/2128537306441171161)
