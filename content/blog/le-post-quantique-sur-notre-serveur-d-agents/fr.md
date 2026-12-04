---
title: "Le post-quantique sur notre serveur d'agents"
slug: le-post-quantique-sur-notre-serveur-d-agents
date: 2026-12-04
author: "Nicolas Rouanne"
cover: "cover.jpg"
excerpt: "Comment savoir si une connexion est déjà post-quantique, ce qui l'était déjà sur notre serveur d'agents de code, et ce qu'on a changé."
---

**TL;DR**

- Pour savoir si une connexion est post-quantique : `openssl s_client` (OpenSSL 3.5), `ssh -v`, ou `getEphemeralKeyInfo()` en Node.
- Claude Code, `gh`, le SSH du serveur et nos sites l'étaient déjà.
- Notre image en Debian 12 (OpenSSL 3.0) ne l'était pas : on l'a passée en Debian 13.
- git passe en SSH (mergé, pas encore activé), et Tailscale 1.106 ajoute ML-KEM au tunnel.
- L'API de GitHub, Slack, Qonto et l'API d'OVH restent classiques.

Jeudi 3 décembre, [Matthew Prince](https://x.com/eastdakota), le CEO de Cloudflare, a posté ça :

[![Matthew Prince : ne pas ignorer ni sous-estimer, il est urgent de passer les systèmes chiffrés aux standards post-quantiques, en citant la déclaration commune d'Amazon, Anthropic, Apple, Cloudflare, Google, Microsoft, OpenAI, Oracle et SpaceX](tweet-eastdakota.jpg)](https://x.com/eastdakota/status/2128329678633287903)

Deux jours plus tôt, la NSA avait publié [« Immediate Actions: Push Toward PQC »](https://media.defense.gov/2026/Dec/01/2004039413/-1/-1/0/CSA_Immediate_Actions_Push_Toward_PQC.PDF), qui demande de passer « immédiatement » à la cryptographie post-quantique, et [Octave Klaba](https://x.com/olesovhcom), le fondateur d'OVHcloud, en a tiré [un guide sur le blog d'OVHcloud](https://blog.ovhcloud.com/fr/posts/rsa-ecc-switch-paic-encryption/). De jeudi matin à vendredi midi, on a regardé ce que ça voulait dire pour [orca-host](https://github.com/qrafttech/orca-host), le serveur où tournent nos agents de code, et par lequel passent le code de nos clients et nos tokens.

## L'échange de clés d'abord

Un ordinateur quantique casserait deux choses : l'échange de clés qui chiffre une connexion, et les signatures. L'échange de clés est le plus urgent, à cause du « harvest now, decrypt later » : un trafic enregistré aujourd'hui sera lisible le jour où un ordinateur quantique existe.

La parade existe déjà, un échange hybride qui combine X25519 et ML-KEM-768. En TLS 1.3, c'est le groupe `X25519MLKEM768`, en SSH l'algorithme `mlkem768x25519-sha256` (OpenSSH 9.9 et plus). Il faut que le client et le serveur le proposent tous les deux, sinon la connexion retombe sur X25519 sans rien dire.

Pour les signatures, l'écosystème n'est pas prêt, comme l'a rappelé [Jim Manico](https://x.com/manicode), formateur en sécurité applicative :

[![Jim Manico répond à Matthew Prince : suivre l'avis de la NSA n'est pas praticable tout de suite, les JWT signés en post-quantique ne tiennent pas dans un cookie et les autorités de certification ne signent pas encore en post-quantique](tweet-manicode.jpg)](https://x.com/manicode/status/2128404406911782984)

## Vérifier une connexion

Avec un OpenSSL 3.5 ou plus (un conteneur `debian:13-slim` suffit), `openssl s_client` affiche le groupe que le serveur a choisi :

```bash
$ openssl s_client -connect api.anthropic.com:443 </dev/null 2>/dev/null | grep -E 'group|Temp Key'
Negotiated TLS1.3 group: X25519MLKEM768

$ openssl s_client -connect github.com:443 </dev/null 2>/dev/null | grep -E 'group|Temp Key'
Peer Temp Key: X25519, 253 bits
```

Anthropic, OpenAI, Google, Notion ou Cloudflare choisissent l'hybride, github.com, Slack ou Qonto restent en X25519.

Côté client, en Node, `getEphemeralKeyInfo()` donne le groupe négocié :

```bash
$ node -e 'const s=require("tls").connect(443,"api.notion.com",{servername:"api.notion.com"},
    ()=>{console.log(s.getEphemeralKeyInfo());s.end()})'
{ type: 'ECDH', name: 'X25519', size: 253 }            # node 18, paquet Debian 12
{ type: 'TLSGroup', name: 'X25519MLKEM768' }           # node 26, build officiel
```

Un outil qu'on ne peut pas instrumenter (curl, git, un CLI en Go), on le pointe vers un `openssl s_server -trace` local, et on lit les groupes qu'il propose dans son ClientHello. En SSH, `ssh -v` suffit :

```bash
$ ssh -v git@github.com 2>&1 | grep 'kex: algorithm'
debug1: kex: algorithm: mlkem768x25519-sha256
```

## Ce qui était déjà bon

Claude Code (qui embarque BoringSSL), `gh` et les CLI en Go, le SSH du serveur en Debian 13, et nos sites derrière Vercel ou Cloudflare négociaient déjà l'hybride.

## L'image en Debian 12

Le reste de l'image tournait sur Debian 12, donc sur OpenSSL 3.0, qui ne connaît pas ML-KEM. curl, Python, Ruby et le Node de Debian partaient tous en X25519. On a vu la même chose chez un client, dont le front est hybride grâce à son CDN, mais dont les appels vers OpenAI et Anthropic partent en classique à cause de l'image de base.

La [PR #110](https://github.com/qrafttech/orca-host/pull/110) passe l'image en `debian:13-slim`, avec le build officiel de Node 26 :

| | Debian 12 | Debian 13 |
|---|---|---|
| node | 18.20.4, OpenSSL 3.0 : X25519 | 26.14.0, OpenSSL 3.5 : **X25519MLKEM768** |
| curl, Python, Ruby | OpenSSL 3.0 : X25519 | OpenSSL 3.5 : **X25519MLKEM768** |
| git en HTTPS | GnuTLS 3.7.9 : classique | GnuTLS 3.8.9 : classique |

## git en SSH

git reste classique en HTTPS, parce que le git de Debian passe par un GnuTLS compilé sans ML-KEM, et que github.com n'accepte que X25519. Le SSH de GitHub, lui, négocie `mlkem768x25519-sha256`. La [PR #111](https://github.com/qrafttech/orca-host/pull/111) fait passer git en SSH, avec une config qui n'autorise que les échanges post-quantiques. Elle est mergée, mais pas encore activée chez nous, la clé du serveur reste à créer.

```ssh-config
Host github.com
    User git
    IdentityFile ~/.ssh/github
    IdentitiesOnly yes
    UserKnownHostsFile /etc/ssh/github_known_hosts
    StrictHostKeyChecking yes
    KexAlgorithms mlkem768x25519-sha256,sntrup761x25519-sha512
```

`gh` reste classique, l'API de GitHub n'existe qu'en HTTPS. [Matteo Collina](https://x.com/matteocollina), du comité technique de Node.js, est arrivé au même constat sur son poste :

[![Matteo Collina : j'ai essayé de migrer tout mon environnement de dev vers la crypto post-quantique, le chiffrement y est presque, mais GitHub et GnuPG laissent mon authentification SSH et mon identité de signature dans l'ère classique](tweet-matteocollina.jpg)](https://x.com/matteocollina/status/2128537306441171161)

Sur Mac, la politique SSH d'Apple met `ecdh-sha2-nistp256` en tête. Une ligne en haut de `~/.ssh/config` règle ça :

```ssh-config
KexAlgorithms mlkem768x25519-sha256,sntrup761x25519-sha512,curve25519-sha256,ecdh-sha2-nistp256
```

## Le tailnet

On se connecte au serveur par Tailscale, donc par WireGuard, dont l'échange de clés est classique. Tailscale [1.106.3](https://tailscale.com/changelog), sorti le 2 décembre, ajoute ML-KEM-768 au handshake, par défaut, si les deux appareils sont en 1.106 ou plus. L'image du serveur est à jour, il reste le laptop et le téléphone. Depuis la 1.106.4, ça se vérifie :

```bash
$ tailscale status --verbose    # un label hybrid-pq sur chaque pair en post-quantique
$ tailscale status --json       # "Protocol": "wg-v1-ts-pqh-v1"
```

## Ce qui reste classique

L'API de GitHub, Slack, Qonto et l'API d'OVH restent en X25519, et ça ne dépend pas de nous. On va leur poser les questions que l'avis de la NSA propose pour les fournisseurs.
