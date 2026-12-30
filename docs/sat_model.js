/**
 * sat_model.js
 *
 * Construction du problème SAT (variables + clauses CNF) à partir d'un
 * ensemble de codes d'enseignement sélectionnés, et résolution.
 */

function combinations(arr, k) {
    const resultats = [];
    const n = arr.length;
    if (k > n || k <= 0) return resultats;
    const indices = Array.from({ length: k }, (_, i) => i);
    while (true) {
        resultats.push(indices.map(i => arr[i]));
        let i = k - 1;
        while (i >= 0 && indices[i] === i + n - k) i--;
        if (i < 0) break;
        indices[i]++;
        for (let j = i + 1; j < k; j++) indices[j] = indices[j - 1] + 1;
    }
    return resultats;
}

function construireVariables(enseignements, codes) {
    const groupeVersVar = {};
    const varVersGroupe = {};
    let prochaineVar = 1;
    for (const code of codes) {
        const enseignement = enseignements[code];
        for (const [, groupes] of enseignement.activitesAChoix()) {
            for (const groupe of groupes) {
                groupeVersVar[groupe.cle] = prochaineVar;
                varVersGroupe[prochaineVar] = groupe;
                prochaineVar++;
            }
        }
    }
    return { groupeVersVar, varVersGroupe };
}

function fmt(minutes) {
    const h = Math.floor(minutes / 60).toString().padStart(2, "0");
    const m = (minutes % 60).toString().padStart(2, "0");
    return `${h}:${m}`;
}

function conflitEntreCours(enseignements, codes) {
    const creneauxCours = [];
    for (const code of codes) {
        for (const c of enseignements[code].cours) {
            creneauxCours.push([code, c]);
        }
    }
    for (const paire of combinations(creneauxCours, 2)) {
        const [[code1, c1], [code2, c2]] = paire;
        if (c1.chevauche(c2)) {
            return `Conflit entre le Cours de ${code1} (${c1.jour} ${fmt(c1.debut)}-${fmt(c1.fin)}) et le Cours de ${code2} (${c2.jour} ${fmt(c2.debut)}-${fmt(c2.fin)})`;
        }
    }
    return null;
}

function groupeConflitAvec(groupe, creneaux) {
    for (const c1 of groupe.creneaux) {
        for (const c2 of creneaux) {
            if (c1.chevauche(c2)) return true;
        }
    }
    return false;
}

function groupesEnConflit(g1, g2) {
    for (const c1 of g1.creneaux) {
        for (const c2 of g2.creneaux) {
            if (c1.chevauche(c2)) return true;
        }
    }
    return false;
}

function construireClauses(enseignements, codes, groupeVersVar) {
    const clauses = [];
    // Règles 2/3/4 : exactement un groupe par activité à choix.
    for (const code of codes) {
        const enseignement = enseignements[code];
        for (const [, groupes] of enseignement.activitesAChoix()) {
            const vars = groupes.map(g => groupeVersVar[g.cle]);
            clauses.push([...vars]); // au moins un
            for (const [v1, v2] of combinations(vars, 2)) {
                clauses.push([-v1, -v2]); // au plus un
            }
        }
    }
    // Règle 5 : conflits groupe vs cours
    for (const codeCours of codes) {
        const creneauxCours = enseignements[codeCours].cours;
        for (const codeGroupe of codes) {
            const enseignement = enseignements[codeGroupe];
            for (const [, groupes] of enseignement.activitesAChoix()) {
                for (const g of groupes) {
                    if (groupeConflitAvec(g, creneauxCours)) {
                        clauses.push([-groupeVersVar[g.cle]]);
                    }
                }
            }
        }
    }
    // Groupe vs groupe
    let tousGroupes = [];
    for (const code of codes) {
        for (const [, groupes] of enseignements[code].activitesAChoix()) {
            tousGroupes = tousGroupes.concat(groupes);
        }
    }
    for (const [g1, g2] of combinations(tousGroupes, 2)) {
        if (g1.cle === g2.cle) continue;
        if (groupesEnConflit(g1, g2)) {
            clauses.push([-groupeVersVar[g1.cle], -groupeVersVar[g2.cle]]);
        }
    }
    return clauses;
}

// --- Explication des UNSAT dues aux activités à choix (TD/TP/Atelier/...) ---
//
// conflitEntreCours() couvre déjà le cas simple d'un conflit direct entre
// deux Cours imposés. Le cas restant — une sélection UNSAT à cause des
// combinaisons de TD/TP/Atelier — ne produisait jusqu'ici aucun message
// exploitable (le solveur SAT renvoie juste "pas de solution"). Les
// fonctions ci-dessous tentent de reconstruire une explication lisible :
// 1. un sous-ensemble minimal des codes sélectionnés suffisant à expliquer
//    l'UNSAT (on retire les codes superflus) ;
// 2. si possible, une cause précise à l'intérieur de ce sous-ensemble
//    (une activité entière — ex. tous les TD de X — systématiquement
//    incompatible avec le Cours imposé ou avec toutes les options d'une
//    autre activité) ;
// 3. à défaut, au moins le sous-ensemble minimal de codes en cause, plutôt
//    que le message générique précédent qui ne désignait rien.

function estSatisfiable(enseignements, codes) {
    if (conflitEntreCours(enseignements, codes)) return false;
    const { groupeVersVar } = construireVariables(enseignements, codes);
    const clauses = construireClauses(enseignements, codes, groupeVersVar);
    const nbVariables = Object.keys(groupeVersVar).length;
    return resoudre(nbVariables, clauses) !== null;
}

// Retire un par un les codes dont l'absence ne change rien (le reste reste
// UNSAT), jusqu'à ce qu'on ne puisse plus rien retirer sans repasser en SAT.
function coeurUnsat(enseignements, codes) {
    let coeur = codes.slice();
    let changement = true;
    while (changement && coeur.length > 1) {
        changement = false;
        for (const code of coeur) {
            const reste = coeur.filter(c => c !== code);
            if (!estSatisfiable(enseignements, reste)) {
                coeur = reste;
                changement = true;
                break;
            }
        }
    }
    return coeur;
}

function unitesAChoix(enseignements, codes) {
    const unites = [];
    for (const code of codes) {
        for (const [activite, groupes] of enseignements[code].activitesAChoix()) {
            unites.push({ code, activite, groupes });
        }
    }
    return unites;
}

function libelleGroupe(g) {
    return g.activite + (g.lib ? ` ${g.lib}` : "") + (g.semaine ? ` (semaine ${g.semaine})` : "");
}

function libelleCreneau(c) {
    return `${c.jour} ${fmt(c.debut)}-${fmt(c.fin)}`;
}

function premierChevauchement(creneaux1, creneaux2) {
    for (const c1 of creneaux1) {
        for (const c2 of creneaux2) {
            if (c1.chevauche(c2)) return [c1, c2];
        }
    }
    return null;
}

function expliquerUnsat(enseignements, codes) {
    const messageCours = conflitEntreCours(enseignements, codes);
    if (messageCours) return messageCours;

    const coeur = coeurUnsat(enseignements, codes);
    const unites = unitesAChoix(enseignements, coeur);

    // 1) Toutes les options d'une activité à choix entrent en conflit avec
    //    le Cours imposé d'un autre enseignement du coeur.
    for (const u of unites) {
        for (const code2 of coeur) {
            if (code2 === u.code) continue;
            const cr = enseignements[code2].cours;
            if (cr.length === 0) continue;
            if (u.groupes.every(g => groupeConflitAvec(g, cr))) {
                const exemple = premierChevauchement(u.groupes[0].creneaux, cr);
                const detail = exemple
                    ? ` (ex. ${libelleGroupe(u.groupes[0])} de ${u.code} ${libelleCreneau(exemple[0])} chevauche le Cours de ${code2} ${libelleCreneau(exemple[1])})`
                    : "";
                return `Toutes les options de ${u.activite} de ${u.code} sont incompatibles avec le Cours imposé de ${code2}${detail} : retirez l'un des deux.`;
            }
        }
    }

    // 2) Deux activités à choix (même enseignement ou deux enseignements
    //    différents) dont TOUTES les combinaisons d'options se chevauchent.
    for (let i = 0; i < unites.length; i++) {
        for (let j = i + 1; j < unites.length; j++) {
            const u1 = unites[i], u2 = unites[j];
            if (u1.code === u2.code && u1.activite === u2.activite) continue;
            const complet = u1.groupes.every(g1 => u2.groupes.every(g2 => groupesEnConflit(g1, g2)));
            if (complet) {
                const exemple = premierChevauchement(u1.groupes[0].creneaux, u2.groupes[0].creneaux);
                const detail = exemple
                    ? ` (ex. ${libelleGroupe(u1.groupes[0])} de ${u1.code} ${libelleCreneau(exemple[0])} chevauche ${libelleGroupe(u2.groupes[0])} de ${u2.code} ${libelleCreneau(exemple[1])})`
                    : "";
                return `Toutes les options de ${u1.activite} de ${u1.code} sont incompatibles avec toutes les options de ${u2.activite} de ${u2.code}${detail} : retirez l'un des deux.`;
            }
        }
    }

    // 3) Pas d'explication simple à deux éléments (conflit combinatoire
    //    plus complexe) : on nomme au moins le sous-ensemble minimal de
    //    codes responsable.
    if (coeur.length === 1) {
        return `${coeur[0]} est à lui seul insatisfaisable (aucune combinaison de ses activités à choix n'évite les chevauchements) : retirez-le.`;
    }
    return `La combinaison ${coeur.join(", ")} est insatisfiable : aucune combinaison de TD/TP/Atelier ne permet d'éviter tous les chevauchements entre ces enseignements. Retirez l'un d'entre eux.`;
}

function resoudre(nbVariables, clauses) {
    const affectation = {};
    return dpll(clauses, affectation);
}

function dpll(clauses, affectation) {
    const rest = propagerUnitaires(clauses, affectation);
    if (rest === null) return null;
    if (rest.length === 0) return affectation;
    const variable = Math.abs(rest[0][0]);
    for (const val of [true, false]) {
        const nouvelle = { ...affectation, [variable]: val };
        const resultat = dpll(rest, nouvelle);
        if (resultat !== null) return resultat;
    }
    return null;
}

function propagerUnitaires(clauses, affectation) {
    let cur = simplifier(clauses, affectation);
    if (cur === null) return null;
    while (true) {
        const unit = cur.find(c => c.length === 1);
        if (!unit) return cur;
        const lit = unit[0];
        affectation[Math.abs(lit)] = lit > 0;
        cur = simplifier(cur, affectation);
        if (cur === null) return null;
    }
}

function simplifier(clauses, affectation) {
    const res = [];
    for (const clause of clauses) {
        let satisfaite = false;
        const nouvelle = [];
        for (const lit of clause) {
            const v = Math.abs(lit);
            const esper = lit > 0;
            if (Object.prototype.hasOwnProperty.call(affectation, v)) {
                if (affectation[v] === esper) { satisfaite = true; break; }
            } else {
                nouvelle.push(lit);
            }
        }
        if (satisfaite) continue;
        if (nouvelle.length === 0) return null;
        res.push(nouvelle);
    }
    return res;
}
