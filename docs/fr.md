# Stan Nancy

## Présentation

Cette intégration amène le **réseau Stan** dans Gladys : les bus de la Métropole du Grand Nancy. Elle donne les **prochains départs, corrigés en temps réel, avec leur retard**, aux arrêts que vous choisissez (trois dans le formulaire, jusqu’à 10 de plus avec un bouton), filtrés par ligne et par direction. Chaque arrêt devient un appareil à afficher sur un tableau de bord et à utiliser dans des scènes.

Les données viennent de l’**open data officiel du réseau Stan** (Métropole du Grand Nancy, publié par Fluo Grand Est) sous Licence Ouverte 2.0 (Etalab) : ni compte ni clé à créer. Les **horaires** (GTFS) sont redemandés une fois par jour, téléchargés seulement s’ils ont changé, et gardés par l’intégration. Le **temps réel** (GTFS-RT) de tout le réseau est lu en **une seule requête pour tous les arrêts suivis**, chaque minute par défaut (toutes les 10 minutes quand aucun arrêt n’annonce rien dans la demi-heure, la nuit).

Stan donne l’**heure estimée de ses bus pour les deux heures à venir** : ces départs ont leur heure estimée et leur retard. Les autres sont les **horaires théoriques**, marqués « (théorique) » — comme un bus qui n’a pas encore quitté son terminus : Stan répète alors son horaire, sans mesure. Les **courses supprimées** et les **arrêts non desservis** (déviations) sont signalés ; un bus déjà passé n’est plus annoncé, même s’il était en avance.

Stan ne publie **pas d’info trafic** dans son open data : l’intégration n’en montre donc pas. Les messages de perturbation restent sur [reseau-stan.com](https://www.reseau-stan.com/).

C’est une intégration **cloud** : elle contacte seulement `api.grandest2.cityway.fr` (horaires) et `proxy.transport.data.gouv.fr` (temps réel). Rien d’autre ne quitte votre réseau.

## Prérequis

- Gladys Assistant 5.3.0 ou plus récent.
- Rien d’autre : l’open data du réseau Stan ne demande pas de compte.

## Configuration

| Champ                 | Quoi saisir                                                                                                                                   |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Arrêt 1, 2, 3         | Le nom de l’arrêt tel qu’écrit dessus (« Place Charles III - Point Central », « Gare - Saint-Léon ») ou l’identifiant d’un quai (« NYCOU0 »). |
| Ligne                 | Seulement cette ligne : « T1 » à « T5 », « 11 », « 14exp », « Corol », « Citadine 1 ». Vide : toutes les lignes de l’arrêt.                   |
| Direction             | Seulement les destinations qui contiennent ces mots : « Essey », « Brabois \| Vandoeuvre ». Vide : les deux sens.                             |
| Lecture du temps réel | Toutes les 30 secondes, chaque minute, toutes les 2 minutes ou toutes les 5 minutes.                                                          |
| Langue des textes     | Noms des appareils, résumés et sorties des scènes. Les noms d’arrêts et les destinations restent en français.                                 |

Un arrêt réunit les quais d’un même nom au même endroit : « Place Stanislas - Dom Calmet » donne les bus des deux sens. Attention aux noms proches : « Point Central » est l’arrêt du T1, « Place Charles III - Point Central » celui des autres lignes, à 100 m. Un même nom dans deux communes fait deux arrêts (Gambetta à Nancy et à Maxéville, Emile Gallé à Essey et à Heillecourt) : leurs lignes les distinguent. Le bouton **Chercher un arrêt** donne les arrêts qui contiennent quelques mots, avec les identifiants de leurs quais et leurs lignes (« Gare - Saint-Léon [NYKEN1, TRLEO0, TRLEO1] → T1, T2, T3, T4, 11, 16, Corol »). Quelques mots suffisent quand un seul arrêt les contient. **Tester la connexion** redemande les horaires et lit aussitôt chaque arrêt.

Une ligne s’écrit comme sur le bus : « T1 » à « T5 » (les lignes Tempo ; « tempo 1 » ou « 1 » marchent aussi), « 11 » à « 67 », « 14exp » (l’express ; « 14 » marche aussi), « Corol », « Citadine 1 » et « Citadine 2 », « Pleine Lune » (la ligne de nuit). La ligne de soirée **FLEXO** (depuis République, le bus dépose chacun là où il le demande) n’est pas proposée : l’open data la décrit comme une boucle par un arrêt fictif, ce qui annoncerait un bus « vers République » depuis République. Les arrêts **sur réservation** ne sont jamais annoncés comme des départs.

Plus d’arrêts que les trois du formulaire (domicile, travail, école…) : **Ajouter un arrêt** prend les trois mêmes champs — arrêt, ligne, direction — et suit jusqu’à 10 arrêts de plus. **Lister les arrêts** montre tous les arrêts suivis, numérotés ; **Retirer un arrêt** prend ce numéro (ou le nom). Les arrêts ajoutés sont gardés dans la configuration de Gladys, donc dans ses sauvegardes.

## Utilisation

### Appareils

Dans l’onglet **Découvrir**, créez les appareils voulus : **Stan \<arrêt\>**, avec le prochain départ en texte (« T1 → Essey Mouzimpré · 3 min (+1 min de retard) »), l’attente du prochain départ et du suivant (minutes), et le retard du prochain (minutes, publié seulement quand il est suivi en temps réel).

La nuit, sans départ dans les trois heures, l’appareil donne le premier départ du matin.

### Widget du tableau de bord

![Le widget des départs Stan à l’arrêt Place Stanislas - Dom Calmet (illustration générée, pas une capture d’écran)](https://raw.githubusercontent.com/William-De71/gladys-stan-nancy/main/docs/assets/widgets.fr.png)

**Départs à Nancy** : les prochains départs d’un arrêt, en compact. Une ligne par ligne et destination, avec ses deux prochains départs, chacun avec son unité (« 2 min · 17 min » ; l’heure au-delà d’une heure d’attente : « 23:55 · 00:05 »). Un départ d’un autre jour donne son jour (« demain 05:30 ») et s’affiche alors seul. Les courses supprimées dans l’heure et les arrêts non desservis sont affichés (« 7 min · supprimé 18:58 · 22 min ») et passent la ligne en orange, comme un retard de 5 minutes ou plus. Quand une ligne est trop longue, le départ d’après part en premier, puis les suppressions : le prochain départ reste toujours. Le réglage **Trajets affichés** fixe le nombre de lignes. Choisissez un arrêt suivi, ou saisissez n’importe quel arrêt (et une ligne) dans les réglages du widget. Avec **Plusieurs arrêts**, un widget montre plusieurs appareils d’arrêt : ceux d’un même arrêt sont réunis sous son nom ; pour des arrêts différents, chaque arrêt commence par une ligne à son nom.

### Scènes

Déclencheurs, une fois par changement (la première lecture sert seulement de référence) :

- **Stan : départ bientôt** : un départ d’un arrêt suivi part dans 2, 3, 5, 10, 15 ou 20 minutes, compté sur son estimation en temps réel.
- **Stan : départ supprimé** : une course de l’heure à venir d’un arrêt suivi est supprimée, ou ne dessert pas l’arrêt (déviation).

Chacun donne une phrase toute prête, `{{triggerEvent.data.summary}}`, et ses valeurs (ligne, destination, heure, retard…). L’action **Stan : prochains départs** renvoie le même genre de valeurs, à mettre dans un message ou à tester dans une condition.

Exemples :

- Quand le T1 vers Essey Mouzimpré part de Gare - Saint-Léon dans 10 minutes → passer la lampe de l’entrée en vert.
- Quand un départ de votre arrêt est supprimé → envoyer le résumé sur votre téléphone avant de partir.
- Chaque jour de semaine à 7 h 30 → lire les prochains départs de votre arrêt et les faire annoncer par l’enceinte de la cuisine.

### Transport

Cloud uniquement : les données viennent d’internet. Les horaires une fois par jour, le temps réel de tout le réseau en une requête.

## Dépannage

- **« Inconnu ou ambigu »** : utilisez **Chercher un arrêt**, puis copiez le nom exact ou un identifiant de quai ; pour une ligne, son nom comme sur le bus (« T1 », « 11 », « 14exp », « Corol »).
- **« (théorique) » après un départ** : la course n’est pas encore suivie en temps réel (Stan envoie les deux heures à venir, et un bus encore à son terminus n’a pas de mesure) ; l’heure est celle des horaires.
- **Aucun départ dans la direction saisie** : les destinations sont les derniers arrêts des courses (« Essey Mouzimpré », « Vandoeuvre Brabois - H. », « Laxou Sapiniere », « Laneuveville Centre ») ; videz la direction pour toutes les voir.
- **FLEXO manque** : elle n’est pas proposée, voir Configuration.
- **Pas d’info trafic** : Stan ne la publie pas dans son open data ; consultez reseau-stan.com.
- **« L’open data du réseau Stan ne répond pas »** : l’intégration réessaie à chaque lecture ; en attendant, les départs viennent des horaires gardés.
- **Pour signaler un problème** : appuyez sur **Diagnostic**, puis copiez les lignes commençant par « Stan diagnostic » de l’onglet Journaux dans une issue GitHub ou une réponse sur le forum, avec les versions de Gladys et de l’intégration.
