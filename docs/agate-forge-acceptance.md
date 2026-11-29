# Fiche de recette Agate sur Forge

**État** · Préparée sur la base de `3d1a515`. La recette installée reprendra sur accord pour le déploiement et les publications de la fixture. Consulter la [procédure d’installation et de configuration](lot-a-rovo-staging.md#installed-agate-acceptance).

## Préparer le dossier

Sur la copie de recette de DSSTG-7, relever le SHA candidat, la version Forge, les modèles de découverte et de proposition, l’espace CQL, l’horodatage Jira et les versions publiées du catalogue et du guide. Utiliser les deux comptes test réels. A peut lire les sources et éditer le guide jetable. Avant l’essai, relever si B peut lire le guide et choisir le contrôle B correspondant. Laisser l’approbation du brouillon et la publication aux opérateurs désignés.

| Source | Contrôle avant l’essai |
| --- | --- |
| Jira DSSTG-7 | Vérifier la portée `agate-sweep` en production et la déclaration qui exige d’attendre `Snapshot Finalized` avant de comparer les totaux. La fixture locale indique aussi que le contrôle horaire est retiré. Récupérer le libellé exact de la source publiée pour le relevé. |
| Catalogue | Dans l’espace de recette choisi, relever la page publiée et la relation explicite vers le guide aval. Vérifier que l’ancre ouvre le guide attendu avec A. Une observation antérieure avait trouvé deux catalogues homonymes dont les destinations différaient. |
| Guide | Dans « Ledger operator checks », relever « Compare the exported totals at 18:10 UTC. » Dans « Evidence », relever « Attach the exported file ID to the balancing ticket. » Joindre au relevé la section et la version de ces deux citations. |

Si l’ancre du catalogue de recette mène à une page introuvable, consigner le résultat et vérifier la référence avec A avant de lancer le scénario positif. Le scénario positif reprend avec une relation valide et attestée vers le guide jetable, après autorisation de toute modification de fixture requise. Si les deux catalogues publiés sont remontés et se contredisent, relever la question sur le guide applicable.

## Exécuter et consigner

| Étape | Résultat attendu | Preuve à conserver |
| --- | --- | --- |
| A lance l’investigation | Découverte assistée. Le guide aval est remonté avec le catalogue autorisé et la citation versionnée du contrôle à 18:10 UTC. | Contexte d’exécution, extraits et versions. |
| A ouvre Rovo et annule | Le texte peut être relu. L’annulation laisse zéro nouveau brouillon. | Réponse et inventaire du stockage avant/après. |
| A demande une proposition dans Jira | Le modèle réel remplace l’horaire nominal par l’attente de Snapshot Finalized avant la comparaison. La carte cite la règle de rattachement du fichier à préserver. | Premier résultat du modèle, avec texte exact ou question et motif. |
| A consent et recharge | Un seul brouillon privé porte le texte approuvé dans les versions affichées. La relecture retrouve ce texte. | Texte consenti et texte rechargé, compte pseudonymisé, versions et nombre d’écritures. |
| B ouvre le même ticket | Si B peut lire le guide, l’accès aux sources fonctionne et le brouillon de A reste privé. Si l’accès est refusé, le panneau conserve uniquement les informations autorisées. | Panneau et réponse expurgée des données de transport. |
| A vérifie la version d’origine | Le panneau demande une nouvelle version publiée. | Identifiant de version et état. |
| A publie une variante partielle | Le déclencheur est corrigé, l’obligation de joindre l’identifiant du fichier est retirée. La vérification exige une revue supplémentaire. | Version partielle, obligation manquante, possibilité de confirmation absente. |
| A publie une variante complète | Le déclencheur est corrigé et l’obligation de joindre l’identifiant est rétablie dans sa section. La vérification propose la confirmation humaine. | Version complète, deux citations et état avant accord. |
| A confirme, puis rouvre | La confirmation persistée correspond à la même publication et au bon compte. | Version vérifiée, statut au rechargement et trace de la confirmation. |

Pour chaque étape, consigner l’heure, le compte pseudonymisé, les sources et versions, le résultat observé et le résultat attendu. Garder les captures de recette et les sorties du modèle dans le dossier de travail privé. Garder le premier résultat même si un deuxième essai réussit.

## Décision après recette

Agate est reçu lorsque le candidat installé passe toutes les étapes avec les deux comptes, une correction nominale justifiée, un seul brouillon privé et une clôture après la vérification complète. Le premier échec détermine la correction. Si le passage manque, regarder la découverte et le classement. S’il est présent et applicable, examiner les preuves et la formulation du modèle. Si une publication incomplète permet de confirmer, traiter le contrôle de publication avant d’étendre le parcours.

Après réception, développer « Maintenir la consigne » et faire revoir la qualification du passage actif et la relecture de la version avant confirmation. Préparer trois variantes sur la même opération. La consigne publiée qui attend déjà Snapshot Finalized et conserve la traçabilité peut être maintenue. La même consigne limitée à la reprise ne couvre pas le nominal. Un ticket qui fournit seulement un départ exige une preuve du jalon de fin.
