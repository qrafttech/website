---
title: "Le post-quantique sur notre serveur d'agents"
slug: le-post-quantique-sur-notre-serveur-d-agents
date: 2026-12-04
author: "Nicolas Rouanne"
cover: "cover.jpg"
excerpt: "Après l'avis de la NSA du 1er décembre : comment savoir si une connexion est déjà post-quantique, ce qui l'était par défaut sur orca-host, et ce qu'on a changé (Debian 13, git en SSH, Tailscale)."
---

Jeudi 3 décembre, [Matthew Prince](https://x.com/eastdakota), le CEO de Cloudflare, a posté ça :

[![Matthew Prince : ne pas ignorer ni sous-estimer, il est urgent de passer les systèmes chiffrés aux standards post-quantiques, en citant la déclaration commune d'Amazon, Anthropic, Apple, Cloudflare, Google, Microsoft, OpenAI, Oracle et SpaceX](tweet-eastdakota.jpg)](https://x.com/eastdakota/status/2128329678633287903)

Deux jours plus tôt, la NSA avait publié [« Immediate Actions: Push Toward PQC »](https://media.defense.gov/2026/Dec/01/2004039413/-1/-1/0/CSA_Immediate_Actions_Push_Toward_PQC.PDF), un avis qui demande de passer « immédiatement » à la cryptographie post-quantique. Il ne lie que les systèmes de défense américains, mais son communiqué parle de découvertes récentes qui affaibliraient des systèmes en service, et pendant deux jours mon fil X n'a parlé que de ça. [Octave Klaba](https://x.com/olesovhcom), le fondateur d'OVHcloud, en a tiré [un guide complet sur le blog d'OVHcloud](https://blog.ovhcloud.com/fr/posts/rsa-ecc-switch-paic-encryption/), serveur par serveur. Chez Qraft, de jeudi matin à vendredi midi, on a regardé ce que ça voulait dire chez nous, en commençant par [orca-host](https://github.com/qrafttech/orca-host), le serveur où tournent nos agents de code.

C'est le bon endroit pour commencer : tout y passe. Le code de nos clients, les tokens GitHub, Google, Notion, Slack, et les terminaux des agents que je suis depuis mon laptop ou mon téléphone. Exactement ce qu'un attaquant aurait intérêt à enregistrer aujourd'hui pour le déchiffrer dans quelques années.

## Ce qu'on peut faire aujourd'hui, et ce qui attendra

Un ordinateur quantique casserait RSA et les courbes elliptiques, donc deux choses : l'échange de clés qui chiffre une connexion, et les signatures. Les deux n'ont pas la même urgence.

L'échange de clés, c'est maintenant, à cause du « harvest now, decrypt later » : un trafic enregistré aujourd'hui sera lisible le jour où la machine existe. La parade est déjà là, sous forme d'échange hybride, la courbe classique X25519 combinée à ML-KEM-768. En TLS 1.3, c'est le groupe `X25519MLKEM768` ; en SSH, l'algorithme `mlkem768x25519-sha256` (OpenSSH 9.9 et plus). Il faut que le client et le serveur le proposent tous les deux, sinon la connexion retombe sur X25519 seul, sans erreur ni avertissement.

Les signatures, c'est un autre chantier. Une signature déjà vérifiée ne se falsifie pas après coup, mais il faudra changer d'algorithme avant que les clés actuelles deviennent forgeables, et l'écosystème n'est pas prêt. [Jim Manico](https://x.com/manicode), formateur en sécurité applicative, l'a dit sans détour en réponse à un autre message de Matthew Prince :

[![Jim Manico répond à Matthew Prince : suivre l'avis de la NSA n'est pas praticable tout de suite, les JWT signés en post-quantique ne tiennent pas dans un cookie et les autorités de certification ne signent pas encore en post-quantique](tweet-manicode.jpg)](https://x.com/manicode/status/2128404406911782984)

Il a raison pour les signatures. Pour l'échange de clés, en revanche, presque tout existe déjà : c'est là-dessus qu'on a travaillé.

## Savoir si une connexion est déjà post-quantique

Côté serveur, le plus simple est de demander à un client récent ce qu'il a négocié. Il faut un OpenSSL 3.5 ou plus, sinon le client ne propose même pas le groupe hybride et on n'apprend rien. Un conteneur `debian:13-slim` fait l'affaire :

```bash
$ openssl s_client -connect api.anthropic.com:443 </dev/null 2>/dev/null | grep -E 'group|Temp Key'
Negotiated TLS1.3 group: X25519MLKEM768

$ openssl s_client -connect github.com:443 </dev/null 2>/dev/null | grep -E 'group|Temp Key'
Peer Temp Key: X25519, 253 bits
```

Anthropic, OpenAI, Google, 1Password, Notion, Cloudflare ou Tailscale choisissent l'hybride. github.com, Slack, Qonto ou l'API d'OVH restent en X25519, quel que soit le client.

Côté client, c'est l'outil lui-même qu'il faut interroger. En Node, `getEphemeralKeyInfo()` donne le groupe négocié :

```bash
$ node -e 'const s=require("tls").connect(443,"api.notion.com",{servername:"api.notion.com"},
    ()=>{console.log(s.getEphemeralKeyInfo());s.end()})'
{ type: 'ECDH', name: 'X25519', size: 253 }            # node 18, paquet Debian 12
{ type: 'TLSGroup', name: 'X25519MLKEM768' }           # node 26, build officiel
```

Pour les outils qu'on ne peut pas instrumenter (curl, git, un CLI en Go), on les pointe vers un faux serveur local, `openssl s_server -trace` avec un certificat auto-signé, et on lit les groupes proposés dans leur ClientHello. La connexion échoue sur le certificat, donc rien d'utile n'est envoyé.

En SSH, `ssh -v` affiche l'algorithme négocié :

```bash
$ ssh -v git@github.com 2>&1 | grep 'kex: algorithm'
debug1: kex: algorithm: mlkem768x25519-sha256
```

## Ce qui était déjà bon

Plus que ce que je pensais. Claude Code embarque BoringSSL et négocie `X25519MLKEM768` avec l'API d'Anthropic. `gh` et les CLI en Go (1Password, Google) proposent l'hybride depuis Go 1.24. Le SSH du serveur lui-même, sur Debian 13, négocie `mlkem768x25519-sha256` par défaut. Et nos sites, derrière Vercel ou Cloudflare, sont hybrides sans qu'on ait rien fait.

## Ce qui ne l'était pas : l'image en Debian 12

Tout le reste de l'image tournait sur `debian:12-slim`, donc sur OpenSSL 3.0. Debian gèle les versions de ses paquets à la sortie d'une stable, et OpenSSL n'a ajouté ML-KEM qu'en 3.5, en avril 2025. Debian 12 n'est pas moins sûre, ses bibliothèques sont simplement trop anciennes pour l'hybride. Résultat, curl, Python, Ruby et le Node du paquet Debian (18.20.4, lié à l'OpenSSL du système) partaient tous en X25519 : les MCP Notion et Slite, les scripts qui appellent Google, Cloudflare ou Langfuse.

On a vu la même chose chez un client, en plus parlant. Son front, derrière un load balancer et un CDN récents, négocie déjà `X25519MLKEM768` gratuitement. Mais son API appelle OpenAI et Anthropic depuis une image en Debian 12 : ces appels sortants, avec les clés d'API et tout ce qu'on envoie au modèle, partent en échange classique. Le serveur d'en face sait faire, c'est le client qui ne propose pas. Passer l'image en Debian 13 (OpenSSL 3.5) suffit.

C'est ce qu'on a fait sur orca-host dans la [PR #110](https://github.com/qrafttech/orca-host/pull/110) : `debian:13-slim` partout, et le build officiel de la dernière LTS de Node (26.14.0) au lieu du paquet Debian. Pour Node, ce n'est pas une question de TLS, le Node 20 de Debian 13 se lierait aussi à OpenSSL 3.5, mais il n'est plus maintenu depuis avril. Côté paquets, seuls les noms en `t64` ont changé (`libasound2t64`, `libcups2t64`…). L'image tourne maintenant sur notre serveur. Mesuré en lisant le ClientHello de chaque outil :

| | Debian 12 | Debian 13 |
|---|---|---|
| node | 18.20.4, OpenSSL 3.0 : X25519 | 26.14.0, OpenSSL 3.5 : **X25519MLKEM768** |
| curl, Python, Ruby | OpenSSL 3.0 : X25519 | OpenSSL 3.5 : **X25519MLKEM768** |
| git en HTTPS | GnuTLS 3.7.9 : classique | GnuTLS 3.8.9 : classique |

## git : passer par SSH

git est resté classique malgré Debian 13. Le git de Debian passe par `libcurl-gnutls`, et le GnuTLS de Debian 13 est compilé sans ML-KEM. Et même avec un client hybride, github.com n'accepte que X25519 en HTTPS. Le code qu'on clone et qu'on pousse, et le token qui l'autorise, passaient donc sous un échange de clés classique.

Le SSH de GitHub, lui, négocie `mlkem768x25519-sha256`. La [PR #111](https://github.com/qrafttech/orca-host/pull/111) ajoute OpenSSH 10 à l'image et fait passer git en SSH, en option : une clé dédiée au serveur, déclarée sur GitHub, et une réécriture des URLs `https://github.com/` en `git@github.com:` dans l'environnement des agents. C'est mergé, mais pas encore activé chez nous : la clé du serveur reste à créer. La config SSH n'autorise que les deux échanges post-quantiques, avec les clés d'hôte de GitHub épinglées :

```ssh-config
Host github.com
    User git
    IdentityFile ~/.ssh/github
    IdentitiesOnly yes
    UserKnownHostsFile /etc/ssh/github_known_hosts
    StrictHostKeyChecking yes
    KexAlgorithms mlkem768x25519-sha256,sntrup761x25519-sha512
```

`gh` reste en HTTPS : l'API de GitHub n'existe qu'en HTTPS, et GitHub y choisit X25519 alors que `gh` propose ML-KEM. Les PR, les issues, les logs de CI et le token passent donc toujours en classique, et il n'y a rien à faire de notre côté : `gh` passera à l'hybride le jour où GitHub l'activera. [Matteo Collina](https://x.com/matteocollina), du comité technique de Node.js, est arrivé au même constat en migrant son propre poste :

[![Matteo Collina : j'ai essayé de migrer tout mon environnement de dev vers la crypto post-quantique, le chiffrement y est presque, mais GitHub et GnuPG laissent mon authentification SSH et mon identité de signature dans l'ère classique](tweet-matteocollina.jpg)](https://x.com/matteocollina/status/2128537306441171161)

Un détail si vous êtes sur Mac : la politique SSH d'Apple met `ecdh-sha2-nistp256` en tête, si bien qu'un Mac négocie une courbe classique même face à un serveur qui fait l'hybride. Une ligne en tête de `~/.ssh/config` règle ça :

```ssh-config
KexAlgorithms mlkem768x25519-sha256,sntrup761x25519-sha512,curve25519-sha256,ecdh-sha2-nistp256
```

Même chose pour les bibliothèques SSH embarquées dans les langages : `net-ssh`, en Ruby, n'a aucun échange hybride. Quand une application ouvre elle-même une connexion SSH ou SFTP, c'est sa bibliothèque qui décide, pas l'OpenSSH du système.

## Le tailnet

C'était le point le plus exposé. Je me connecte au serveur par Tailscale, et tout passe par là : les terminaux, les sessions des agents, ce qu'ils affichent. Or le tunnel de Tailscale, c'est WireGuard, dont l'échange de clés repose sur Curve25519, donc classique, et on n'y pouvait rien de notre côté.

Le 2 décembre, Tailscale a sorti la [v1.106.3](https://tailscale.com/changelog), qui ajoute ML-KEM-768 au handshake WireGuard entre deux appareils. C'est activé par défaut, sans configuration, mais seulement si les deux appareils sont en 1.106 ou plus : sinon la connexion retombe sur le handshake classique. Renovate a monté l'image Tailscale d'orca-host le lendemain. Il reste à mettre à jour l'autre bout, le laptop et le téléphone. Depuis la 1.106.4, on peut le vérifier :

```bash
$ tailscale status --verbose    # un label hybrid-pq sur chaque pair en post-quantique
$ tailscale status --json       # "Protocol": "wg-v1-ts-pqh-v1"
```

D'après [la doc de Tailscale](https://tailscale.com/docs/concepts/post-quantum-cryptography), la connexion au serveur de coordination reste en X25519 pour l'instant, et Tailnet Lock signe toujours en Ed25519.

## Ce qui reste classique

Ce qui reste ne dépend plus de nous : l'API de GitHub, Slack, Qonto, l'API d'OVH. Pour ceux qui n'ont rien annoncé, l'avis recommande un questionnaire, « Post-quantum questions to ask your vendors » : c'est notre prochaine étape. Et les signatures (clés GPG, JWT, certificats) sont un chantier à part : là, ce qu'on peut faire tout de suite, c'est donner une date d'expiration aux clés qui n'en ont pas, et faire en sorte que l'algorithme d'un JWT se change dans la config plutôt que dans le code.
