# Capture du lot inédit sur Forge staging

Ouvrir le panneau DriftSignal du ticket `DSSTG-22` sur l’installation Jira de staging. Le compte autorisé voit le panneau de capture dédié après activation. Les tickets, guides et droits du lot sont lus dans le fichier synthétique privé `sources.json`. La référence et les annotations restent hors de Forge.

## Configuration

Utiliser Node.js 22, le compte Forge de l’installation de recette et un arbre de travail propre. Vérifier l’identifiant de l’installation Jira staging avec `forge.cmd install list` et l’identifiant Atlassian du compte opérateur avec `forge.cmd whoami` si c’est aussi le compte ouvert dans Jira. Configurer les cinq variables dans l’environnement staging.

| Variable | Valeur |
| --- | --- |
| `DRIFTSIGNAL_INTELLIGENCE_INSTALLATION` | Identifiant de l’installation Jira Forge en staging |
| `DRIFTSIGNAL_INTELLIGENCE_ACTOR` | `accountId` de l’unique opérateur Jira autorisé |
| `DRIFTSIGNAL_INTELLIGENCE_COMMIT` | SHA complet du candidat construit |
| `DRIFTSIGNAL_INTELLIGENCE_DISCOVERY_MODEL` | Modèle de découverte voulu, par exemple `claude-sonnet-4-6` |
| `DRIFTSIGNAL_INTELLIGENCE_REVIEW_MODEL` | Modèle de décision voulu, par exemple `claude-sonnet-4-6` |

Utiliser `forge.cmd variables set -e staging KEY VALUE` pour chacune. Installer les dépendances du dépôt et de `static/app`, exécuter `npm.cmd run build` puis `forge.cmd deploy -e staging`. Le déploiement active les valeurs sur la version publiée. Les modèles de l’application ordinaire ont leurs propres variables. Pour retirer l’accès après le relevé, supprimer `DRIFTSIGNAL_INTELLIGENCE_ACTOR` de staging et redéployer.

## Opération

Dans **Staging intelligence capture**, choisir le fichier original `sources.json`, cliquer sur **Start capture** et garder le panneau ouvert. La capture passe chaque ticket seul au modèle de découverte. Elle rejoue ensuite les recherches et les décisions documentaires sur les seules pages lisibles des vues A et B simulées. La version de Forge, le SHA déclaré et le nom des deux modèles sont dans le relevé. Les observations contiennent les hypothèses décodées, les lectures, les citations, les documents choisis automatiquement et les décisions. Les appels au modèle enregistrent la durée et les compteurs de jetons lorsqu’ils sont fournis. Une panne du modèle est conservée comme observation.

Si le sélecteur de fichier ne s’ouvre pas, utiliser **Paste encoded source**. Cette commande produit le texte à coller à partir du fichier original. Le panneau décompresse le texte et vérifie la même empreinte avant de contacter Forge.

```sh
node -e "process.stdout.write(require('node:zlib').gzipSync(require('node:fs').readFileSync(process.argv[1])).toString('base64'))" sources.json
```

La comparaison `candidate_passages` soumet chaque guide éligible deux fois au même modèle, avec les mêmes extraits, hypothèses revalidées et règles de décision. Le deuxième bras vide uniquement `impact.candidatePassages`. L’ordre alterne suivant le guide et le profil. Si un contrôle arrête la décision avant l’appel au modèle, la capture enregistre le résultat dans les deux bras. Le résultat principal contient les passages transmis. `withoutPassages` contient le résultat du bras sans passages.

Cliquer sur **Download capture JSON**. En cas d’interruption de transport, le bouton **Resume capture** reprend au premier ticket incomplet tant que le panneau reste ouvert. Un relevé partiel exporté porte `complete: false`. Conserver le premier relevé complet en privé. Le rejeu local doit joindre les résultats au corrigé sur les IDs du lot et l’empreinte du corpus, puis vérifier les décisions et les obligations à partir des sources. Le produit actuel émet des hypothèses de recherche à ancrage Jira. Le relevé permet de noter leur contenu explicite et d’identifier les faits qui ne figurent pas dans cette sortie.

Si le téléchargement est inaccessible, ouvrir **Show capture JSON** pendant que le panneau est encore chargé. Le champ en lecture seule contient exactement le même JSON que le téléchargement et se met à jour à mesure que les tickets se terminent.

Les décisions sont des prévisualisations sans stockage. Les profils du corpus ne sont pas des comptes Atlassian. Ce relevé mesure les deux appels au modèle dans Forge et les garde-fous de DriftSignal sur corpus synthétique. Une recette distincte reste nécessaire pour comparer l’index CQL et les permissions réelles Confluence.

## Comparer les résultats

```sh
node scripts/compare-staging-passages.mjs capture.json reference.json
```

Le script vérifie le lot et les paires complètes. Il compte les passages de tête attendus, les propositions qui citent le texte attendu et les prévisualisations acceptées par le moteur. Il fournit les mêmes compteurs pour les paires où les passages candidats modifient effectivement l’entrée du modèle. Pour qualifier les corrections, lire également chaque remplacement et les abstentions à la lumière du corrigé. Vérifier le sens du changement, les obligations à préserver et la justification des corrections hors cible. Le script utilise le corrigé localement après la capture.
