<p align="center">
  <img src="docs/logo.svg" alt="Logo de SAT-UV">
</p>

<p align="center">
  Teste la compatibilité de tes UVs à l'UTC.
</p>

<p align="center">
  <a href="https://yan-sln.github.io/SAT-UV/">
    <img src="https://img.shields.io/badge/UTC-SAT--UV-0055A4?style=flat-square" alt="SAT-UV">
  </a>
  <img src="https://img.shields.io/badge/JavaScript-Vanilla-F7DF1E?style=flat-square&logo=javascript&logoColor=black" alt="JavaScript">
  <img src="https://img.shields.io/badge/SAT-DPLL-6A5ACD?style=flat-square" alt="Solveur SAT DPLL">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/H%C3%A9bergement-GitHub%20Pages-222222?style=flat-square&logo=github" alt="GitHub Pages">
  <img src="https://img.shields.io/github/last-commit/yan-sln/SAT-UV?style=flat-square&label=Derni%C3%A8re%20mise%20%C3%A0%20jour" alt="Dernière mise à jour">
</p>

# ⚡ Quick Start

### <kbd>[**Accéder à SAT-UV**](https://yan-sln.github.io/SAT-UV/)</kbd>

Un outil pour vérifier la compatibilité de vos UV à l'UTC et construire votre emploi du temps sans finir avec trois cours en même temps.

SAT-UV transforme le choix des UV en problème de satisfiabilité (SAT). Un mini-solveur DPLL, écrit en JavaScript, calcule les combinaisons compatibles directement dans votre navigateur. Pas de backend, pas de données envoyées à un serveur.

Développé avec [@DamDeCaro](https://github.com/DamDeCaro).

## Fonctionnalités

- **Vérification de compatibilité** : savoir si une sélection d'UV possède au moins une combinaison d'emplois du temps sans conflit.
- **Recherche d'UV compatibles** : identifier les UV que vous pouvez ajouter à votre sélection sans créer de conflit.
- **Filtres** : trier les UV par catégorie (CS, TM, TSH), spécialité, caractère diplomant et statut apprenti.
- **Sélection de remplacement** : tester des UV alternatives sans modifier votre sélection principale.
- **Simulateur d'emploi du temps** : choisir ses groupes de TD, TP et ateliers, visualiser les conflits et générer une combinaison valide.
- **Export** : copier ou télécharger vos sélections au format `.txt`.
- **Sauvegarde locale** : retrouver sa sélection principale après avoir fermé ou actualisé la page.

## Utilisation

### 1. Sélectionner ses UV

Recherchez une UV par son nom, puis ajoutez-la à votre sélection.

Les filtres permettent de réduire les résultats :
- **Catégorie** : CS, TM, TSH ou toutes.
- **Spécialités** : TC, GB, GI, GP, GU, IM, Master et edhec.
- **Diplomante** : selon la spécialité sélectionnée.
- **Apprenti** : filtre les UV dont le code commence par AC, AI, AM, LH ou SH.

Les UV sélectionnées apparaissent dans trois colonnes (CS, TM et TSH). Cliquez sur leur code pour accéder à leur fiche sur [UVWeb](https://assos.utc.fr/uvweb) (attention, il faudra cliquer deux fois si vous n'êtes pas connecté·e en amont).

### 2. Vérifier sa sélection

Le statut **SAT / UNSAT** est recalculé automatiquement à chaque ajout ou retrait d'UV.

- **SAT** : au moins une combinaison d'emplois du temps est possible.
- **UNSAT** : aucun emploi du temps ne permet de suivre toutes les UV sélectionnées.

Le compteur ECTS est également actualisé automatiquement.

Deux listes affichent les UV encore compatibles et incompatibles avec votre sélection. Elles permettent de repérer rapidement les enseignements que vous pouvez ajouter.

### 3. Tester des UV de remplacement

Le mode remplacement permet de tester d'autres UV sans toucher à la sélection principale.

Un bouton bascule entre les deux sélections. Les filtres restent communs, mais les UV de remplacement sont affichées séparément et ne comptent pas dans le total ECTS principal.

Le statut SAT / UNSAT prend en compte les deux sélections dès qu'un remplacement est ajouté.

### 4. Construire son emploi du temps

Une fois la sélection principale validée (SAT), le simulateur génère les choix possibles pour chaque activité : TD, TP, atelier et cours à choix.

Il propose :
- Des menus déroulants pour choisir ses groupes.
- Le verrouillage automatique des activités qui n'ont plus qu'une option possible.
- Une grille hebdomadaire avec détection des conflits.
- Un bouton pour générer une combinaison aléatoire valide.
- Un compteur du nombre total d'emplois du temps possibles.

**Attention :** les créneaux utilisés sont provisoires et peuvent être modifiés par l'administration de l'UTC. La validation SAT ne garantit pas non plus une place dans les TD ou TP souhaités.

## Données

Le fonctionnement de SAT-UV repose sur deux fichiers CSV :

- `input.csv` : les enseignements, leurs activités et leurs créneaux horaires.
- `UV_automne.csv` : les catégories, ECTS et informations associées aux UV.

### Catalogue des UV

Les informations sur les catégories et les ECTS proviennent du [catalogue officiel des UV de l'UTC](https://www.utc.fr/documentation/).

Le catalogue 2026-2027 a permis de compléter les données initialement récupérées dans le catalogue 2021. Certaines UV, notamment des UV internationales, de master et d'EDHEC, restent toutefois incomplètement renseignées.

Les UV sans catégorie apparaissent dans les résultats des trois filtres CS, TM et TSH. Elles sont affichées dans la colonne TSH du tableau de sélection, avec une mention indiquant l'absence de catégorie.

Les informations manquantes peuvent être complétées manuellement à partir des sources disponibles sur [Moodle UTC](https://moodle.utc.fr/course/index.php?categoryid=10).

### Emploi du temps

Les créneaux proviennent de l'emploi du temps provisoire publié sur l'[ENT UTC](https://ngapplis.utc.fr/ent4/).

Le fichier PDF utilisé est accessible dans :

`Emploi du temps enseignements > Documents annexes > Creneaux-UV-A26-prov-V2.pdf`

Le script `input/input.py` extrait les activités et leurs créneaux pour produire `input.csv`.

Le fichier contient neuf colonnes produites par le script :

| Colonne | Contenu |
|---|---|
| `Code enseig.` | Code de l'enseignement |
| `Activité` | Cours, TD, TP ou Atelier |
| `Jour` | Jour de la semaine |
| `Heure début` | Début du créneau |
| `Heure fin` | Fin du créneau |
| `Semaine` | Semaine concernée |
| `Lib. créneau` | Identifiant du groupe |
| `Type UV` | CS, TM, TSH ou vide |
| `ECTS` | Nombre de crédits |

Deux colonnes facultatives peuvent être ajoutées manuellement : `Spécialité` et `Diplomante`. Le site les utilise pour les filtres, mais elles ne sont pas nécessaires au solveur.

**Attention à `Lib. créneau` :** chaque séance alternative doit avoir un identifiant distinct au sein d'une même UV et activité. Si plusieurs groupes alternatifs portent le même libellé, le parser les fusionne en un seul groupe. L'outil interprète alors leurs horaires comme des séances cumulatives, ce qui peut rendre une sélection artificiellement incompatible.

Un test de non-régression dans `tests/regression.test.js` vérifie cette condition sur le CSV réel.

## Fonctionnement technique

SAT-UV fonctionne entièrement côté navigateur. Le code est organisé autour de cinq modules principaux.

### Modèle de données

`model.js` définit les trois structures utilisées par le reste du programme :

- **`Creneau`** : un créneau horaire avec un jour, une heure de début, une heure de fin et une semaine (A, B ou les deux).
- **`Groupe`** : une option pour une activité, composée d'un ou plusieurs créneaux.
- **`Enseignement`** : une UV avec ses cours imposés, ses groupes à choisir, sa catégorie, ses ECTS et ses spécialités.

Les créneaux des semaines A et B ne sont pas considérés comme conflictuels entre eux.

### Construction de la base de faits

`parser.js` lit `input.csv` et construit les objets `Enseignement`, `Groupe` et `Creneau`.

Les lignes partageant le même code d'enseignement, la même activité et le même libellé de créneau sont regroupées dans un seul groupe.

Un cas particulier concerne les UV dont les cours possèdent plusieurs créneaux alternatifs. Dans ce cas, le cours devient lui-même une activité à choix, avec des groupes synthétiques (`C1`, `C2`, etc.). Un cours avec un seul créneau reste imposé.

### Solveur SAT

`sat_model.js` transforme une sélection d'UV en problème SAT sous forme normale conjonctive (CNF).

Une variable booléenne est créée pour chaque groupe à choisir. Le solveur doit respecter deux contraintes :

1. Exactement un groupe doit être choisi pour chaque activité à choix.
2. Deux groupes sélectionnés ne doivent jamais avoir de créneaux qui se chevauchent.

Les conflits avec les cours imposés sont également pris en compte :
- Deux cours imposés qui se chevauchent rendent directement la sélection UNSAT.
- Un groupe incompatible avec un cours imposé est interdit.
- Deux groupes incompatibles ne peuvent pas être sélectionnés ensemble.

Le problème est résolu avec un algorithme **DPLL** écrit à la main : propagation unitaire, simplification des clauses et branchement sur les variables restantes.

### Recherche de compatibilité

`search.js` utilise le solveur pour tester une sélection (`testeEnsemble()`) ou rechercher les UV compatibles (`calculerCompatibilites()`).

Pour chaque UV candidate, une nouvelle résolution SAT est effectuée après ajout à la sélection courante.

### Simulateur

`simulateur.js` utilise les mêmes structures et fonctions de détection de conflit que le solveur principal.

Il réduit les options disponibles par itérations successives : lorsqu'une activité ne possède plus qu'un groupe possible, celui-ci est verrouillé. Ses créneaux sont alors pris en compte pour éliminer les options incompatibles des autres activités.

Le simulateur utilise également :
- Un algorithme de backtracking pour générer une combinaison valide.
- Un dénombrement exact des combinaisons possibles, tant que leur nombre reste inférieur à 20 000.

Au-delà de cette limite, le compteur indique que le nombre de combinaisons est trop élevé pour être calculé.

## Choix de conception

- **Pas de backend** : tout le calcul se fait dans le navigateur. GitHub Pages suffit pour héberger l'application et aucune donnée de sélection n'est envoyée à un serveur.
- **DPLL maison** : le problème reste suffisamment petit pour éviter une dépendance à une bibliothèque SAT externe.
- **Simulateur généraliste** : les activités et groupes sont lus directement depuis les objets `Enseignement`, sans traitement spécifique par UV.
- **Architecture modulaire** : les données, le parser, le solveur, la recherche et le simulateur sont séparés dans leurs propres fichiers.
- **Sélection persistante** : seule la sélection principale est sauvegardée dans `localStorage`. Les essais de remplacement restent temporaires.
- **Recherche par autocomplétion** : plus pratique qu'une liste déroulante classique pour les 333 UV actuellement chargées.
- **Chargement sans cache des données** : `input.csv` est récupéré avec `cache: "no-store"` et un paramètre d'URL horodaté. Les fichiers JS et CSS utilisent un suffixe `?v=N` mis à jour lors des modifications.

## Tests

Les tests utilisent le module intégré `node:test` de Node.js. Aucune dépendance externe n'est nécessaire (Node.js 18+).

Depuis le dossier `docs/` :

```bash
npm test
```

La suite couvre :

| Fichier | Tests |
|---|---|
| `model.test.js` | Créneaux et détection des chevauchements |
| `parser.test.js` | Construction de la base de faits |
| `sat_model.test.js` | Clauses CNF et résolution DPLL |
| `search.test.js` | Vérification des sélections et compatibilités |
| `simulateur.test.js` | Cohérence du simulateur avec le solveur SAT |
| `input_py.test.js` | Format et contenu de `input.csv` |
| `regression.test.js` | Non-régression sur les données réelles |
| `index.test.js` | Interface, sélections, export et persistance |

Les tests de régression vérifient notamment que les groupes ne fusionnent pas anormalement plusieurs séances et qu'une combinaison de référence reste satisfiable.

`harness.js` et `dom_stub.js` permettent d'exécuter les fichiers du projet dans un environnement Node.js sans navigateur ni dépendance DOM externe.

## Développement

### Lancer un serveur local

Depuis la racine du dépôt, lancer un serveur HTTP :

```bash
python3 -m http.server 8000
```

Ouvrir ensuite :

```text
http://localhost:8000/docs/index.html
```

Le fichier `input.csv` doit être placé dans `docs/input/input.csv`.

### Lancer les tests

Depuis `docs/` :

```bash
npm test
```

À lancer après chaque modification de `input.csv` ou des fichiers JavaScript.

## À faire

- [ ] Ajouter les compétences associées aux UV (source de données à identifier).
- [ ] Récupérer l'accès à l'API des UV auprès de la DSI.