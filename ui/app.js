/* gpu-booking — interface web.
 *
 * Deux principes, volontairement stricts :
 *  1. aucune règle métier ici (durée maximale, chevauchement, quota, horaire
 *     passé) : la page envoie la demande et affiche la réponse de l'API ;
 *  2. toute date part en ISO 8601 avec fuseau (UTC, suffixe Z) et s'affiche
 *     en heure locale.
 */
'use strict';

const CLE_RESERVATIONS = 'gpu-booking.reservations';
const CLE_UTILISATEUR = 'gpu-booking.utilisateur';
const MAX_RESERVATIONS_MEMORISEES = 12;

const champs = {
  utilisateur: document.getElementById('utilisateur'),
  gpu: document.getElementById('gpu'),
  date: document.getElementById('date'),
  debut: document.getElementById('debut'),
  fin: document.getElementById('fin'),
};

const zones = {
  formulaire: document.getElementById('formulaire'),
  bouton: document.getElementById('bouton-reserver'),
  recapitulatif: document.getElementById('recapitulatif'),
  retour: document.getElementById('zone-retour'),
  liste: document.getElementById('liste-reservations'),
  listeVide: document.getElementById('reservations-vides'),
  formulaireAnnulation: document.getElementById('formulaire-annulation'),
  idReservation: document.getElementById('id-reservation'),
  etatApi: document.getElementById('etat-api'),
  etatApiTexte: document.getElementById('etat-api-texte'),
};

const etat = {
  gpus: [],
  utilisateurs: [],
  reservations: [],
};

/* ------------------------------------------------------------------ outils */

function creer(balise, classe, texte) {
  const noeud = document.createElement(balise);
  if (classe) noeud.className = classe;
  if (texte !== undefined && texte !== null) noeud.textContent = texte;
  return noeud;
}

function vider(noeud) {
  while (noeud.firstChild) noeud.removeChild(noeud.firstChild);
}

function lireStockage(cle, repli) {
  try {
    const brut = window.localStorage.getItem(cle);
    return brut === null ? repli : JSON.parse(brut);
  } catch (erreur) {
    return repli;
  }
}

function ecrireStockage(cle, valeur) {
  try {
    window.localStorage.setItem(cle, JSON.stringify(valeur));
  } catch (erreur) {
    /* navigation privée ou stockage refusé : on continue sans mémoire. */
  }
}

/* ------------------------------------------------------- dates et formats */

const formatJour = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
});
const formatHeure = new Intl.DateTimeFormat('fr-FR', {
  hour: '2-digit', minute: '2-digit',
});

/** Combine un champ date et un champ heure locaux en un instant précis. */
function instant(valeurDate, valeurHeure) {
  if (!valeurDate || !valeurHeure) return null;
  const date = new Date(`${valeurDate}T${valeurHeure}`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function creneauLisible(debutIso, finIso) {
  const debut = new Date(debutIso);
  const fin = new Date(finIso);
  return `${formatJour.format(debut)}, ${formatHeure.format(debut)} – ${formatHeure.format(fin)}`;
}

function dureeLisible(debut, fin) {
  const minutes = Math.round((fin.getTime() - debut.getTime()) / 60000);
  if (minutes <= 0) return null;
  const heures = Math.floor(minutes / 60);
  const reste = minutes % 60;
  if (heures === 0) return `${reste} min`;
  if (reste === 0) return `${heures} h`;
  return `${heures} h ${String(reste).padStart(2, '0')}`;
}

function valeurDateLocale(date) {
  const mois = String(date.getMonth() + 1).padStart(2, '0');
  const jour = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${mois}-${jour}`;
}

function valeurHeureLocale(date) {
  const heures = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${heures}:${minutes}`;
}

/** Proposition de départ : un créneau de 2 h, dans une heure, arrondi au quart. */
function preremplirCreneau() {
  let debut = new Date(Date.now() + 60 * 60 * 1000);
  debut.setSeconds(0, 0);
  debut.setMinutes(Math.ceil(debut.getMinutes() / 15) * 15);
  if (debut.getHours() >= 21) {
    debut = new Date(debut.getTime() + 24 * 60 * 60 * 1000);
    debut.setHours(9, 0, 0, 0);
  }
  const fin = new Date(debut.getTime() + 2 * 60 * 60 * 1000);
  champs.date.value = valeurDateLocale(debut);
  champs.debut.value = valeurHeureLocale(debut);
  champs.fin.value = valeurHeureLocale(fin);
}

/* ----------------------------------------------------------------- réseau */

/** Appelle l'API et renvoie toujours un objet, même en cas de panne réseau. */
async function appelerApi(chemin, options = {}) {
  const entetes = {};
  if (options.utilisateurId) entetes['X-User-Id'] = String(options.utilisateurId);
  if (options.corps) entetes['Content-Type'] = 'application/json';

  try {
    const reponse = await fetch(chemin, {
      method: options.methode || 'GET',
      headers: entetes,
      body: options.corps ? JSON.stringify(options.corps) : undefined,
    });
    let donnees = null;
    try {
      donnees = await reponse.json();
    } catch (erreur) {
      donnees = null;
    }
    return { statut: reponse.status, donnees, reseau: true };
  } catch (erreur) {
    return { statut: 0, donnees: null, reseau: false };
  }
}

/**
 * Le champ `detail` de l'API n'a pas toujours la même forme :
 * une chaîne pour les erreurs métier, une liste d'objets pour les erreurs de
 * validation Pydantic. On ramène les deux à une liste de phrases.
 */
function messagesDeDetail(donnees) {
  const detail = donnees && donnees.detail;
  if (typeof detail === 'string' && detail.trim() !== '') return [detail];
  if (Array.isArray(detail)) {
    return detail.map((entree) => {
      const emplacement = Array.isArray(entree.loc)
        ? entree.loc.filter((part) => part !== 'body').join(' → ')
        : '';
      const message = entree.msg || 'valeur invalide';
      return emplacement ? `${emplacement} : ${message}` : message;
    });
  }
  return [];
}

/* ------------------------------------------------------ rendu des retours */

/**
 * Affiche la réponse de l'API dans la carte « Réponse de l'API ».
 * C'est aussi l'écran de conflit de la maquette 3 (variante « conflit »).
 */
function afficherRetour({ variante, code, titre, message, messages, faits, action, technique }) {
  const bloc = creer('div', `retour retour--${variante || 'neutre'}`);

  const ligneTitre = creer('p', 'retour__titre');
  ligneTitre.appendChild(creer('span', null, titre));
  if (code) ligneTitre.appendChild(creer('span', 'retour__code', `HTTP ${code}`));
  bloc.appendChild(ligneTitre);

  if (message) bloc.appendChild(creer('p', 'retour__message', message));

  if (messages && messages.length > 0) {
    const liste = creer('ul', 'retour__liste');
    messages.forEach((texte) => liste.appendChild(creer('li', null, texte)));
    bloc.appendChild(liste);
  }

  if (faits && faits.length > 0) {
    const definitions = creer('dl', 'retour__faits');
    faits.forEach(([terme, valeur]) => {
      definitions.appendChild(creer('dt', null, terme));
      definitions.appendChild(creer('dd', null, valeur));
    });
    bloc.appendChild(definitions);
  }

  if (action) {
    const bouton = creer('button', 'bouton bouton--discret', action.libelle);
    bouton.type = 'button';
    bouton.addEventListener('click', action.faire);
    bloc.appendChild(bouton);
  }

  if (technique) {
    const repli = creer('details', 'repli');
    repli.appendChild(creer('summary', null, 'Détails techniques'));
    repli.appendChild(creer('pre', null, technique));
    bloc.appendChild(repli);
  }

  vider(zones.retour);
  zones.retour.appendChild(bloc);
}

function technique(requete, reponse) {
  const lignes = [];
  if (requete) lignes.push(`→ ${requete.methode} ${requete.chemin}`);
  if (requete && requete.utilisateurId) lignes.push(`  X-User-Id: ${requete.utilisateurId}`);
  if (requete && requete.corps) lignes.push(`  ${JSON.stringify(requete.corps)}`);
  if (reponse) {
    lignes.push(`← HTTP ${reponse.statut}`);
    if (reponse.donnees !== null) lignes.push(`  ${JSON.stringify(reponse.donnees)}`);
  }
  return lignes.join('\n');
}

/* -------------------------------------------------- réservations mémorisées */

function memoriser(reservation, nomGpu, nomUtilisateur) {
  etat.reservations = [
    {
      id: reservation.id,
      user_id: reservation.user_id,
      user_nom: nomUtilisateur,
      gpu_id: reservation.gpu_id,
      gpu_nom: nomGpu,
      start: reservation.start,
      end: reservation.end,
      status: reservation.status,
    },
    ...etat.reservations.filter((item) => item.id !== reservation.id),
  ].slice(0, MAX_RESERVATIONS_MEMORISEES);
  ecrireStockage(CLE_RESERVATIONS, etat.reservations);
  rendreReservations();
}

function majStatutMemorise(id, statut) {
  etat.reservations = etat.reservations.map((item) =>
    item.id === id ? { ...item, status: statut } : item
  );
  ecrireStockage(CLE_RESERVATIONS, etat.reservations);
  rendreReservations();
}

function rendreReservations() {
  vider(zones.liste);
  const aucune = etat.reservations.length === 0;
  zones.listeVide.hidden = !aucune;
  if (aucune) return;

  etat.reservations.forEach((item) => {
    const ligne = creer('li');

    const texte = creer('div', 'reservation__texte');
    texte.appendChild(creer('div', 'reservation__creneau', creneauLisible(item.start, item.end)));

    const meta = creer('div', 'reservation__meta');
    meta.appendChild(creer('span', null, `${item.gpu_nom || `GPU ${item.gpu_id}`} · ${item.user_nom || `utilisateur ${item.user_id}`} · n° `));
    meta.appendChild(creer('span', 'numero', String(item.id)));
    texte.appendChild(meta);
    ligne.appendChild(texte);

    const droite = creer('div', 'reservation__actions');

    if (item.status === 'CONFIRMED') {
      droite.appendChild(creer('span', 'badge badge--confirmee', 'Confirmée'));
      const bouton = creer('button', 'bouton bouton--discret', 'Annuler');
      bouton.type = 'button';
      bouton.addEventListener('click', () => annuler(item.id, item.user_id));
      droite.appendChild(bouton);
    } else {
      droite.appendChild(creer('span', 'badge badge--annulee', item.status === 'CANCELLED' ? 'Annulée' : item.status));
    }

    ligne.appendChild(droite);
    zones.liste.appendChild(ligne);
  });
}

/* ------------------------------------------------------------ chargements */

async function verifierApi() {
  const reponse = await appelerApi('/health');
  const enLigne = reponse.reseau && reponse.statut === 200;
  zones.etatApi.dataset.etat = enLigne ? 'en-ligne' : 'hors-ligne';
  zones.etatApiTexte.textContent = enLigne ? 'API en ligne' : 'API injoignable';
}

function remplirSelecteur(selecteur, entrees, libelle, valeurChoisie) {
  vider(selecteur);
  entrees.forEach((entree) => {
    const option = creer('option', null, libelle(entree));
    option.value = String(entree.id);
    selecteur.appendChild(option);
  });
  if (valeurChoisie && entrees.some((entree) => String(entree.id) === String(valeurChoisie))) {
    selecteur.value = String(valeurChoisie);
  }
}

function catalogueIndisponible() {
  champs.utilisateur.disabled = true;
  champs.gpu.disabled = true;
  zones.bouton.disabled = true;
  vider(champs.utilisateur);
  vider(champs.gpu);
  champs.utilisateur.appendChild(creer('option', null, 'Indisponible'));
  champs.gpu.appendChild(creer('option', null, 'Indisponible'));
  afficherRetour({
    variante: 'refus',
    titre: 'Catalogue indisponible',
    message:
      "L'API n'a pas pu fournir la liste des GPU et des utilisateurs. " +
      'Vérifiez que la base de données est démarrée, puis rechargez la page.',
  });
}

async function chargerCatalogue() {
  const [utilisateurs, gpus] = await Promise.all([
    appelerApi('/utilisateurs'),
    appelerApi('/gpus'),
  ]);

  const ok = utilisateurs.statut === 200 && gpus.statut === 200
    && Array.isArray(utilisateurs.donnees) && Array.isArray(gpus.donnees)
    && utilisateurs.donnees.length > 0 && gpus.donnees.length > 0;

  if (!ok) {
    catalogueIndisponible();
    return false;
  }

  etat.utilisateurs = utilisateurs.donnees;
  etat.gpus = gpus.donnees;

  remplirSelecteur(
    champs.utilisateur,
    etat.utilisateurs,
    (utilisateur) =>
      utilisateur.role === 'ADMIN'
        ? `${utilisateur.nom} (administrateur) — n° ${utilisateur.id}`
        : `${utilisateur.nom} — n° ${utilisateur.id}`,
    lireStockage(CLE_UTILISATEUR, null)
  );
  remplirSelecteur(champs.gpu, etat.gpus, (gpu) => gpu.nom, null);
  return true;
}

/* --------------------------------------------------------------- recherche */

function utilisateurCourant() {
  const id = Number(champs.utilisateur.value);
  if (!id) return null;
  return etat.utilisateurs.find((utilisateur) => utilisateur.id === id) || { id, nom: `n° ${id}` };
}

function gpuCourant() {
  const id = Number(champs.gpu.value);
  if (!id) return null;
  return etat.gpus.find((gpu) => gpu.id === id) || { id, nom: `GPU ${id}` };
}

/* ------------------------------------------------------------ récapitulatif */

function majRecapitulatif() {
  const debut = instant(champs.date.value, champs.debut.value);
  const fin = instant(champs.date.value, champs.fin.value);
  vider(zones.recapitulatif);

  if (!debut || !fin) {
    zones.recapitulatif.textContent = 'Choisissez une date et un horaire.';
    return;
  }

  const duree = dureeLisible(debut, fin);
  const fort = creer('strong', null, creneauLisible(debut.toISOString(), fin.toISOString()));
  zones.recapitulatif.appendChild(fort);
  zones.recapitulatif.appendChild(
    creer('span', null, duree ? ` · durée ${duree}` : ' · durée non calculable')
  );
  zones.recapitulatif.appendChild(creer('br'));
  zones.recapitulatif.appendChild(
    creer('span', null, `Envoyé en UTC : ${debut.toISOString()} → ${fin.toISOString()}`)
  );
}

/* ------------------------------------------------------- UC02 : réservation */

async function reserver(evenement) {
  evenement.preventDefault();

  const utilisateur = utilisateurCourant();
  const gpu = gpuCourant();
  const debut = instant(champs.date.value, champs.debut.value);
  const fin = instant(champs.date.value, champs.fin.value);

  if (!utilisateur) {
    afficherRetour({ variante: 'neutre', titre: 'Utilisateur manquant', message: 'Choisissez d’abord un utilisateur en haut de la page.' });
    champs.utilisateur.focus();
    return;
  }
  if (!gpu) {
    afficherRetour({ variante: 'neutre', titre: 'GPU manquant', message: 'Choisissez un GPU.' });
    champs.gpu.focus();
    return;
  }
  if (!debut || !fin) {
    afficherRetour({ variante: 'neutre', titre: 'Formulaire incomplet', message: 'Renseignez la date, l’heure de début et l’heure de fin.' });
    (champs.date.value ? champs.debut : champs.date).focus();
    return;
  }

  const corps = { gpu_id: gpu.id, start: debut.toISOString(), end: fin.toISOString() };
  const requete = { methode: 'POST', chemin: '/reservations', utilisateurId: utilisateur.id, corps };

  zones.bouton.disabled = true;
  const libelleInitial = zones.bouton.textContent;
  zones.bouton.textContent = 'Envoi…';

  const reponse = await appelerApi('/reservations', {
    methode: 'POST',
    corps,
    utilisateurId: utilisateur.id,
  });

  zones.bouton.disabled = false;
  zones.bouton.textContent = libelleInitial;

  const creneauDemande = creneauLisible(corps.start, corps.end);
  const detail = messagesDeDetail(reponse.donnees);
  const trace = technique(requete, reponse);

  if (!reponse.reseau) {
    afficherRetour({
      variante: 'refus',
      titre: 'API injoignable',
      message: 'La demande n’a pas pu être envoyée. Vérifiez que l’API est démarrée, puis réessayez.',
      technique: trace,
    });
    verifierApi();
    return;
  }

  if (reponse.statut === 201) {
    const reservation = reponse.donnees;
    memoriser(reservation, gpu.nom, utilisateur.nom);
    afficherRetour({
      variante: 'succes',
      code: 201,
      titre: 'Réservation confirmée',
      faits: [
        ['Créneau', creneauLisible(reservation.start, reservation.end)],
        ['GPU', gpu.nom],
        ['Utilisateur', utilisateur.nom],
        ['Statut', reservation.status],
        ['Identifiant', String(reservation.id)],
      ],
      technique: trace,
    });
    return;
  }

  if (reponse.statut === 409) {
    /* Maquette 3 : écran de conflit. */
    afficherRetour({
      variante: 'conflit',
      code: 409,
      titre: 'Créneau déjà pris',
      message: detail[0] || 'Ce créneau chevauche une réservation existante.',
      faits: [['Créneau demandé', creneauDemande], ['GPU', gpu.nom]],
      action: {
        libelle: 'Modifier l’horaire',
        faire: () => champs.debut.focus(),
      },
      technique: trace,
    });
    return;
  }

  if (reponse.statut === 422) {
    afficherRetour({
      variante: 'refus',
      code: 422,
      titre: 'Demande refusée par l’API',
      message: 'L’API a rejeté ces valeurs :',
      messages: detail.length > 0 ? detail : ['Données invalides.'],
      faits: [['Créneau demandé', creneauDemande]],
      technique: trace,
    });
    return;
  }

  if (reponse.statut === 403) {
    afficherRetour({
      variante: 'refus',
      code: 403,
      titre: 'Demande interdite',
      message: detail[0] || 'L’API a refusé cette demande pour cet utilisateur.',
      technique: trace,
    });
    return;
  }

  if (reponse.statut === 404) {
    afficherRetour({
      variante: 'refus',
      code: 404,
      titre: 'Ressource introuvable',
      message: detail[0] || 'L’API ne trouve pas la ressource visée.',
      technique: trace,
    });
    return;
  }

  afficherRetour({
    variante: 'refus',
    code: reponse.statut,
    titre: 'Réponse inattendue de l’API',
    messages: detail,
    technique: trace,
  });
}

/* -------------------------------------------------------- UC03 : annulation */

async function annuler(id, utilisateurIdSouhaite) {
  const utilisateur = utilisateurCourant();
  if (!utilisateur) {
    afficherRetour({ variante: 'neutre', titre: 'Utilisateur manquant', message: 'Choisissez un utilisateur avant d’annuler.' });
    champs.utilisateur.focus();
    return;
  }

  const chemin = `/reservations/${id}/cancel`;
  const requete = { methode: 'POST', chemin, utilisateurId: utilisateur.id };
  const reponse = await appelerApi(chemin, { methode: 'POST', utilisateurId: utilisateur.id });
  const detail = messagesDeDetail(reponse.donnees);
  const trace = technique(requete, reponse);

  if (!reponse.reseau) {
    afficherRetour({
      variante: 'refus',
      titre: 'API injoignable',
      message: 'L’annulation n’a pas pu être envoyée.',
      technique: trace,
    });
    verifierApi();
    return;
  }

  if (reponse.statut === 200) {
    const reservation = reponse.donnees;
    majStatutMemorise(reservation.id, reservation.status);
    afficherRetour({
      variante: 'succes',
      code: 200,
      titre: 'Réservation annulée',
      faits: [
        ['Créneau libéré', creneauLisible(reservation.start, reservation.end)],
        ['Statut', reservation.status],
        ['Identifiant', String(reservation.id)],
      ],
      technique: trace,
    });
    return;
  }

  const titres = {
    403: 'Annulation interdite',
    404: 'Réservation introuvable',
    409: 'Annulation impossible',
  };

  const indices = [];
  if (reponse.statut === 403 && utilisateurIdSouhaite && utilisateurIdSouhaite !== utilisateur.id) {
    const proprietaire = etat.utilisateurs.find((item) => item.id === utilisateurIdSouhaite);
    indices.push(
      `Cette réservation appartient à ${proprietaire ? proprietaire.nom : `l’utilisateur n° ${utilisateurIdSouhaite}`}.`
    );
  }

  afficherRetour({
    variante: reponse.statut === 409 ? 'conflit' : 'refus',
    code: reponse.statut,
    titre: titres[reponse.statut] || 'Réponse inattendue de l’API',
    message: detail[0] || null,
    messages: indices,
    faits: [['Réservation', `n° ${id}`]],
    technique: trace,
  });
}

function annulerParIdentifiant(evenement) {
  evenement.preventDefault();
  const id = Number(zones.idReservation.value);
  if (!Number.isInteger(id) || id < 1) {
    afficherRetour({
      variante: 'neutre',
      titre: 'Identifiant manquant',
      message: 'Saisissez le numéro de la réservation à annuler.',
    });
    zones.idReservation.focus();
    return;
  }
  annuler(id, null);
}

/* ------------------------------------------------------------- démarrage */

async function demarrer() {
  etat.reservations = lireStockage(CLE_RESERVATIONS, []);
  if (!Array.isArray(etat.reservations)) etat.reservations = [];
  rendreReservations();

  preremplirCreneau();
  majRecapitulatif();

  verifierApi();
  await chargerCatalogue();

  champs.utilisateur.addEventListener('change', () => {
    ecrireStockage(CLE_UTILISATEUR, champs.utilisateur.value);
  });

  [champs.date, champs.debut, champs.fin].forEach((champ) => {
    champ.addEventListener('input', majRecapitulatif);
    champ.addEventListener('change', majRecapitulatif);
  });

  zones.formulaire.addEventListener('submit', reserver);
  zones.formulaireAnnulation.addEventListener('submit', annulerParIdentifiant);
}

demarrer();
