# Contrat d’impact documentaire v1

**Statut proposé pour implémentation.** Ce contrat décrit la décision que DriftSignal doit pouvoir expliquer à un opérateur depuis Jira. Il s’applique à une consigne et à un changement délimité. Il réutilise le rapport public d’investigation et le circuit de revue existant. Les noms de champs ci-dessous décrivent le contrat métier.

## Ce que reçoit l’opérateur

En ouvrant un ticket, l’opérateur doit pouvoir répondre à quatre questions. Quelle action le changement affecte-t-il ? Quel passage publié dit quoi faire aujourd’hui ? Que propose DriftSignal de corriger, conserver ou clarifier ? Quelle preuve permettrait de fermer le dossier ?

| Élément | Contenu exigé |
| --- | --- |
| Changement | Clé Jira, révision observée (horodatage), service, environnement, action ou jalon déclaré. Citer le champ, son emplacement et le texte exact. Conserver le périmètre du site, de la tournée ou de l’exécution lorsqu’il conditionne l’action. |
| Passage applicable | Identité du tenant et de la page autorisée, version publiée, chemin de section et citation exacte. Expliquer son rôle opérationnel et son rattachement au changement. En cas de découverte par catalogue, conserver séparément la provenance autorisée de la relation. |
| Impact | Décrire en une phrase quelle action de l’opérateur changerait, pourquoi, et dans quelles conditions. Relier chaque affirmation aux preuves Jira et Confluence qui la justifient. |
| Éléments à préserver | Citer séparément chaque exception, étape de reprise, preuve à joindre ou contrôle consécutif identifié. Pour chacun, garder la section, la version et les conditions d’application. |
| Décision proposée | Une action parmi **corriger**, **maintenir**, **demander**. Pour une correction, montrer le texte actuel et le remplacement proposé. Pour un maintien, citer l’instruction qui satisfait déjà le changement. Pour une question, préciser la preuve nécessaire pour trancher. |
| Couverture et limites | Indiquer le périmètre effectivement examiné et toute limite connue de lecture ou de recherche, selon les informations publiables pour cet utilisateur. Une conclusion locale peut être établie même si le reste de la documentation demeure à examiner. |

## Règles de décision

1. **Corriger** si le changement déclaré et la consigne publiée portent sur la même opération dans le même périmètre, et prescrivent des actions incompatibles. La proposition modifie le plus petit passage nécessaire. Une déclaration Jira de déploiement établit ce que rapporte le ticket. Attester une exécution effective exige une observation attribuable à cette exécution.
2. **Maintenir** si une consigne applicable et versionnée couvre déjà l’action attendue, avec les restrictions pertinentes. Une page trouvée, un titre similaire ou une recherche vide ne suffisent pas à conclure.
3. **Demander** si une ambiguïté empêche la décision. Exemples : deux guides homonymes dont l’autorité reste indéterminée, une consigne limitée à une autre tournée, un départ de batch sans preuve du jalon final. Demander le minimum utile, par exemple la référence publiée applicable ou l’identifiant et la preuve de fin du lot concerné. Une question peut accompagner un constat partiel établi.
4. Une citation historique, retirée, de simulation ou de reprise garde sa portée même si elle est rédigée à l’impératif. Une même page peut contenir une instruction nominale à corriger et une dérogation valide à conserver.

## Application à Agate (DSSTG-7)

Le catalogue DSBMK (page 6750209) mène au guide « Rapprochement de fin de journée » (page 6717441). L’opérateur a pu y lire deux passages :

- **Ledger operator checks** — “Compare the exported totals at 18:10 UTC.”
- **Evidence** — “Attach the exported file ID to the balancing ticket.”

Le catalogue DSSTG (page 7307268) porte le même titre. Son lien vers 7208961 a affiché « Page introuvable » lors de l’observation rapportée. Ces observations portent sur deux pages distinctes. Le message seul ne permet de conclure ni à une suppression ni à une restriction de droits.

**Décision sur les seules observations ci-dessus : demander.** « Quelle est la version publiée du guide applicable à agate-sweep en production, et quel passage du changement fait de Snapshot Finalized le déclencheur du rapprochement ? » Si l’une des deux preuves figure déjà dans le rapport autorisé, ne demander que l’autre. Le compte rendu d’une lecture manuelle ne renseigne pas à lui seul la version dans le dossier.

**Proposition une fois les deux preuves établies : corriger.** Remplacement proposé pour le premier passage : “Wait for Snapshot Finalized before comparing the exported totals.” Conserver à l’identique l’instruction de la section Evidence. C’est une obligation de traçabilité. Elle reste applicable à chaque rapprochement. La publication, sa relecture et la confirmation de l’opérateur constituent des étapes ultérieures.

## Application à deux autres opérations

| Situation | Décision selon les preuves disponibles | Condition à préserver |
| --- | --- | --- |
| Dispatch passe sur une nouvelle route en production | Corriger la route nominale si Jira établit la bascule de cette opération. Demander une preuve supplémentaire avant de proposer le retrait global de V1. | Le retour arrière isolé peut continuer à employer V1 dans son périmètre autorisé. |
| Redémarrage ordonné | Si le changement prescrit l’arrêt des entrées puis l’attente d’une file vide avant redémarrage, comparer chaque précondition et leur ordre au passage publié. Maintenir une procédure qui satisfait déjà ces exigences. | Le contrôle de file après redémarrage reste dans la procédure. |

## Preuves, consentement et clôture

- Forge fournit les passages autorisés pour l’utilisateur courant. Le classement et les hypothèses du modèle orientent la recherche. Pour expliquer une décision, le panneau ne reçoit que des preuves issues de la projection publique. Ne jamais sérialiser le diagnostic de recherche interne dans une carte d’impact.
- Le modèle peut proposer un texte ou une question. Forge vérifie l’identité des sources, les versions, l’accès et les citations utilisées. Une source devenue périmée ou inaccessible impose de réexaminer la proposition. Un refus et une absence doivent produire la même information publique, jusque dans le texte des questions et des ancres.
- L’accord porte sur le texte exact et ses références. Une annulation laisse zéro nouveau brouillon. Une nouvelle tentative de la même sauvegarde conserve un seul brouillon privé pour l’auteur.
- Une proposition acceptée atteste une décision de revue. Pour constater l’alignement après correction, relire la version publiée, vérifier le passage nominal et les éléments à préserver dans les sections applicables, puis recueillir la confirmation humaine. Une ancienne consigne contradictoire encore active dans un tableau maintient le dossier ouvert. Conserver l’identité de la version vérifiée.

## Mesure de fraîcheur

Pour une fenêtre de changements récents et un profil de lecture donnés, prendre comme dénominateur les changements visibles dans ce périmètre, comptés une fois par changement, service et environnement. Afficher la fenêtre, le profil de visibilité et le dénominateur. Les doublons de pages, de recherches ou de décisions ne créent pas de changements supplémentaires.

- **Couverture des décisions** : changements ayant une décision de revue enregistrée / changements visibles. Une demande de preuve enregistrée compte comme décision ouverte.
- **Alignement vérifié** : changements dont les obligations documentaires identifiées ont toutes été vérifiées sur une version publiée avec confirmation humaine / changements visibles. Une obligation ouverte, non vérifiée ou de périmètre incertain empêche de compter le changement comme aligné.
- Exemple illustratif : pour 20 changements visibles, 15 avec décision et 11 alignés, afficher **15/20** et **11/20**. Les quatre décisions restantes demandent encore une résolution ou une vérification ; cinq changements attendent leur première décision. Ces taux décrivent le périmètre examiné.

## Point de raccordement

Partir de la sortie publique de `runInvestigation` et des citations de la revue existante. Porter d’abord dans le panneau une carte lisible comprenant le changement, le passage, l’impact, les éléments à préserver et la décision. Réutiliser le brouillon privé et la vérification de publication pour le suivi. Le premier livrable peut être reçu sur Agate lorsque l’opérateur peut justifier chaque ligne de la carte ou identifier précisément la preuve manquante.
