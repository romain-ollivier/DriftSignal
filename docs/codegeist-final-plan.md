# DriftSignal — Plan d'action final Codegeist 2026

> Plan de travail de la phase finale, en français. Version de référence : le document Claude partagé avec Romain ([lien](https://claude.ai/artifact/8ig5oHShBdFpWC8vWuaQjT)). Ce fichier en est une copie pour Codex ; il sera retiré du dépôt après la soumission.

9 décembre 2026 · Romain

## Synthèse

DriftSignal doit être soumis sur Devpost avant le **22 décembre 2026 à 21 h (heure de Paris)**, soit 13 jours de travail à partir du 9 décembre. Le produit est fonctionnel en production (version 2.3.0, éligible Runs on Atlassian). Il reste quatre chantiers à mener en parallèle, puis un gel le 16 décembre au soir, avant la vidéo et la soumission.

| Chantier | Livrable | Porteur | Période | Fini quand |
| --- | --- | --- | --- | --- |
| 1. Dépôt et code | `main` propre, tag `v1.0.0`, README professionnel | Claude, revue Romain | 9 → 12 déc. | Code mort supprimé, CI verte, une seule branche |
| 2. Design | Panneau Jira refondu, états clairs, accessibilité | Claude, choix Romain | 10 → 16 déc. | Un nouvel utilisateur comprend chaque écran sans explication |
| 3. Données et recettes | Jeu de données réaliste, chargé sur le site de recette, recette finale | Claude (contenu), Codex (chargement) | 11 → 16 déc. | Chaque scénario de la matrice passe ou échoue comme prévu |
| 4. Vidéo et dossier | Vidéo de moins de 5 min, page Devpost, instructions de test, supports portfolio | Romain, textes Claude | 17 → 21 déc. | Soumission envoyée le 21 au soir, avec une journée de marge |

Répartition des rôles :

- **Romain** décide, enregistre la vidéo, crée les comptes et soumet sur Devpost.
- **Claude** écrit le code, le design, les contenus du jeu de données, les textes et les instructions pour Codex.
- **Codex** agit sur l'environnement Atlassian : déploiements, chargement des données, recettes, captures d'écran.

À noter dès maintenant : la dernière recette a trouvé les deux modèles réglés sur `off` en production. Il faut les réactiver avant la recette finale, sinon le juge ne verra aucune proposition.

## Chantier 1 — Dépôt, ménage du code et README

Le dépôt doit présenter un produit fini : une seule branche `main` à jour, sans code de banc d'essai ni journal de développement, et un README de niveau professionnel. Aujourd'hui, `main` a trois semaines de retard, le dépôt compte 12 branches, 25 documents internes dans `docs/`, un journal `PROJECT_STATE.md` de 178 Ko et 23 resolvers dont environ la moitié ne sert qu'aux essais.

### Méthode de tri

On garde ce qui est atteignable depuis le produit livré, et rien d'autre. Le point de départ est ce que l'utilisateur déclenche : les modules du manifeste, les resolvers appelés par la future interface, puis tous les fichiers qu'ils importent. Tout le reste part. Un nettoyage à l'aveugle serait risqué : par exemple, `src/a01/` porte un nom de banc d'essai, mais `run-investigation.mjs` en importe le classement des catalogues.

| Zone | Contenu actuel | Décision |
| --- | --- | --- |
| `src/benchmark/`, resolvers `scan*`, `scanBenchmark*`, `runStagingIntelligence` | Bancs d'essai DSBENCH, capture staging | Supprimer |
| `src/a01/` | Réception catalogue (essai) et classement des catalogues (produit) | Garder le classement, supprimer la réception |
| `src/scan.mjs`, `src/core.mjs` | Analyse M1 d'origine | Garder seulement les validateurs encore utilisés (`validIssueKey`, `validPageId`) |
| Chemin « trial » de staging (`trialConfig`, DSVOL, DSSTG, diagnostics par ticket) | Configuration d'essai par variables | Supprimer : seul le mode installation reste |
| `static/app` : `StagingIntelligence`, `PrivateReviewControls`, `InvestigationPanel` | Outils de développeur | Supprimer ou fondre dans le nouveau design (chantier 2) |
| Noms `RovoTrial*`, `trial-*`, agent `driftsignal-staging-review` | Noms hérités des essais | Renommer en `Review*` (resolvers, fichiers, clés du manifeste) |
| `docs/` (25 fichiers), `PROJECT_STATE.md` | Spécifications et journaux internes | Archiver par un tag, retirer de `main` |
| `scripts/` et `fixtures/` de calibration | Bancs d'essai | Garder seulement les jeux utilisés par les tests conservés, sous `test/fixtures/` |
| Tests liés au code supprimé | Une dizaine de fichiers | Supprimer avec le code ; les autres restent verts |

### Étapes

1. **Archiver.** Poser le tag `archive/development-history` sur `feature/production-mode`, pour garder toute l'histoire consultable.
2. **Cartographier.** Générer le graphe des imports depuis les points d'entrée du manifeste et lister les modules et resolvers inatteignables. Romain valide la liste avant suppression.
3. **Supprimer et renommer** par petits commits, avec la CI verte à chaque étape : bancs d'essai, chemin staging, outils de développeur, puis renommages.
4. **Mettre `main` à jour** par une pull request « Release 1.0 » depuis la branche nettoyée. Romain approuve la fusion.
5. **Supprimer les autres branches** une fois `main` validée et le tag d'archive posé.
6. **Écrire la documentation finale** :
    - `README.md` (plan ci-dessous) ;
    - `docs/ARCHITECTURE.md` (parcours, modules, modèle de confiance) ;
    - `docs/TESTING.md`, qui servira d'instructions pour les juges ;
    - `CHANGELOG.md` (v1.0.0), `LICENSE` et `PRIVACY.md` (existe déjà).
7. **Contrôler.** Tests, build, `forge lint`, contrôle d'éligibilité Runs on Atlassian, puis déploiement production et une recette rapide par Codex.
8. **Publier.** Tag `v1.0.0`, puis passage du dépôt en public si Romain le souhaite pour son portfolio.

### Plan du README

Le README suit le format des projets professionnels : il se lit de haut en bas, du « pourquoi » au « comment ».

1. Titre, phrase d'accroche, badges (CI, Forge, Runs on Atlassian, licence) et une capture animée du parcours.
    1.1 Dépendances de l'application, avec leurs liens, dans le même format que les README professionnels.
2. Le problème : des runbooks qui ne suivent plus les changements de production.
3. Ce que fait DriftSignal, en cinq étapes : changement Jira, découverte des guides, preuves citées, proposition, approbation, vérification de la publication.
4. Modèle de confiance : droits de l'utilisateur, citations exactes, approbation humaine, vérification après publication, isolation entre comptes.
5. Architecture : schéma des modules et du parcours, technologies (Forge, Custom UI React, Forge LLM, KVS, Realtime, Rovo).
6. Installation : lien, scopes demandés et ce qu'ils permettent, approbation du module `llm`.
7. Utilisation : parcours illustré par des captures.
8. Configuration : tableau des variables (modèles, revue, plafond quotidien) et maîtrise des coûts.
9. Tests : commandes, couverture, tests de bout en bout.
10. Limites connues, confidentialité, licence, mention Codegeist 2026.

### Décisions (Romain)

- [x] Licence du dépôt : **tous droits réservés**.
- [x] Dépôt public : **dès maintenant**.
- [x] Règles de validation en français : **supprimées**, la cible est uniquement l'anglais.

Fini quand : `main` est la seule branche active, CI verte, aucun resolver ni fichier sans usage par le produit, README relu par Romain.

## Chantier 2 — Design de l'interface

Le panneau Jira doit ressembler à une fonction native de Jira et se comprendre sans explication. C'est ce que mesure le critère Design de Codegeist : une expérience produit complète et cohérente, pas une preuve de concept. Aujourd'hui, le panneau mélange le parcours utilisateur et des outils de développeur (« Investigation tools », « Engine: B1 », « Rovo trial »), et masque les résultats de la découverte quand aucune correction n'est possible.

### Principes

- **Natif Atlassian.** Couleurs, typographie et espacements viennent des design tokens Atlassian (variables CSS `--ds-*`), avec le thème clair et sombre de Jira. Pas de nouvelle dépendance : `view.theme.enable()` fournit les tokens à l'iframe.
- **Une action principale par état.** Chaque carte de guide affiche un seul bouton principal, adapté à son état.
- **Le résultat d'abord, les preuves ensuite.** Le verdict et le changement proposé sont visibles d'emblée ; les citations et le détail des preuves s'ouvrent à la demande.
- **Langage simple.** Aucun terme interne (trial, B1, staging, engine) dans l'interface.
- **Accessible.** Navigation complète au clavier, focus visible, contrastes conformes, annonces des changements d'état aux lecteurs d'écran.

### Écrans et états à concevoir

| Écran ou état | Ce que voit l'utilisateur | Action principale |
| --- | --- | --- |
| Analyse en cours | Étapes visibles : lecture du ticket, recherche des guides, vérification des passages | Aucune (attente lisible) |
| Récapitulatif du ticket | « 3 guides concernés : 1 à mettre à jour, 1 à jour, 1 en attente de preuve » | Aller au premier guide à traiter |
| Guide à corriger | Passage actuel et proposition côte à côte, mots changés surlignés, consignes conservées, lien vers la page | Approuver la correction |
| Approbation | Fenêtre de confirmation : ce qui est enregistré, et que rien n'est publié automatiquement | Confirmer |
| En attente de publication | Texte approuvé à copier, lien vers l'éditeur Confluence | Vérifier la publication |
| Publication vérifiée | Versions relue et publiée, date | Aucune (état final) |
| Guide à jour | Passage cité qui satisfait déjà le ticket | Confirmer qu'il est à jour |
| Preuve manquante | La question précise à poser, et pourquoi | Copier la question |
| Couverture partielle | Guides non lisibles avec les droits de l'utilisateur, sans en révéler les titres | Aucune |
| Aucun impact, limite journalière, erreur | Message clair et ce qu'on peut faire ensuite | Réessayer, si c'est utile |
| Proposer avec Rovo | Bouton visible sur la carte du guide, ouverture du chat Rovo | Rédiger avec Rovo |

### Étapes

1. **État des lieux.** Codex capture tous les états actuels du panneau, en thème clair et sombre.
2. **Maquettes.** Claude produit les maquettes des écrans ci-dessus, avec deux pistes visuelles. Romain choisit une piste et commente.
3. **Intégration.** Claude réécrit les composants React et la feuille de style, supprime les outils de développeur et retire le module de page Confluence, qui n'affiche qu'un message d'erreur.
4. **Tests.** Les tests de bout en bout s'appuient sur les libellés des boutons : ils sont mis à jour en même temps. Un contrôle d'accessibilité automatique s'ajoute aux tests navigateur.
5. **Recette visuelle.** Codex déploie, capture chaque état en clair et en sombre, et teste au clavier. Claude corrige les écarts.

### Décisions à prendre (Romain)

- [ ] Piste visuelle retenue parmi les deux maquettes.
- [ ] Bouton Rovo visible sur chaque carte, ce qui conditionne la candidature au bonus Agents.

Fini quand : chaque état du tableau existe, s'affiche correctement en clair et en sombre, se pilote au clavier, et ne contient aucun terme interne.

## Chantier 3 — Données de production et recettes finales

Le jeu de données final représente l'exploitation d'une entreprise fictive, avec six services, une quarantaine de pages Confluence et une quinzaine de tickets Jira. Il couvre les douze scénarios ci-dessous, y compris les cas où DriftSignal doit s'abstenir. Les textes sont écrits pour l'occasion, sur le modèle de documents publics : aucun contenu réel n'est copié, et aucune marque réelle n'apparaît.

### Sources d'inspiration

| Source | Ce qu'on en reprend | Licence |
| --- | --- | --- |
| [GitLab runbooks](https://runbooks.gitlab.com/) | Structure d'un runbook par service : vue d'ensemble, alertes, exploitation normale, dépannage, retour arrière | À confirmer ([MIT sur une copie du dépôt](https://gitlab.com/moooy/runbooks/-/blob/master/LICENSE)) |
| [PagerDuty Incident Response](https://github.com/PagerDuty/incident-response-docs) | Rôles d'astreinte, escalade, ton des procédures | [Apache 2.0](https://www.pagerduty.com/?p=27745) |
| [The Public Jira Dataset](https://zenodo.org/records/5901804) | Forme des tickets de changement : champs, liens entre tickets, commentaires (16 Jira publics, 2,7 millions de tickets) | Jeu ouvert ; on n'en reprend que la structure |

### Entreprise et services

Une entreprise de logistique fictive, avec six services :

- passerelle de paiement ;
- service de commandes ;
- synchronisation des stocks (traitement par lots nocturne) ;
- relais de notifications (file de messages) ;
- base PostgreSQL principale et réplique ;
- cache régional.

Chaque service a une page de vue d'ensemble, un runbook de 40 à 80 blocs, une procédure de retour arrière et une page d'astreinte. S'y ajoutent un catalogue de services, deux post-mortems et deux pages obsolètes, qui servent de leurres.

### Matrice des scénarios

| # | Scénario | Résultat attendu |
| --- | --- | --- |
| 1 | Migration d'un point d'accès, guide lié par le service | Corriger |
| 2 | Lot nocturne : heure fixe remplacée par un signal de fin | Corriger, reprise manuelle conservée |
| 3 | Redémarrage après vidage de la file | Corriger |
| 4 | Réglage du cache limité à une région | Corriger, autres régions conservées |
| 5 | Guide aval trouvé seulement par le catalogue | Corriger, route du catalogue affichée |
| 6 | Changement déjà reflété dans le runbook | Maintenir |
| 7 | Changement planifié, pas encore déployé | Demander une preuve |
| 8 | Renommage d'un tableau de bord | Aucun impact |
| 9 | Un ticket, deux guides concernés | Deux décisions indépendantes |
| 10 | Guide restreint, compte sans accès | Couverture partielle, aucune fuite |
| 11 | Leurres : page obsolète, section de retour arrière, service au nom proche | Jamais proposés |
| 12 | Runbook long, ticket avec lien vers une pull request et composant Jira | Corriger |

Les tickets suivent un modèle de changement réaliste : résumé, motivation, environnement, état du déploiement, plan de déploiement, risques, retour arrière, liens. Quatre tickets sans rapport avec la documentation servent de bruit.

### Données pour les juges

Les juges installent l'app sur leur propre site, qui ne contient aucune de ces données. Deux options :

- **Chargement intégré (recommandé).** Une action réservée aux administrateurs remplit un projet Jira et un espace Confluence vides avec le jeu de démonstration, en un clic. Coût : environ une journée et demie, plus des scopes d'écriture affichés à l'installation.
- **Paquet d'import.** Un export d'espace Confluence et un CSV Jira, avec une procédure pas à pas d'une dizaine de minutes. Moins de code, mais plus d'efforts pour le juge.

### Étapes

1. **Rédaction.** Claude écrit les contenus en anglais (pages, tickets, catalogue) sous forme de fichiers dans le dépôt, avec pour chaque scénario la réponse attendue.
2. **Test local.** Ces fichiers deviennent un test automatique : chaque scénario doit donner le résultat attendu avant tout chargement.
3. **Chargement.** Codex crée un projet Jira et un espace Confluence dédiés sur le site de recette, charge le jeu, puis retire les anciennes données OPS de démonstration.
4. **Remise en route.** Réactiver les deux modèles en production et fixer le plafond quotidien pour la recette.
5. **Recette finale.** Codex rejoue les douze scénarios avec le compte ordinaire et le compte restreint, et relève les jetons consommés. Claude corrige les écarts, puis on rejoue.
6. **Gel.** Version figée le 16 au soir. Le plafond quotidien est relevé pour la période de jugement (5 janvier → 3 février).

### Décisions à prendre (Romain)

- [ ] Chargement intégré ou paquet d'import pour les juges.
- [ ] Plafond quotidien pendant le jugement (par exemple 30 appels par site), à fixer après le relevé des jetons.

Fini quand : les douze scénarios passent en production avec les deux comptes, et un site neuf peut être rempli en moins de dix minutes.

## Chantier 4 — Vidéo, Devpost et portfolio

La soumission compte cinq critères, à 20 % chacun : réalisation technique, design, impact potentiel, innovation et présentation ([règlement](https://codegeist2026.devpost.com/)). La présentation se juge sur la vidéo : elle doit montrer le parcours de bout en bout et expliquer le problème, le public visé et pourquoi c'est important. Tout se tourne sur la version gelée en production, puisque l'app installée par le juge doit fonctionner comme dans la vidéo.

### Ce que Devpost exige

- [ ] Lien d'installation, créé par la fonction de partage Forge, et instructions de test (`docs/TESTING.md`).
- [ ] Vidéo publique sur YouTube, de moins de 5 minutes, montrant aussi les fonctions liées au bonus visé.
- [ ] Catégorie : Apps for Software Teams, et bonus Agents si le parcours Rovo est retenu.
- [ ] Explication de l'usage de Forge et des produits Atlassian (Jira, Confluence, Forge LLM, Rovo).
- [ ] Formulaire Devpost entièrement rempli avant le 22 décembre à 21 h, heure de Paris.

### Scénario de la vidéo (cible : 3 min 45)

| Temps | Séquence | À l'écran |
| --- | --- | --- |
| 0:00 → 0:30 | Le problème | Un incident causé par un runbook périmé, mis en scène : la procédure suivie ne correspond plus à la production |
| 0:30 → 0:50 | La promesse | DriftSignal relie chaque changement Jira aux guides Confluence concernés, propose la correction et vérifie la publication |
| 0:50 → 2:30 | Démonstration principale | Ticket du scénario 5 : guide trouvé par le catalogue, proposition, consignes conservées, approbation, publication, vérification |
| 2:30 → 3:00 | Cas où il s'abstient | Changement planifié : question de preuve plutôt qu'une correction inventée ; compte restreint sans fuite |
| 3:00 → 3:20 | Rovo | Rédaction avec l'agent DriftSignal Review, si le bonus est retenu |
| 3:20 → 3:45 | Sous le capot et conclusion | Schéma : droits de l'utilisateur, citations exactes, coûts maîtrisés, Runs on Atlassian |

### Production

1. **Script.** Claude rédige le script en anglais et le texte des sous-titres. Romain le relit à voix haute pour le minuter.
2. **Répétition.** Codex prépare l'état exact de chaque séquence, et le remet à zéro entre deux prises.
3. **Enregistrement.** Romain capture l'écran (1080p, thème clair, zoom navigateur à 125 %) et enregistre la voix. Sous-titres anglais incrustés ou fournis à YouTube.
4. **Montage.** Coupes, zooms sur les zones clés, schéma final, durée inférieure à 4 min 30 pour garder de la marge.
5. **Mise en ligne.** Vidéo publique, titre et description en anglais, lien vers le dépôt.

### Page Devpost

Claude rédige les rubriques habituelles de Devpost, en anglais : Inspiration, What it does, How we built it, Challenges, Accomplishments, What we learned, What's next. On y ajoute un schéma d'architecture, cinq captures (une par étape du parcours), et les résultats de la recette finale par scénario, présentés tels qu'ils sont.

### Portfolio

- **Étude de cas** d'une page : problème, rôle, architecture, modèle de confiance, maîtrise des coûts du modèle, résultats, leçons. Elle met en avant ce qui intéresse un recruteur AI Engineer : garde-fous autour du modèle, évaluation sur jeux de test, coûts maîtrisés.
- **README et dépôt public** (chantier 1), avec la vidéo en tête.
- **Publication LinkedIn** courte avec la vidéo, à diffuser après la soumission.

Fini quand : vidéo en ligne, formulaire Devpost soumis, lien d'installation testé sur un site neuf, étude de cas publiée.

## Calendrier et décisions

Le produit est figé le 16 décembre au soir : avant, on construit et on recette ; après, on ne tourne et n'écrit plus que sur la version figée. La soumission est prévue le 21, pour garder la journée du 22 en marge.

```mermaid
gantt
    title Version figée le 16 décembre, soumission le 21
    dateFormat YYYY-MM-DD
    axisFormat %d/%m
    section Construction
    1 · Dépôt et code           :c1, 2026-12-09, 2026-12-12
    2 · Design                  :c2, 2026-12-10, 2026-12-16
    3 · Données                 :c3, 2026-12-11, 2026-12-15
    Recette finale              :rec, 2026-12-15, 2026-12-16
    Gel de la version           :milestone, gel, 2026-12-16, 0d
    section Soumission
    4 · Vidéo                   :v, 2026-12-17, 2026-12-20
    4 · Devpost et portfolio    :d, 2026-12-19, 2026-12-21
    Soumission                  :milestone, sub, 2026-12-21, 0d
    Date limite, 21 h           :milestone, dl, 2026-12-22, 0d
```

Le design et les données avancent en parallèle du ménage, qui doit être fini le 12 pour ne pas toucher aux mêmes fichiers que la refonte.

Décisions attendues de Romain, par date :

- [x] 9 décembre : liste des suppressions validée, licence du dépôt choisie (licence faite ; liste en attente de validation).
- [ ] 11 décembre : piste visuelle retenue ; chargement intégré ou paquet d'import pour les juges.
- [ ] 12 décembre : bonus Agents visé ou non, après un essai du parcours Rovo en production.
- [ ] 16 décembre : plafond quotidien pour la période de jugement, d'après les jetons mesurés en recette finale.

## Risques et parades

Le risque principal est le temps : le design et la vidéo dépendent d'un produit stable, et il ne reste que 13 jours. La parade est un gel strict le 16 décembre au soir, après lequel seules les corrections bloquantes sont admises.

| Risque | Signe d'alerte | Parade |
| --- | --- | --- |
| Le ménage casse une fonction | CI rouge, ou recette Codex en échec après déploiement | Petits commits, tag d'archive, retour arrière immédiat d'un commit fautif |
| Un scénario du jeu final échoue | Question de preuve inattendue pendant la recette | Corriger la règle si c'est un défaut, sinon reformuler le scénario sans tricher sur le réalisme ; abandonner le scénario s'il n'est pas prêt le 15 |
| Le juge n'a pas de données | Procédure d'import trop longue en répétition | Chargement intégré, ou à défaut procédure testée sur un site neuf |
| Le plafond bloque un juge | Message de limite journalière pendant le jugement | Relever le plafond avant le 5 janvier, d'après la consommation mesurée |
| Modèles désactivés en production | Aucune proposition affichée en recette | Réactiver avant la recette finale, contrôle inclus dans la liste de gel |
| Agent Rovo non fiable | Échec du parcours Rovo en recette | Ne pas viser le bonus, retirer le bouton et la séquence vidéo |
| Modèle retiré pendant le jugement | Annonce de retrait Atlassian | Sonnet 4.6 reste disponible au moins jusqu'au 17 février 2027 ; vérifier la liste des modèles au gel |
| Vidéo trop longue ou confuse | Premier montage au-delà de 4 min 30 | Couper la séquence technique d'abord, garder le parcours de bout en bout |

## Sources

- [Règlement et critères Codegeist 2026](https://codegeist2026.devpost.com/)
- [GitLab runbooks](https://runbooks.gitlab.com/)
- [PagerDuty Incident Response Documentation](https://github.com/PagerDuty/incident-response-docs) et [annonce de la licence Apache 2.0](https://www.pagerduty.com/?p=27745)
- [The Public Jira Dataset (Zenodo)](https://zenodo.org/records/5901804)
