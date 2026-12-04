---
title: "Le post-quantique sur notre serveur d'agents"
slug: le-post-quantique-sur-notre-serveur-d-agents
date: 2026-12-04
author: "Nicolas Rouanne"
cover: "cover.jpg"
excerpt: "Comment savoir si une connexion est déjà post-quantique, et ce qu'on a changé sur notre serveur d'agents de code et chez nos clients."
---

Jeudi 3 décembre, [Matthew Prince](https://x.com/eastdakota), le CEO de Cloudflare, a posté ça :

[![Matthew Prince : ne pas ignorer ni sous-estimer, il est urgent de passer les systèmes chiffrés aux standards post-quantiques, en citant la déclaration commune d'Amazon, Anthropic, Apple, Cloudflare, Google, Microsoft, OpenAI, Oracle et SpaceX](tweet-eastdakota.jpg)](https://x.com/eastdakota/status/2128329678633287903)

La NSA venait de publier [un avis](https://media.defense.gov/2026/Dec/01/2004039413/-1/-1/0/CSA_Immediate_Actions_Push_Toward_PQC.PDF) qui demande de passer « immédiatement » au post-quantique, et [Octave Klaba](https://x.com/olesovhcom) en a tiré [un guide](https://blog.ovhcloud.com/fr/posts/rsa-ecc-switch-paic-encryption/) sur le blog d'OVHcloud. Du coup on a regardé où on en était, sur [orca-host](https://github.com/qrafttech/orca-host), le serveur où tournent nos agents de code, puis chez nos clients.

## Vérifier une connexion

Le risque qui presse, c'est le « harvest now, decrypt later », un trafic enregistré aujourd'hui qu'on pourra déchiffrer le jour où un ordinateur quantique existera. Pour s'en protéger, il faut un échange de clés hybride (X25519 et ML-KEM-768), et que le client comme le serveur le proposent.

Le plus simple pour le vérifier, c'est `openssl s_client`, avec un OpenSSL 3.5 ou plus (un conteneur `debian:13-slim` fait l'affaire), et `ssh -v` pour SSH :

```bash
$ openssl s_client -connect api.anthropic.com:443 </dev/null 2>/dev/null | grep -E 'group|Temp Key'
Negotiated TLS1.3 group: X25519MLKEM768

$ openssl s_client -connect github.com:443 </dev/null 2>/dev/null | grep -E 'group|Temp Key'
Peer Temp Key: X25519, 253 bits

$ ssh -v git@github.com 2>&1 | grep 'kex: algorithm'
debug1: kex: algorithm: mlkem768x25519-sha256
```

L'API d'Anthropic répond en hybride, github.com reste en X25519 en HTTPS, mais le SSH de GitHub est hybride.

## Sur notre serveur

Claude Code, `gh` et nos sites étaient déjà en hybride. Par contre, le reste de l'image tournait encore sur Debian 12, dont l'OpenSSL 3.0 ne connaît pas ML-KEM, donc curl, Python, Ruby et Node partaient en classique. On a passé l'image en Debian 13 dans la [PR #110](https://github.com/qrafttech/orca-host/pull/110) :

| | Debian 12 | Debian 13 |
|---|---|---|
| node, curl, Python, Ruby | OpenSSL 3.0 : X25519 | OpenSSL 3.5 : **X25519MLKEM768** |
| git en HTTPS | GnuTLS : classique | GnuTLS : classique |

Pour git, Debian 13 ne change rien en HTTPS, puisque github.com n'y accepte que X25519. On passe donc git en SSH, où GitHub négocie l'hybride, avec une config qui n'autorise que ça ([PR #111](https://github.com/qrafttech/orca-host/pull/111)). C'est mergé, mais pas encore activé, il nous reste à créer la clé du serveur.

```ssh-config
Host github.com
    KexAlgorithms mlkem768x25519-sha256,sntrup761x25519-sha512
```

Pour le tailnet, Tailscale [1.106.3](https://tailscale.com/changelog) a ajouté ML-KEM au tunnel le 2 décembre, à condition que les deux appareils soient à jour. L'image du serveur l'est, il nous reste le laptop et le téléphone.

## Chez nos clients

On a fait la même vérification chez nos clients, et mis à jour leurs stacks. Chez l'un d'eux, le front était déjà hybride grâce à son CDN, mais l'API appelait OpenAI et Anthropic depuis une image en Debian 12, donc en classique. Les serveurs d'OpenAI et d'Anthropic savaient faire l'hybride, c'est l'image qui ne le proposait pas.

## Ce qui reste classique

L'API de GitHub, Slack, Qonto et l'API d'OVH sont toujours en X25519, et là ça ne dépend pas de nous. [Matteo Collina](https://x.com/matteocollina), du comité technique de Node.js, est arrivé au même constat sur son poste :

[![Matteo Collina : j'ai essayé de migrer tout mon environnement de dev vers la crypto post-quantique, le chiffrement y est presque, mais GitHub et GnuPG laissent mon authentification SSH et mon identité de signature dans l'ère classique](tweet-matteocollina.jpg)](https://x.com/matteocollina/status/2128537306441171161)
