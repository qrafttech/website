---
title: "Surveiller notre serveur d'agents de code avec Beszel"
slug: surveiller-notre-serveur-d-agents-de-code-avec-beszel
date: 2027-01-11
author: "Nicolas Rouanne"
cover: "cover.jpg"
social: "social.jpg"
excerpt: "Beszel était déjà dans le repo de notre serveur d'agents, mais jamais déployé. Comment il est installé, ce qu'il montre de chaque container, et ce qui lui manque."
---

Nos agents de code tournent sur une machine distante, [orca-host](https://github.com/qrafttech/orca-host) : un VPS OVH où [Orca](https://github.com/stablyai/orca) lance une session Claude Code par tâche, toutes dans un seul container, `orca-host`. Chaque worktree peut aussi démarrer sa propre stack Docker de dev (une base, un serveur…). En décembre, l'hôte semblait lent, et je voulais voir ce qui consommait.

## Déjà dans le repo

[Beszel](https://beszel.dev), un outil de monitoring open source (MIT, un hub et un agent), était déjà mergé dans orca-host ([PR #130](https://github.com/qrafttech/orca-host/pull/130)), mais n'avait jamais été déployé sur cet hôte. Je croyais que tout arrivait avec notre image Docker, mais le `compose.yaml`, où vit Beszel, ne passe qu'au `make rebuild`.

Dans ce `compose.yaml`, le hub et l'agent tournent côte à côte :

```yaml
beszel:
  image: henrygd/beszel:0.21.2
  network_mode: host
  command: [serve, --http=0.0.0.0:80]
  environment:
    USER_EMAIL: ${GIT_AUTHOR_EMAIL:?}
    AUTO_LOGIN: ${GIT_AUTHOR_EMAIL:?}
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
```

Le hub et l'agent se parlent par un socket Unix, donc l'agent n'ouvre aucun port, et l'agent lit le socket Docker pour voir chaque container. `AUTO_LOGIN` connecte tous les visiteurs : le hub n'est joignable que par le tailnet, c'est donc le tailnet qui fait office de porte. Après le rebuild, Beszel répond sur `http://<hôte>`.

## La mémoire

Le graphe mémoire de Beszel empile la mémoire utilisée par les processus, en bas, et le cache de Linux, au-dessus. Le tooltip additionne les deux dans un « Total », et ce total trompe, parce que Linux rend son cache dès qu'un processus demande de la mémoire. Ce qui compte, c'est la couche du bas, un peu plus de 3 Go sur 23 ce soir-là. Le pourcentage de la page d'accueil, lui, ne compte que cette couche.

![Le graphe mémoire de Beszel à 23 h 07 : le cache et les buffers empilés au-dessus de la mémoire utilisée, et un total qui additionne les deux](memoire-used-cache.png "Le cache compte dans le total, mais Linux le rend dès qu'on en a besoin")

## Chaque container

Pour vérifier qu'il voit chaque container, j'ai lancé une stack de dev de [Twenty](https://twenty.com), le CRM open source, dans une image tout-en-un avec Postgres, Redis, ClickHouse, le serveur et un worker. Au premier démarrage, le temps de créer la base et de passer les migrations, elle a pris un quart du CPU de l'hôte et plus de 6 Go de RAM. Une fois installée, elle ne prend presque plus de CPU, et un peu plus de 2 Go de RAM.

![Les graphes Docker de Beszel sur une heure : CPU et mémoire de chaque container, avec le pic de la stack Twenty vers 23 h 45](cpu-par-container.jpg "Le pic de la stack Twenty au premier démarrage. Les couleurs changent d'un graphe à l'autre : en mémoire, elle est en jaune")

## Ce qu'il ne montre pas

Pour l'instant, Beszel nous suffit, avec deux trous. Il ne montre pas la pression du noyau ([PSI](https://docs.kernel.org/accounting/psi.html)), la part du temps où les tâches attendent un CPU, de la mémoire ou un disque. Quand j'en ai besoin, `cat /proc/pressure/io` la donne, [comme la dernière fois](/blog/combien-de-sessions-claude-code-tient-une-vm-et-a-quel-prix).

Et il n'a pas de vue par agent : tous les agents partagent un container, donc Beszel s'arrête à ce container. Quand je veux savoir quel agent consomme, je demande à un agent, et il lance `ps`.

Pas de HTTPS non plus, et ce n'est pas un problème : le tailnet (WireGuard) chiffre déjà tout, et le port n'est pas ouvert sur Internet. Des certificats Tailscale auraient en plus publié le nom de l'hôte dans les logs de Certificate Transparency.
