---
title: "Surveiller notre serveur d'agents de code avec Beszel"
slug: surveiller-notre-serveur-d-agents-de-code-avec-beszel
date: 2027-01-11
author: "Nicolas Rouanne"
cover: "cover.jpg"
social: "social.jpg"
excerpt: "Beszel était déjà dans le repo de notre serveur d'agents, mais jamais déployé. Comment il est installé, comment lire sa mémoire, ce qu'il montre de chaque container, et ce qui lui manque."
---

Nos agents de code tournent sur une machine distante, [orca-host](https://github.com/qrafttech/orca-host) : un VPS OVH à 8 vCPU, avec un disque de boot et un disque de données qui porte `/home/orca`. [Orca](https://github.com/stablyai/orca) y lance une session Claude Code par tâche, toutes dans un seul container, `orca-host`, et chaque worktree peut démarrer sa propre stack Docker de dev (une base, un serveur…). En décembre, l'hôte semblait lent, et je voulais voir ce qui consommait.

## Déjà dans le repo

[Beszel](https://beszel.dev), un outil de monitoring open source (MIT, un hub et un agent), était déjà mergé dans orca-host ([PR #130](https://github.com/qrafttech/orca-host/pull/130)), mais n'avait jamais été déployé sur cet hôte. Je croyais que tout arrivait avec notre image Docker, mais seule l'image arrive toute seule sur l'hôte : le `compose.yaml`, où vit Beszel, n'y passe qu'au `make rebuild`.

Dans ce `compose.yaml`, le hub et l'agent tournent côte à côte :

```yaml
beszel:
  image: henrygd/beszel:0.21.2
  network_mode: host
  command: [serve, --http=0.0.0.0:80]
  environment:
    USER_EMAIL: ${GIT_AUTHOR_EMAIL:?}
    AUTO_LOGIN: ${GIT_AUTHOR_EMAIL:?}
  configs:
    - source: beszel-systems
      target: /beszel_data/config.yml
  volumes:
    - ${ORCA_DATA:-./data}/beszel/hub:/beszel_data
    - beszel-socket:/beszel_socket

beszel-agent:
  image: henrygd/beszel-agent:0.21.2
  network_mode: host
  environment:
    LISTEN: /beszel_socket/beszel.sock
    KEY_FILE: /hub.pub
  volumes:
    - beszel-socket:/beszel_socket
    - ${ORCA_DATA:-./data}/beszel/hub/id_ed25519.pub:/hub.pub:ro
    - /var/run/docker.sock:/var/run/docker.sock:ro
    - ${ORCA_DATA:-./data}/beszel/disk:/extra-filesystems/data:ro
```

Le hub et l'agent se parlent par un socket Unix, donc l'agent n'ouvre aucun port. L'agent lit le socket Docker pour voir chaque container, et un dossier du disque de données monté sous `/extra-filesystems` lui fait suivre ce disque aussi. Un `config.yml` déclare l'hôte, et `AUTO_LOGIN` connecte tous les visiteurs : le hub n'est joignable que par le tailnet, c'est donc le tailnet qui fait office de porte. La paire de clés du hub et le mot de passe de son utilisateur sont créés une fois, par le script de démarrage de l'hôte.

Après un rebuild (une réinstallation OVH qui garde le disque de données), Beszel répond sur `http://<hôte>`.

## Lire la mémoire

Beszel affiche la mémoire en Go, pas en pourcentage, et son total trompe. À 23 h 07, le tooltip montre 3,14 Go utilisés, 8,40 Go de cache et de buffers, et un « Total » de 11,54 Go. Le cache, c'est de la mémoire que Linux rend dès qu'un processus en demande : l'utilisation réelle, c'est 3,14 Go sur 23, environ 14 %. Le pourcentage est sur la page d'accueil, dans le tableau All Systems, et il ne compte que ce qui est utilisé.

![Le graphe mémoire de Beszel : à 23 h 07, Cache / Buffers 8,40 Go, Used 3,14 Go, Total 11,54 Go](memoire-used-cache.png "Le cache compte dans le total, mais Linux le rend dès qu'on en a besoin")

## Chaque container

Pour vérifier qu'il voit chaque container, j'ai lancé une stack de dev de [Twenty](https://twenty.com), le CRM open source : une image tout-en-un avec Postgres, Redis, ClickHouse, le serveur et un worker de tâches de fond. Au premier démarrage (création de la base, migrations, installation de l'app), elle est montée à 28 % du CPU de l'hôte et 6,4 Go de RAM, et le worker seul prenait 3 Go et 1,3 cœur. Une fois installée, elle retombe sous 1 % du CPU et à 2,3 Go.

![Les graphes Docker de Beszel sur une heure : CPU et mémoire de chaque container, avec le pic de la stack Twenty vers 23 h 45](cpu-par-container.jpg "À 23 h 45, la stack Twenty prend 25 % du CPU de l'hôte. En mémoire, c'est la courbe jaune : les couleurs changent d'un graphe à l'autre")

## Ce qu'il ne montre pas

Pour l'instant, Beszel nous suffit, avec deux trous. Il ne montre pas la pression du noyau ([PSI](https://docs.kernel.org/accounting/psi.html)), la part du temps où les tâches attendent un CPU, de la mémoire ou un disque. Quand j'en ai besoin, `cat /proc/pressure/io` la donne, [comme la dernière fois](/blog/combien-de-sessions-claude-code-tient-une-vm-et-a-quel-prix).

Et il n'a pas de vue par agent ni par worktree : tous les agents partagent un container, donc Beszel s'arrête à « orca-host : 3 Go ». Quand je veux savoir quel agent consomme, je demande à un agent, et il lance `ps`.

Pas de HTTPS non plus, et ce n'est pas un problème : le tailnet (WireGuard) chiffre déjà tout, et le port n'est pas ouvert sur Internet. Les certificats Tailscale auraient en plus publié le nom de l'hôte dans les logs de Certificate Transparency.
