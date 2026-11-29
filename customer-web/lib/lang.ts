'use client';

export type Lang = 'en' | 'fr' | 'rw';

const STORAGE_KEY = 'zana_lang';

function accountStorageKey(accountToken?: string | null): string {
  if (!accountToken) return STORAGE_KEY;
  let hash = 2166136261;
  for (let i = 0; i < accountToken.length; i += 1) {
    hash ^= accountToken.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return STORAGE_KEY + ':' + (hash >>> 0).toString(16);
}

export const LANG_LABELS: Record<Lang, string> = {
  en: 'English',
  fr: 'Français',
  rw: 'Ikinyarwanda',
};

export function getStoredLang(accountToken?: string | null): Lang {
  if (typeof window === 'undefined') return 'en';

  const key = accountStorageKey(accountToken);
  const stored = localStorage.getItem(key);
  const legacyStored = stored ? null : localStorage.getItem(STORAGE_KEY);
  const saved = stored ?? legacyStored;
  if (saved === 'en' || saved === 'fr' || saved === 'rw') {
    if (!stored && accountToken) localStorage.setItem(key, saved);
    return saved;
  }

  // First visit: use the browser/device language when ZANA supports it.
  // English is the safe fallback for all other languages.
  const browserLanguages = navigator.languages?.length
    ? navigator.languages
    : [navigator.language];

  const detected: Lang =
    browserLanguages.some((value) => value.toLowerCase().startsWith('rw'))
      ? 'rw'
      : browserLanguages.some((value) => value.toLowerCase().startsWith('fr'))
        ? 'fr'
        : 'en';

  localStorage.setItem(key, detected);
  return detected;
}

export function setStoredLang(lang: Lang, accountToken?: string | null) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(accountStorageKey(accountToken), lang);
}

// UI strings for the customer app in all three languages.
export const UI: Record<string, Record<Lang, string>> = {
  'What do you need today?': { en: 'What do you need today?', fr: 'Que voulez-vous aujourd\'hui?', rw: 'Ukeneye iki uyu munsi?' },
  'Send My Location': { en: 'Send My Location', fr: 'Envoyer ma localisation', rw: 'Ohereza aho ndi' },
  'Share a code instead of explaining your address': { en: 'Share a code instead of explaining your address', fr: 'Partagez un code au lieu d\'expliquer votre adresse', rw: 'Ohereza kode aho gusobanura aho uri' },
  'Profile': { en: 'Profile', fr: 'Profil', rw: 'Umwirondoro' },
  'Send': { en: 'Send', fr: 'Envoyer', rw: 'Ohereza' },
  'Type a message…': { en: 'Type a message…', fr: 'Écrivez un message…', rw: 'Andika ubutumwa…' },
  'Language': { en: 'Language', fr: 'Langue', rw: 'Ururimi' },
  'On the way to your destination': { en: 'On the way to your destination', fr: 'Mu nzira igana aho ugiye', rw: 'Mu nzira igana aho ugiye' },
  'Your driver': { en: 'Your driver', fr: 'Umushoferi wawe', rw: 'Umushoferi wawe' },
  'rides': { en: 'rides', fr: 'ingendo', rw: 'ingendo' },
  'Check before you get in': { en: 'Check before you get in', fr: 'Reba mbere yo kwinjira', rw: 'Reba mbere yo kwinjira' },
  'Confirm this plate matches the car in front of you.': { en: 'Confirm this plate matches the car in front of you.', fr: 'Emeza ko iyi pulaka ihuye n\'imodoka iri imbere yawe.', rw: 'Emeza ko iyi pulaka ihuye n\'imodoka iri imbere yawe.' },
  'Driver is following the recommended route': { en: 'Driver is following the recommended route', fr: 'Umushoferi akurikira inzira yasabwe', rw: 'Umushoferi akurikira inzira yasabwe' },
  'motos': { en: 'motos', fr: 'amamoto', rw: 'amamoto' },
  'All trips completed': { en: 'All trips completed', fr: 'Ingendo zose zarangiye', rw: 'Ingendo zose zarangiye' },
  'to your pickup': { en: 'to your pickup', fr: 'ngo agere aho uri', rw: 'ngo agere aho uri' },
  'remaining': { en: 'remaining', fr: 'bisigaye', rw: 'bisigaye' },
  'Calculating ETA…': { en: 'Calculating ETA…', fr: 'Turimo kubara igihe agera…', rw: 'Turimo kubara igihe agera…' },
  'Shake your phone anytime to report a safety concern.': { en: 'Shake your phone anytime to report a safety concern.', fr: 'Nyeganyeza telefoni yawe igihe icyo ari cyo cyose kugira ngo utange ikibazo cy\'umutekano.', rw: 'Nyeganyeza telefoni yawe igihe icyo ari cyo cyose kugira ngo utange ikibazo cy\'umutekano.' },
  'This ride has already started — report a problem instead.': { en: 'This ride has already started — report a problem instead.', fr: 'Uru rugendo rwatangiye — tanga ikibazo aho kubihagarika.', rw: 'Uru rugendo rwatangiye — tanga ikibazo aho kubihagarika.' },
  'Could not join the call. Try calling again.': { en: 'Could not join the call. Try calling again.', fr: 'Ntibyashobotse kwinjira mu kuvugana. Ongera uhamagare.', rw: 'Ntibyashobotse kwinjira mu kuvugana. Ongera uhamagare.' },
  'Your driver cancelled this ride': { en: 'Your driver cancelled this ride', fr: 'Umushoferi wawe yahagaritse uru rugendo', rw: 'Umushoferi wawe yahagaritse uru rugendo' },
  'Incoming call': { en: 'Incoming call', fr: 'Uhamagawe', rw: 'Uhamagawe' },
  'Your driver is calling': { en: 'Your driver is calling', fr: 'Umushoferi wawe arakuhamagara', rw: 'Umushoferi wawe arakuhamagara' },
  'is calling': { en: 'is calling', fr: 'arakuhamagara', rw: 'arakuhamagara' },
  'Ride cancelled': { en: 'Ride cancelled', fr: 'Urugendo rwahagaritswe', rw: 'Urugendo rwahagaritswe' },
  'Book another ride': { en: 'Book another ride', fr: 'Fata urundi rugendo', rw: 'Fata urundi rugendo' },
  'your driver': { en: 'your driver', fr: 'umushoferi wawe', rw: 'umushoferi wawe' },
  'Driver': { en: 'Driver', fr: 'Chauffeur', rw: 'Umushoferi' },
  'Spent in': { en: 'Spent in', fr: 'Yakoreshejwe muri', rw: 'Yakoreshejwe muri' },
  'Rides': { en: 'Rides', fr: 'Ingendo', rw: 'Ingendo' },
  'All time': { en: 'All time', fr: 'Igihe cyose', rw: 'Igihe cyose' },
  'No rides in': { en: 'No rides in', fr: 'Nta rugendo muri', rw: 'Nta rugendo muri' },
  'No driver': { en: 'No driver', fr: 'Nta mushoferi', rw: 'Nta mushoferi' },
  'Driver cancelled': { en: 'Driver cancelled', fr: 'Umushoferi yahagaritse', rw: 'Umushoferi yahagaritse' },
  'Top up': { en: 'Top up', fr: 'Kongeraho', rw: 'Kongeraho' },
  'Ride recorded': { en: 'Ride recorded', fr: 'Urugendo rwanditswe', rw: 'Urugendo rwanditswe' },
  'No charge': { en: 'No charge', fr: 'Nta kiguzi', rw: 'Nta kiguzi' },
  'Bal:': { en: 'Bal:', fr: 'Amasigaye:', rw: 'Amasigaye:' },
  'Top up with Mobile Money': { en: 'Top up with Mobile Money', fr: 'Ongeraho ukoresheje Mobile Money', rw: 'Ongeraho ukoresheje Mobile Money' },
  'Mobile money number': { en: 'Mobile money number', fr: 'Numero ya Mobile Money', rw: 'Numero ya Mobile Money' },
  'Amount (RWF)': { en: 'Amount (RWF)', fr: 'Amafaranga (RWF)', rw: 'Amafaranga (RWF)' },
  'Request payment': { en: 'Request payment', fr: 'Saba ubwishyu', rw: 'Saba ubwishyu' },
  'Check your phone': { en: 'Check your phone', fr: 'Reba kuri telefoni yawe', rw: 'Reba kuri telefoni yawe' },
  'Approve the': { en: 'Approve the', fr: 'Emeza', rw: 'Emeza' },
  'mobile money request sent to': { en: 'mobile money request sent to', fr: 'ubusabe bwa mobile money bwoherejwe kuri', rw: 'ubusabe bwa mobile money bwoherejwe kuri' },
  'Top-up successful': { en: 'Top-up successful', fr: 'Kongeraho byagenze neza', rw: 'Kongeraho byagenze neza' },
  'Your wallet has been credited.': { en: 'Your wallet has been credited.', fr: 'Amafaranga yawe yongewe.', rw: 'Amafaranga yawe yongewe.' },
  'Done': { en: 'Done', fr: 'Byarangiye', rw: 'Byarangiye' },
  'Payment failed or was declined': { en: 'Payment failed or was declined', fr: 'Ubwishyu bwanze cyangwa bwanzwe', rw: 'Ubwishyu bwanze cyangwa bwanzwe' },
  'Try again': { en: 'Try again', fr: 'Ongera ugerageze', rw: 'Ongera ugerageze' },
  'Could not reach the payment provider.': { en: 'Could not reach the payment provider.', fr: 'Ntibyashobotse guhuza n\'uwishyura.', rw: 'Ntibyashobotse guhuza n\'uwishyura.' },
  'Zana Wallet': { en: 'Zana Wallet', fr: 'Amafaranga ya Zana', rw: 'Amafaranga ya Zana' },
  'Trip completed ·': { en: 'Trip completed ·', fr: 'Urugendo rwarangiye ·', rw: 'Urugendo rwarangiye ·' },
  'Route': { en: 'Route', fr: 'Inzira', rw: 'Inzira' },
  'Zana Points earned': { en: 'Zana Points earned', fr: 'Amanota ya Zana wabonye', rw: 'Amanota ya Zana wabonye' },
  'Points added to your account': { en: 'Points added to your account', fr: 'Amanota yongewe kuri konti yawe', rw: 'Amanota yongewe kuri konti yawe' },
  'Finding courier': { en: 'Finding courier', fr: 'Gushaka umutwara', rw: 'Gushaka umutwara' },
  'Courier assigned': { en: 'Courier assigned', fr: 'Umutwara yahawe umurimo', rw: 'Umutwara yahawe umurimo' },
  'On the way': { en: 'On the way', fr: 'Ari mu nzira', rw: 'Ari mu nzira' },
  'Delivered': { en: 'Delivered', fr: 'Byatanzwe', rw: 'Byatanzwe' },
  'Confirmed': { en: 'Confirmed', fr: 'Byemejwe', rw: 'Byemejwe' },
  'Preparing': { en: 'Preparing', fr: 'Birategurwa', rw: 'Birategurwa' },
  'Ready for pickup': { en: 'Ready for pickup', fr: 'Biteguye gutorwa', rw: 'Biteguye gutorwa' },
  'My Activity': { en: 'My Activity', fr: 'Ibikorwa byanjye', rw: 'Ibikorwa byanjye' },
  'Deliveries': { en: 'Deliveries', fr: 'Ibyoherejwe', rw: 'Ibyoherejwe' },
  'No orders yet. Try Food or Gifts!': { en: 'No orders yet. Try Food or Gifts!', fr: 'Nta bicuruzwa urahagira. Gerageza Ibiryo cyangwa Impano!', rw: 'Nta bicuruzwa urahagira. Gerageza Ibiryo cyangwa Impano!' },
  'Your deliveries will show up here.': { en: 'Your deliveries will show up here.', fr: 'Ibicuruzwa byawe bizagaragara hano.', rw: 'Ibicuruzwa byawe bizagaragara hano.' },
  'How was this delivery?': { en: 'How was this delivery?', fr: 'Ese iki gicuruzwa cyagenze gite?', rw: 'Ese iki gicuruzwa cyagenze gite?' },
  'Rate this delivery': { en: 'Rate this delivery', fr: 'Tanga amanota kuri iki gicuruzwa', rw: 'Tanga amanota kuri iki gicuruzwa' },
  'Ride': { en: 'Ride', fr: 'Urugendo', rw: 'Urugendo' },
  'Affordable & safe': { en: 'Affordable & safe', fr: 'Abordable et sûr', rw: 'Ku giciro cyiza kandi bifite umutekano' },
  'Moto Ride': { en: 'Moto Ride', fr: 'Urugendo rwa Moto', rw: 'Urugendo rwa Moto' },
  'Fast & reliable': { en: 'Fast & reliable', fr: 'Rapide et fiable', rw: 'Byihuta kandi byizewe' },
  'Send anything': { en: 'Send anything', fr: 'Ohereza icyo cyose', rw: 'Ohereza icyo cyose' },
  'Meals & drinks': { en: 'Meals & drinks', fr: 'Ibiryo n\'ibinyobwa', rw: 'Ibiryo n\'ibinyobwa' },
  'Groceries & goods': { en: 'Groceries & goods', fr: 'Ibiribwa n\'ibindi bicuruzwa', rw: 'Ibiribwa n\'ibindi bicuruzwa' },
  'Roses & surprises': { en: 'Roses & surprises', fr: 'Amaroza n\'ibitunguranye', rw: 'Amaroza n\'ibitunguranye' },
  'Agent shops for you': { en: 'Agent shops for you', fr: 'Umukozi arakuguriza', rw: 'Umukozi arakuguriza' },
  'Photo of the item': { en: 'Photo of the item', fr: 'Photo de l’article', rw: 'Ifoto y’ikintu' },
  'Take a photo': { en: 'Take a photo', fr: 'Prendre une photo', rw: 'Fata ifoto' },
  'Opening camera…': { en: 'Opening camera…', fr: 'Ouverture de la caméra…', rw: 'Turafungura kamera…' },
  'or choose from your gallery': { en: 'or choose from your gallery', fr: 'ou choisissez dans votre galerie', rw: 'cyangwa uhitemo mu mafoto yawe' },
  'Pickup location': { en: 'Pickup location', fr: 'Lieu de prise en charge', rw: 'Aho ufatirwa' },
  'Drag the green pin on the map to adjust.': { en: 'Drag the green pin on the map to adjust.', fr: 'Déplacez le repère vert sur la carte pour ajuster.', rw: 'Kurura akamenyetso k’icyatsi ku ikarita kugira ngo uhindure aho ufatirwa.' },
  'Delivery location': { en: 'Delivery location', fr: 'Lieu de livraison', rw: 'Aho kugeza' },
  'Search for the delivery address': { en: 'Search for the delivery address', fr: 'Rechercher l’adresse de livraison', rw: 'Shakisha aho kugeza' },
  'Use code': { en: 'Use code', fr: 'Utiliser le code', rw: 'Koresha kode' },
  'Receiver can\'t explain their address? Ask them to send you their Zana location code.': { en: 'Receiver can\'t explain their address? Ask them to send you their Zana location code.', fr: 'Le destinataire ne peut pas expliquer son adresse ? Demandez-lui d’envoyer son code de localisation Zana.', rw: 'Uwo wohereza ntashobora gusobanura aho ari? Musabe akohereze kode y’aho ari ya Zana.' },
  'Receiver\'s name (optional)': { en: 'Receiver\'s name (optional)', fr: 'Nom du destinataire (facultatif)', rw: 'Izina ry’uwo wohereza (si ngombwa)' },
  'Delivery fee': { en: 'Delivery fee', fr: 'Frais de livraison', rw: 'Amafaranga yo kugeza' },
  'Tap to view order details': { en: 'Tap to view order details', fr: 'Appuyez pour voir les détails de la commande', rw: 'Kanda urebe ibisobanuro by’itegeko' },
  'Order summary': { en: 'Order summary', fr: 'Résumé de la commande', rw: 'Incamake y’itegeko' },
  'Items': { en: 'Items', fr: 'Articles', rw: 'Ibicuruzwa' },
  'Total': { en: 'Total', fr: 'Total', rw: 'Byose hamwe' },
  'Delivery recipient': { en: 'Delivery recipient', fr: 'Destinataire de la livraison', rw: 'Uwo kugeza' },
  'RWF total': { en: 'RWF total', fr: 'Total en RWF', rw: 'Igiteranyo muri RWF' },
  'Ride Scheduled': { en: 'Ride Scheduled', fr: 'Course programmée', rw: 'Urugendo rwateguwe' },
  'Confirmed for': { en: 'Confirmed for', fr: 'Confirmée pour', rw: 'Byemejwe kuri' },
  'Schedule a Ride': { en: 'Schedule a Ride', fr: 'Programmer une course', rw: 'Teganya urugendo' },
  'Book up to 24 hours in advance': { en: 'Book up to 24 hours in advance', fr: 'Réservez jusqu’à 24 heures à l’avance', rw: 'Teganya kugera ku masaha 24 mbere' },
  'Where should we pick you up?': { en: 'Where should we pick you up?', fr: 'Oduza he?', rw: 'Tuzagufatira he?' },
  'Where are you going?': { en: 'Where are you going?', fr: 'Mujya he?', rw: 'Ugiye he?' },
  'Pickup time': { en: 'Pickup time', fr: 'Heure de prise en charge', rw: 'Igihe cyo gufatwa' },
  'Ride type': { en: 'Ride type', fr: 'Type de course', rw: 'Ubwoko bw’urugendo' },
  'Special request (optional)': { en: 'Special request (optional)', fr: 'Demande spéciale (facultatif)', rw: 'Icyifuzo cyihariye (si ngombwa)' },
  'Scheduling...': { en: 'Scheduling...', fr: 'Programmation...', rw: 'Turateganya...' },
  'Schedule Ride': { en: 'Schedule Ride', fr: 'Programmer la course', rw: 'Teganya urugendo' },
  'Shop & Deliver': { en: 'Shop & Deliver', fr: 'Acheter et faire livrer', rw: 'Gura kandi ugezweho' },
  'No shops available yet.': { en: 'No shops available yet.', fr: 'Aucun magasin disponible pour le moment.', rw: 'Nta maduka arahari ubu.' },
  'Food & Drinks': { en: 'Food & Drinks', fr: 'Nourriture et boissons', rw: 'Ibiribwa n’ibinyobwa' },
  'No restaurants available yet.': { en: 'No restaurants available yet.', fr: 'Aucun restaurant disponible pour le moment.', rw: 'Nta maresitora arahari ubu.' },
  'Please fill pickup, destination and time.': { en: 'Please fill pickup, destination and time.', fr: 'Veuillez renseigner le départ, la destination et l’heure.', rw: 'Uzuza aho ufatira, aho ujya n’igihe.' },
  'Could not schedule ride.': { en: 'Could not schedule ride.', fr: 'Impossible de programmer la course.', rw: 'Ntibyashobotse guteganya urugendo.' },
  'You will be notified 45 minutes before pickup. Your driver will be assigned automatically.': { en: 'You will be notified 45 minutes before pickup. Your driver will be assigned automatically.', fr: 'Vous serez informé 45 minutes avant la prise en charge. Votre chauffeur sera attribué automatiquement.', rw: 'Uzamenyeshwa iminota 45 mbere yo gufatwa. Umushoferi azahabwa urugendo mu buryo bwikora.' },
  'Airport Drop-off': { en: 'Airport Drop-off', fr: 'Dépose à l’aéroport', rw: 'Kujyana ku kibuga cy’indege' },
  'Airport Pick-up': { en: 'Airport Pick-up', fr: 'Prise en charge à l’aéroport', rw: 'Kwakirira ku kibuga cy’indege' },
  'Bank Visit': { en: 'Bank Visit', fr: 'Visite à la banque', rw: 'Kujya kuri banki' },
  'Hospital': { en: 'Hospital', fr: 'Hôpital', rw: 'Ibitaro' },
  'Hotel': { en: 'Hotel', fr: 'Hôtel', rw: 'Hoteli' },
  'Wedding': { en: 'Wedding', fr: 'Mariage', rw: 'Ubukwe' },
  'Shopping Trip': { en: 'Shopping Trip', fr: 'Course shopping', rw: 'Urugendo rwo guhaha' },
  'School Run': { en: 'School Run', fr: 'Trajet scolaire', rw: 'Kujyana ku ishuri' },
  'Custom': { en: 'Custom', fr: 'Personnalisé', rw: 'Ikindi' },
  'Fast & affordable': { en: 'Fast & affordable', fr: 'Rapide et abordable', rw: 'Byihuse kandi bihendutse' },
  'Up to 4 passengers': { en: 'Up to 4 passengers', fr: 'Jusqu’à 4 passagers', rw: 'Abagenzi bagera kuri 4' },
  'Top-rated drivers': { en: 'Top-rated drivers', fr: 'Chauffeurs très bien notés', rw: 'Abashoferi bafite amanota meza' },
  'Pay driver directly': { en: 'Pay driver directly', fr: 'Payer directement le chauffeur', rw: 'Ishyura umushoferi ako kanya' },
  'Phone': { en: 'Phone', fr: 'Téléphone', rw: 'Telefone' },
  'Phone number cannot be changed.': { en: 'Phone number cannot be changed.', fr: 'Le numéro de téléphone ne peut pas être modifié.', rw: 'Numero ya telefone ntishobora guhindurwa.' },
  'Saved!': { en: 'Saved!', fr: 'Enregistré !', rw: 'Byabitswe!' },
  'Send my location': { en: 'Send my location', fr: 'Envoyer ma localisation', rw: 'Ohereza aho ndi' },
  'Your location code': { en: 'Your location code', fr: 'Votre code de localisation', rw: 'Kode y’aho uri' },
  'This code has expired': { en: 'This code has expired', fr: 'Ce code a expiré', rw: 'Iyi kode yarangiye' },
  'Check back soon.': { en: 'Check back soon.', fr: 'Revenez bientôt.', rw: 'Garuka vuba.' },
  'Could not load shops.': { en: 'Could not load shops.', fr: 'Impossible de charger les magasins.', rw: 'Ntibyashobotse gufungura amaduka.' },
  'Forgot your password?': { en: 'Forgot your password?', fr: 'Mot de passe oublié ?', rw: 'Wibagiwe ijambo ry’ibanga?' },
  'Enter your code': { en: 'Enter your code', fr: 'Entrez votre code', rw: 'Andika kode yawe' },
  'At least 6 characters': { en: 'At least 6 characters', fr: 'Au moins 6 caractères', rw: 'Nibura inyuguti 6' },
  'Sign in with a code': { en: 'Sign in with a code', fr: 'Se connecter avec un code', rw: 'Injira ukoresheje kode' },
  'Welcome back': { en: 'Welcome back', fr: 'Bon retour', rw: 'Murakaza neza' },
  'Log in with your email or phone number.': { en: 'Log in with your email or phone number.', fr: 'Connectez-vous avec votre e-mail ou votre numéro de téléphone.', rw: 'Injira ukoresheje imeyili cyangwa nimero ya telefone.' },
  'Email or phone number': { en: 'Email or phone number', fr: 'E-mail ou numéro de téléphone', rw: 'Imeyili cyangwa nimero ya telefone' },
  'Password': { en: 'Password', fr: 'Mot de passe', rw: 'Ijambo ry’ibanga' },
  'Create your profile': { en: 'Create your profile', fr: 'Créez votre profil', rw: 'Kora umwirondoro wawe' },
  'Just the basics for now.': { en: 'Just the basics for now.', fr: 'Pour commencer, juste l’essentiel.', rw: 'Kugeza ubu, amakuru y’ibanze gusa.' },
  'First name': { en: 'First name', fr: 'Prénom', rw: 'Izina' },
  'Last name': { en: 'Last name', fr: 'Nom', rw: 'Izina ry’umuryango' },
  'Create your account': { en: 'Create your account', fr: 'Créez votre compte', rw: 'Kora konti yawe' },
  'Just the basics to get you moving.': { en: 'Just the basics to get you moving.', fr: 'Juste l’essentiel pour commencer.', rw: 'Amakuru y’ibanze kugira ngo utangire.' },
  'Email address': { en: 'Email address', fr: 'Adresse e-mail', rw: 'Aderesi ya imeyili' },
  'Password (min. 6 characters)': { en: 'Password (min. 6 characters)', fr: 'Mot de passe (6 caractères min.)', rw: 'Ijambo ry’ibanga (inyuguti 6 nibura)' },

};


// Reviewed Rwanda-facing translations for the core customer dashboard.
Object.assign(UI, {
  'Wallet Balance': { en: 'Wallet Balance', fr: 'Solde du portefeuille', rw: 'Amafaranga asigaye mu gikapo' },
  'Top Up': { en: 'Top Up', fr: 'Recharger', rw: 'Ongeramo amafaranga' },
  'Orders': { en: 'Orders', fr: 'Commandes', rw: 'Amabwiriza' },
  'Home': { en: 'Home', fr: 'Accueil', rw: 'Ahabanza' },
  'Chat': { en: 'Chat', fr: 'Discussion', rw: 'Kuganira' },
  'Finding your driver…': { en: 'Finding your driver…', fr: 'Recherche de votre chauffeur…', rw: 'Turimo gushaka umushoferi wawe…' },
  'Driver assigned': { en: 'Driver assigned', fr: 'Chauffeur attribué', rw: 'Umushoferi yagenewe urugendo' },
  'Driver is on the way': { en: 'Driver is on the way', fr: 'Le chauffeur est en route', rw: 'Umushoferi ari mu nzira' },
  'Your driver has arrived': { en: 'Your driver has arrived', fr: 'Votre chauffeur est arrivé', rw: 'Umushoferi wawe yageze' },
  'Trip completed': { en: 'Trip completed', fr: 'Trajet terminé', rw: 'Urugendo rwarangiye' },
  'No drivers available nearby': { en: 'No drivers available nearby', fr: 'Aucun chauffeur disponible à proximité', rw: 'Nta mushoferi uri hafi uboneka' },
  'Trip cancelled': { en: 'Trip cancelled', fr: 'Trajet annulé', rw: 'Urugendo rwahagaritswe' },
  'Cancel Ride': { en: 'Cancel Ride', fr: 'Annuler le trajet', rw: 'Hagarika urugendo' },
  'Could not cancel. Try again.': { en: 'Could not cancel. Try again.', fr: 'Impossible d’annuler. Réessayez.', rw: 'Ntibyashobotse guhagarika. Ongera ugerageze.' },
  'Rate your ride': { en: 'Rate your ride', fr: 'Évaluez votre trajet', rw: 'Tanga amanota ku rugendo rwawe' },
  'Report a problem': { en: 'Report a problem', fr: 'Signaler un problème', rw: 'Tanga raporo y’ikibazo' },
  'Ride History': { en: 'Ride History', fr: 'Historique des trajets', rw: 'Amateka y’ingendo' },
  'Total spent on rides': { en: 'Total spent on rides', fr: 'Total dépensé pour les trajets', rw: 'Amafaranga yose yakoreshejwe mu ngendo' },
  'Total rides': { en: 'Total rides', fr: 'Nombre total de trajets', rw: 'Umubare w’ingendo zose' },
  'No rides yet': { en: 'No rides yet', fr: 'Aucun trajet pour le moment', rw: 'Nta rugendo uragira' },
  'Completed': { en: 'Completed', fr: 'Terminé', rw: 'Byarangiye' },
  'Cancelled': { en: 'Cancelled', fr: 'Annulé', rw: 'Byahagaritswe' },
  'Available balance': { en: 'Available balance', fr: 'Solde disponible', rw: 'Amafaranga ushobora gukoresha' },
  'Recent transactions': { en: 'Recent transactions', fr: 'Transactions récentes', rw: 'Ibikorwa biheruka' },
  'No transactions yet.': { en: 'No transactions yet.', fr: 'Aucune transaction pour le moment.', rw: 'Nta bikorwa birabaho.' },
  'Payment': { en: 'Payment', fr: 'Paiement', rw: 'Kwishyura' },
  'Pending': { en: 'Pending', fr: 'En attente', rw: 'Biracyategerejwe' },
  'Pickup': { en: 'Pickup', fr: 'Prise en charge', rw: 'Aho utorerwa' },
  'Destination': { en: 'Destination', fr: 'Destination', rw: 'Aho ugiye' },
  'Fare breakdown': { en: 'Fare breakdown', fr: 'Détail du tarif', rw: 'Ibisobanuro by’ikiguzi' },
  'Base fare': { en: 'Base fare', fr: 'Tarif de base', rw: 'Ikiguzi shingiro' },
  'Total charged': { en: 'Total charged', fr: 'Total facturé', rw: 'Amafaranga yose wishyuye' },
  'Trip details': { en: 'Trip details', fr: 'Détails du trajet', rw: 'Ibisobanuro by’urugendo' },
  'Date': { en: 'Date', fr: 'Date', rw: 'Itariki' },
  'Service type': { en: 'Service type', fr: 'Type de service', rw: 'Ubwoko bwa serivisi' },
  'Trip ID': { en: 'Trip ID', fr: 'ID du trajet', rw: 'Nomero y’urugendo' },
  'Back to Home': { en: 'Back to Home', fr: 'Retour à l’accueil', rw: 'Subira ahabanza' },
  'Delivery': { en: 'Delivery', fr: 'Livraison', rw: 'Kohereza' },
  'Order Food': { en: 'Order Food', fr: 'Commander à manger', rw: 'Gutegeka ibiryo' },
  'Shop': { en: 'Shop', fr: 'Boutique', rw: 'Guhaha' },
  'Send Gift': { en: 'Send Gift', fr: 'Envoyer un cadeau', rw: 'Ohereza impano' },
  'Market': { en: 'Market', fr: 'Marché', rw: 'Isoko' },
  'All services': { en: 'All services', fr: 'Tous les services', rw: 'Serivisi zose' },
});

Object.assign(UI, {
  'Account settings': { en: 'Account settings', fr: 'Paramètres du compte', rw: 'Igenamiterere rya konti' },
  'Saved places': { en: 'Saved places', fr: 'Lieux enregistrés', rw: 'Ahantu wabikiye' },
  'Ride history': { en: 'Ride history', fr: 'Historique des trajets', rw: 'Amateka y’ingendo' },
  'Zana Points': { en: 'Zana Points', fr: 'Points Zana', rw: 'Amanota ya Zana' },
  'Help & support': { en: 'Help & support', fr: 'Aide et assistance', rw: 'Ubufasha na serivisi' },
  'Log out': { en: 'Log out', fr: 'Se déconnecter', rw: 'Sohoka' },
});

Object.assign(UI, {
  'Change language': { en: 'Change language', fr: 'Changer de langue', rw: 'Hindura ururimi' },
});

Object.assign(UI, {
  "Couldn't load your info. Check your connection.": { en: "Couldn't load your info. Check your connection.", fr: 'Impossible de charger vos informations. Vérifiez votre connexion.', rw: 'Ntibyashobotse kubona amakuru yawe. Reba umurongo wa internet.' },
  'Work': { en: 'Work', fr: 'Travail', rw: 'Akazi' },
  'Recent': { en: 'Recent', fr: 'Récent', rw: 'Aheruka' },
  'Moto': { en: 'Moto', fr: 'Moto', rw: 'Moto' },
});

export function t(key: string, lang: Lang): string {
  return UI[key]?.[lang] ?? key;
}


Object.assign(UI, {
  'Welcome': { en: 'Welcome', fr: 'Bienvenue', rw: 'Murakaza neza' },
  'Good morning,': { en: 'Good morning,', fr: 'Bonjour,', rw: 'Mwaramutse,' },
  'Good afternoon,': { en: 'Good afternoon,', fr: 'Bon après-midi,', rw: 'Mwiriwe,' },
  'Good evening,': { en: 'Good evening,', fr: 'Bonsoir,', rw: 'Mwiriwe neza,' },
  'Kigali, Rwanda': { en: 'Kigali, Rwanda', fr: 'Kigali, Rwanda', rw: 'Kigali, u Rwanda' },
  "Couldn't load your info. Check your connection.": { en: "Couldn't load your info. Check your connection.", fr: "Impossible de charger vos informations. Vérifiez votre connexion.", rw: "Ntitwashoboye kubona amakuru yawe. Reba umurongo wa interineti." },
  'Retry': { en: 'Retry', fr: 'Réessayer', rw: 'Ongera ugerageze' },
  'Where to?': { en: 'Where to?', fr: 'Où allez-vous ?', rw: 'Mujya he?' },
  'Search destination': { en: 'Search destination', fr: 'Rechercher une destination', rw: 'Shaka aho ugiye' },
  'No trips yet': { en: 'No trips yet', fr: 'Aucun trajet pour le moment', rw: 'Nta rugendo uragira' },
  'Set location': { en: 'Set location', fr: 'Définir le lieu', rw: 'Shyiraho aho uherereye' },
  'Services': { en: 'Services', fr: 'Services', rw: 'Serivisi' },
  'Send packages with': { en: 'Send packages with', fr: 'Envoyez des colis avec', rw: 'Ohereza amapaki ukoresheje' },
  'Zana Delivery': { en: 'Zana Delivery', fr: 'Zana Delivery', rw: 'Zana Delivery' },
  'Fast · Safe · Affordable': { en: 'Fast · Safe · Affordable', fr: 'Rapide · Sûr · Abordable', rw: 'Byihuta · Bitekanye · Ku giciro cyiza' },
  'Book now': { en: 'Book now', fr: 'Réserver', rw: 'Fata ubu' },
  'delivery': { en: 'delivery', fr: 'livraison', rw: 'kohereza' },
  'Pay with your Zana Wallet': { en: 'Pay with your Zana Wallet', fr: 'Payez avec votre portefeuille Zana', rw: 'Ishyura ukoresheje Zana Wallet' },
  'Lower fees than Mobile Money, and no waiting for a payment prompt.': { en: 'Lower fees than Mobile Money, and no waiting for a payment prompt.', fr: "Frais moins élevés que Mobile Money, sans attendre une demande de paiement.", rw: 'Ni amafaranga make ugereranyije na Mobile Money, kandi nta gutegereza ubutumwa bw’ubwishyu.' },
  'Schedule': { en: 'Schedule', fr: 'Planifier', rw: 'Teganya' },
  'Location': { en: 'Location', fr: 'Localisation', rw: 'Aho uherereye' },
  'Going to': { en: 'Going to', fr: 'Vers', rw: 'Ugiye kuri' },
  'Fast & cheap': { en: 'Fast & cheap', fr: 'Rapide et économique', rw: 'Byihuta kandi bihendutse' },
  'Change this saved place': { en: 'Change this saved place', fr: 'Modifier ce lieu enregistré', rw: 'Hindura aha hantu wabikiye' },
  'Account Settings': { en: 'Account Settings', fr: 'Paramètres du compte', rw: 'Igenamiterere rya konti' },
  'Personal Info': { en: 'Personal Info', fr: 'Informations personnelles', rw: 'Amakuru bwite' },
  'First Name': { en: 'First Name', fr: 'Prénom', rw: 'Izina bwite' },
  'Last Name': { en: 'Last Name', fr: 'Nom', rw: 'Izina ry’umuryango' },
  'Email': { en: 'Email', fr: 'E-mail', rw: 'Imeyili' },
  'Save Changes': { en: 'Save Changes', fr: 'Enregistrer les modifications', rw: 'Bika impinduka' },
  'Saved': { en: 'Saved', fr: 'Enregistré', rw: 'Byabitswe' },
  'Could not save changes.': { en: 'Could not save changes.', fr: 'Impossible d’enregistrer les modifications.', rw: 'Ntibyashobotse kubika impinduka.' },
});

Object.assign(UI, {
  'Messages auto-translate · History clears after ride': { en: 'Messages auto-translate · History clears after ride', fr: 'Les messages sont traduits automatiquement · L’historique est effacé après le trajet', rw: 'Ubutumwa buhindurwa ururimi mu buryo bwikora · Amateka asibwa urugendo rurangiye' },
  'No messages yet. Say hello!': { en: 'No messages yet. Say hello!', fr: 'Aucun message pour le moment. Dites bonjour !', rw: 'Nta butumwa burabaho. Vuga uti muraho!' },
  'Thank you!': { en: 'Thank you!', fr: 'Merci !', rw: 'Murakoze!' },
  'How was your ride with': { en: 'How was your ride with', fr: 'Urugendo rwanyu na', rw: 'Urugendo rwanyu na' },
  '?': { en: '?', fr: '?', rw: '?' },
  'Add a comment (optional)': { en: 'Add a comment (optional)', fr: 'Ajouter un commentaire (facultatif)', rw: 'Ongeraho igitekerezo (ntibitegetswe)' },
  'Report sent': { en: 'Report sent', fr: 'Rapport envoyé', rw: 'Raporo yoherejwe' },
  'Report an issue': { en: 'Report an issue', fr: 'Signaler un problème', rw: 'Tanga raporo y’ikibazo' },
  "Is everything okay? Select what's happening.": { en: "Is everything okay? Select what's happening.", fr: 'Tout va bien ? Sélectionnez ce qui se passe.', rw: 'Byose ni amahoro? Hitamo ikibazo kiri kuba.' },
  'Tell us what happened': { en: 'Tell us what happened', fr: 'Dites-nous ce qui s’est passé', rw: 'Tubwire ibyabaye' },
  'Anything you want to add? (optional)': { en: 'Anything you want to add? (optional)', fr: 'Quelque chose à ajouter ? (facultatif)', rw: 'Hari icyo ushaka kongeraho? (ntibitegetswe)' },
  'Choose a ride': { en: 'Choose a ride', fr: 'Choisissez un trajet', rw: 'Hitamo urugendo' },
  'Payment method': { en: 'Payment method', fr: 'Mode de paiement', rw: 'Uburyo bwo kwishyura' },
  '💳 How will you pay?': { en: '💳 How will you pay?', fr: '💳 Comment allez-vous payer ?', rw: '💳 Ugiye kwishyura ute?' },
  'Insufficient wallet balance': { en: 'Insufficient wallet balance', fr: 'Solde du portefeuille insuffisant', rw: 'Amafaranga ari mu gikapo ntabwo ahagije' },
});

Object.assign(UI, {
  'Food': { en: 'Food', fr: 'Nourriture', rw: 'Ibiryo' },
  'Clothes': { en: 'Clothes', fr: 'Vêtements', rw: 'Imyenda' },
  'Documents': { en: 'Documents', fr: 'Documents', rw: 'Inyandiko' },
  'Package': { en: 'Package', fr: 'Colis', rw: 'Ipaki' },
  'Medicine': { en: 'Medicine', fr: 'Médicaments', rw: 'Imiti' },
  'Groceries': { en: 'Groceries', fr: 'Produits alimentaires', rw: 'Ibicuruzwa byo mu rugo' },
  'Gift': { en: 'Gift', fr: 'Cadeau', rw: 'Impano' },
  'Electronics': { en: 'Electronics', fr: 'Électronique', rw: 'Ibikoresho bya elegitoroniki' },
  'Shoes': { en: 'Shoes', fr: 'Chaussures', rw: 'Inkweto' },
  'Books': { en: 'Books', fr: 'Livres', rw: 'Ibitabo' },
  'Cosmetics': { en: 'Cosmetics', fr: 'Cosmétiques', rw: 'Amavuta n’ibikoresho by’ubwiza' },
  'Household': { en: 'Household', fr: 'Articles ménagers', rw: 'Ibikoresho byo mu rugo' },
  'Other': { en: 'Other', fr: 'Autre', rw: 'Ibindi' },
  'Current location': { en: 'Current location', fr: 'Position actuelle', rw: 'Aho uri ubu' },
  'Could not process that image.': { en: 'Could not process that image.', fr: 'Impossible de traiter cette image.', rw: 'Ntibyashobotse gutunganya iyo foto.' },
  'Could not take that photo. Try again.': { en: 'Could not take that photo. Try again.', fr: 'Impossible de prendre cette photo. Réessayez.', rw: 'Ntibyashobotse gufata iyo foto. Ongera ugerageze.' },
  'Could not check that code.': { en: 'Could not check that code.', fr: 'Impossible de vérifier ce code.', rw: 'Ntibyashobotse kugenzura iyo kode.' },
  'Shared location': { en: 'Shared location', fr: 'Position partagée', rw: 'Aho wasangijwe' },
  'Payment was not confirmed. The delivery was cancelled — you can try again.': { en: 'Payment was not confirmed. The delivery was cancelled — you can try again.', fr: 'Le paiement n’a pas été confirmé. La livraison a été annulée — vous pouvez réessayer.', rw: 'Ubwishyu ntabwo bwemejwe. Kohereza byahagaritswe — ushobora kongera kugerageza.' },
  'Not enough in your wallet. Balance {{balance}} RWF, delivery costs {{cost}} RWF.': { en: 'Not enough in your wallet. Balance {{balance}} RWF, delivery costs {{cost}} RWF.', fr: 'Solde insuffisant. Solde {{balance}} RWF, livraison {{cost}} RWF.', rw: 'Amafaranga yo mu gikapo ntabwo ahagije. Asigaye {{balance}} RWF, kohereza ni {{cost}} RWF.' },
  'Could not reach Mobile Money. Check the number and try again.': { en: 'Could not reach Mobile Money. Check the number and try again.', fr: 'Impossible de joindre Mobile Money. Vérifiez le numéro et réessayez.', rw: 'Ntibyashobotse kugera kuri Mobile Money. Reba nimero wongere ugerageze.' },
  'Could not create the delivery.': { en: 'Could not create the delivery.', fr: 'Impossible de créer la livraison.', rw: 'Ntibyashobotse gutangiza kohereza.' },
  'Send a package': { en: 'Send a package', fr: 'Envoyer un colis', rw: 'Ohereza ipaki' },
  'What are you sending?': { en: 'What are you sending?', fr: 'Ohereza iki?', rw: 'Urimo kohereza iki?' },
  'Additional details': { en: 'Additional details', fr: 'Détails supplémentaires', rw: 'Andi makuru' },
  'optional': { en: 'optional', fr: 'facultatif', rw: 'ntibitegetswe' },
  'e.g. 2 plates of food and 1 bottle of juice': { en: 'e.g. 2 plates of food and 1 bottle of juice', fr: 'ex. 2 assiettes de nourriture et 1 bouteille de jus', rw: 'urugero: amasahani 2 y’ibiryo n’icupa 1 ry’umutobe' },
  'Approximate weight': { en: 'Approximate weight', fr: 'Poids approximatif', rw: 'Uburemere bugereranyijwe' },
  'Receiver': { en: 'Receiver', fr: 'Destinataire', rw: 'Uwakira' },
  'Receiver name': { en: 'Receiver name', fr: 'Nom du destinataire', rw: 'Izina ry’uwakira' },
  'Phone number': { en: 'Phone number', fr: 'Numéro de téléphone', rw: 'Nimero ya telefoni' },
  'Wallet': { en: 'Wallet', fr: 'Portefeuille', rw: 'Igikapo' },
  'Mobile Money': { en: 'Mobile Money', fr: 'Mobile Money', rw: 'Mobile Money' },
  'Cash': { en: 'Cash', fr: 'Espèces', rw: 'Amafaranga mu ntoki' },
  'Approve the MoMo prompt on your phone…': { en: 'Approve the MoMo prompt on your phone…', fr: 'Validez la demande MoMo sur votre téléphone…', rw: 'Emeza ubusabe bwa MoMo kuri telefoni yawe…' },
  'Requesting…': { en: 'Requesting…', fr: 'Demande en cours…', rw: 'Gusaba birakomeje…' },
  'Request Delivery': { en: 'Request Delivery', fr: 'Demander une livraison', rw: 'Saba ko koherezwa' },
  'Finding the best route…': { en: 'Finding the best route…', fr: 'Recherche du meilleur itinéraire…', rw: 'Turimo gushaka inzira nziza…' },
  'Calculating your fare…': { en: 'Calculating your fare…', fr: 'Calcul du tarif…', rw: 'Turimo kubara igiciro…' },
  'Confirming with Zana…': { en: 'Confirming with Zana…', fr: 'Confirmation avec Zana…', rw: 'Turimo kwemeza na Zana…' },
});


Object.assign(UI, {
  'Your points balance': { en: 'Your points balance', fr: 'Votre solde de points', rw: 'Amanota ufite' },
  'How to earn points': { en: 'How to earn points', fr: 'Comment gagner des points', rw: 'Uko wabona amanota' },
  'Redeem points': { en: 'Redeem points', fr: 'Échanger des points', rw: 'Koresha amanota' },
  'Recent activity': { en: 'Recent activity', fr: 'Activité récente', rw: 'Ibikorwa bya vuba' },
  'Help & Support': { en: 'Help & Support', fr: 'Aide et assistance', rw: 'Ubufasha n’ubwunganizi' },
  'Still need help?': { en: 'Still need help?', fr: 'Besoin d’aide ?', rw: 'Uracyakeneye ubufasha?' },
  'Location is not available on this device.': { en: 'Location is not available on this device.', fr: 'La localisation n’est pas disponible sur cet appareil.', rw: 'Aho uri ntihaboneka kuri iki gikoresho.' },
  'Could not read your location. Allow location access and try again.': { en: 'Could not read your location. Allow location access and try again.', fr: 'Impossible de lire votre position. Autorisez l’accès à la localisation et réessayez.', rw: 'Ntibyashobotse kumenya aho uri. Emera ko igikoresho kibona aho uri wongere ugerageze.' },
  'Saved Places': { en: 'Saved Places', fr: 'Lieux enregistrés', rw: 'Ahantu wabikiye' },
  'No saved places yet.': { en: 'No saved places yet.', fr: 'Aucun lieu enregistré pour le moment.', rw: 'Nta hantu wabika kugeza ubu.' },
  'New saved place': { en: 'New saved place', fr: 'Nouveau lieu enregistré', rw: 'Bika ahantu hashya' },
  'or': { en: 'or', fr: 'ou', rw: 'cyangwa' },
  'Search address': { en: 'Search address', fr: 'Rechercher une adresse', rw: 'Shaka aderesi' },
  'Type an address...': { en: 'Type an address...', fr: 'Saisissez une adresse...', rw: 'Andika aderesi...' },
  'Cancel': { en: 'Cancel', fr: 'Annuler', rw: 'Hagarika' },
  'Safety': { en: 'Safety', fr: 'Sécurité', rw: 'Umutekano' },
  'Emergency Contact': { en: 'Emergency Contact', fr: 'Contact d’urgence', rw: 'Uwo wahamagara mu gihe cy’amage' },
  'Share your trip details with trusted contacts for added safety.': { en: 'Share your trip details with trusted contacts for added safety.', fr: 'Partagez les détails de votre trajet avec des contacts de confiance pour plus de sécurité.', rw: 'Sangiza abo wizera amakuru y’urugendo rwawe kugira ngo urusheho kugira umutekano.' },
  'SOS Feature': { en: 'SOS Feature', fr: 'Fonction SOS', rw: 'Serivisi ya SOS' },
  'During any active ride, shake your phone or tap the SOS button to report a safety concern. Our team will be alerted immediately.': { en: 'During any active ride, shake your phone or tap the SOS button to report a safety concern. Our team will be alerted immediately.', fr: 'Pendant tout trajet actif, secouez votre téléphone ou appuyez sur le bouton SOS pour signaler un problème de sécurité. Notre équipe sera alertée immédiatement.', rw: 'Mu rugendo urimo, nyeganyeza telefoni cyangwa ukande kuri SOS kugira ngo utange amakuru ku kibazo cy’umutekano. Itsinda ryacu rizahita ribimenyeshwa.' },
});

// Deployment heartbeat: keep the production Pages build tracking the latest main commit.
// Production sync marker: latest main source should be picked up by the next Pages build.
// Pages deployment sync: customer-web production build trigger.
// Localization syntax repair sync: deploy the latest verified main source.


Object.assign(UI, {
  'Buy from the market': { en: 'Buy from the market', fr: 'Acheter au marché', rw: 'Gura ku isoko' },
  'An agent shops for you and a rider brings it': { en: 'An agent shops for you and a rider brings it', fr: 'Un agent achète pour vous et un motard vous livre', rw: 'Umukozi arakugurira maze umumotari akakuzanira' },
  'No markets available yet': { en: 'No markets available yet', fr: 'Aucun marché disponible pour le moment', rw: 'Nta masoko arahari ubu' },
  'item': { en: 'item', fr: 'article', rw: 'ikintu' },
  'items': { en: 'items', fr: 'articles', rw: 'ibintu' },
  'listed today': { en: 'listed today', fr: 'répertoriés aujourd’hui', rw: 'byashyizwe ku rutonde uyu munsi' },
  "Drag the pin to the recipient's exact location. The order sends these coordinates with the address.": { en: "Drag the pin to the recipient's exact location. The order sends these coordinates with the address.", fr: 'Déplacez le repère vers la position exacte du destinataire. La commande envoie ces coordonnées avec l’adresse.', rw: 'Kurura akamenyetso aho uwakira ari neza. Itegeko ryohereza aho hantu hamwe na aderesi.' },
  "Use this device's current location": { en: "Use this device's current location", fr: 'Utiliser la position actuelle de cet appareil', rw: 'Koresha aho iki gikoresho kiri ubu' },
  'Waiting for the rider to start moving…': { en: 'Waiting for the rider to start moving…', fr: 'En attente du départ du livreur…', rw: 'Turategereje ko umutwara atangira kugenda…' },
  'On the way to you': { en: 'On the way to you', fr: 'En route vers vous', rw: 'Ari mu nzira akugana' },
  'Collecting your parcel': { en: 'Collecting your parcel', fr: 'Récupération de votre colis', rw: 'Arimo gufata ipaki yawe' },
  'Position last updated a while ago — the rider may have lost signal.': { en: 'Position last updated a while ago — the rider may have lost signal.', fr: 'Position mise à jour il y a un moment — le livreur a peut-être perdu le signal.', rw: 'Aho umutwara aheruka kuvugurura hashize igihe — ashobora kuba yatakaje umurongo.' },
  'Skip': { en: 'Skip', fr: 'Passer', rw: 'Simbuka' },
});


Object.assign(UI, {
  'How do I cancel a ride?': { en: 'How do I cancel a ride?', fr: 'Comment annuler un trajet ?', rw: 'Nabahagarika nte urugendo?' },
  'Tap "Cancel Ride" on the tracking screen before your driver arrives.': { en: 'Tap "Cancel Ride" on the tracking screen before your driver arrives.', fr: 'Appuyez sur « Annuler le trajet » sur l’écran de suivi avant l’arrivée du chauffeur.', rw: 'Kanda kuri “Hagarika urugendo” kuri ecran yo gukurikirana mbere y’uko umushoferi agera.' },
  'How do I top up my wallet?': { en: 'How do I top up my wallet?', fr: 'Comment recharger mon portefeuille ?', rw: 'Nongeramo nte amafaranga mu gikapo?' },
  'Go to Wallet → Top Up, enter an amount and your MTN/Airtel number.': { en: 'Go to Wallet → Top Up, enter an amount and your MTN/Airtel number.', fr: 'Allez dans Portefeuille → Recharger, saisissez un montant et votre numéro MTN/Airtel.', rw: 'Jya kuri Amafaranga → Shyiramo amafaranga, wandike umubare n’inimero ya MTN/Airtel.' },
  'What is a Zana location code?': { en: 'What is a Zana location code?', fr: 'Qu’est-ce qu’un code de localisation Zana ?', rw: 'Kode y’aho uri ya Zana ni iki?' },
  'A short code (e.g. ZANA-8XK29) that represents your exact GPS location. Share it when you can\'t explain your address.': { en: 'A short code (e.g. ZANA-8XK29) that represents your exact GPS location. Share it when you can\'t explain your address.', fr: 'Un code court qui représente votre position GPS exacte. Partagez-le lorsque vous ne pouvez pas expliquer votre adresse.', rw: 'Ni kode ngufi igaragaza neza aho GPS yawe iri. Yisangize abandi igihe udashobora gusobanura aderesi yawe.' },
  'How do I track my delivery?': { en: 'How do I track my delivery?', fr: 'Comment suivre ma livraison ?', rw: 'Nakurikirana nte ibyo natumije?' },
  'Go to Orders → Deliveries to see real-time status of all your packages.': { en: 'Go to Orders → Deliveries to see real-time status of all your packages.', fr: 'Allez dans Commandes → Livraisons pour voir le statut en temps réel de vos colis.', rw: 'Jya kuri Ibyagurijwe → Ibyoherejwe urebe uko amapaki yawe ahagaze ubu.' },
  'How does the fare work?': { en: 'How does the fare work?', fr: 'Comment fonctionne le tarif ?', rw: 'Igiciro cy’urugendo gitegurwa gite?' },
  'Fares are calculated by distance and time. You see the estimate before booking.': { en: 'Fares are calculated by distance and time. You see the estimate before booking.', fr: 'Les tarifs sont calculés selon la distance et le temps. Vous voyez l’estimation avant de réserver.', rw: 'Ibiciro bibarwa hashingiwe ku ntera n’igihe. Ubona ikigereranyo mbere yo gutanga ubusabe.' },
});


Object.assign(UI, {
  'Basic Car': { en: 'Basic Car', fr: 'Voiture standard', rw: 'Imodoka isanzwe' },
  'Comfortable · up to 4': { en: 'Comfortable · up to 4', fr: 'Confortable · jusqu’à 4', rw: 'Yoroheye · abantu bagera kuri 4' },
  'Premium Car': { en: 'Premium Car', fr: 'Voiture premium', rw: 'Imodoka nziza cyane' },
  'Top-rated drivers · up to 4': { en: 'Top-rated drivers · up to 4', fr: 'Chauffeurs très bien notés · jusqu’à 4', rw: 'Abashoferi bafite amanota meza · abantu bagera kuri 4' },
  'Pay the driver directly': { en: 'Pay the driver directly', fr: 'Payez directement le chauffeur', rw: 'Ishyura umushoferi ako kanya' },
  'Deducted at trip end': { en: 'Deducted at trip end', fr: 'Déduit à la fin du trajet', rw: 'Bikurwa urugendo rurangiye' },
  'MoMo request at trip end': { en: 'MoMo request at trip end', fr: 'Demande MoMo à la fin du trajet', rw: 'Ubusabe bwa MoMo ku musozo w’urugendo' },
  'Balance:': { en: 'Balance:', fr: 'Solde :', rw: 'Amafaranga asigaye:' },
  'need': { en: 'need', fr: 'besoin de', rw: 'ukeneye' },
  'more': { en: 'more', fr: 'de plus', rw: 'andi' },
  'Paying from your Zana Wallet costs less in fees and skips the payment prompt.': { en: 'Paying from your Zana Wallet costs less in fees and skips the payment prompt.', fr: 'Payer avec votre portefeuille Zana coûte moins cher et évite la demande de paiement.', rw: 'Kwishyura ukoresheje Zana Wallet bigabanya amafaranga y’ubwishyu kandi ntutegereze ubusabe.' },
  'Fare is calculated by distance and vehicle type.': { en: 'Fare is calculated by distance and vehicle type.', fr: 'Le tarif est calculé selon la distance et le type de véhicule.', rw: 'Igiciro kibazwa hakurikijwe intera n’ubwoko bw’imodoka.' },
  'Finding your driver...': { en: 'Finding your driver...', fr: 'Recherche de votre chauffeur...', rw: 'Turimo gushaka umushoferi wawe...' },
  'Confirm': { en: 'Confirm', fr: 'Confirmer', rw: 'Emeza' },
  'Change ride type': { en: 'Change ride type', fr: 'Changer de type de trajet', rw: 'Hindura ubwoko bw’urugendo' },
  'Could not reach the server.': { en: 'Could not reach the server.', fr: 'Impossible de joindre le serveur.', rw: 'Ntibyashobotse kugera kuri seriveri.' },
});


Object.assign(UI, {
  'Rush hour': { en: 'Rush hour', fr: 'Heure de pointe', rw: 'Amasaha y’umubyigano' },
  'Late night': { en: 'Late night', fr: 'Tard le soir', rw: 'Nijoro cyane' },
  'Rain': { en: 'Rain', fr: 'Pluie', rw: 'Imvura' },
  'Event nearby': { en: 'Event nearby', fr: 'Événement à proximité', rw: 'Igikorwa hafi aha' },
  'After Umuganda': { en: 'After Umuganda', fr: 'Après Umuganda', rw: 'Nyuma y’Umuganda' },
  'Public holiday': { en: 'Public holiday', fr: 'Jour férié', rw: 'Umunsi w’ikiruhuko' },
  'High demand': { en: 'High demand', fr: 'Forte demande', rw: 'Abakiriya benshi' },
  'Busy period': { en: 'Busy period', fr: 'Période chargée', rw: 'Igihe cy’umubyigano' },
  'fares are higher than usual right now. The price you see is the price you pay.': { en: 'fares are higher than usual right now. The price you see is the price you pay.', fr: 'les tarifs sont plus élevés que d’habitude. Le prix affiché est le prix payé.', rw: 'ibiciro biri hejuru y’ibisanzwe ubu. Igiciro ubona ni cyo wishyura.' },
  'Prices just changed because demand moved. Check the new fare and confirm again.': { en: 'Prices just changed because demand moved. Check the new fare and confirm again.', fr: 'Les prix viennent de changer selon la demande. Vérifiez le nouveau tarif et confirmez à nouveau.', rw: 'Ibiciro bihindutse bitewe n’abakiriya. Reba igiciro gishya wongere wemeze.' },
  'Drag the green pin to adjust pickup': { en: 'Drag the green pin to adjust pickup', fr: 'Déplacez le repère vert pour ajuster le départ', rw: 'Kurura akamenyetso k’icyatsi uhindure aho ufatira' },
  'Search pickup location': { en: 'Search pickup location', fr: 'Rechercher le lieu de prise en charge', rw: 'Shaka aho ufatira' },
  'Set pickup on map': { en: 'Set pickup on map', fr: 'Placer la prise en charge sur la carte', rw: 'Hitamo aho ufatira ku ikarita' },
  'Tap the map to pin your pickup': { en: 'Tap the map to pin your pickup', fr: 'Touchez la carte pour placer la prise en charge', rw: 'Kanda ku ikarita werekane aho ufatira' },
  'Pickup pin selected': { en: 'Pickup pin selected', fr: 'Point de prise en charge choisi', rw: 'Aho ufatira hatoranyijwe' },
  'Confirm pickup': { en: 'Confirm pickup', fr: 'Confirmer la prise en charge', rw: 'Emeza aho ufatira' },
  'Choose pickup on map': { en: 'Choose pickup on map', fr: 'Choisir la prise en charge sur la carte', rw: 'Hitamo aho ufatira ku ikarita' },
  'Pickup suggestions': { en: 'Pickup suggestions', fr: 'Suggestions de prise en charge', rw: 'Ibyifuzo by\'aho ufatira' },
  'No matching places. Try another spelling or set the pickup on the map.': { en: 'No matching places. Try another spelling or set the pickup on the map.', fr: 'Aucun lieu trouvé. Essayez une autre orthographe ou placez la prise en charge sur la carte.', rw: 'Nta hantu habonetse. Gerageza indi nyandiko cyangwa uhitemo ku ikarita.' },
  "Couldn't search right now. Try again.": { en: "Couldn't search right now. Try again.", fr: 'Recherche impossible pour le moment. Réessayez.', rw: 'Gushaka ntibyakunze. Ongera ugerageze.' },
  'Change pickup': { en: 'Change pickup', fr: 'Changer la prise en charge', rw: 'Hindura aho ufatira' },
  'How many motos?': { en: 'How many motos?', fr: 'Combien de motos ?', rw: 'Amamoto angahe?' },
  'Booking': { en: 'Booking', fr: 'Réservation de', rw: 'Guteganya' },
  'Booking your moto…': { en: 'Booking your moto…', fr: 'Réservation de votre moto…', rw: 'Turimo guteganya moto yawe…' },
  'moto': { en: 'moto', fr: 'moto', rw: 'moto' },
  'car': { en: 'car', fr: 'voiture', rw: 'imodoka' },
  's': { en: 's', fr: 's', rw: '' },
  'available nearby': { en: 'available nearby', fr: 'disponibles à proximité', rw: 'ziboneka hafi' },
  'Searching…': { en: 'Searching…', fr: 'Recherche…', rw: 'Turashakisha…' },
  'Receiver shared a Zana location code? Enter it as your destination.': { en: 'Receiver shared a Zana location code? Enter it as your destination.', fr: 'Le destinataire a partagé un code de localisation Zana ? Saisissez-le comme destination.', rw: 'Uwo wohereje yasangiye kode y’aho ari ya Zana? Yandike nk’aho ujya.' },
  'Use': { en: 'Use', fr: 'Utiliser', rw: 'Koresha' },
  'No matching places.': { en: 'No matching places.', fr: 'Aucun lieu correspondant.', rw: 'Nta hantu hahuye habonetse.' },
  'How will you pay?': { en: 'How will you pay?', fr: 'Comment allez-vous payer ?', rw: 'Ugiye kwishyura ute?' },
  'seats': { en: 'seats', fr: 'places', rw: 'imyanya' },
  'seat': { en: 'seat', fr: 'place', rw: 'umwanya' },
  'Moto ride': { en: 'Moto ride', fr: 'Trajet en moto', rw: 'Urugendo rwa moto' },
  'Calculating...': { en: 'Calculating...', fr: 'Calcul en cours...', rw: 'Turimo kubara...' },
  'Insufficient balance.': { en: 'Insufficient balance.', fr: 'Solde insuffisant.', rw: 'Amafaranga asigaye ntabwo ahagije.' },
  'Your wallet has': { en: 'Your wallet has', fr: 'Votre portefeuille contient', rw: 'Igikapo cyawe gifite' },
  'Choose another payment method or top up.': { en: 'Choose another payment method or top up.', fr: 'Choisissez un autre mode de paiement ou rechargez.', rw: 'Hitamo ubundi buryo bwo kwishyura cyangwa wongere amafaranga.' },
  'Confirm & Book': { en: 'Confirm & Book', fr: 'Confirmer et réserver', rw: 'Emeza kandi uteganye' },
  'That code was not found or has expired.': { en: 'That code was not found or has expired.', fr: 'Ce code est introuvable ou a expiré.', rw: 'Iyo kode ntibonetse cyangwa yararangiye.' },
});


Object.assign(UI, {
  'A Zana agent buys these items for you at the market, then a rider delivers them.': { en: 'A Zana agent buys these items for you at the market, then a rider delivers them.', fr: 'Un agent Zana achète ces articles au marché pour vous, puis un motard vous les livre.', rw: 'Umukozi wa Zana akugurira ibi bintu ku isoko, maze umumotari akabikuzanira.' },
  'Nothing listed here today': { en: 'Nothing listed here today', fr: 'Rien de répertorié ici aujourd’hui', rw: 'Nta kintu cyashyizwe hano uyu munsi' },
  'Review': { en: 'Review', fr: 'Vérifier', rw: 'Reba' },
  'Confirm your order': { en: 'Confirm your order', fr: 'Confirmez votre commande', rw: 'Emeza ibyo watumije' },
  'Delivery (estimate)': { en: 'Delivery (estimate)', fr: 'Livraison (estimation)', rw: 'Kohereza (ikigereranyo)' },
  'Final delivery fee is calculated from the market to your location.': { en: 'Final delivery fee is calculated from the market to your location.', fr: 'Les frais finaux de livraison sont calculés du marché jusqu’à votre position.', rw: 'Amafaranga ya nyuma yo kugeza abarwa kuva ku isoko kugeza aho uri.' },
  'Wallet balance:': { en: 'Wallet balance:', fr: 'Solde du portefeuille :', rw: 'Amafaranga ari mu gikapo:' },
  'Placing order…': { en: 'Placing order…', fr: 'Commande en cours…', rw: 'Turimo gutanga itegeko…' },
  'Pay & Order': { en: 'Pay & Order', fr: 'Payer et commander', rw: 'Ishyura kandi utegeke' },
  'Could not place the order.': { en: 'Could not place the order.', fr: 'Impossible de passer la commande.', rw: 'Ntibyashobotse gutanga itegeko.' },
  'Add a place': { en: 'Add a place', fr: 'Ajouter un lieu', rw: 'Ongeraho ahantu' },
  'Finding you…': { en: 'Finding you…', fr: 'Recherche de votre position…', rw: 'Turimo kumenya aho uri…' },
  'Use my current location': { en: 'Use my current location', fr: 'Utiliser ma position actuelle', rw: 'Koresha aho ndi ubu' },
  'Saving...': { en: 'Saving...', fr: 'Enregistrement...', rw: 'Turabika...' },
  'Save': { en: 'Save', fr: 'Enregistrer', rw: 'Bika' },
  'Registered phone number': { en: 'Registered phone number', fr: 'Numéro de téléphone enregistré', rw: 'Nimero ya telefoni yanditswe' },
});


Object.assign(UI, {
  'Gifts & Flowers': { en: 'Gifts & Flowers', fr: 'Cadeaux et fleurs', rw: 'Impano n’indabyo' },
  'No gift shops available yet.': { en: 'No gift shops available yet.', fr: 'Aucune boutique de cadeaux disponible pour le moment.', rw: 'Nta maduka y’impano arahari ubu.' },
});


Object.assign(UI, {
  'This store isn\'t available right now.': { en: "This store isn't available right now.", fr: 'Cette boutique n’est pas disponible pour le moment.', rw: 'Iri duka ntiriboneka ubu.' },
  'Go back': { en: 'Go back', fr: 'Retour', rw: 'Subira inyuma' },
  'Delivery from': { en: 'Delivery from', fr: 'Livraison à partir de', rw: 'Kohereza kuva kuri' },
  'Search': { en: 'Search', fr: 'Rechercher', rw: 'Shakisha' },
  'No items match your search.': { en: 'No items match your search.', fr: 'Aucun article ne correspond à votre recherche.', rw: 'Nta bicuruzwa bihuye n’ishakisha ryawe.' },
  'Nothing listed here yet.': { en: 'Nothing listed here yet.', fr: 'Rien de répertorié ici pour le moment.', rw: 'Nta kintu cyashyizwe hano kugeza ubu.' },
  'Your basket': { en: 'Your basket', fr: 'Votre panier', rw: 'Igitebo cyawe' },
  'Cash not accepted. Payment is processed before delivery.': { en: 'Cash not accepted. Payment is processed before delivery.', fr: 'Espèces non acceptées. Le paiement est effectué avant la livraison.', rw: 'Amafaranga mu ntoki ntiyemewe. Ubwishyu bukorwa mbere yo kugeza.' },
  'All goods are inspected by the rider before pickup to meet Zana security compliance.': { en: 'All goods are inspected by the rider before pickup to meet Zana security compliance.', fr: 'Tous les articles sont inspectés par le motard avant la prise en charge pour respecter les règles de sécurité de Zana.', rw: 'Ibicuruzwa byose bigenzurwa n’umumotari mbere yo kubitwara kugira ngo byubahirize umutekano wa Zana.' },
  'We need your location to create a code. Please allow location access.': { en: 'We need your location to create a code. Please allow location access.', fr: 'Nous avons besoin de votre position pour créer un code. Autorisez l’accès à la localisation.', rw: 'Dukeneye aho uri kugira ngo dukore kode. Emera ko tubona aho uri.' },
  'Could not create a code right now.': { en: 'Could not create a code right now.', fr: 'Impossible de créer un code maintenant.', rw: 'Ntibyashobotse gukora kode ubu.' },
  'Could not copy. Select and copy the text manually.': { en: 'Could not copy. Select and copy the text manually.', fr: 'Impossible de copier. Sélectionnez et copiez le texte manuellement.', rw: 'Ntibyashobotse gukoporora. Hitamo wandike cyangwa ukoporore inyandiko ubwawe.' },
  'Could not copy the code. Select and copy it manually.': { en: 'Could not copy the code. Select and copy it manually.', fr: 'Impossible de copier le code. Sélectionnez-le et copiez-le manuellement.', rw: 'Ntibyashobotse gukoporora kode. Yihitemo uyikoporore ubwawe.' },
  'Generate a short code for this exact spot and send it to whoever is delivering to you. They enter it in Zana and your location appears on their map — no address needed.': { en: 'Generate a short code for this exact spot and send it to whoever is delivering to you. They enter it in Zana and your location appears on their map — no address needed.', fr: 'Générez un code court pour cet endroit précis et envoyez-le au livreur. Il le saisit dans Zana et votre position apparaît sur sa carte — aucune adresse nécessaire.', rw: 'Kora kode ngufi y’aha hantu nyir’izina uyohereze uyizana. Ayandike muri Zana maze aho uri hagaragarire ku ikarita ye — nta aderesi ikenewe.' },
  'Creating code…': { en: 'Creating code…', fr: 'Création du code…', rw: 'Turimo gukora kode…' },
  'Expires in': { en: 'Expires in', fr: 'Expire dans', rw: 'Irangira mu' },
  'Copied': { en: 'Copied', fr: 'Copié', rw: 'Byakoporowe' },
  'Copy code': { en: 'Copy code', fr: 'Copier le code', rw: 'Koporora kode' },
  'Share': { en: 'Share', fr: 'Partager', rw: 'Sangiza' },
  "The code works once and expires after 15 minutes, so your location isn't shared any longer than needed.": { en: "The code works once and expires after 15 minutes, so your location isn't shared any longer than needed.", fr: 'Le code fonctionne une fois et expire après 15 minutes, afin que votre position ne soit pas partagée plus longtemps que nécessaire.', rw: 'Kode ikoreshwa rimwe kandi ikarangira nyuma y’iminota 15, kugira ngo aho uri hatasangizwa igihe kirenze ibikenewe.' },
  'Generate a new code': { en: 'Generate a new code', fr: 'Générer un nouveau code', rw: 'Kora indi kode' },
  'Enter the code': { en: 'Enter the code', fr: 'Entrez le code', rw: 'Andika kode' },
  'Invalid code.': { en: 'Invalid code.', fr: 'Code invalide.', rw: 'Kode si yo.' },
  'Code sent to': { en: 'Code sent to', fr: 'Code envoyé à', rw: 'Kode yoherejwe kuri' },
  'your email': { en: 'your email', fr: 'votre e-mail', rw: 'imeyili yawe' },
  'Could not send a new code.': { en: 'Could not send a new code.', fr: 'Impossible d’envoyer un nouveau code.', rw: 'Ntibyashobotse kohereza indi kode.' },
  'Sent by email to': { en: 'Sent by email to', fr: 'Envoyé par e-mail à', rw: 'Yoherejwe kuri imeyili ya' },
  'Sent via SMS to': { en: 'Sent via SMS to', fr: 'Envoyé par SMS à', rw: 'Yoherejwe kuri SMS kuri' },
  'Verifying…': { en: 'Verifying…', fr: 'Vérification…', rw: 'Turagenzura…' },
  'Verify': { en: 'Verify', fr: 'Vérifier', rw: 'Genzura' },
  'Resend in': { en: 'Resend in', fr: 'Renvoyer dans', rw: 'Ongera wohereze mu' },
  'Resend code': { en: 'Resend code', fr: 'Renvoyer le code', rw: 'Ongera wohereze kode' },
  'Didn’t get it? Send to email instead': { en: 'Didn’t get it? Send to email instead', fr: 'Vous ne l’avez pas reçu ? Envoyer plutôt par e-mail', rw: 'Ntabwo wayibonye? Ohereza kuri imeyili aho' },
});


Object.assign(UI, {
  'Gym': { en: 'Gym', fr: 'Salle de sport', rw: 'Siporo' },
  'School': { en: 'School', fr: 'École', rw: 'Ishuri' },
});


Object.assign(UI, {
  'Order details': { en: 'Order details', fr: 'Détails de la commande', rw: 'Ibisobanuro by’itegeko' },
  'Note:': { en: 'Note:', fr: 'Note :', rw: 'Icyitonderwa:' },
  'Cancelling…': { en: 'Cancelling…', fr: 'Annulation…', rw: 'Turahagarika…' },
  'Cancel order': { en: 'Cancel order', fr: 'Annuler la commande', rw: 'Hagarika itegeko' },
});

// Inner-page localization sweep sync: verify customer sub-pages in production.


Object.assign(UI, {
  'Car Ride': { en: 'Car Ride', fr: 'Course en voiture', rw: 'Urugendo rw’imodoka' },
  'Car': { en: 'Car', fr: 'Voiture', rw: 'Imodoka' },
  'Comfortable': { en: 'Comfortable', fr: 'Confortable', rw: 'Yorohewe' },
  'Redeem': { en: 'Redeem', fr: 'Échanger', rw: 'Koresha amanota' },
  'Minimum 100 points': { en: 'Minimum 100 points', fr: 'Minimum 100 points', rw: 'Nibura amanota 100' },
  'points redeemed for': { en: 'points redeemed for', fr: 'points échangés contre', rw: 'amanota yakoreshejwe ku mafaranga' },
  'Could not redeem points': { en: 'Could not redeem points', fr: 'Impossible d’échanger les points', rw: 'Ntibyashobotse gukoresha amanota' },
  'value': { en: 'value', fr: 'valeur', rw: 'agaciro' },
  'earned total': { en: 'earned total', fr: 'total gagné', rw: 'yose wabonye' },
  'Per ride': { en: 'Per ride', fr: 'Par course', rw: 'Kuri buri rugendo' },
  '1 point per 100 RWF spent': { en: '1 point per 100 RWF spent', fr: '1 point pour 100 RWF dépensés', rw: 'Inota 1 kuri buri 100 RWF ukoresheje' },
  'Per delivery': { en: 'Per delivery', fr: 'Par livraison', rw: 'Kuri buri kwohereza' },
  '1 point per 200 RWF spent': { en: '1 point per 200 RWF spent', fr: '1 point pour 200 RWF dépensés', rw: 'Inota 1 kuri buri 200 RWF ukoresheje' },
  'Rate a driver': { en: 'Rate a driver', fr: 'Noter un chauffeur', rw: 'Tanga amanota ku mushoferi' },
  '+2 bonus points': { en: '+2 bonus points', fr: '+2 points bonus', rw: '+2 amanota y’inyongera' },
  'First ride ever': { en: 'First ride ever', fr: 'Première course', rw: 'Urugendo rwa mbere' },
  '+5 bonus points': { en: '+5 bonus points', fr: '+5 points bonus', rw: '+5 amanota y’inyongera' },
  '100 points = 500 RWF wallet credit (min 100 points)': { en: '100 points = 500 RWF wallet credit (min 100 points)', fr: '100 points = 500 RWF crédités au portefeuille (minimum 100 points)', rw: 'Amanota 100 = 500 RWF ashyirwa muri wallet (nibura amanota 100)' },
  'Points to redeem': { en: 'Points to redeem', fr: 'Points à échanger', rw: 'Amanota ushaka gukoresha' },
});

Object.assign(UI, {
  'Calling': { en: 'Calling', fr: 'Appel en cours', rw: 'Turahamagara' },
  'Connecting...': { en: 'Connecting...', fr: 'Connexion...', rw: 'Birimo guhuza...' },
  'Reconnecting...': { en: 'Reconnecting...', fr: 'Reconnexion...', rw: 'Birimo kongera guhuza...' },
  'Call ended': { en: 'Call ended', fr: 'Appel terminé', rw: 'Guhamagara byarangiye' },
  'Unable to connect': { en: 'Unable to connect', fr: 'Impossible de se connecter', rw: 'Ntibyashobotse guhuza' },
  'Zana Free Call · Connected': { en: 'Zana Free Call · Connected', fr: 'Zana · Appel gratuit · Connecté', rw: 'Zana · Guhamagara ku buntu · Byahujwe' },
  'Unmute': { en: 'Unmute', fr: 'Activer le son', rw: 'Fungura mikoro' },
  'Mute': { en: 'Mute', fr: 'Couper le son', rw: 'Zimya mikoro' },
  'End call': { en: 'End call', fr: 'Terminer l’appel', rw: 'Soza guhamagara' },
  'Speaker': { en: 'Speaker', fr: 'Haut-parleur', rw: 'Indangururamajwi' },
  'WhatsApp Support': { en: 'WhatsApp Support', fr: 'Assistance WhatsApp', rw: 'Ubufasha kuri WhatsApp' },
  'Call Emergency (112)': { en: 'Call Emergency (112)', fr: 'Appeler les urgences (112)', rw: 'Hamagara ubutabazi (112)' },
  'Deliver to': { en: 'Deliver to', fr: 'Livrer à', rw: 'Bigezwe kuri' },
  'Myself': { en: 'Myself', fr: 'Moi-même', rw: 'Jye ubwanjye' },
  'Someone else': { en: 'Someone else', fr: 'Quelqu’un d’autre', rw: 'Undi muntu' },
  'Recipient full name': { en: 'Recipient full name', fr: 'Nom complet du destinataire', rw: 'Amazina yose y’uwakira' },
  'Recipient phone number': { en: 'Recipient phone number', fr: 'Numéro de téléphone du destinataire', rw: 'Numero ya telefoni y’uwakira' },
  'Delivery address': { en: 'Delivery address', fr: 'Adresse de livraison', rw: 'Aderesi yo kugeza' },
  "Drag the pin to the recipient's exact location. The order sends these coordinates with the address.": { en: "Drag the pin to the recipient's exact location. The order sends these coordinates with the address.", fr: "Faites glisser le repère jusqu’à l’emplacement exact du destinataire. La commande envoie ces coordonnées avec l’adresse.", rw: 'Kurura ikimenyetso ujye aho uwakira ari. Ibyo byerekezo byoherezwa hamwe na aderesi.' },
  'Use current location': { en: 'Use current location', fr: 'Utiliser ma position actuelle', rw: 'Koresha aho ndi ubu' },
  'Delivery note (optional)': { en: 'Delivery note (optional)', fr: 'Note de livraison (facultatif)', rw: 'Icyitonderwa cyo kugeza (si ngombwa)' },
  'The account holder pays. The recipient only receives the order.': { en: 'The account holder pays. The recipient only receives the order.', fr: 'Le titulaire du compte paie. Le destinataire reçoit seulement la commande.', rw: 'Ufite konti ni we wishyura. Uwakira ni we gusa ubona ibyo yatumije.' },
  'Your saved delivery location': { en: 'Your saved delivery location', fr: 'Votre lieu de livraison enregistré', rw: 'Aho wabikije ko ari ho bigezwa' },
  'Chat with driver': { en: 'Chat with driver', fr: 'Discuter avec le chauffeur', rw: 'Ganira n’umushoferi' },
  'Chat with courier': { en: 'Chat with courier', fr: 'Discuter avec le coursier', rw: 'Ganira n’utanga ibintu' },
  'Thanks for rating': { en: 'Thanks for rating', fr: 'Merci pour votre évaluation', rw: 'Urakoze gutanga amanota' },
  'Submitting…': { en: 'Submitting…', fr: 'Envoi…', rw: 'Birimo koherezwa…' },
  'Submit Rating': { en: 'Submit Rating', fr: 'Envoyer la note', rw: 'Ohereza amanota' },
  'Send report to Zana Safety': { en: 'Send report to Zana Safety', fr: 'Envoyer le signalement à la sécurité Zana', rw: 'Ohereza raporo kuri Zana Safety' },
  'Saving…': { en: 'Saving…', fr: 'Enregistrement…', rw: 'Birimo kubikwa…' },
  'Submit rating': { en: 'Submit rating', fr: 'Envoyer la note', rw: 'Ohereza amanota' },
  'Poor': { en: 'Poor', fr: 'Mauvais', rw: 'Nabi' },
  'Not great': { en: 'Not great', fr: 'Pas très bien', rw: 'Ntabwo ari byiza cyane' },
  'Fine': { en: 'Fine', fr: 'Correct', rw: 'Ni byiza' },
  'Good': { en: 'Good', fr: 'Bien', rw: 'Byiza' },
  'Excellent': { en: 'Excellent', fr: 'Excellent', rw: 'Ni byiza cyane' },
});

Object.assign(UI, {
  "Use this device's current location": { en: "Use this device's current location", fr: "Utiliser la position actuelle de cet appareil", rw: "Koresha aho iki gikoresho kiri ubu" },
});

Object.assign(UI, {
  'Sending…': { en: 'Sending…', fr: 'Envoi…', rw: 'Birimo kohereza…' },
  'Great driver!': { en: 'Great driver!', fr: 'Excellent chauffeur !', rw: 'Umushoferi mwiza cyane!' },
  'Very punctual': { en: 'Very punctual', fr: 'Très ponctuel', rw: 'Agera ku gihe cyane' },
  'Safe driving': { en: 'Safe driving', fr: 'Conduite sûre', rw: 'Atwara neza kandi afite umutekano' },
  'Friendly': { en: 'Friendly', fr: 'Aimable', rw: 'Agira urugwiro' },
  'Clean vehicle': { en: 'Clean vehicle', fr: 'Véhicule propre', rw: 'Ikibuga gifite isuku' },
  'I feel unsafe': { en: 'I feel unsafe', fr: 'Je ne me sens pas en sécurité', rw: 'Numva nta mutekano mfite' },
  'Driver went off route': { en: 'Driver went off route', fr: 'Le chauffeur a quitté l’itinéraire', rw: 'Umushoferi yavuye ku nzira' },
  'Driver behavior': { en: 'Driver behavior', fr: 'Comportement du chauffeur', rw: 'Imyitwarire y’umushoferi' },
  'Something else': { en: 'Something else', fr: 'Autre chose', rw: 'Ikindi' },
});


// Translation coverage additions: keep every customer-facing message available in EN/FR/RW.
Object.assign(UI, {
  'Add the recipient name, phone number and delivery address.': {
    en: 'Add the recipient name, phone number and delivery address.',
    fr: 'Ajoutez le nom du destinataire, son numéro de téléphone et l’adresse de livraison.',
    rw: 'Ongeramo izina ry’uwo wohereza, nimero ya telefoni n’aho azagezwaho.'
  },
  'Not enough in your wallet. Balance {{balance}} RWF, order costs {{cost}} RWF. Top up or pay with Mobile Money.': {
    en: 'Not enough in your wallet. Balance {{balance}} RWF, order costs {{cost}} RWF. Top up or pay with Mobile Money.',
    fr: 'Votre solde est insuffisant. Solde : {{balance}} RWF, commande : {{cost}} RWF. Rechargez ou payez avec Mobile Money.',
    rw: 'Amafaranga ari muri konti yawe ntahagije. Asigaye ni {{balance}} RWF, ibyo waguze ni {{cost}} RWF. Ongeraho amafaranga cyangwa wishyure na Mobile Money.'
  },
  'Could not place order.': {
    en: 'Could not place order.',
    fr: 'Impossible de passer la commande.',
    rw: 'Ntibyashobotse gutanga itegeko.'
  },
  'Wallet top-up is only available from your registered ZANA phone number.': {
    en: 'Wallet top-up is only available from your registered ZANA phone number.',
    fr: 'La recharge du portefeuille est disponible uniquement depuis votre numéro de téléphone ZANA enregistré.',
    rw: 'Kongeramo amafaranga muri Wallet bikorwa gusa ukoresheje nimero ya telefoni yanditswe kuri ZANA.'
  },
  'Top-ups can only use your registered ZANA phone number.': {
    en: 'Top-ups can only use your registered ZANA phone number.',
    fr: 'Les recharges ne peuvent utiliser que votre numéro de téléphone ZANA enregistré.',
    rw: 'Kongeramo amafaranga bishobora gukoresha gusa nimero ya telefoni yawe yanditswe kuri ZANA.'
  },
});


// Customer experience localization completion — Home, Orders, Wallet, Search and Profile.
Object.assign(UI, {
  "Map of Kigali": { en: "Map of Kigali", fr: "Carte de Kigali", rw: "Ikarita ya Kigali" },
  "Zana home": { en: "Zana home", fr: "Accueil Zana", rw: "Ahabanza kuri Zana" },
  "Muraho.": { en: "Hello.", fr: "Bonjour.", rw: "Muraho." },
  "Recovering your ride…": { en: "Recovering your ride…", fr: "Récupération de votre course…", rw: "Turimo kugarura urugendo rwawe…" },
  "Please wait while we reconnect you to your active trip.": { en: "Please wait while we reconnect you to your active trip.", fr: "Veuillez patienter pendant que nous vous reconnectons à votre course en cours.", rw: "Tegereza turimo kongera kuguhuza n’urugendo rwawe rurimo gukorwa." },
  "Ride booking and services": { en: "Ride booking and services", fr: "Réservation de courses et services", rw: "Guteganya ingendo na serivisi" },
  "Expand or collapse booking panel": { en: "Expand or collapse booking panel", fr: "Développer ou réduire le panneau de réservation", rw: "Fungura cyangwa ugabanye igice cyo guteganya" },
  "Where to today?": { en: "Where to today?", fr: "Où allons-nous aujourd’hui ?", rw: "Uyu munsi urajya he?" },
  "Change pickup location": { en: "Change pickup location", fr: "Modifier le lieu de prise en charge", rw: "Hindura aho ufatirwa" },
  "PICKUP": { en: "PICKUP", fr: "DÉPART", rw: "AHO UFATIRWA" },
  "Change": { en: "Change", fr: "Modifier", rw: "Hindura" },
  "DESTINATION": { en: "DESTINATION", fr: "DESTINATION", rw: "AHO UJYA" },
  "Where would you like to go?": { en: "Where would you like to go?", fr: "Où souhaitez-vous aller ?", rw: "Wifuza kujya he?" },
  "Add a place for faster bookings.": { en: "Add a place for faster bookings.", fr: "Ajoutez un lieu pour réserver plus rapidement.", rw: "Ongeraho ahantu kugira ngo uzajye uteganya vuba." },
  "Dismiss hint": { en: "Dismiss hint", fr: "Fermer le conseil", rw: "Funga ubu butumwa" },
  "Recent places": { en: "Recent places", fr: "Lieux récents", rw: "Ahantu uherutse gukoresha" },
  "Last trip": { en: "Last trip", fr: "Dernière course", rw: "Urugendo ruheruka" },
  "Your recent destinations will appear here.": { en: "Your recent destinations will appear here.", fr: "Vos destinations récentes apparaîtront ici.", rw: "Aho uherutse kujya hazagaragara hano." },
  "ZANA DELIVERY": { en: "ZANA DELIVERY", fr: "LIVRAISON ZANA", rw: "KUJYANA IBINTU NA ZANA" },
  "Send it across the city.": { en: "Send it across the city.", fr: "Envoyez-le partout dans la ville.", rw: "Ohereza ikintu aho ari ho hose mu mujyi." },
  "Schedule a ride": { en: "Schedule a ride", fr: "Programmer une course", rw: "Teganya urugendo" },
  "Share your location": { en: "Share your location", fr: "Partager votre position", rw: "Sangiza abandi aho uri" },
  "Collapse panel": { en: "Collapse panel", fr: "Réduire le panneau", rw: "Gabanya iki gice" },
  "Expand panel": { en: "Expand panel", fr: "Développer le panneau", rw: "Fungura iki gice" },

  "Order progress": { en: "Order progress", fr: "Progression de la commande", rw: "Aho itegeko rigeze" },
  "Details": { en: "Details", fr: "Détails", rw: "Ibisobanuro" },
  "Track your deliveries, food and shopping orders.": { en: "Track your deliveries, food and shopping orders.", fr: "Suivez vos livraisons, commandes de repas et achats.", rw: "Kurikirana ibyo wohereje, ibyo kurya n’ibyo waguze." },
  "Refresh orders": { en: "Refresh orders", fr: "Actualiser les commandes", rw: "Ongera urebe amategeko" },
  "You are offline. Showing the last available orders.": { en: "You are offline. Showing the last available orders.", fr: "Vous êtes hors ligne. Affichage des dernières commandes disponibles.", rw: "Nta murongo wa interineti ufite. Turakwereka amategeko aheruka kuboneka." },
  "Last updated": { en: "Last updated", fr: "Dernière mise à jour", rw: "Igihe biherukira kuvugururwa" },
  "Search orders or addresses": { en: "Search orders or addresses", fr: "Rechercher des commandes ou des adresses", rw: "Shakisha amategeko cyangwa aderesi" },
  "Search order history": { en: "Search order history", fr: "Rechercher dans l’historique des commandes", rw: "Shakisha mu mateka y’amategeko" },
  "Filter by date": { en: "Filter by date", fr: "Filtrer par date", rw: "Shungura ukurikije itariki" },
  "Any time": { en: "Any time", fr: "À tout moment", rw: "Igihe icyo ari cyo cyose" },
  "Last 7 days": { en: "Last 7 days", fr: "7 derniers jours", rw: "Iminsi 7 ishize" },
  "Last 30 days": { en: "Last 30 days", fr: "30 derniers jours", rw: "Iminsi 30 ishize" },
  "This month": { en: "This month", fr: "Ce mois-ci", rw: "Uku kwezi" },
  "No active deliveries or orders": { en: "No active deliveries or orders", fr: "Aucune livraison ni commande en cours", rw: "Nta byo wohereje cyangwa watumije biri gukorwa" },
  "Your active deliveries, food and shopping orders will appear here.": { en: "Your active deliveries, food and shopping orders will appear here.", fr: "Vos livraisons, commandes de repas et achats en cours apparaîtront ici.", rw: "Ibyo wohereje, ibyo kurya n’ibyo waguze biri gukorwa bizagaragara hano." },
  "No orders found": { en: "No orders found", fr: "Aucune commande trouvée", rw: "Nta tegeko ribonetse" },
  "Try changing your filters or search.": { en: "Try changing your filters or search.", fr: "Essayez de modifier vos filtres ou votre recherche.", rw: "Gerageza guhindura ibyo washunguyemo cyangwa ibyo washakishije." },
  "Clear filters": { en: "Clear filters", fr: "Effacer les filtres", rw: "Kuraho ibyo washunguyemo" },
  "Tap refresh to check for updates.": { en: "Tap refresh to check for updates.", fr: "Appuyez sur actualiser pour vérifier les mises à jour.", rw: "Kanda kongera kureba kugira ngo urebe amakuru mashya." },
  "Close details": { en: "Close details", fr: "Fermer les détails", rw: "Funga ibisobanuro" },
  "Drop-off": { en: "Drop-off", fr: "Lieu de livraison", rw: "Aho bigezwa" },
  "Rate delivery": { en: "Rate delivery", fr: "Évaluer la livraison", rw: "Tanga amanota ku byo wagejejweho" },
  "Item": { en: "Item", fr: "Article", rw: "Igicuruzwa" },
  "Order total": { en: "Order total", fr: "Total de la commande", rw: "Igiteranyo cy’itegeko" },
  "Could not cancel this order.": { en: "Could not cancel this order.", fr: "Impossible d’annuler cette commande.", rw: "Ntibyashobotse guhagarika iri tegeko." },

  "Enter a valid mobile money number.": { en: "Enter a valid mobile money number.", fr: "Saisissez un numéro Mobile Money valide.", rw: "Andika nimero ya Mobile Money yemewe." },
  "Loading transactions": { en: "Loading transactions", fr: "Chargement des transactions", rw: "Turimo gufungura ibikorwa by’amafaranga" },
  "Could not load wallet details. Please try again.": { en: "Could not load wallet details. Please try again.", fr: "Impossible de charger les informations du portefeuille. Veuillez réessayer.", rw: "Ntibyashobotse kubona amakuru ya Wallet. Ongera ugerageze." },
  "You can top up from any supported mobile money number.": { en: "You can top up from any supported mobile money number.", fr: "Vous pouvez recharger avec tout numéro Mobile Money pris en charge.", rw: "Ushobora kongeramo amafaranga ukoresheje nimero iyo ari yo yose ya Mobile Money yemewe." },

  "Account settings": { en: "Account settings", fr: "Paramètres du compte", rw: "Igenamiterere rya konti" },
  "Saved places": { en: "Saved places", fr: "Lieux enregistrés", rw: "Ahantu wabitswe" },
  "Ride history": { en: "Ride history", fr: "Historique des courses", rw: "Amateka y’ingendo" },
  "Help & support": { en: "Help & support", fr: "Aide et assistance", rw: "Ubufasha" },
  "Places & landmarks": { en: "Places & landmarks", fr: "Lieux et points de repère", rw: "Ahantu n’ibimenyetso by’ingenzi" },
  "Streets & addresses": { en: "Streets & addresses", fr: "Rues et adresses", rw: "Imihanda na aderesi" },
  "Choose your destination": { en: "Choose your destination", fr: "Choisissez votre destination", rw: "Hitamo aho ujya" },
  "Back to home": { en: "Back to home", fr: "Retour à l’accueil", rw: "Subira ahabanza" },
  "Where to?": { en: "Where to?", fr: "Où allez-vous ?", rw: "Ugiye he?" },
  "Close destination search": { en: "Close destination search", fr: "Fermer la recherche de destination", rw: "Funga gushakisha aho ujya" },
  "Edit pickup location": { en: "Edit pickup location", fr: "Modifier le lieu de prise en charge", rw: "Hindura aho ufatirwa" },
  "Edit": { en: "Edit", fr: "Modifier", rw: "Hindura" },
  "Search pickup": { en: "Search pickup", fr: "Rechercher le lieu de départ", rw: "Shakisha aho ufatirwa" },
  "Search a landmark, area or address": { en: "Search a landmark, area or address", fr: "Rechercher un repère, un quartier ou une adresse", rw: "Shakisha ahantu hazwi, agace cyangwa aderesi" },
  "Choose on map": { en: "Choose on map", fr: "Choisir sur la carte", rw: "Hitamo ku ikarita" },
  "Loading places": { en: "Loading places", fr: "Chargement des lieux", rw: "Turimo gushaka ahantu" },
  "No matching places": { en: "No matching places", fr: "Aucun lieu correspondant", rw: "Nta hantu hahuye n’ibyo washakishije" },
  "Try another spelling, or pin the destination on the map.": { en: "Try another spelling, or pin the destination on the map.", fr: "Essayez une autre orthographe ou placez un repère sur la carte.", rw: "Gerageza kwandika mu bundi buryo cyangwa ushyire akamenyetso aho ujya ku ikarita." },
  "Pin it on the map": { en: "Pin it on the map", fr: "Placer un repère sur la carte", rw: "Shyira akamenyetso ku ikarita" },
  "Nearby": { en: "Nearby", fr: "À proximité", rw: "Hafi aho" },
  "Manage": { en: "Manage", fr: "Gérer", rw: "Genzura" },
  "Recent destinations": { en: "Recent destinations", fr: "Destinations récentes", rw: "Aho uherutse kujya" },
  "Last 5": { en: "Last 5", fr: "Les 5 derniers", rw: "Bitanu biheruka" },
  "Popular in Kigali": { en: "Popular in Kigali", fr: "Populaire à Kigali", rw: "Ahakunzwe i Kigali" },
  "Explore the city": { en: "Explore the city", fr: "Explorer la ville", rw: "Menya umujyi" },
  "Choose destination on map": { en: "Choose destination on map", fr: "Choisir la destination sur la carte", rw: "Hitamo aho ujya ku ikarita" },
  "Back to search": { en: "Back to search", fr: "Retour à la recherche", rw: "Subira gushakisha" },
  "Tap the map to pin your destination": { en: "Tap the map to pin your destination", fr: "Touchez la carte pour marquer votre destination", rw: "Kanda ku ikarita ushyire akamenyetso aho ujya" },
  "Close map": { en: "Close map", fr: "Fermer la carte", rw: "Funga ikarita" },
  "Pinned location": { en: "Pinned location", fr: "Position marquée", rw: "Aho washyize akamenyetso" },
  "Tap anywhere on the map": { en: "Tap anywhere on the map", fr: "Touchez n’importe où sur la carte", rw: "Kanda ahantu hose ku ikarita" },
  "Destination pin selected": { en: "Destination pin selected", fr: "Repère de destination sélectionné", rw: "Ikimenyetso cy’aho ujya cyatoranyijwe" },
  "Move the map to choose a location": { en: "Move the map to choose a location", fr: "Déplacez la carte pour choisir un lieu", rw: "Hindura ikarita kugira ngo uhitemo aho ujya" },
  "Confirm destination": { en: "Confirm destination", fr: "Confirmer la destination", rw: "Emeza aho ujya" },
});


// Remaining delivery, market, tracking and communication messages.
Object.assign(UI, {
  "Allow location access to calculate delivery from the market to your destination.": { en: "Allow location access to calculate delivery from the market to your destination.", fr: "Autorisez l’accès à votre position pour calculer la livraison depuis le marché jusqu’à votre destination.", rw: "Emera ko tubona aho uri kugira ngo tubare ikiguzi cyo kukugezaho ibiturutse ku isoko." },
  "Could not calculate delivery.": { en: "Could not calculate delivery.", fr: "Impossible de calculer les frais de livraison.", rw: "Ntibyashobotse kubara amafaranga yo kugeza." },
  "the market": { en: "the market", fr: "le marché", rw: "isoko" },
  "Delivery is calculated from the market to your destination.": { en: "Delivery is calculated from the market to your destination.", fr: "La livraison est calculée du marché jusqu’à votre destination.", rw: "Amafaranga yo kugeza abarwa uhereye ku isoko kugeza aho ujya." },
  "Calculating…": { en: "Calculating…", fr: "Calcul en cours…", rw: "Turimo kubara…" },
  "Loading store": { en: "Loading store", fr: "Chargement du magasin", rw: "Turimo gufungura iduka" },
  "Driver appears to be off the recommended route": { en: "Driver appears to be off the recommended route", fr: "Le chauffeur semble avoir quitté l’itinéraire recommandé", rw: "Birasa n’aho umushoferi yavuye ku nzira yasabwe" },
  "Waiting time": { en: "Waiting time", fr: "Temps d’attente", rw: "Igihe cyo gutegereza" },
  "Free waiting": { en: "Free waiting", fr: "Attente gratuite", rw: "Igihe cyo gutegereza ku buntu" },
  "Paid waiting": { en: "Paid waiting", fr: "Attente payante", rw: "Igihe cyo gutegereza cyishyurwa" },
  "min": { en: "min", fr: "min", rw: "min" },
  "mins": { en: "mins", fr: "min", rw: "min" },
  "Could not calculate the ride fare. Please try again.": { en: "Could not calculate the ride fare. Please try again.", fr: "Impossible de calculer le tarif de la course. Veuillez réessayer.", rw: "Ntibyashobotse kubara amafaranga y’urugendo. Ongera ugerageze." },
  "Messages are translated into your selected language": { en: "Messages are translated into your selected language", fr: "Les messages sont traduits dans la langue que vous avez choisie", rw: "Ubutumwa buhindurwa mu rurimi wahisemo" },
  "No messages yet. Say hello!": { en: "No messages yet. Say hello!", fr: "Aucun message pour le moment. Dites bonjour !", rw: "Nta butumwa buraza. Tangira uvuga muraho!" },
  "Could not cancel. Try again.": { en: "Could not cancel. Try again.", fr: "Impossible d’annuler. Veuillez réessayer.", rw: "Ntibyashobotse guhagarika. Ongera ugerageze." },
});


// Guided delivery booking flow — English, French and Kinyarwanda.
Object.assign(UI, {
  'Step': { en: 'Step', fr: 'Étape', rw: 'Intambwe' },
  'Delivery steps': { en: 'Delivery steps', fr: 'Étapes de livraison', rw: 'Intambwe zo kohereza' },
  'Your item': { en: 'Your item', fr: 'Votre colis', rw: 'Icyo wohereza' },
  'Route': { en: 'Route', fr: 'Itinéraire', rw: 'Inzira' },
  'Recipient': { en: 'Recipient', fr: 'Destinataire', rw: 'Uwo wohereza' },
  'Payment': { en: 'Payment', fr: 'Paiement', rw: 'Kwishyura' },
  'Tell us what needs to get there.': { en: 'Tell us what needs to get there.', fr: 'Indiquez ce que vous souhaitez envoyer.', rw: 'Tubwire icyo ushaka kohereza.' },
  'Choose where the package starts and where it is going.': { en: 'Choose where the package starts and where it is going.', fr: 'Choisissez le lieu de départ et la destination du colis.', rw: 'Hitamo aho ikintu gifatirwa n’aho kijyanwa.' },
  'Who should receive the package?': { en: 'Who should receive the package?', fr: 'Qui doit recevoir le colis ?', rw: 'Ni nde ugomba kwakira icyo wohereje?' },
  'Review the delivery and choose how to pay.': { en: 'Review the delivery and choose how to pay.', fr: 'Vérifiez la livraison et choisissez le mode de paiement.', rw: 'Ongera urebe amakuru y’itangwa ry’ikintu uhitemo uko wishyura.' },
  'Choose one': { en: 'Choose one', fr: 'Choisissez un type', rw: 'Hitamo kimwe' },
  'Add a package photo': { en: 'Add a package photo', fr: 'Ajouter une photo du colis', rw: 'Ongeraho ifoto y’icyo wohereza' },
  'Optional, but it helps the courier identify your item.': { en: 'Optional, but it helps the courier identify your item.', fr: 'Facultatif, mais cela aide le coursier à reconnaître votre colis.', rw: 'Si ngombwa, ariko bifasha utanga ibintu kumenya icyo wohereje.' },
  'Package photo': { en: 'Package photo', fr: 'Photo du colis', rw: 'Ifoto y’icyo wohereza' },
  'Remove photo': { en: 'Remove photo', fr: 'Supprimer la photo', rw: 'Kuraho ifoto' },
  'Choose from gallery': { en: 'Choose from gallery', fr: 'Choisir dans la galerie', rw: 'Hitamo mu mafoto yawe' },
  'Anything we should know?': { en: 'Anything we should know?', fr: 'Un détail à nous communiquer ?', rw: 'Hari ikindi twakagombye kumenya?' },
  'Use a Zana location code': { en: 'Use a Zana location code', fr: 'Utiliser un code de localisation Zana', rw: 'Koresha kode y’aho umuntu aherereye ya Zana' },
  'Calculating delivery price…': { en: 'Calculating delivery price…', fr: 'Calcul du prix de livraison…', rw: 'Turimo kubara ikiguzi cyo kugeza ikintu…' },
  'Estimated delivery fee': { en: 'Estimated delivery fee', fr: 'Frais de livraison estimés', rw: 'Amafaranga yo kugeza ikintu ateganyijwe' },
  'Estimated distance': { en: 'Estimated distance', fr: 'Distance estimée', rw: 'Intera iteganyijwe' },
  'Recipient details': { en: 'Recipient details', fr: 'Coordonnées du destinataire', rw: 'Amakuru y’uwo wohereza' },
  'We will contact the recipient when the courier is close.': { en: 'We will contact the recipient when the courier is close.', fr: 'Nous contacterons le destinataire à l’approche du coursier.', rw: 'Tuzavugana n’uwo wohereza igihe utanga ikintu azaba ageze hafi.' },
  'Recipient name': { en: 'Recipient name', fr: 'Nom du destinataire', rw: 'Izina ry’uwo wohereza' },
  'Recipient phone number': { en: 'Recipient phone number', fr: 'Téléphone du destinataire', rw: 'Nimero ya telefoni y’uwo wohereza' },
  'Enter a Rwanda mobile number with 9 digits.': { en: 'Enter a Rwanda mobile number with 9 digits.', fr: 'Saisissez un numéro mobile rwandais à 9 chiffres.', rw: 'Andika nimero ya telefoni yo mu Rwanda igizwe n’imibare 9.' },
  'The recipient only receives the package. You place and pay for this delivery.': { en: 'The recipient only receives the package. You place and pay for this delivery.', fr: 'Le destinataire reçoit uniquement le colis. Vous passez et payez cette livraison.', rw: 'Uwo wohereza ni we wakira ikintu gusa. Ni wowe utanga kandi ukishyura iri tumiza.' },
  'Delivery estimate': { en: 'Delivery estimate', fr: 'Estimation de livraison', rw: 'Ikiguzi cyo kugeza ikintu' },
  'Price unavailable. Go back and try again.': { en: 'Price unavailable. Go back and try again.', fr: 'Prix indisponible. Revenez en arrière et réessayez.', rw: 'Ikiguzi ntikibashije kuboneka. Subira inyuma wongere ugerageze.' },
  'Choose payment method': { en: 'Choose payment method', fr: 'Choisir le mode de paiement', rw: 'Hitamo uburyo bwo kwishyura' },
  'Wallet balance': { en: 'Wallet balance', fr: 'Solde du portefeuille', rw: 'Amafaranga ari muri Wallet' },
  'short': { en: 'short', fr: 'manquants', rw: 'abura' },
  'Pay the courier when they collect the package.': { en: 'Pay the courier when they collect the package.', fr: 'Payez le coursier lorsqu’il récupère le colis.', rw: 'Ishyura utanga ikintu igihe aje kukifata.' },
  "We'll send a payment prompt to this number:": { en: "We'll send a payment prompt to this number:", fr: 'Une demande de paiement sera envoyée à ce numéro :', rw: 'Tuzohereza ubusabe bwo kwishyura kuri iyi nimero:' },
  'Go back': { en: 'Go back', fr: 'Retour', rw: 'Subira inyuma' },
  'Back': { en: 'Back', fr: 'Retour', rw: 'Subira inyuma' },
  'Continue': { en: 'Continue', fr: 'Continuer', rw: 'Komeza' },
  'Confirm delivery': { en: 'Confirm delivery', fr: 'Confirmer la livraison', rw: 'Emeza kohereza' },
  'Food': { en: 'Food', fr: 'Repas', rw: 'Ibiryo' },
  'Clothes': { en: 'Clothes', fr: 'Vêtements', rw: 'Imyenda' },
  'Documents': { en: 'Documents', fr: 'Documents', rw: 'Inyandiko' },
  'Package': { en: 'Package', fr: 'Colis', rw: 'Ipaki' },
  'Medicine': { en: 'Medicine', fr: 'Médicaments', rw: 'Imiti' },
  'Groceries': { en: 'Groceries', fr: 'Courses', rw: 'Ibiribwa n’ibikoresho byo mu rugo' },
  'Gift': { en: 'Gift', fr: 'Cadeau', rw: 'Impano' },
  'Electronics': { en: 'Electronics', fr: 'Appareils électroniques', rw: 'Ibikoresho by’ikoranabuhanga' },
  'Shoes': { en: 'Shoes', fr: 'Chaussures', rw: 'Inkweto' },
  'Books': { en: 'Books', fr: 'Livres', rw: 'Ibitabo' },
  'Cosmetics': { en: 'Cosmetics', fr: 'Cosmétiques', rw: 'Amavuta n’ibikoresho by’isuku n’ubwiza' },
  'Household': { en: 'Household', fr: 'Articles ménagers', rw: 'Ibikoresho byo mu rugo' },
  'Other': { en: 'Other', fr: 'Autre', rw: 'Ibindi' },
  'Under 1 kg': { en: 'Under 1 kg', fr: 'Moins de 1 kg', rw: 'Munsi ya kg 1' },
  '1 – 5 kg': { en: '1 – 5 kg', fr: '1 à 5 kg', rw: 'Kg 1 kugeza kuri 5' },
  '5 – 10 kg': { en: '5 – 10 kg', fr: '5 à 10 kg', rw: 'Kg 5 kugeza kuri 10' },
  '10 – 20 kg': { en: '10 – 20 kg', fr: '10 à 20 kg', rw: 'Kg 10 kugeza kuri 20' },
  'Over 20 kg': { en: 'Over 20 kg', fr: 'Plus de 20 kg', rw: 'Hejuru ya kg 20' },
});


Object.assign(UI, {
  'The rider inspects every package before pickup to meet Zana security compliance.': {
    en: 'The rider inspects every package before pickup to meet Zana security compliance.',
    fr: 'Le coursier vérifie chaque colis avant la collecte afin de respecter les règles de sécurité de Zana.',
    rw: 'Mbere yo gufata ikintu, utanga ibintu arakigenzura kugira ngo hubahirizwe amabwiriza y’umutekano ya Zana.'
  },
});


// Premium profile and account hub translations.
Object.assign(UI, {
  'Profile': { en: 'Profile', fr: 'Profil', rw: 'Umwirondoro' },
  'Your Zana account': { en: 'Your Zana account', fr: 'Votre compte Zana', rw: 'Konti yawe ya Zana' },
  'Your account': { en: 'Your account', fr: 'Votre compte', rw: 'Konti yawe' },
  'Edit': { en: 'Edit', fr: 'Modifier', rw: 'Hindura' },
  'Account': { en: 'Account', fr: 'Compte', rw: 'Konti' },
  'Your activity': { en: 'Your activity', fr: 'Votre activité', rw: 'Ibikorwa byawe' },
  'Support & safety': { en: 'Support & safety', fr: 'Assistance et sécurité', rw: 'Ubufasha n’umutekano' },
  'Preferences': { en: 'Preferences', fr: 'Préférences', rw: 'Ibyo ukunda' },
  'Balance & payments': { en: 'Balance & payments', fr: 'Solde et paiements', rw: 'Amafaranga na serivisi zo kwishyura' },
  'Track your items': { en: 'Track your items', fr: 'Suivre vos colis', rw: 'Kurikirana ibyo wohereje' },
  'Rewards': { en: 'Rewards', fr: 'Récompenses', rw: 'Ibihembo' },
  'Manage your personal details': { en: 'Manage your personal details', fr: 'Gérer vos informations personnelles', rw: 'Genzura amakuru yawe bwite' },
  'Home, work and favourite places': { en: 'Home, work and favourite places', fr: 'Domicile, travail et lieux favoris', rw: 'Ahantu hatandukanye ukunda kujya' },
  'Wallet and payment options': { en: 'Wallet and payment options', fr: 'Portefeuille et moyens de paiement', rw: 'Wallet n’uburyo bwo kwishyura' },
  'Your previous journeys': { en: 'Your previous journeys', fr: 'Vos trajets précédents', rw: 'Ingendo wakoze mbere' },
  'Deliveries and shopping orders': { en: 'Deliveries and shopping orders', fr: 'Livraisons et commandes', rw: 'Ibyo watumije n’ibyo wohereje' },
  'Your rewards and benefits': { en: 'Your rewards and benefits', fr: 'Vos récompenses et avantages', rw: 'Ibihembo n’inyungu byawe' },
  'Your safety tools and preferences': { en: 'Your safety tools and preferences', fr: 'Vos outils et préférences de sécurité', rw: 'Ibikoresho n’amahitamo by’umutekano wawe' },
  'We are here when you need us': { en: 'We are here when you need us', fr: 'Nous sommes là quand vous en avez besoin', rw: 'Turi hano igihe udukeneye' },
  'Choose your preferred language': { en: 'Choose your preferred language', fr: 'Choisissez votre langue préférée', rw: 'Hitamo ururimi wifuza gukoresha' },
  'Choose language': { en: 'Choose language', fr: 'Choisir la langue', rw: 'Hitamo ururimi' },
  'Logging out…': { en: 'Logging out…', fr: 'Déconnexion…', rw: 'Urimo gusohoka…' },
  'Close': { en: 'Close', fr: 'Fermer', rw: 'Funga' },
});


// Support centre translations retained from the latest main branch.
Object.assign(UI, {
  'Report a problem': { en: 'Report a problem', fr: 'Signaler un problème', rw: 'Tanga raporo y’ikibazo' },
  'Tell us what happened and our support team will follow up.': { en: 'Tell us what happened and our support team will follow up.', fr: 'Expliquez-nous ce qui s’est passé et notre équipe vous répondra.', rw: 'Tubwire ibyabaye, itsinda ryacu ry’ubufasha rizagukurikirana.' },
  'What do you need help with?': { en: 'What do you need help with?', fr: 'De quoi avez-vous besoin ?', rw: 'Ni iki ukeneye gufashwamo?' },
  'General question': { en: 'General question', fr: 'Question générale', rw: 'Ikibazo rusange' },
  'Ride': { en: 'Ride', fr: 'Trajet', rw: 'Urugendo' },
  'Delivery': { en: 'Delivery', fr: 'Livraison', rw: 'Kohereza ibintu' },
  'Food or order': { en: 'Food or order', fr: 'Repas ou commande', rw: 'Ibiryo cyangwa ibyo watumije' },
  'Payment or wallet': { en: 'Payment or wallet', fr: 'Paiement ou portefeuille', rw: 'Kwishyura cyangwa Wallet' },
  'Driver': { en: 'Driver', fr: 'Chauffeur', rw: 'Umushoferi' },
  'Merchant': { en: 'Merchant', fr: 'Commerçant', rw: 'Umucuruzi' },
  'Safety concern': { en: 'Safety concern', fr: 'Problème de sécurité', rw: 'Ikibazo cy’umutekano' },
  'My account': { en: 'My account', fr: 'Mon compte', rw: 'Konti yanjye' },
  'Subject': { en: 'Subject', fr: 'Objet', rw: 'Umutwe w’ikibazo' },
  'Briefly describe your issue': { en: 'Briefly describe your issue', fr: 'Décrivez brièvement votre problème', rw: 'Sobanura muri make ikibazo ufite' },
  'Details': { en: 'Details', fr: 'Détails', rw: 'Ibisobanuro' },
  'Include what happened and how we can help.': { en: 'Include what happened and how we can help.', fr: 'Expliquez ce qui s’est passé et comment nous pouvons vous aider.', rw: 'Sobanura ibyabaye n’uburyo twagufasha.' },
  'Ride, order or payment reference (optional)': { en: 'Ride, order or payment reference (optional)', fr: 'Référence du trajet, de la commande ou du paiement (facultatif)', rw: 'Nimero y’urugendo, itegeko cyangwa ubwishyu (si ngombwa)' },
  'Enter a reference number if you have one': { en: 'Enter a reference number if you have one', fr: 'Saisissez une référence si vous en avez une', rw: 'Andikamo nimero y’icyo kibazo niba uyifite' },
  'Support request sent': { en: 'Support request sent', fr: 'Demande envoyée', rw: 'Ubutumwa bwo gusaba ubufasha bwoherejwe' },
  'Your reference number is': { en: 'Your reference number is', fr: 'Votre numéro de référence est', rw: 'Nimero yawe yo gukurikirana ni' },
  'Our team will review your request. You can track its status below.': { en: 'Our team will review your request. You can track its status below.', fr: 'Notre équipe examinera votre demande. Vous pouvez suivre son état ci-dessous.', rw: 'Itsinda ryacu rirasuzuma ubusabe bwawe. Ushobora gukurikirana uko buhagaze hano hasi.' },
  'Submit another request': { en: 'Submit another request', fr: 'Envoyer une autre demande', rw: 'Ohereza ubundi busabe' },
  'Send to ZANA Support': { en: 'Send to ZANA Support', fr: 'Envoyer au support ZANA', rw: 'Ohereza ku bufasha bwa ZANA' },
  'Your support requests': { en: 'Your support requests', fr: 'Vos demandes de support', rw: 'Ubusabe bwawe bw’ubufasha' },
  'Your submitted requests will appear here.': { en: 'Your submitted requests will appear here.', fr: 'Vos demandes apparaîtront ici.', rw: 'Ubusabe wohereje buzagaragara hano.' },
  'Frequently asked questions': { en: 'Frequently asked questions', fr: 'Questions fréquentes', rw: 'Ibibazo bikunze kubazwa' },
  'Please log in to submit a support request.': { en: 'Please log in to submit a support request.', fr: 'Connectez-vous pour envoyer une demande de support.', rw: 'Banza winjire muri konti yawe kugira ngo usabe ubufasha.' },
  'Could not submit your request. Please try again.': { en: 'Could not submit your request. Please try again.', fr: 'Impossible d’envoyer votre demande. Réessayez.', rw: 'Ntibyashobotse kohereza ubusabe bwawe. Ongera ugerageze.' },
  'For immediate danger, contact local emergency services. Do not use this form for emergencies.': { en: 'For immediate danger, contact local emergency services. Do not use this form for emergencies.', fr: 'En cas de danger immédiat, contactez les services d’urgence locaux. N’utilisez pas ce formulaire pour les urgences.', rw: 'Mu gihe hari akaga kihutirwa, hamagara ubutabazi. Ntukoreshe iyi fomu mu bihe byihutirwa.' },
  'Resolution': { en: 'Resolution', fr: 'Résolution', rw: 'Igisubizo' },
  'Open': { en: 'Open', fr: 'Ouvert', rw: 'Kirafunguye' },
  'In progress': { en: 'In progress', fr: 'En cours', rw: 'Kirimo gukorwa' },
  'Waiting for you': { en: 'Waiting for you', fr: 'En attente de votre réponse', rw: 'Gutegereza igisubizo cyawe' },
  'Escalated': { en: 'Escalated', fr: 'Transmis au niveau supérieur', rw: 'Cyoherejwe ku rwego rwo hejuru' },
  'Resolved': { en: 'Resolved', fr: 'Résolu', rw: 'Cyakemutse' },
  'Closed': { en: 'Closed', fr: 'Fermé', rw: 'Cyafunzwe' },
});

Object.assign(UI, {
  'Browse Local Shops': { en: 'Browse Local Shops', fr: 'Parcourir les commerces locaux', rw: 'Reba amaduka yo hafi' },
  'Everything you need, nearby.': { en: 'Everything you need, nearby.', fr: 'Tout ce qu’il vous faut, à proximité.', rw: 'Ibyo ukeneye byose hafi yawe.' },
  'Shop from local markets and stores in one place.': { en: 'Shop from local markets and stores in one place.', fr: 'Faites vos achats dans les marchés et commerces locaux au même endroit.', rw: 'Gurira mu masoko no mu maduka yo hafi yawe ahantu hamwe.' },
  'Choose where you want to shop.': { en: 'Choose where you want to shop.', fr: 'Choisissez où vous souhaitez faire vos achats.', rw: 'Hitamo aho ushaka guhaha.' },
  'Local Markets': { en: 'Local Markets', fr: 'Marchés locaux', rw: 'Amasoko yo hafi' },
  'Fresh produce and everyday market essentials.': { en: 'Fresh produce and everyday market essentials.', fr: 'Produits frais et articles essentiels du marché.', rw: 'Imbuto, imboga n’ibindi bikenerwa ku isoko buri munsi.' },
  'Local Stores': { en: 'Local Stores', fr: 'Magasins locaux', rw: 'Amaduka yo hafi' },
  'Products from shops and registered merchants near you.': { en: 'Products from shops and registered merchants near you.', fr: 'Produits des magasins et commerçants près de chez vous.', rw: 'Ibicuruzwa byo mu maduka n’abacuruzi bo hafi yawe.' },
  'Market & Shop': { en: 'Market & Shop', fr: 'Marché et boutiques', rw: 'Isoko n’amaduka' },
  'Around you': { en: 'Around you', fr: 'Autour de vous', rw: 'Hafi yawe' },
  'Buy from your local market': { en: 'Buy from your local market', fr: 'Achetez dans votre marché local', rw: 'Gura ku isoko ryo hafi yawe' },
  'Explore nearby markets and get fresh everyday essentials delivered to you.': { en: 'Explore nearby markets and get fresh everyday essentials delivered to you.', fr: 'Découvrez les marchés proches et faites-vous livrer vos produits frais du quotidien.', rw: 'Reba amasoko akwegereye maze uhabwe ibicuruzwa by’ibanze bishya.' },
  'Explore local markets': { en: 'Explore local markets', fr: 'Découvrir les marchés locaux', rw: 'Reba amasoko yo hafi yawe' },
  'More ways to shop': { en: 'More ways to shop', fr: 'Plus de façons de faire vos achats', rw: 'Ubundi buryo bwo guhaha' },
  'Shop from local stores': { en: 'Shop from local stores', fr: 'Achetez dans les boutiques locales', rw: 'Gura mu maduka yo hafi yawe' },
  'Browse products from stores and merchants near you.': { en: 'Browse products from stores and merchants near you.', fr: 'Parcourez les produits des boutiques et commerçants près de vous.', rw: 'Reba ibicuruzwa byo mu maduka n’abacuruzi bakwegereye.' },
  'Browse local shops': { en: 'Browse local shops', fr: 'Parcourir les boutiques locales', rw: 'Reba amaduka yo hafi yawe' },
  'Find groceries, household goods and everyday essentials.': { en: 'Find groceries, household goods and everyday essentials.', fr: 'Trouvez des courses, des articles ménagers et des produits essentiels.', rw: 'Shaka ibiribwa, ibikoresho byo mu rugo n’ibindi bikenerwa buri munsi.' },
  'Explore local markets and have your shopping delivered': { en: 'Explore local markets and have your shopping delivered', fr: 'Découvrez les marchés locaux et faites-vous livrer vos achats', rw: 'Reba amasoko yo hafi yawe maze ugemurirwe ibyo waguze' },
  'Messages are translated into your selected language': { en: 'Messages are translated into your selected language', fr: 'Les messages sont traduits dans la langue choisie', rw: 'Ubutumwa buhindurwa mu rurimi wahisemo' },
  'Translated automatically': { en: 'Translated automatically', fr: 'Traduit automatiquement', rw: 'Byahinduwe mu buryo bwikora' },
  'See original': { en: 'See original', fr: 'Voir l’original', rw: 'Reba ubutumwa bw’umwimerere' },
  'Hide original': { en: 'Hide original', fr: 'Masquer l’original', rw: 'Hisha ubutumwa bw’umwimerere' },
});

Object.assign(UI, {
  'Order progress': { en: 'Order progress', fr: 'Progression de la commande', rw: 'Aho ibyo watumije bigeze' },
  'Drop-off': { en: 'Drop-off', fr: 'Livraison', rw: 'Aho bigezwa' },
  'Rate delivery': { en: 'Rate delivery', fr: 'Évaluer la livraison', rw: 'Tanga amanota ku kugeza ibintu' },
  'Order total': { en: 'Order total', fr: 'Total de la commande', rw: 'Amafaranga yose y’itegeko' },
  'Could not cancel this order.': { en: 'Could not cancel this order.', fr: 'Impossible d’annuler cette commande.', rw: 'Ntibyashobotse guhagarika iri tegeko.' },
  'Close details': { en: 'Close details', fr: 'Fermer les détails', rw: 'Funga ibisobanuro' },
  'Item': { en: 'Item', fr: 'Article', rw: 'Igicuruzwa' },
  'Prep': { en: 'Prep', fr: 'Préparation', rw: 'Gutegura' },
  'Preparation': { en: 'Preparation', fr: 'Préparation', rw: 'Igihe cyo gutegura' },
  'Estimated arrival': { en: 'Estimated arrival', fr: 'Arrivée estimée', rw: 'Igihe biteganyijwe kugeraho' },
  'reviews': { en: 'reviews', fr: 'avis', rw: 'ibitekerezo' },
  'verified reviews': { en: 'verified reviews', fr: 'avis vérifiés', rw: 'ibitekerezo byemejwe' },
  'New restaurant': { en: 'New restaurant', fr: 'Nouveau restaurant', rw: 'Resitora nshya' },
  'New restaurant — be the first to review': { en: 'New restaurant — be the first to review', fr: 'Nouveau restaurant — soyez le premier à donner votre avis', rw: 'Resitora nshya — ba uwa mbere kuyitangaho igitekerezo' },
  'Preparation estimate based on recent completed orders': { en: 'Preparation estimate based on recent completed orders', fr: 'Temps de préparation estimé selon les commandes récemment terminées', rw: 'Igihe cyo gutegura gishingiye ku byohererejwe biherutse kurangira' },
  'Rate restaurant': { en: 'Rate restaurant', fr: 'Évaluer le restaurant', rw: 'Tanga amanota kuri resitora' },
  'How was the restaurant?': { en: 'How was the restaurant?', fr: 'Comment était le restaurant ?', rw: 'Resitora yakugendekeye ite?' },
});
