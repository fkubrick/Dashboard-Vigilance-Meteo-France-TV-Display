# 🌦️ Dashboard Vigilance Météo France (TV Display)

Webpage optimisée pour écran de monitoring/TV affichant la carte de vigilance Météo France.

## ✨ Caractéristiques
- **Alternance automatique** : Alterne entre la carte du jour (J) et du lendemain (J+1) toutes les 30 secondes.
- **Scroll Intelligent** : Si la liste des départements est longue, le texte défile automatiquement.
- **Auto-Refresh** : Les données sont mises à jour toutes les 10 minutes.
- **Design Sombre** : Optimisé pour une lisibilité maximale sur grand écran.

## 🛠️ Installation
1. Clonez ce dépôt.
2. Créez un fichier `js/.env.json` basé sur `js/.env.json.example`.
3. Obtenez un token API gratuit sur le [Portail API Météo France](https://portail-api.meteofrance.fr/).
4. Déployez sur un serveur supportant PHP (pour le proxy CORS).

## DIVERS
Test.html permet de visualiser une journée sans alertes vigilance.

## NOTE IMPORTANTE

Dans app.js, une vérification est ajouté spécifiquement pour le cache Yodeck (une app en ligne de digital signage), cette ligne est optionnelle:

`JavaScript
document.title = JSON.stringify({ ready_for_cache: true, valid_for: 480 });`# Vigilance-m-t-o-M-t-o-france-for-Digital-signage
Webpage optimisée pour écran de monitoring/TV affichant la carte de vigilance Météo France.
