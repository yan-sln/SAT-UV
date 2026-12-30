/**
 * parser.js
 *
 * Construction de la base de faits en mémoire à partir des lignes CSV
 * (déjà parsées par PapaParse côté navigateur, avec header: true, ce qui
 * reproduit csv.DictReader de Python).
 *
 * Particularités gérées :
 * 1. Un "groupe" (TD/TP/Atelier/Activités annexes/...) peut être constitué
 *    de PLUSIEURS créneaux partageant le même (Code, Activité, Lib. créneau).
 *    On agrège donc toutes les lignes correspondantes. Toute activité autre
 *    que "Cours" est traitée comme une activité à choix (une seule à
 *    sélectionner), qu'il s'agisse de TD, TP, Atelier ou d'un futur type
 *    d'activité (ex. "Activités annexes") : on ne maintient plus de liste
 *    figée d'activités reconnues, pour ne jamais en ignorer silencieusement.
 * 2. Certains enseignements proposent PLUSIEURS créneaux de Cours distincts
 *    (ex. MT02, MT03) : plusieurs séances au choix, une seule à suivre.
 *    Dans ce cas, le Cours n'est plus un créneau imposé mais une activité à
 *    choix comme les autres, avec un "Groupe" par Lib. créneau — même règle
 *    d'agrégation que pour TD/TP/Atelier (règle 1) : un groupe de Cours peut
 *    lui-même compter plusieurs séances à suivre ensemble (ex. Cours "1" =
 *    Jeudi ET Lundi). Quand un seul groupe de Cours existe (cas standard,
 *    même s'il compte plusieurs séances), il reste imposé.
 * 3. Un même Lib. créneau de TD/TP listé en semaine A ET en semaine B, au même
 *    horaire, correspond à DEUX places différentes : on suit le TP une semaine
 *    sur deux, soit en A, soit en B. On en fait donc deux groupes au choix.
 *    Exception : les UV de UV_SEANCES_A_ET_B (voir ci-dessous).
 */

// UV dont les heures du catalogue 2026-2027 dépassent ce que permet une séance
// une semaine sur deux (8 séances sur un semestre de 16 semaines). Leurs lignes
// A et B restent à suivre ensemble, par prudence. À revoir à chaque semestre.
const UV_SEANCES_A_ET_B = new Set([
    "BM03", // 64h de TP, séances de 4h : 16 séances, donc toutes les semaines
    "CM11", // 48h de TP, séances de 4h : 12 séances
    "SP11", // 24h de TP, séances de 2h : 12 séances
    "TN23", // 144h de TP, séances de 4h : 36 séances
    "UB09", // 42h de TP, séances de 4h : 10 à 11 séances
]);

// Sépare un groupe "semaine A + semaine B" en deux groupes au choix (règle 3).
// Tout autre groupe (séances à des horaires différents, sans semaine...) est
// rendu tel quel : ses séances sont à suivre ensemble.
function separerSemaines(groupe) {
    if (UV_SEANCES_A_ET_B.has(groupe.code)) return [groupe];
    const horaires = semaine => groupe.creneaux.filter(c => c.semaine === semaine)
        .map(c => `${c.jour}|${c.debut}|${c.fin}`).sort().join(";");
    const horairesA = horaires("A");
    if (!horairesA || horairesA !== horaires("B")) return [groupe];
    if (groupe.creneaux.some(c => c.semaine !== "A" && c.semaine !== "B")) return [groupe];
    return ["A", "B"].map(semaine => {
        const moitie = new Groupe(groupe.code, groupe.activite, groupe.lib, semaine);
        moitie.creneaux = groupe.creneaux.filter(c => c.semaine === semaine);
        return moitie;
    });
}

function parseHeure(hhmm) {
    const [heures, minutes] = hhmm.split(":");
    return parseInt(heures, 10) * 60 + parseInt(minutes, 10);
}

function cleCreneau(l) {
    return `${l["Jour"]}|${l["Heure début"]}|${l["Heure fin"]}|${l["Semaine"]}`;
}

/**
 * Colonne "Spécialité" : liste de branches séparées par des virgules
 * (ex. "GB, GP, GU, IM, TC"), ou vide si non précisé.
 */
function parseBranches(specialiteBrute) {
    if (!specialiteBrute) return [];
    return specialiteBrute.split(",").map(s => s.trim()).filter(Boolean);
}

/**
 * Colonne "Diplomante" : soit une valeur globale ("Oui" / "Non" / vide),
 * soit un détail par branche ("GB: Oui, GP: Oui, ..., TC: Non") quand le
 * statut diffère selon la branche (ex. UV de branche ouverte au tronc
 * commun mais non diplomante pour celui-ci).
 * Retourne null (inconnu), un booléen, ou un objet { brancheEnMinuscules: booléen }.
 */
function parseDiplomante(diplomanteBrute) {
    const texte = (diplomanteBrute || "").trim();
    if (texte === "") return null;
    if (texte === "Oui") return true;
    if (texte === "Non") return false;
    const parBranche = {};
    for (const partie of texte.split(",")) {
        const [brancheBrute, valeurBrute] = partie.split(":");
        if (brancheBrute === undefined || valeurBrute === undefined) continue;
        parBranche[brancheBrute.trim().toLowerCase()] = valeurBrute.trim() === "Oui";
    }
    return Object.keys(parBranche).length > 0 ? parBranche : null;
}

function chargerBaseFromRows(rows) {
    const lignesParCode = new Map();
    for (const ligne of rows) {
        const code = ligne["Code enseig."];
        if (!code) continue;
        if (!lignesParCode.has(code)) lignesParCode.set(code, []);
        lignesParCode.get(code).push(ligne);
    }
    const enseignements = {};
    const codesExclus = [];
    for (const [code, lignes] of lignesParCode.entries()) {
        const groupesParActivite = {};

        // --- Cours : imposé s'il n'y a qu'UN SEUL groupe (Lib. créneau), à choix
        // sinon. Même règle d'agrégation que les autres activités : un groupe de
        // Cours peut compter plusieurs séances à suivre ensemble (ex. Cours "1"
        // = Jeudi ET Lundi) — se fier au nombre de créneaux bruts plutôt qu'au
        // nombre de groupes ferait croire, à tort, que ces séances jumelles sont
        // des alternatives indépendantes (bug corrigé : ça masquait de vrais
        // conflits d'horaire, ex. MT02 vs GE28/DI05).
        const lignesCours = lignes.filter(l => l["Activité"] === "Cours");
        const groupesCoursParLib = {};
        const clesVuesParLib = {};
        for (const l of lignesCours) {
            const lib = l["Lib. créneau"] || "";
            const cle = cleCreneau(l);
            if (!clesVuesParLib[lib]) clesVuesParLib[lib] = new Set();
            if (clesVuesParLib[lib].has(cle)) continue; // dédoublonne les lignes strictement identiques
            clesVuesParLib[lib].add(cle);
            if (!groupesCoursParLib[lib]) groupesCoursParLib[lib] = [];
            groupesCoursParLib[lib].push(new Creneau(l["Jour"], parseHeure(l["Heure début"]), parseHeure(l["Heure fin"]), l["Semaine"], l["salle"]));
        }
        const libsCours = Object.keys(groupesCoursParLib);

        let cours = [];
        if (libsCours.length <= 1) {
            cours = libsCours.length ? groupesCoursParLib[libsCours[0]] : [];
        } else {
            groupesParActivite["Cours"] = {};
            for (const lib of libsCours) {
                const groupe = new Groupe(code, "Cours", lib);
                groupe.creneaux = groupesCoursParLib[lib];
                groupesParActivite["Cours"][lib] = groupe;
            }
        }

        // --- Toute autre activité (TD, TP, Atelier, Activités annexes, ...) : à choix ---
        for (const l of lignes) {
            const activite = l["Activité"];
            if (activite === "Cours") continue;
            const lib = l["Lib. créneau"];
            const creneau = new Creneau(l["Jour"], parseHeure(l["Heure début"]), parseHeure(l["Heure fin"]), l["Semaine"], l["salle"]);
            if (!groupesParActivite[activite]) groupesParActivite[activite] = {};
            if (!groupesParActivite[activite][lib]) {
                groupesParActivite[activite][lib] = new Groupe(code, activite, lib);
            }
            groupesParActivite[activite][lib].creneaux.push(creneau);
        }

        const groupes = {};
        for (const [activite, parLib] of Object.entries(groupesParActivite)) {
            const liste = Object.values(parLib);
            groupes[activite] = activite === "Cours" ? liste : liste.flatMap(separerSemaines);
        }
        const categorie = (lignes[0]["Type UV"] || "").trim();
        const ectsBrut = lignes[0]["ECTS"];
        const ects = ectsBrut !== undefined && ectsBrut !== "" && !isNaN(parseFloat(ectsBrut)) ? parseFloat(ectsBrut) : null;
        const branches = parseBranches(lignes[0]["Spécialité"]);
        const diplomante = parseDiplomante(lignes[0]["Diplomante"]);
        enseignements[code] = new Enseignement(code, cours, groupes, categorie, ects, branches, diplomante);
    }
    codesExclus.sort();
    return { enseignements, codesExclus };
}

async function chargerBase(cheminCsv) {
    // anti-cache : le CSV peut changer sans que le nom de fichier change,
    // contrairement aux scripts JS versionnés via ?v=. On force donc une
    // requête fraîche à chaque chargement (navigateur ET éventuel CDN).
    const separateur = cheminCsv.includes("?") ? "&" : "?";
    const url = `${cheminCsv}${separateur}t=${Date.now()}`;
    const reponse = await fetch(url, { cache: "no-store" });
    if (!reponse.ok) throw new Error(`Impossible de charger ${cheminCsv} (HTTP ${reponse.status})`);
    const texte = await reponse.text();
    const resultat = Papa.parse(texte, { header: true, skipEmptyLines: true });
    return chargerBaseFromRows(resultat.data);
}

function chargerBaseFromText(texteCsv) {
    const resultat = Papa.parse(texteCsv, { header: true, skipEmptyLines: true });
    return chargerBaseFromRows(resultat.data);
}
