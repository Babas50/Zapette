// Feuille « Modifier » d'un titre déjà classé : changer de liste, le retirer de sa
// liste, et pour une série la suivre ou ne plus la suivre.
import { LISTES_ORDRE, NOMS_LISTES, basculerMasque, basculerSuivi, listeDe, suivie } from "../etat.js";
import { e, fermerFeuille, feuille, html, icone, toast } from "../ui.js";

export function modifierClassement(item, apres = () => {}) {
  const actuelle = listeDe(item);
  const serie = item.type === "tv";
  const suit = serie && suivie(item.id);
  const ligne = (cle, nom, fin = "") => `<button class="carte" data-choix="${cle}"><span class="corps titre">${e(nom)}</span>${fin}</button>`;
  const contenu = html(`<div class="liste">
    ${LISTES_ORDRE.filter((l) => l !== actuelle).map((l) => ligne(l, NOMS_LISTES[l], icone("droite", 18))).join("")}
    ${actuelle ? ligne("retirer", `Retirer de ${NOMS_LISTES[actuelle]}`, icone("croix", 18)) : ""}
    ${serie ? ligne("suivre", suit ? "Ne plus suivre la série" : "Suivre la série", icone(suit ? "croix" : "cloche", 18)) : ""}
    <p class="note">${e([actuelle ? `Liste actuelle : ${NOMS_LISTES[actuelle]}.` : "Dans aucune liste.", suit ? "Série suivie : la mettre dans une liste ne change pas son suivi." : ""].filter(Boolean).join(" "))}</p>
  </div>`);
  contenu.addEventListener("click", (ev) => {
    const choix = ev.target.closest("[data-choix]")?.dataset.choix;
    if (!choix) return;
    fermerFeuille();
    if (choix === "suivre") toast(basculerSuivi(item) ? `${item.titre} ajoutée à vos séries.` : `${item.titre} n'est plus suivie.`);
    else if (choix === "retirer") { basculerMasque(actuelle, item); toast(`« ${item.titre} » retiré de ${NOMS_LISTES[actuelle]}.`); }
    else { basculerMasque(choix, item); toast(`« ${item.titre} » classé dans ${NOMS_LISTES[choix]}.`); }
    apres();
  });
  feuille(`Modifier « ${item.titre} »`, contenu);
}
