// Petits outils d'affichage partagés par les écrans.
import { echapper } from "./logique.js";

export const e = echapper;

export const ICONES = {
  tv: '<rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8 21h8M12 17v4"/>',
  loupe: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  journal: '<path d="M5 4h12v16H7a2 2 0 0 1-2-2z"/><path d="M17 8h3v10a2 2 0 0 1-2 2M8 8h6M8 12h6M8 16h4"/>',
  cloche: '<path d="M6 17V11a6 6 0 0 1 12 0v6l2 2H4z"/><path d="M10 21h4"/>',
  reglages: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  chevron: '<path d="M6 9l6 6 6-6"/>',
  droite: '<path d="M9 6l6 6-6 6"/>',
  croix: '<path d="M6 6l12 12M18 6L6 18"/>',
  externe: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  oeil: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  non: '<circle cx="12" cy="12" r="9"/><path d="M6 6l12 12"/>',
  filtre: '<path d="M4 5h16l-6 8v6l-4-2v-4z"/>',
  liste: '<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',
};

export function icone(nom, taille = 20) {
  return `<svg width="${taille}" height="${taille}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONES[nom]}</svg>`;
}

/** Crée un élément depuis du HTML. */
export function html(texte) {
  const t = document.createElement("template");
  t.innerHTML = texte.trim();
  return t.content.firstElementChild;
}

/** Feuille du bas (fiche d'un programme, d'un film, d'un article…). */
export function feuille(titre, contenu, { avant = "" } = {}) {
  fermerFeuille();
  const voile = html(`
    <div class="voile" role="dialog" aria-modal="true" aria-label="${e(titre)}">
      <div class="feuille">
        <div class="poignee" aria-hidden="true"></div>
        ${avant}
        <div class="haut"><h2>${e(titre)}</h2><button class="fermer" aria-label="Fermer">${icone("croix")}</button></div>
        <div class="contenu"></div>
      </div>
    </div>`);
  const zone = voile.querySelector(".contenu");
  zone.style.display = "flex";
  zone.style.flexDirection = "column";
  zone.style.gap = "12px";
  if (typeof contenu === "string") zone.innerHTML = contenu; else zone.append(contenu);
  voile.addEventListener("click", (ev) => { if (ev.target === voile || ev.target.closest(".fermer")) fermerFeuille(); });
  document.body.append(voile);
  document.body.style.overflow = "hidden";
  history.pushState({ feuille: true }, "");
  voile.querySelector(".fermer").focus();
  return zone;
}

export function fermerFeuille(depuisHistorique = false) {
  const voile = document.querySelector(".voile");
  if (!voile) return;
  voile.remove();
  document.body.style.overflow = "";
  if (!depuisHistorique && history.state?.feuille) history.back();
}

addEventListener("popstate", () => fermerFeuille(true));
addEventListener("keydown", (ev) => { if (ev.key === "Escape") fermerFeuille(); });

let minuterieToast;
export function toast(message) {
  document.querySelector(".toast")?.remove();
  const t = html(`<div class="toast" role="status">${e(message)}</div>`);
  document.body.append(t);
  clearTimeout(minuterieToast);
  minuterieToast = setTimeout(() => t.remove(), 3200);
}

export function pied(lignes) {
  return `<div class="pied">${lignes.filter(Boolean).map((l) => `<span>${e(l)}</span>`).join("")}</div>`;
}

export function chargement(page, message = "Chargement…") {
  page.innerHTML = `<div class="vide">${e(message)}</div>`;
}

export function erreurDonnees(conteneur, quoi, err) {
  conteneur.innerHTML = `<div class="erreur">Impossible de charger ${e(quoi)} (${e(err.message)}). Vérifiez la connexion. Si le problème dure, la tâche automatique de GitHub a peut-être échoué.</div>`;
}

export function interrupteur(id, coche, libelle) {
  return `<label class="interrupteur"><input type="checkbox" id="${id}" ${coche ? "checked" : ""} aria-label="${e(libelle)}"><span></span></label>`;
}

export function image(src, alt, classe = "affiche") {
  return src ? `<img class="${classe}" src="${e(src)}" alt="${e(alt)}" loading="lazy" decoding="async">` : `<div class="${classe}" aria-hidden="true"></div>`;
}
