// Onglet « Recherche » : plateformes de streaming, avec les exclusions.
import { basculerMasque, basculerSuivi, config, donnees, local, masques, modifier, preferences, sauverLocal, suivie } from "../etat.js";
import {
  cleItem, dateFr, filtrerCatalogue, GENRES, heureParis, jourParis, libelleEtat, NOMS_GENRES, ORIGINES, PAYS_COURTS, raisonExclusion,
} from "../logique.js";
import { chargement, e, erreurDonnees, feuille, html, icone, image, pied, toast } from "../ui.js";

const PAR_PAGE = 30;

function criteres(catalogue) {
  const c = local.recherche || {};
  const ids = catalogue.plateformes.map((p) => p.id);
  return {
    texte: c.texte || "",
    plateformes: new Set(ids.filter((p) => !(c.plateformes_off || []).includes(p))),
    tous: ids,
    genres: new Set(c.genres || GENRES.filter((g) => g.defaut).map((g) => g.cle)),
    origines: new Set(c.origines || ORIGINES.map((o) => o.cle)),
    type: c.type || "tous",
    tri: c.tri || "populaire",
    revoir: Boolean(c.revoir),
  };
}

function sauverCriteres(c) {
  local.recherche = { ...c, plateformes: undefined, tous: undefined, plateformes_off: c.tous.filter((p) => !c.plateformes.has(p)), genres: [...c.genres], origines: [...c.origines] };
  sauverLocal();
}

function nomPlateforme(catalogue, id) {
  return catalogue.plateformes.find((p) => p.id === id)?.nom || "";
}

export function ligneInfos(item) {
  const genre = (item.genres || []).map((g) => NOMS_GENRES[g]).find(Boolean);
  const pays = (item.pays || []).slice(0, 2).map((p) => PAYS_COURTS[p] || p).join("/");
  return [item.type === "movie" ? "Film" : "Série", genre, pays, item.annee].filter(Boolean).join(" · ");
}

export function ficheTitre(item, catalogue, apres = () => {}) {
  const maintenant = new Date();
  const etat = item.type === "tv" && item.etat ? libelleEtat(item.etat, maintenant) : null;
  const contenu = html(`<div style="display:flex;flex-direction:column;gap:12px">
    <div style="display:flex;gap:14px">
      ${image(item.affiche, `Affiche de ${item.titre}`, "affiche grande")}
      <div class="corps">
        <div class="meta" style="margin:0">${e(ligneInfos(item))}</div>
        ${item.titre_original && item.titre_original !== item.titre ? `<div class="meta">Titre original : ${e(item.titre_original)}</div>` : ""}
        <div class="meta">${item.note ? `Note TMDB ${e(item.note.toFixed(1))}/10` : ""}${item.duree ? ` · ${item.type === "movie" ? "" : "épisodes de "}${e(item.duree)} min` : ""}${item.nb_saisons ? ` · ${e(item.nb_saisons)} saison${item.nb_saisons > 1 ? "s" : ""}` : ""}</div>
        ${etat ? `<div class="etiquettes"><span class="etiquette ${etat.classe}">${e(etat.ligne)}</span></div>` : ""}
        <div class="etiquettes">${(item.plateformes || []).map((p) => `<span class="etiquette">${e(nomPlateforme(catalogue, p))}</span>`).join("")}</div>
      </div>
    </div>
    ${item.resume ? `<p class="resume">${e(item.resume)}</p>` : ""}
    <div class="actions">
      <a class="bouton" href="https://www.themoviedb.org/${item.type}/${item.id}" target="_blank" rel="noopener">${icone("externe", 16)} Fiche TMDB</a>
      ${item.type === "tv" ? `<button class="bouton" data-a="suivre">${icone("cloche", 16)} ${suivie(item.id) ? "Ne plus suivre" : "Suivre la série"}</button>` : ""}
    </div>
    <div class="actions">
      <button class="bouton" data-a="pas_pour_nous">${icone("non", 16)} Pas pour nous</button>
      <button class="bouton" data-a="deja_vus">${icone("oeil", 16)} Déjà vu</button>
    </div>
    <p class="note">Disponibilité en abonnement en France selon JustWatch, via TMDB. Elle peut être en retard de quelques jours.</p>
  </div>`);
  contenu.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-a]");
    if (!b) return;
    if (b.dataset.a === "suivre") {
      const ajoute = basculerSuivi(item.id, item.titre);
      b.innerHTML = `${icone("cloche", 16)} ${ajoute ? "Ne plus suivre" : "Suivre la série"}`;
      toast(ajoute ? `${item.titre} ajoutée à vos séries.` : `${item.titre} n'est plus suivie.`);
    } else {
      const ajoute = basculerMasque(b.dataset.a, item);
      toast(ajoute ? (b.dataset.a === "deja_vus" ? "Classé dans « Déjà vus »." : "Ne sera plus proposé.") : "Remis dans les résultats.");
    }
    apres();
  });
  feuille(item.titre, contenu);
}

export async function recherche(page) {
  chargement(page);
  let catalogue;
  try { catalogue = await donnees("catalogue"); } catch (err) { erreurDonnees(page, "le catalogue des plateformes", err); return; }
  const c = criteres(catalogue);
  let ouvert = null;
  let limite = PAR_PAGE;

  page.innerHTML = `
    <div><h1>Recherche</h1><p class="sous-titre">Plateformes de streaming, en abonnement</p></div>
    <label class="champ">${icone("loupe")}<span class="sr">Rechercher un titre</span>
      <input type="search" placeholder="Un titre de film ou de série" value="${e(c.texte)}" enterkeyhint="search"></label>
    <div class="filtres"></div>
    <div class="pastilles" role="group" aria-label="Type et tri">
      <button class="pastille" data-type="tous">Tout</button>
      <button class="pastille" data-type="movie">Films</button>
      <button class="pastille" data-type="tv">Séries</button>
      <select data-tri aria-label="Trier par" style="min-height:38px;border-radius:999px"><option value="populaire">Populaires</option><option value="note">Mieux notés</option><option value="recent">Plus récents</option></select>
      <button class="pastille" data-revoir>Revoir</button>
    </div>
    <p class="note rappel"></p>
    <div class="resultats liste"></div>
    ${pied([`Catalogue mis à jour le ${dateFr(jourParis(new Date(catalogue.genere_le)))} à ${heureParis(new Date(catalogue.genere_le))}.`, ...catalogue.attribution])}`;

  const filtres = page.querySelector(".filtres");
  const resultats = page.querySelector(".resultats");
  page.querySelector("[data-tri]").value = c.tri;

  const definitions = [
    {
      cle: "plateformes", nom: "Plateformes",
      options: catalogue.plateformes.map((p) => ({ v: p.id, nom: p.nom })),
      ensemble: c.plateformes, ajout: true,
    },
    { cle: "genres", nom: "Genres", options: GENRES.map((g) => ({ v: g.cle, nom: g.nom })), ensemble: c.genres },
    { cle: "origines", nom: "Origine", options: ORIGINES.map((o) => ({ v: o.cle, nom: o.nom })), ensemble: c.origines },
  ];

  function resume(d) {
    if (d.ensemble.size === d.options.length) return "Toutes";
    if (!d.ensemble.size) return "Aucune";
    return d.options.filter((o) => d.ensemble.has(o.v)).map((o) => o.nom).join(", ");
  }

  function dessinerFiltres() {
    filtres.innerHTML = "";
    for (const d of definitions) {
      const bloc = html(`<div class="filtre" data-ouvert="${ouvert === d.cle}">
        <button aria-expanded="${ouvert === d.cle}"><span class="nom">${e(d.nom)}</span><span class="resume">${e(resume(d))}</span>${icone("chevron", 18)}</button>
      </div>`);
      bloc.firstElementChild.addEventListener("click", () => { ouvert = ouvert === d.cle ? null : d.cle; dessinerFiltres(); dessinerResultats(); });
      if (ouvert === d.cle) {
        const cases = html(`<div class="cases"></div>`);
        for (const o of d.options) {
          const l = html(`<label class="case"><input type="checkbox" ${d.ensemble.has(o.v) ? "checked" : ""}> ${e(o.nom)}</label>`);
          l.querySelector("input").addEventListener("change", (ev) => {
            ev.target.checked ? d.ensemble.add(o.v) : d.ensemble.delete(o.v);
            sauverCriteres(c);
            bloc.querySelector(".resume").textContent = resume(d);
            limite = PAR_PAGE;
            dessinerResultats();
          });
          cases.append(l);
        }
        const tout = html(`<div class="actions"><button class="bouton">Tout cocher</button><button class="bouton">Tout décocher</button></div>`);
        tout.children[0].addEventListener("click", () => { d.options.forEach((o) => d.ensemble.add(o.v)); sauverCriteres(c); dessinerFiltres(); dessinerResultats(); });
        tout.children[1].addEventListener("click", () => { d.ensemble.clear(); sauverCriteres(c); dessinerFiltres(); dessinerResultats(); });
        cases.append(tout);
        if (d.ajout) {
          const ajout = html(`<button class="bouton large" style="margin-top:8px">${icone("plus", 16)} Ajouter un service</button>`);
          ajout.addEventListener("click", () => ajouterService(catalogue));
          cases.append(ajout);
        }
        bloc.append(cases);
      }
      filtres.append(bloc);
    }
  }

  function dessinerResultats() {
    for (const b of page.querySelectorAll("[data-type]")) b.setAttribute("aria-pressed", String(b.dataset.type === c.type));
    page.querySelector("[data-revoir]").setAttribute("aria-pressed", String(c.revoir));
    const r = preferences().reglages;
    const exclus = [r.exclure_animation !== false && "animation", r.exclure_jeunesse !== false && "jeunesse", r.exclure_ados !== false && "ados", r.exclure_asiatiques !== false && "séries asiatiques"].filter(Boolean);
    page.querySelector(".rappel").innerHTML = `${exclus.length ? `Exclus d'office : ${e(exclus.join(", "))} (voir Nos goûts).` : ""} TNT et replay : <a href="#/guide">Guide, puis Rechercher</a>.${c.texte ? " La recherche par titre ignore les genres." : ""}`;

    const liste = filtrerCatalogue(catalogue.items, c, r, masques());
    resultats.innerHTML = "";
    if (ouvert) {
      const voir = html(`<button class="bouton plein large">Voir ${liste.length} résultat${liste.length > 1 ? "s" : ""}</button>`);
      voir.addEventListener("click", () => { ouvert = null; dessinerFiltres(); dessinerResultats(); });
      resultats.append(voir);
      return;
    }
    if (!liste.length) {
      const brut = c.texte ? catalogue.items.find((i) => (i.titre || "").toLowerCase().includes(c.texte.toLowerCase())) : null;
      const raison = brut ? raisonExclusion(brut, r) : null;
      resultats.innerHTML = `<div class="vide">Aucun résultat.${raison ? ` « ${e(brut.titre)} » est écarté par vos exclusions (${e(raison)}).` : ""}${c.texte ? " Le catalogue ne contient que les titres en abonnement sur vos plateformes." : ""}</div>`;
      return;
    }
    for (const item of liste.slice(0, limite)) resultats.append(carte(item));
    if (liste.length > limite) {
      const plus = html(`<button class="bouton large">Afficher plus (${liste.length - limite} restants)</button>`);
      plus.addEventListener("click", () => { limite += PAR_PAGE; dessinerResultats(); });
      resultats.append(plus);
    }
  }

  function carte(item) {
    const etat = item.type === "tv" && item.etat ? libelleEtat(item.etat, new Date()) : null;
    const el = html(`<div class="carte" style="align-items:flex-start">
      <button class="sans-style" style="all:unset;cursor:pointer;flex:none" aria-label="Fiche de ${e(item.titre)}">${image(item.affiche, "")}</button>
      <div class="corps">
        <button style="all:unset;cursor:pointer;display:block"><div class="titre">${e(item.titre)}</div>
        <div class="meta">${e(ligneInfos(item))}${item.note ? ` · ${e(item.note.toFixed(1))}` : ""}</div>
        ${etat ? `<div class="meta">${item.nb_saisons ? `${e(item.nb_saisons)} saison${item.nb_saisons > 1 ? "s" : ""} · ` : ""}${e(etat.ligne)}</div>` : ""}</button>
        <div class="etiquettes">${(item.plateformes || []).map((p) => `<span class="etiquette menthe">${e(nomPlateforme(catalogue, p))}</span>`).join("")}</div>
        <div class="actions">
          <button class="bouton" data-a="pas_pour_nous">Pas pour nous</button>
          <button class="bouton" data-a="deja_vus">${c.revoir ? "Remettre" : "Déjà vu"}</button>
        </div>
      </div>
    </div>`);
    el.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-a]");
      if (b) {
        basculerMasque(b.dataset.a, item);
        toast(b.dataset.a === "pas_pour_nous" ? `« ${item.titre} » ne sera plus proposé.` : c.revoir ? "Remis dans les résultats." : `« ${item.titre} » classé dans Déjà vus.`);
        el.remove();
        return;
      }
      if (ev.target.closest("button")) ficheTitre(item, catalogue, dessinerResultats);
    });
    return el;
  }

  for (const b of page.querySelectorAll("[data-type]")) b.addEventListener("click", () => { c.type = b.dataset.type; sauverCriteres(c); limite = PAR_PAGE; dessinerResultats(); });
  page.querySelector("[data-tri]").addEventListener("change", (ev) => { c.tri = ev.target.value; sauverCriteres(c); dessinerResultats(); });
  page.querySelector("[data-revoir]").addEventListener("click", () => { c.revoir = !c.revoir; sauverCriteres(c); dessinerResultats(); });
  let minuterie;
  page.querySelector("input[type=search]").addEventListener("input", (ev) => {
    clearTimeout(minuterie);
    minuterie = setTimeout(() => { c.texte = ev.target.value; sauverCriteres(c); limite = PAR_PAGE; dessinerResultats(); }, 200);
  });

  dessinerFiltres();
  dessinerResultats();
}

async function ajouterService(catalogue) {
  let liste;
  try { liste = (await donnees("fournisseurs")).fournisseurs; } catch { toast("Liste des services indisponible."); return; }
  const deja = new Set(config().plateformes.map((n) => n.toLowerCase()));
  const contenu = html(`<div style="display:flex;flex-direction:column;gap:10px">
    <p class="note">Services connus de TMDB pour la France. Le service choisi apparaît dans la recherche après la prochaine mise à jour du catalogue (quelques minutes si la synchronisation est active, sinon le lendemain).</p>
    <label class="champ">${icone("loupe")}<input type="search" placeholder="Nom du service"></label>
    <div class="cases" style="padding:0"></div></div>`);
  const zone = contenu.querySelector(".cases");
  const dessiner = (filtre = "") => {
    zone.innerHTML = "";
    for (const f of liste.filter((x) => x.nom.toLowerCase().includes(filtre.toLowerCase())).slice(0, 60)) {
      const present = deja.has(f.nom.toLowerCase()) || catalogue.plateformes.some((p) => p.id === f.id);
      const b = html(`<button class="carte" ${present ? "disabled" : ""}><span class="corps">${e(f.nom)}</span>${present ? '<span class="meta">déjà là</span>' : icone("plus", 18)}</button>`);
      b.addEventListener("click", () => {
        modifier("zapette", (cfg) => { if (!cfg.plateformes.includes(f.nom)) cfg.plateformes.push(f.nom); });
        deja.add(f.nom.toLowerCase());
        toast(local.jeton ? `${f.nom} ajouté. Catalogue mis à jour d'ici quelques minutes.` : `${f.nom} ajouté sur ce téléphone. Activez la synchronisation dans Nos goûts pour l'inclure au catalogue.`);
        dessiner(contenu.querySelector("input").value);
      });
      zone.append(b);
    }
  };
  contenu.querySelector("input").addEventListener("input", (ev) => dessiner(ev.target.value));
  dessiner();
  feuille("Ajouter un service", contenu);
}

export { cleItem };
