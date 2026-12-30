const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const { chargerModulesAvecSimulateur, CSV_ACTUEL, CSV_FIGE } = require("./harness");
const { parseCsv } = require("./csv_utils");

function chargerBaseReelle(chemin = CSV_ACTUEL) {
    const ctx = chargerModulesAvecSimulateur();
    const texte = fs.readFileSync(chemin, "utf8");
    const rows = parseCsv(texte);
    return { ctx, ...ctx.chargerBaseFromRows(rows) };
}

// --- Reproduction synthétique du bug trouvé pendant le développement :
// deux éléments "sans choix possible" (ici deux groupes réduits chacun à une
// seule option dès le départ) peuvent se chevaucher entre eux sans jamais
// être confrontés l'un à l'autre, si on ne les revalide pas après coup. ---

function construireEnseignementUnique(ctx, code, jour, debut, fin, activite = "TD", lib = "1") {
    const g = new ctx.Groupe(code, activite, lib);
    g.creneaux.push(new ctx.Creneau(jour, debut, fin, ""));
    return new ctx.Enseignement(code, [], { [activite]: [g] }, "CS", 5);
}

test("RÉGRESSION : deux groupes indépendamment réduits à une seule option qui se chevauchent => détecté comme incohérent", () => {
    const ctx = chargerModulesAvecSimulateur();
    // A : TD unique Mardi 16h30-18h30. B : Atelier unique Mardi 14h30-18h30 (chevauche A).
    ctx.enseignements = {
        A: construireEnseignementUnique(ctx, "A", "Mardi", 16 * 60 + 30, 18 * 60 + 30, "TD"),
        B: construireEnseignementUnique(ctx, "B", "Mardi", 14 * 60 + 30, 18 * 60 + 30, "Atelier"),
    };
    ctx.simConstruireEtat(["A", "B"]);
    assert.equal(ctx.simEtat.simBaseCoherente, false, "les deux groupes fixés se chevauchent, la base doit être jugée incohérente");
    assert.equal(ctx.simTrouverAssignation(false), null, "aucune assignation ne doit être trouvée");
});

test("deux groupes indépendamment fixés mais compatibles => base cohérente, assignation trouvée", () => {
    const ctx = chargerModulesAvecSimulateur();
    ctx.enseignements = {
        A: construireEnseignementUnique(ctx, "A", "Lundi", 8 * 60, 10 * 60, "TD"),
        B: construireEnseignementUnique(ctx, "B", "Mardi", 8 * 60, 10 * 60, "TD"),
    };
    ctx.simConstruireEtat(["A", "B"]);
    assert.equal(ctx.simEtat.simBaseCoherente, true);
    assert.notEqual(ctx.simTrouverAssignation(false), null);
});

// --- Tests sur les vraies données (input.csv) ---

test("simulateur : cohérent avec testeEnsemble sur des combinaisons réelles (échantillon)", () => {
    const { ctx, enseignements } = chargerBaseReelle();
    ctx.enseignements = enseignements;
    const codes = Object.keys(enseignements);
    function randCombo(n) {
        return [...codes].sort(() => Math.random() - 0.5).slice(0, n);
    }
    let testes = 0;
    for (const n of [2, 3, 4, 5, 6]) {
        for (let trial = 0; trial < 40; trial++) {
            const combo = randCombo(n);
            const sat = ctx.testeEnsemble(enseignements, combo).satisfiable;
            ctx.simConstruireEtat(combo);
            const assignation = ctx.simTrouverAssignation(true);
            testes++;
            if (sat) {
                assert.notEqual(assignation, null, `SAT selon testeEnsemble mais le simulateur ne trouve rien : ${combo.join(",")}`);
            } else {
                assert.equal(assignation, null, `UNSAT selon testeEnsemble mais le simulateur trouve une assignation : ${combo.join(",")}`);
            }
            if (assignation) {
                // vérifie que l'assignation trouvée est réellement sans conflit
                const tous = [...ctx.simEtat.simCoursImposes];
                for (const g of assignation) tous.push(...g.creneaux);
                for (let i = 0; i < tous.length; i++) {
                    for (let j = i + 1; j < tous.length; j++) {
                        assert.equal(tous[i].chevauche(tous[j]), false, `conflit résiduel non détecté dans l'assignation pour ${combo.join(",")}`);
                    }
                }
            }
        }
    }
    assert.ok(testes > 0);
});

test("RÉGRESSION : la combinaison CM11 + DI05 + MT02 + HT04 + SC22 est simulable (le simulateur trouve un EDT valide) (données automne)", () => {
    const { ctx, enseignements } = chargerBaseReelle(CSV_FIGE);
    ctx.enseignements = enseignements;
    const codes = ["CM11", "DI05", "MT02", "HT04", "SC22"];
    ctx.simConstruireEtat(codes);
    assert.equal(ctx.simEtat.simBaseCoherente, true);
    const assignation = ctx.simTrouverAssignation(false);
    assert.notEqual(assignation, null);
});

// --- Glisser-déposer ---

test("simRepartirLargeurs : semaine A à gauche, B à droite, même seules ; pleine largeur sinon", () => {
    const ctx = chargerModulesAvecSimulateur();
    const c = (jour, debut, fin, semaine = "") => new ctx.Creneau(jour, debut * 60, fin * 60, semaine);
    const places = (...creneaux) => ctx.simRepartirLargeurs(creneaux).map(p => `${p.gauche}+${p.largeur}`).join(" ");
    assert.equal(places(c("Lundi", 8, 10, "B"), c("Mardi", 8, 10, "A"), c("Jeudi", 8, 10)), "0.5+0.5 0+0.5 0+1");
    assert.equal(places(c("Lundi", 8, 10, "B"), c("Lundi", 8, 12, "A"), c("Lundi", 12, 14)), "0.5+0.5 0+0.5 0+1");
});

test("simRepartirLargeurs : en conflit, aucun créneau n'en recouvre un autre", () => {
    const ctx = chargerModulesAvecSimulateur();
    const c = (debut, fin, semaine = "") => new ctx.Creneau("Lundi", debut * 60, fin * 60, semaine);
    const places = (...creneaux) => ctx.simRepartirLargeurs(creneaux).map(p => `${p.gauche}+${p.largeur}`).join(" ");
    assert.equal(places(c(8, 10), c(8, 12, "A")), "0.5+0.5 0+0.5"); // A reste à gauche
    assert.equal(places(c(8, 10), c(8, 12, "B")), "0+0.5 0.5+0.5"); // B reste à droite
    assert.equal(places(c(8, 10, "A"), c(9, 11, "A"), c(8, 10, "B")), "0+0.25 0.25+0.25 0.5+0.5");
});

test("simDestinations : propose les groupes compatibles, signale l'actuel et les conflits avec les autres choix", () => {
    const ctx = chargerModulesAvecSimulateur();
    const groupe = (code, lib, jour, debut) => {
        const g = new ctx.Groupe(code, "TD", lib);
        g.creneaux.push(new ctx.Creneau(jour, debut * 60, (debut + 2) * 60, ""));
        return g;
    };
    const cours = [new ctx.Creneau("Lundi", 8 * 60, 10 * 60, "")];
    ctx.enseignements = {
        A: new ctx.Enseignement("A", cours, { TD: [groupe("A", "1", "Lundi", 8), groupe("A", "2", "Mardi", 8), groupe("A", "3", "Jeudi", 8)] }, "CS", 5),
        B: new ctx.Enseignement("B", [], { TD: [groupe("B", "1", "Jeudi", 9), groupe("B", "2", "Vendredi", 8)] }, "CS", 5),
    };
    ctx.simConstruireEtat(["A", "B"]);
    const choisis = [
        { code: "A", creneau: cours[0] },
        { cle: "A|TD", code: "A", creneau: ctx.simEtat.simOptionsValides["A|TD"][0].creneaux[0] },
        { cle: "B|TD", code: "B", creneau: ctx.simEtat.simOptionsValides["B|TD"][0].creneaux[0] },
    ];
    const resume = ctx.simDestinations("A|TD", 0, choisis).map(d => [d.groupe.lib, d.actuel, d.conflit]);
    // le groupe 1 chevauche le Cours imposé : il n'est jamais proposé
    assert.deepEqual(JSON.parse(JSON.stringify(resume)), [["2", true, false], ["3", false, true]]);
});

test("semaines A et B : deux choix distincts dans le simulateur, déplaçables l'un vers l'autre (données automne)", () => {
    const { ctx, enseignements } = chargerBaseReelle(CSV_FIGE);
    ctx.enseignements = enseignements;
    ctx.simConstruireEtat(["PS04"]); // un seul groupe de TP, en A et en B
    const options = ctx.simEtat.simOptionsValides["PS04|TP"];
    assert.equal(options.map(g => g.semaine).join(), "A,B");
    assert.ok(ctx.simEtat.simClesLibres.includes("PS04|TP"), "le TP n'est plus fixe : on choisit sa semaine");
    const choisis = [{ cle: "PS04|TP", code: "PS04", creneau: options[0].creneaux[0] },
        { cle: "Z|TP", code: "Z", creneau: options[1].creneaux[0] }]; // la semaine B est déjà prise
    const etats = ctx.simDestinations("PS04|TP", 0, choisis).map(d => `${d.actuel}/${d.conflit}`);
    assert.equal(etats.join(), "true/false,false/true");
});

test("simPlageAffichee : lundi-vendredi jusqu'à 18h30, étendue seulement si un créneau possible le demande", () => {
    const ctx = chargerModulesAvecSimulateur();
    const plage = (cours, ...options) => {
        const groupes = options.map(([jour, debut, fin], i) => {
            const g = new ctx.Groupe("A", "TD", String(i + 1));
            g.creneaux.push(new ctx.Creneau(jour, debut * 60, fin * 60, ""));
            return g;
        });
        const imposes = cours.map(([jour, debut, fin]) => new ctx.Creneau(jour, debut * 60, fin * 60, ""));
        ctx.enseignements = { A: new ctx.Enseignement("A", imposes, groupes.length ? { TD: groupes } : {}, "CS", 5) };
        ctx.simConstruireEtat(["A"]);
        const { jours, fin } = ctx.simPlageAffichee();
        return `${jours.length} jours, ${fin / 60}h`;
    };
    assert.equal(plage([["Lundi", 16.5, 18.5]]), "5 jours, 18.5h");
    assert.equal(plage([["Samedi", 8.5, 12.5]]), "6 jours, 18.5h");
    assert.equal(plage([["Lundi", 18.75, 20.75]]), "5 jours, 21h");
    // option du soir pas encore choisie, mais possible : la grille l'affiche
    assert.equal(plage([], ["Mardi", 8, 10], ["Jeudi", 16.5, 19.5]), "5 jours, 19.5h");
    // option du soir écartée d'office par un Cours imposé : pas d'extension
    assert.equal(plage([["Jeudi", 16.5, 18.5]], ["Mardi", 8, 10], ["Mercredi", 8, 10], ["Jeudi", 16.5, 19.5]), "5 jours, 18.5h");
});
