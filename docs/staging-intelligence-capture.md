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

Cliquer sur **Download capture JSON**. En cas d’interruption de transport, le bouton **Resume capture** reprend au premier ticket incomplet tant que le panneau reste ouvert. Un relevé partiel exporté porte `complete: false`. Conserver le premier relevé complet en privé. Le rejeu local doit joindre les résultats au corrigé sur les IDs du lot et l’empreinte du corpus, puis vérifier les décisions et les obligations à partir des sources. Le produit actuel émet des hypothèses de recherche à ancrage Jira. Le relevé permet de noter leur contenu explicite et d’identifier les faits qui ne figurent pas dans cette sortie.

Les décisions sont des prévisualisations sans stockage. Les profils du corpus ne sont pas des comptes Atlassian. Ce relevé mesure les deux appels au modèle dans Forge et les garde-fous de DriftSignal sur corpus synthétique. Une recette distincte reste nécessaire pour comparer l’index CQL et les permissions réelles Confluence.
