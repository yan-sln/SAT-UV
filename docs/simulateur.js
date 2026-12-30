/**
 * simulateur.js
 *
 * Simulateur d'emploi du temps, généralisé à n'importe quelle sélection
 * valide (contrairement à une maquette figée sur des UV précises).
 *
 * Principe :
 * - Pour chaque UV sélectionnée, le Cours imposé (s'il existe) est fixe.
 * - Chaque activité à choix (TD, TP, Atelier, ou "Cours" quand il est lui
 *   même à choix comme MT02) devient un menu déroulant listant ses Groupe
 *   possibles.
 * - Un groupe qui n'a qu'une seule option, ou qui se retrouve réduit à une
 *   seule option compatible une fois les créneaux imposés/déjà fixés retirés
 *   (point fixe itératif), est affiché comme "fixe" plutôt que comme menu.
 * - Les conflits sont détectés avec les mêmes fonctions que le solveur SAT
 *   principal (groupeConflitAvec / groupesEnConflit / Creneau.chevauche),
 *   pour rester rigoureusement cohérent avec le reste de l'outil.
 *
 * Ce module suppose que model.js et sat_model.js sont déjà chargés (Creneau,
 * Groupe, Enseignement, groupeConflitAvec, groupesEnConflit) et que la
 * variable globale `enseignements` (définie dans index.html) est peuplée.
 */

const SIM_DAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
const SIM_NB_JOURS_DEFAUT = 5; // lundi à vendredi ; le samedi ne s'affiche que si nécessaire
const SIM_DAY_START = 8 * 60, SIM_DAY_END = 18 * 60 + 30; // fin par défaut, repoussée si nécessaire
const SIM_PX_PER_MIN = 0.72;
const SIM_SEUIL_ENUMERATION = 20000; // au-delà, on ne compte plus exactement (trop cher)

// Palette générée dynamiquement (nombre d'UV variable, contrairement à une palette figée).
function simCouleur(index, total) {
    const teinte = Math.round((index * 360) / Math.max(total, 1));
    return `hsl(${teinte}, 42%, 78%)`;
}

function simFmt(min) {
    const h = Math.floor(min / 60), m = min % 60;
    return h + ":" + (m === 0 ? "00" : String(m).padStart(2, "0"));
}

function simLibelleFrequence(semaine) {
    if (semaine === "A") return " (semaine A)";
    if (semaine === "B") return " (semaine B)";
    return "";
}

// --- État interne du simulateur ---
let simCodesActuels = null; // dernière clé de sélection construite (pour ne reconstruire qu'au besoin)
let simCouleurs = {};
let simCles = []; // toutes les clés "code|activite" (imposées ou à choix)
let simClesLibres = []; // clés encore à choix après réduction par point fixe
let simOptionsValides = {}; // clé -> Groupe[] restants
let simGroupeFixe = {}; // clé -> Groupe imposé de fait
let simCoursImposes = []; // Creneau[] toujours présents (Cours imposé de chaque UV)
let simCoursImposesParCode = {}; // code -> Creneau[] (un Cours imposé peut compter plusieurs séances)
let simListeOuverte = false; // liste des créneaux (menus déroulants) dépliée ou non ; gardé quand la sélection change
let simBaseCoherente = true; // false si des éléments sans choix possible (Cours imposés
                              // et/ou groupes réduits à une seule option) se contredisent déjà entre eux

function simMelanger(tableau) {
    const copie = tableau.slice();
    for (let i = copie.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copie[i], copie[j]] = [copie[j], copie[i]];
    }
    return copie;
}

// Construit (ou reconstruit) l'état du simulateur pour un ensemble de codes.
function simConstruireEtat(codes) {
    simCouleurs = {};
    codes.forEach((code, i) => { simCouleurs[code] = simCouleur(i, codes.length); });

    simCles = [];
    simOptionsValides = {};
    simGroupeFixe = {};
    simCoursImposes = [];
    simCoursImposesParCode = {};

    for (const code of codes) {
        const e = enseignements[code];
        if (!e) continue;
        if (e.cours.length > 0) {
            simCoursImposesParCode[code] = e.cours; // un Cours imposé peut compter plusieurs séances (ex. 2×/semaine)
            simCoursImposes.push(...e.cours);
        }
        for (const [activite, groupes] of e.activitesAChoix()) {
            const cle = code + "|" + activite;
            simCles.push(cle);
            simOptionsValides[cle] = groupes.slice();
        }
    }

    // seed : toute clé avec une seule option brute est fixée d'emblée
    for (const cle of simCles) {
        if (simOptionsValides[cle].length === 1) simGroupeFixe[cle] = simOptionsValides[cle][0];
    }

    // point fixe : réduit les options en retirant celles qui entrent en
    // conflit avec le Cours imposé ou avec un groupe déjà fixé ; si une clé
    // se retrouve avec une seule option restante, elle devient fixe à son tour.
    let change = true;
    while (change) {
        change = false;
        const groupesFixes = Object.values(simGroupeFixe);
        for (const cle of simCles) {
            if (simGroupeFixe[cle]) continue;
            const restant = simOptionsValides[cle].filter(option => {
                if (groupeConflitAvec(option, simCoursImposes)) return false;
                for (const g of groupesFixes) {
                    if (g.cle !== option.cle && groupesEnConflit(option, g)) return false;
                }
                return true;
            });
            simOptionsValides[cle] = restant;
            if (restant.length === 1 && !simGroupeFixe[cle]) {
                simGroupeFixe[cle] = restant[0];
                change = true;
            }
        }
    }

    // Validation finale : deux éléments "sans choix possible" (un Cours
    // imposé, ou un groupe réduit à une seule option — que ce soit d'emblée
    // ou après réduction) peuvent malgré tout se contredire entre eux, car
    // rien ne les confronte l'un à l'autre pendant la construction ci-dessus
    // (un groupe fixé d'emblée, par exemple, n'est jamais vérifié contre un
    // autre groupe fixé d'emblée). On revérifie donc TOUT l'ensemble figé
    // (Cours imposés + groupes forcés) par paires, une fois le point fixe
    // stabilisé. En usage normal ça n'arrive pas (le simulateur ne s'active
    // que sur une sélection déjà validée SAT côté bloc 1), mais on le
    // vérifie quand même pour rester correct dans tous les cas.
    simBaseCoherente = true;
    const groupesFixesFinal = Object.values(simGroupeFixe);
    for (let i = 0; i < simCoursImposes.length && simBaseCoherente; i++) {
        for (let j = i + 1; j < simCoursImposes.length; j++) {
            if (simCoursImposes[i].chevauche(simCoursImposes[j])) { simBaseCoherente = false; break; }
        }
    }
    for (let i = 0; i < groupesFixesFinal.length && simBaseCoherente; i++) {
        if (groupeConflitAvec(groupesFixesFinal[i], simCoursImposes)) { simBaseCoherente = false; break; }
        for (let j = i + 1; j < groupesFixesFinal.length; j++) {
            if (groupesEnConflit(groupesFixesFinal[i], groupesFixesFinal[j])) { simBaseCoherente = false; break; }
        }
    }

    simClesLibres = simCles.filter(cle => !simGroupeFixe[cle]);
}

// Recherche une assignation valide (backtracking, avec option d'ordre aléatoire),
// en s'appuyant sur les mêmes fonctions de conflit que le solveur SAT principal.
function simTrouverAssignation(aleatoire) {
    if (!simBaseCoherente) return null;
    const choisis = [];
    function backtrack(i) {
        if (i === simClesLibres.length) return true;
        const cle = simClesLibres[i];
        let options = simOptionsValides[cle];
        if (aleatoire) options = simMelanger(options);
        for (const option of options) {
            if (groupeConflitAvec(option, simCoursImposes)) continue;
            let conflit = false;
            for (const autre of choisis) {
                if (groupesEnConflit(option, autre)) { conflit = true; break; }
            }
            if (conflit) continue;
            choisis.push(option);
            if (backtrack(i + 1)) return true;
            choisis.pop();
        }
        return false;
    }
    return backtrack(0) ? choisis : null;
}

function simIdSelect(cle) {
    return "sim-sel-" + cle.replace(/[^a-zA-Z0-9]/g, "-");
}

function simConstruireControles(conteneur) {
    conteneur.innerHTML = "";
    const codes = Object.keys(simCoursImposesParCode).concat(
        simCles.map(c => c.split("|")[0])
    );
    const codesUniques = Array.from(new Set(codes)).sort();

    for (const code of codesUniques) {
        const bloc = document.createElement("div");
        bloc.className = "sim-uv-bloc";
        let html = `<div class="sim-uv-titre"><span class="sim-dot" style="background:${simCouleurs[code]}"></span>${code}</div>`;

        if (simCoursImposesParCode[code]) {
            const texte = simCoursImposesParCode[code]
                .map(c => `${c.jour} ${simFmt(c.debut)}-${simFmt(c.fin)}${simLibelleFrequence(c.semaine)}`)
                .join(" + ");
            html += `<div class="sim-champ"><label>Cours<span class="sim-tag-fixe">fixe</span></label>`
                + `<div class="sim-info-fixe">${texte}</div></div>`;
        }

        const clesDuCode = simCles.filter(cle => cle.startsWith(code + "|"));
        for (const cle of clesDuCode) {
            const activite = cle.split("|")[1];
            if (simGroupeFixe[cle]) {
                const g = simGroupeFixe[cle];
                const texte = g.creneaux.map(c => `${c.jour} ${simFmt(c.debut)}-${simFmt(c.fin)}${simLibelleFrequence(c.semaine)}`).join(" + ");
                html += `<div class="sim-champ"><label>${activite}<span class="sim-tag-fixe">fixe</span></label>`
                    + `<div class="sim-info-fixe">${texte}</div></div>`;
            } else {
                html += `<div class="sim-champ"><label>${activite}</label><select id="${simIdSelect(cle)}">`;
                simOptionsValides[cle].forEach((g, i) => {
                    const texte = g.creneaux.map(c => `${c.jour} ${simFmt(c.debut)}-${simFmt(c.fin)}${simLibelleFrequence(c.semaine)}`).join(" + ");
                    html += `<option value="${i}">${texte}${g.lib ? " · groupe " + g.lib : ""}</option>`;
                });
                html += `</select></div>`;
            }
        }
        bloc.innerHTML = html;
        conteneur.appendChild(bloc);
    }

    document.getElementById("simBoutonAleatoire").addEventListener("click", () => {
        const assignation = simTrouverAssignation(true);
        if (!assignation) return; // ne devrait pas arriver : la sélection est garantie SAT
        simClesLibres.forEach((cle, i) => {
            const groupe = assignation[i];
            const options = simOptionsValides[cle];
            const idx = options.indexOf(groupe);
            const select = document.getElementById(simIdSelect(cle));
            if (select && idx >= 0) select.value = idx;
        });
        simRendre();
    });

    for (const cle of simClesLibres) {
        const select = document.getElementById(simIdSelect(cle));
        if (select) select.addEventListener("change", simRendre);
    }
}

// Replie ou déplie la liste. Les menus restent dans la page même repliés : ce
// sont eux qui portent les choix lus par simSelectionCourante et le glisser-déposer.
function simAfficherListe(ouverte) {
    simListeOuverte = ouverte;
    document.getElementById("simControles").hidden = !ouverte;
    document.getElementById("simBoutonListe").setAttribute("aria-expanded", String(ouverte));
}

// Jours et heure de fin à afficher : du lundi au vendredi jusqu'à 18h30, étendus
// si un créneau imposé ou encore possible tombe le samedi ou finit plus tard. On
// compte aussi les créneaux possibles non choisis : ainsi on peut y glisser un
// créneau, et la grille ne change pas de taille d'un choix à l'autre.
function simPlageAffichee() {
    const groupes = simCles.flatMap(cle => simGroupeFixe[cle] ? [simGroupeFixe[cle]] : simOptionsValides[cle]);
    const creneaux = simCoursImposes.concat(groupes.flatMap(g => g.creneaux));
    const nbJours = Math.max(SIM_NB_JOURS_DEFAUT, ...creneaux.map(c => SIM_DAYS.indexOf(c.jour) + 1));
    const fin = Math.max(SIM_DAY_END, ...creneaux.map(c => Math.ceil(c.fin / 30) * 30)); // demi-heure supérieure
    return { jours: SIM_DAYS.slice(0, nbJours), fin };
}

function simConstruireSquelette(conteneur) {
    const { jours, fin } = simPlageAffichee();
    const hauteur = (fin - SIM_DAY_START) * SIM_PX_PER_MIN + "px";
    conteneur.innerHTML = "";
    conteneur.style.setProperty("--sim-nb-jours", jours.length);
    conteneur.style.gridTemplateRows = `28px ${hauteur}`;
    conteneur.appendChild(document.createElement("div")); // coin vide
    for (const jour of jours) {
        const entete = document.createElement("div");
        entete.className = "sim-cal-entete";
        entete.textContent = jour;
        conteneur.appendChild(entete);
    }
    const colHeures = document.createElement("div");
    colHeures.className = "sim-col-heures";
    colHeures.style.height = hauteur;
    for (let h = 8; h * 60 <= fin; h++) {
        const lbl = document.createElement("div");
        lbl.className = "sim-heure-label";
        lbl.style.top = (h * 60 - SIM_DAY_START) * SIM_PX_PER_MIN + "px";
        lbl.textContent = h + ":00";
        colHeures.appendChild(lbl);
    }
    conteneur.appendChild(colHeures);
    for (let j = 0; j < jours.length; j++) {
        const col = document.createElement("div");
        col.className = "sim-col-jour";
        col.style.height = hauteur;
        for (let h = 8; h * 60 <= fin; h++) {
            const ligne = document.createElement("div");
            ligne.className = "sim-ligne-heure";
            ligne.style.top = (h * 60 - SIM_DAY_START) * SIM_PX_PER_MIN + "px";
            col.appendChild(ligne);
        }
        conteneur.appendChild(col);
    }
}

function simSelectionCourante() {
    // { code, activite, creneau, groupe|null, fixe: bool }[]
    const choisis = [];
    for (const [code, creneaux] of Object.entries(simCoursImposesParCode)) {
        for (const creneau of creneaux) {
            choisis.push({ code, activite: "Cours", creneau, fixe: true });
        }
    }
    for (const cle of simCles) {
        const [code, activite] = cle.split("|");
        const groupe = simGroupeFixe[cle] || (() => {
            const select = document.getElementById(simIdSelect(cle));
            if (!select) return null;
            return simOptionsValides[cle][parseInt(select.value, 10)];
        })();
        if (!groupe) continue;
        for (const creneau of groupe.creneaux) {
            choisis.push({ cle, code, activite, creneau, fixe: Boolean(simGroupeFixe[cle]) });
        }
    }
    return choisis;
}

// Place chaque créneau dans la largeur de sa journée : la semaine A occupe la
// moitié gauche, la semaine B la moitié droite, et un créneau de toutes les
// semaines toute la largeur. En cas de conflit, les créneaux qui se superposent
// se partagent la place (A à gauche, toutes les semaines au milieu, B à droite)
// pour que chacun reste visible et attrapable.
// Retourne, dans le même ordre, { gauche, largeur } en fractions de la journée.
function simRepartirLargeurs(creneaux) {
    const resultat = creneaux.map(() => ({ gauche: 0, largeur: 1 }));

    function placerPaquet(paquet) {
        // pour chaque type de semaine, autant de voies que de créneaux simultanés
        const fins = { "A": [], "": [], "B": [] };
        const voies = new Map();
        for (const i of paquet) {
            const c = creneaux[i];
            const finsVoies = fins[c.semaine] || fins[""];
            let voie = finsVoies.findIndex(fin => fin <= c.debut);
            if (voie < 0) voie = finsVoies.length;
            finsVoies[voie] = c.fin;
            voies.set(i, voie);
        }
        const nbA = fins["A"].length, nbTout = fins[""].length, nbB = fins["B"].length;
        const total = nbA + nbTout + nbB;
        for (const i of paquet) {
            const semaine = creneaux[i].semaine, voie = voies.get(i);
            if (nbTout === 0) { // rien que des semaines A et B : chacune sa moitié
                const largeur = 0.5 / (semaine === "A" ? nbA : nbB);
                resultat[i] = { gauche: (semaine === "A" ? 0 : 0.5) + voie * largeur, largeur };
            } else {
                const avant = semaine === "A" ? 0 : semaine === "B" ? nbA + nbTout : nbA;
                resultat[i] = { gauche: (avant + voie) / total, largeur: 1 / total };
            }
        }
    }

    for (const jour of SIM_DAYS) {
        const indices = creneaux.map((c, i) => i)
            .filter(i => creneaux[i].jour === jour)
            .sort((a, b) => creneaux[a].debut - creneaux[b].debut || creneaux[a].fin - creneaux[b].fin);
        let paquet = [], finPaquet = -1; // paquet : créneaux qui se superposent de proche en proche
        for (const i of indices) {
            if (creneaux[i].debut >= finPaquet) {
                placerPaquet(paquet);
                paquet = [];
            }
            finPaquet = Math.max(finPaquet, creneaux[i].fin);
            paquet.push(i);
        }
        placerPaquet(paquet);
    }
    return resultat;
}

function simPlacer(div, creneau, { gauche, largeur }) {
    div.style.top = (creneau.debut - SIM_DAY_START) * SIM_PX_PER_MIN + "px";
    div.style.height = Math.max((creneau.fin - creneau.debut) * SIM_PX_PER_MIN - 2, 16) + "px";
    if (largeur < 1) {
        div.className += " sim-etroit";
        div.style.left = `calc(${gauche * 100}% + 2px)`;
        div.style.right = `calc(${(1 - gauche - largeur) * 100}% + 2px)`;
    }
}

// --- Glisser-déposer des créneaux non fixés ---
// Pendant le glissement, tous les groupes possibles de l'activité s'affichent
// dans la grille ; déposer sur l'un d'eux revient à le choisir dans le menu
// déroulant correspondant, qui reste la seule source de vérité.
const SIM_SEUIL_GLISSER = 5; // px avant de considérer un clic souris comme un glissement
const SIM_APPUI_LONG = 250; // ms : au doigt, un appui long distingue glisser et faire défiler
const SIM_BORD_DEFILEMENT = 40; // px : zone de défilement automatique au bord de l'écran

// Groupes possibles pour une clé, avec leur état vis-à-vis des autres créneaux choisis.
function simDestinations(cle, indexActuel, choisis) {
    const autres = choisis.filter(item => item.cle !== cle).map(item => item.creneau);
    return simOptionsValides[cle].map((groupe, index) => ({
        index,
        groupe,
        actuel: index === indexActuel,
        conflit: groupeConflitAvec(groupe, autres),
    }));
}

function simAfficherCibles(calEl, item, destinations) {
    const colonnesJour = Array.from(calEl.querySelectorAll(".sim-col-jour"));
    const seances = destinations.flatMap(d => d.groupe.creneaux.map(creneau => ({ ...d, creneau })));
    const places = simRepartirLargeurs(seances.map(s => s.creneau));
    const cibles = [];
    seances.forEach((s, i) => {
        const col = colonnesJour[SIM_DAYS.indexOf(s.creneau.jour)];
        if (!col) return;
        const el = document.createElement("div");
        el.className = "sim-cible" + (s.actuel ? " sim-cible-actuelle" : "") + (s.conflit ? " sim-cible-conflit" : "");
        simPlacer(el, s.creneau, places[i]);
        el.style.setProperty("--sim-couleur-uv", simCouleurs[item.code]);
        el.innerHTML = `<div class="sim-creneau-titre">${s.groupe.lib ? "Gr. " + s.groupe.lib : item.activite}${s.creneau.semaine ? " · sem. " + s.creneau.semaine : ""}</div>`
            + `<div class="sim-creneau-detail">${simFmt(s.creneau.debut)}-<wbr>${simFmt(s.creneau.fin)}</div>`
            + (s.actuel ? `<div class="sim-creneau-detail">actuel</div>` : s.conflit ? `<div class="sim-creneau-detail">conflit</div>` : "");
        col.appendChild(el);
        cibles.push({ el, index: s.index });
    });
    return cibles;
}

function simCommencerGlisser(evt, div, item) {
    if (evt.button !== 0 || !evt.isPrimary) return;
    const calEl = document.getElementById("simCal");
    const select = document.getElementById(simIdSelect(item.cle));
    if (!calEl || !select) return;

    const tactile = evt.pointerType !== "mouse";
    const idPointeur = evt.pointerId;
    const depart = { x: evt.clientX, y: evt.clientY };
    let position = depart;
    let actif = false, copie = null, decalage = null, cibles = [], survol = null, minuteur = null, image = null;

    function activer() {
        actif = true;
        const rect = div.getBoundingClientRect();
        decalage = { x: depart.x - rect.left, y: depart.y - rect.top };
        copie = div.cloneNode(true);
        copie.className += " sim-copie";
        copie.style.width = rect.width + "px";
        copie.style.height = rect.height + "px";
        document.body.appendChild(copie);
        cibles = simAfficherCibles(calEl, item,
            simDestinations(item.cle, parseInt(select.value, 10), simSelectionCourante()));
        calEl.classList.add("sim-glisser");
        document.body.classList.add("sim-glisser-en-cours");
        suivre();
        image = requestAnimationFrame(defiler);
    }

    // Le groupe visé est celui dont une séance se trouve sous le pointeur.
    function suivre() {
        copie.style.left = position.x - decalage.x + "px";
        copie.style.top = position.y - decalage.y + "px";
        const cible = cibles.find(({ el }) => {
            const r = el.getBoundingClientRect();
            return position.x >= r.left && position.x <= r.right && position.y >= r.top && position.y <= r.bottom;
        });
        survol = cible ? cible.index : null;
        cibles.forEach(c => c.el.classList.toggle("sim-cible-survol", c.index === survol));
    }

    // Fait défiler la page et la grille quand le pointeur approche d'un bord.
    function defiler() {
        const pas = (p, min, max) => p < min + SIM_BORD_DEFILEMENT ? -8 : p > max - SIM_BORD_DEFILEMENT ? 8 : 0;
        const dx = pas(position.x, 0, window.innerWidth), dy = pas(position.y, 0, window.innerHeight);
        const grille = calEl.parentElement, r = grille.getBoundingClientRect();
        const dxGrille = pas(position.x, Math.max(r.left, 0), Math.min(r.right, window.innerWidth));
        if (dx || dy) window.scrollBy(dx, dy);
        if (dxGrille) grille.scrollLeft += dxGrille;
        if (dx || dy || dxGrille) suivre();
        image = requestAnimationFrame(defiler);
    }

    function terminer(deposer) {
        clearTimeout(minuteur);
        cancelAnimationFrame(image);
        window.removeEventListener("pointermove", surMouvement);
        window.removeEventListener("pointerup", surRelache);
        window.removeEventListener("pointercancel", surAnnulation);
        window.removeEventListener("blur", surAnnulation);
        window.removeEventListener("keydown", surTouche);
        div.removeEventListener("touchmove", bloquer);
        div.removeEventListener("contextmenu", bloquer);
        if (!actif) return;
        actif = false;
        copie.remove();
        cibles.forEach(c => c.el.remove());
        calEl.classList.remove("sim-glisser");
        document.body.classList.remove("sim-glisser-en-cours");
        if (deposer && survol !== null && String(survol) !== select.value) {
            select.value = String(survol);
            simRendre();
        }
    }

    function surMouvement(e) {
        if (e.pointerId !== idPointeur) return;
        position = { x: e.clientX, y: e.clientY };
        if (!actif) {
            const distance = Math.hypot(position.x - depart.x, position.y - depart.y);
            if (distance < SIM_SEUIL_GLISSER) return;
            if (tactile) { terminer(false); return; } // le doigt bouge avant l'appui long : défilement normal
            activer();
            return;
        }
        suivre();
    }
    function surRelache(e) {
        if (e.pointerId !== idPointeur) return;
        if (actif) { position = { x: e.clientX, y: e.clientY }; suivre(); }
        terminer(true);
    }
    function surAnnulation(e) {
        if (e.type === "pointercancel" && e.pointerId !== idPointeur) return;
        terminer(false);
    }
    function surTouche(e) { if (e.key === "Escape") terminer(false); }
    function bloquer(e) { if ((actif || e.type === "contextmenu") && e.cancelable) e.preventDefault(); }

    window.addEventListener("pointermove", surMouvement);
    window.addEventListener("pointerup", surRelache);
    window.addEventListener("pointercancel", surAnnulation);
    window.addEventListener("blur", surAnnulation);
    window.addEventListener("keydown", surTouche);
    if (tactile) {
        div.addEventListener("touchmove", bloquer, { passive: false });
        div.addEventListener("contextmenu", bloquer);
        minuteur = setTimeout(activer, SIM_APPUI_LONG);
    }
}

function simRendre() {
    const calEl = document.getElementById("simCal");
    if (!calEl) return;
    const choisis = simSelectionCourante();
    Array.from(calEl.querySelectorAll(".sim-col-jour")).forEach(c => {
        c.querySelectorAll(".sim-creneau").forEach(n => n.remove());
    });

    const conflits = [];
    for (let i = 0; i < choisis.length; i++) {
        for (let j = i + 1; j < choisis.length; j++) {
            if (choisis[i].creneau.chevauche(choisis[j].creneau)) conflits.push([choisis[i], choisis[j]]);
        }
    }
    const enConflit = new Set();
    conflits.forEach(([a, b]) => { enConflit.add(a); enConflit.add(b); });

    const colonnesJour = Array.from(calEl.querySelectorAll(".sim-col-jour"));
    const places = simRepartirLargeurs(choisis.map(item => item.creneau));
    choisis.forEach((item, i) => {
        const idxJour = SIM_DAYS.indexOf(item.creneau.jour);
        if (idxJour < 0) return;
        const col = colonnesJour[idxJour];
        const div = document.createElement("div");
        div.className = "sim-creneau"
            + (enConflit.has(item) ? " sim-conflit" : "")
            + (item.fixe ? " sim-fixe" : "")
            + (item.creneau.fin - item.creneau.debut < 75 ? " sim-court" : "");
        simPlacer(div, item.creneau, places[i]);
        div.style.background = simCouleurs[item.code];
        div.innerHTML = `<div class="sim-creneau-titre">${item.code} · ${item.activite}</div>`
            + `<div class="sim-creneau-detail">${simFmt(item.creneau.debut)}-<wbr>${simFmt(item.creneau.fin)}</div>`
            + (item.creneau.salle ? `<div class="sim-creneau-salle">${item.creneau.salle}</div>` : "")
            + (item.creneau.semaine ? `<div class="sim-creneau-detail">sem. ${item.creneau.semaine}</div>` : "");
        div.title = `${item.code} · ${item.activite} · ${simFmt(item.creneau.debut)}-${simFmt(item.creneau.fin)}${simLibelleFrequence(item.creneau.semaine)}` + (item.creneau.salle ? ` · ${item.creneau.salle}` : "");
        if (!item.fixe) {
            div.className += " sim-deplacable";
            div.title += " · à glisser vers un autre créneau";
            div.addEventListener("pointerdown", evt => simCommencerGlisser(evt, div, item));
        }
        col.appendChild(div);
    });

    const statusBox = document.getElementById("simStatus");
    if (conflits.length === 0) {
        statusBox.innerHTML = `<div class="sim-statut sim-statut-ok">✓ Emploi du temps valide — aucun conflit.</div>`;
    } else {
        const liste = conflits.map(([a, b]) =>
            `<li>${a.code} (${a.activite}, ${a.creneau.jour} ${simFmt(a.creneau.debut)}-${simFmt(a.creneau.fin)}) chevauche ${b.code} (${b.activite}, ${b.creneau.jour} ${simFmt(b.creneau.debut)}-${simFmt(b.creneau.fin)})</li>`
        ).join("");
        statusBox.innerHTML = `<div class="sim-statut sim-statut-bad">✗ ${conflits.length} conflit(s) détecté(s)</div><ul class="sim-liste-conflits">${liste}</ul>`;
    }

    const codesTries = Array.from(new Set(simCles.map(c => c.split("|")[0]).concat(Object.keys(simCoursImposesParCode)))).sort();
    document.getElementById("simLegende").innerHTML = codesTries.map(code =>
        `<span><span class="sim-dot" style="background:${simCouleurs[code]}"></span>${code}</span>`
    ).join("") + `<span>moitié gauche = semaine A</span><span>moitié droite = semaine B</span><span>bordure continue = créneau fixe</span><span><b>bordure pointillée = créneau modifiable, à glisser-déposer</b></span>`;
}

function simMettreAJourCompteur() {
    const compteurEl = document.getElementById("simCompteur");
    if (!compteurEl) return;
    if (!simBaseCoherente) {
        compteurEl.textContent = "0 emploi du temps valide possible (des créneaux sans choix possible se contredisent entre eux).";
        return;
    }
    let taille = 1;
    let tropGrand = false;
    for (const cle of simClesLibres) {
        taille *= simOptionsValides[cle].length;
        if (taille > SIM_SEUIL_ENUMERATION) { tropGrand = true; break; }
    }
    if (simClesLibres.length === 0) {
        compteurEl.textContent = "Un seul emploi du temps possible avec cette sélection (tout est fixe).";
        return;
    }
    if (tropGrand) {
        compteurEl.textContent = "Plus de 20 000 combinaisons possibles avec cette sélection — trop nombreuses pour être comptées exactement, mais vous pouvez en explorer une au hasard.";
        return;
    }
    // dénombrement exact par backtracking (avec vérification de conflit à chaque étape)
    let compte = 0;
    const pile = [];
    function backtrackCompte(i) {
        if (i === simClesLibres.length) { compte++; return; }
        const cle = simClesLibres[i];
        for (const option of simOptionsValides[cle]) {
            if (groupeConflitAvec(option, simCoursImposes)) continue;
            let conflit = false;
            for (const autre of pile) {
                if (groupesEnConflit(option, autre)) { conflit = true; break; }
            }
            if (conflit) continue;
            pile.push(option);
            backtrackCompte(i + 1);
            pile.pop();
        }
    }
    backtrackCompte(0);
    compteurEl.textContent = `${compte} emploi(s) du temps valide(s) possible(s) avec cette sélection.`;
}

// Point d'entrée appelé depuis index.html à chaque recalcul de la sélection principale.
function mettreAJourSimulateur(codes, satisfiable) {
    const conteneur = document.getElementById("simulateurContenu");
    if (!conteneur) return;

    if (!codes || codes.length === 0) {
        simCodesActuels = null;
        conteneur.innerHTML = `<p class="aide">Sélectionnez au moins un enseignement compatible dans le bloc 1 pour activer le simulateur.</p>`;
        return;
    }
    if (!satisfiable) {
        simCodesActuels = null;
        conteneur.innerHTML = `<p class="aide">Votre sélection actuelle est UNSAT (bloc 1) : corrigez-la d'abord pour activer le simulateur.</p>`;
        return;
    }

    const cle = codes.slice().sort().join(",");
    if (cle === simCodesActuels) return; // sélection inchangée : ne rien reconstruire (garde les choix de l'utilisateur·ice)
    simCodesActuels = cle;

    conteneur.innerHTML = `
        <div class="sim-boutons">
            <button type="button" id="simBoutonListe" class="bouton-secondaire" aria-controls="simControles">Liste des créneaux</button>
            <button type="button" id="simBoutonAleatoire">Combinaison aléatoire valide</button>
        </div>
        <div class="sim-layout">
            <div class="sim-controles" id="simControles"></div>
            <div class="sim-grille-conteneur">
                <div class="sim-compteur" id="simCompteur"></div>
                <div class="sim-cal" id="simCal"></div>
                <div class="sim-legende" id="simLegende"></div>
                <div id="simStatus"></div>
            </div>
        </div>`;

    simConstruireEtat(codes);
    simConstruireControles(document.getElementById("simControles"));
    simAfficherListe(simListeOuverte);
    document.getElementById("simBoutonListe").addEventListener("click", () => simAfficherListe(!simListeOuverte));
    simConstruireSquelette(document.getElementById("simCal"));
    simMettreAJourCompteur();
    simRendre();
}
