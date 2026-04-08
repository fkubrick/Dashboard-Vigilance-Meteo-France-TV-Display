class WeatherApp {
    constructor() {
        this.showingDayJ = true; // Pour suivre quelle carte est affichée
        this.currentBlobUrls = []; // Pour suivre les URLs des blobs
        this.scrollInterval = null;
        this.lastUpdateTime = null;
        this.intervals = {};
        this.init();
    }

    init() {
        console.log('Initialisation de l\'application de vigilance météo');
        
        // Afficher le loader immédiatement
        this.displayLoader();
        
        // Premier chargement des données: fonction necessaire pour le cache Yodeck
        this.updateWeather().then(() => {
            if (this.imageJBlob && this.imageJ1Blob && this.vigilanceDataJ && this.vigilanceDataJ1) {
                console.log('✅ Application prête pour le cache Yodeck');
                document.title = JSON.stringify({
                    ready_for_cache: true,
                    valid_for: 480
                });
            }
        });

        // Mise en place des intervalles
        this.intervals = {
            // Alternance entre les cartes J et J+1
            map: setInterval(() => this.toggleMap(), 30000),
            // Actualisation des données toutes les 10 minutes
            data: setInterval(() => {
                console.log('🔄 Actualisation périodique des données');
                this.updateWeather();
            }, CONFIG.REFRESH_INTERVAL)
        };

        // Gestion des erreurs d'intervalle
        window.addEventListener('error', (e) => {
            console.error('Erreur détectée:', e);
            // Tentative de récupération
            this.cleanup();
            this.init();
        });
    }

    displayLoader() {
        const container = document.getElementById('departments-container');
        container.innerHTML = `
            <div class="loader-container">
                <div class="loader-content">
                    <div class="loader-spinner"></div>
                    <div class="loader-text">Mise à jour des données météo...</div>
                </div>
            </div>
        `;
    }

    async retryFetch(url, options, maxRetries = 3) {
        let lastError;
        for (let i = 0; i < maxRetries; i++) {
            try {
                const response = await fetch(url, options);
                // En mode no-cors, le status est toujours 0, donc on ne peut pas vérifier response.ok
                if (options.mode === 'no-cors' || response.ok) return response;
                lastError = new Error(`HTTP error! status: ${response.status}`);
            } catch (error) {
                console.warn(`Tentative ${i + 1}/${maxRetries} échouée pour ${url}:`, error);
                lastError = error;
                await new Promise(resolve => setTimeout(resolve, 1000 * (i + 1)));
            }
        }
        throw lastError;
    }

    async updateWeather() {
        try {
            const timestamp = Date.now();
            const proxyUrl = window.location.origin + '/proxy.php';
            
            const urls = {
                imageJ: `${CONFIG.API_BASE_URL}/vignettenationale-J/encours?nocache=${timestamp}`,
                imageJ1: `${CONFIG.API_BASE_URL}/vignettenationale-J1/encours?nocache=${timestamp}`,
                vigilance: `${CONFIG.API_BASE_URL}/cartevigilance/encours`
            };

            console.log('🔄 Chargement des données avec timestamp:', timestamp);
            console.log('📍 Utilisation du proxy:', proxyUrl);

            const commonConfig = {
                mode: 'cors',
                cache: 'no-cache',
                credentials: 'omit'
            };

            try {
                console.log('Tentative de requête via le proxy...');
                
                // Fonction pour construire l'URL du proxy
                const buildProxyUrl = (url) => {
                    const params = new URLSearchParams({
                        url: url,
                        apikey: CONFIG.API_TOKEN
                    });
                    return `${proxyUrl}?${params.toString()}`;
                };

                // Requêtes avec gestion d'erreurs détaillée
                const [imageJResponse, imageJ1Response, vigilanceResponse] = await Promise.all([
                    fetch(buildProxyUrl(urls.imageJ), {
                        ...commonConfig,
                        headers: { 'Accept': 'image/png' }
                    }).catch(error => {
                        console.error('Erreur lors de la récupération de l\'image J:', error);
                        throw error;
                    }),
                    fetch(buildProxyUrl(urls.imageJ1), {
                        ...commonConfig,
                        headers: { 'Accept': 'image/png' }
                    }).catch(error => {
                        console.error('Erreur lors de la récupération de l\'image J+1:', error);
                        throw error;
                    }),
                    fetch(buildProxyUrl(urls.vigilance), {
                        ...commonConfig,
                        headers: { 'Accept': 'application/json' }
                    }).catch(error => {
                        console.error('Erreur lors de la récupération des données de vigilance:', error);
                        throw error;
                    })
                ]);

                // Vérification détaillée des réponses
                const responses = {
                    imageJ: imageJResponse,
                    imageJ1: imageJ1Response,
                    vigilance: vigilanceResponse
                };

                for (const [key, response] of Object.entries(responses)) {
                    console.log(`Réponse ${key}:`, {
                        ok: response.ok,
                        status: response.status,
                        statusText: response.statusText,
                        type: response.type,
                        headers: Object.fromEntries(response.headers.entries())
                    });
                }

                // Vérification des réponses
                if (!imageJResponse.ok || !imageJ1Response.ok || !vigilanceResponse.ok) {
                    throw new Error(`Erreur HTTP: ${imageJResponse.status}/${imageJ1Response.status}/${vigilanceResponse.status}`);
                }

                // Traitement des réponses avec vérification des types
                const [imageJBlob, imageJ1Blob, vigilanceText] = await Promise.all([
                    imageJResponse.blob(),
                    imageJ1Response.blob(),
                    vigilanceResponse.text()
                ]);

                // Vérification des blobs d'images
                if (!imageJBlob.type.startsWith('image/') || !imageJ1Blob.type.startsWith('image/')) {
                    throw new Error('Format d\'image invalide reçu du serveur');
                }

                // Parse des données JSON avec vérification
                let vigilanceData;
                try {
                    if (!vigilanceText || vigilanceText.trim() === '') {
                        throw new Error('Réponse vide du serveur');
                    }
                    if (!vigilanceText.trim().startsWith('{') && !vigilanceText.trim().startsWith('[')) {
                        console.error('Contenu reçu (non-JSON):', vigilanceText.substring(0, 500));
                        throw new SyntaxError('La réponse ne commence pas par un objet JSON');
                    }
                    vigilanceData = JSON.parse(vigilanceText);
                    if (!vigilanceData.product || !vigilanceData.product.periods) {
                        throw new Error('Structure de données de vigilance invalide');
                    }
                } catch (e) {
                    console.error('Erreur lors du parsing JSON:', e);
                    throw new Error('Données de vigilance invalides');
                }

                // Stockage des données
                this.imageJBlob = imageJBlob;
                this.imageJ1Blob = imageJ1Blob;
                this.vigilanceDataJ = {
                    product: {
                        periods: [{
                            ...vigilanceData.product.periods.find(p => p.echeance === 'J'),
                            timelaps: vigilanceData.product.periods.find(p => p.echeance === 'J')?.timelaps
                        }].filter(Boolean)
                    }
                };
                this.vigilanceDataJ1 = {
                    product: {
                        periods: [{
                            ...vigilanceData.product.periods.find(p => p.echeance === 'J1'),
                            timelaps: vigilanceData.product.periods.find(p => p.echeance === 'J1')?.timelaps
                        }].filter(Boolean)
                    }
                };

                // Log de la structure complète des données
                console.log('🔍 Structure complète des données:', JSON.stringify(vigilanceData, null, 2));

                // Log des périodes
                console.log('📅 Périodes disponibles:', vigilanceData.product.periods.map(p => ({
                    echeance: p.echeance,
                    debut: p.begin_validity_time,
                    fin: p.end_validity_time
                })));

                // Log détaillé de la première période
                const firstPeriod = vigilanceData.product.periods[0];
                console.log('🔎 Détails de la première période:', {
                    echeance: firstPeriod.echeance,
                    debut: firstPeriod.begin_validity_time,
                    fin: firstPeriod.end_validity_time,
                    domains: firstPeriod.timelaps?.domain_ids?.map(d => ({
                        id: d.domain_id,
                        nom: this.getDepartmentName(d.domain_id),
                        phenomenes: d.phenomenon_items.map(p => ({
                            id: p.phenomenon_id,
                            nom: this.getPhenomenonName(p.phenomenon_id),
                            couleur: p.phenomenon_max_color_id
                        }))
                    }))
                });

                // Modification de la détection des départements en vigilance
                const departementsEnVigilance = firstPeriod.timelaps?.domain_ids
                    ?.filter(domain => domain.domain_id !== "FRA")
                    ?.filter(domain => {
                        const hasVigilance = domain.phenomenon_items.some(item => item.phenomenon_max_color_id > 1);
                        console.log(` Département ${this.getDepartmentName(domain.domain_id)}: ${hasVigilance ? 'en vigilance' : 'pas en vigilance'}`);
                        return hasVigilance;
                    })
                    ?.map(domain => ({
                        departement: this.getDepartmentName(domain.domain_id),
                        phenomenes: domain.phenomenon_items
                            .filter(p => p.phenomenon_max_color_id > 1)
                            .map(p => ({
                                nom: this.getPhenomenonName(p.phenomenon_id),
                                niveau: this.getVigilanceLevel(p.phenomenon_max_color_id)
                            }))
                    }));

                if (departementsEnVigilance?.length > 0) {
                    console.log('🚨 Départements en vigilance:', departementsEnVigilance);
                } else {
                    console.log('✅ Aucun département en vigilance');
                }

                // log pour vérifier la structure
                console.log('📋 Données séparées:', {
                    'J': this.vigilanceDataJ.product.periods[0]?.timelaps?.domain_ids?.length,
                    'J1': this.vigilanceDataJ1.product.periods[0]?.timelaps?.domain_ids?.length
                });

                console.log('✨ Mise à jour terminée avec succès');
                
                // Après une mise à jour réussie
                this.lastUpdateTime = new Date();
                this.updateUI();

            } catch (error) {
                console.error('🔥 Erreur:', error);
                this.displayError(error.message);
            }
        } catch (error) {
            console.error('🔥 Erreur:', error);
            this.displayError(error.message);
        }
    }

    toggleMap() {
        this.showingDayJ = !this.showingDayJ;
        this.updateUI();
    }

    updateUI() {
        if (!this.imageJBlob || !this.imageJ1Blob || !this.vigilanceDataJ || !this.vigilanceDataJ1) return;

        // Nettoyage des anciennes URLs
        this.currentBlobUrls.forEach(url => URL.revokeObjectURL(url));
        this.currentBlobUrls = [];

        // Création des nouvelles URLs
        const currentImageUrl = URL.createObjectURL(this.showingDayJ ? this.imageJBlob : this.imageJ1Blob);
        this.currentBlobUrls.push(currentImageUrl);

        const container = document.getElementById('departments-container');
        container.innerHTML = `
            <div class="map-container">
                <div class="map-title">
                    ${this.showingDayJ ? "AUJOURD'HUI" : 'DEMAIN'}
                </div>
                <img class="vigilance-map" 
                     src="${currentImageUrl}" 
                     alt="Carte de vigilance">
                <div class="update-info">
                    Mise à jour : ${new Date().toLocaleString('fr-FR')}
                </div>
            </div>
            <div class="text-container">
                ${this.createAlertsHTML(this.showingDayJ ? this.vigilanceDataJ : this.vigilanceDataJ1)}
            </div>
        `;

        // Après le rendu du HTML, on initialise le défilement
        this.initializeScroll();
    }

    initializeScroll() {
        // On arrête l'ancien intervalle de défilement s'il existe
        if (this.scrollInterval) {
            clearInterval(this.scrollInterval);
        }

        const textContainer = document.querySelector('.text-container');
        const alertsContainer = document.querySelector('.alerts-container');

        if (!textContainer || !alertsContainer) return;

        // On vérifie si le contenu dépasse
        if (alertsContainer.scrollHeight > textContainer.clientHeight) {
            console.log('📜 Contenu dépassant, activation du défilement automatique');
            
            let isScrollingDown = true;
            let lastScrollTop = 0;

            this.scrollInterval = setInterval(() => {
                const maxScroll = alertsContainer.scrollHeight - textContainer.clientHeight;
                
                if (isScrollingDown) {
                    lastScrollTop += 1; // Vitesse de défilement (1 pixel par tick)
                    if (lastScrollTop >= maxScroll) {
                        // Attendre 3 secondes en bas
                        setTimeout(() => {
                            isScrollingDown = false;
                        }, 3000);
                    }
                } else {
                    lastScrollTop -= 1;
                    if (lastScrollTop <= 0) {
                        // Attendre 3 secondes en haut
                        setTimeout(() => {
                            isScrollingDown = true;
                        }, 3000);
                    }
                }

                alertsContainer.style.transform = `translateY(-${lastScrollTop}px)`;
            }, 30); // Intervalle de mise à jour (30ms pour ~33fps)
        }
    }

    // Ajout de méthodes utilitaires pour les logs
    getPhenomenonName(id) {
        const phenomena = {
            1: 'Vent violent',
            2: 'Pluie-Inondation',
            3: 'Orages',
            4: 'Crues',
            5: 'Neige-Verglas',
            6: 'Canicule',
            7: 'Grand froid',
            8: 'Avalanches',
            9: 'Vagues-Submersion'
        };
        return phenomena[id] || `Phénomène ${id}`;
    }

    getVigilanceLevel(colorId) {
        const levels = {
            1: 'Vert',
            2: 'Jaune',
            3: 'Orange',
            4: 'Rouge'
        };
        return levels[colorId] || `Niveau ${colorId}`;
    }

    createAlertsHTML(vigilanceData) {
        if (!vigilanceData.product?.periods?.[0]) {
            return '<div class="alert-title">Données non disponibles</div>';
        }

        const currentPeriod = vigilanceData.product.periods[0];
        console.log('🎯 Période courante:', {
            echeance: currentPeriod.echeance,
            nbDomains: currentPeriod.timelaps?.domain_ids?.length,
            domainsEnVigilance: currentPeriod.timelaps?.domain_ids?.filter(d => 
                d.phenomenon_items.some(p => p.phenomenon_max_color_id > 1)
            ).length
        });
        
        // Si aucun département n'est en vigilance (tous en vert)
        if (!currentPeriod.timelaps?.domain_ids?.some(domain => 
            domain.phenomenon_items.some(item => item.phenomenon_max_color_id > 1)
        )) {
            const currentDate = new Date().toLocaleString('fr-FR', {
                day: 'numeric',
                month: 'long',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit'
            });

            return `
                <div class="alerts-container peaceful">
                    <div class="peaceful-icon">✓</div>
                    <div class="peaceful-message">
                        Aucun département en vigilance
                        <div class="peaceful-date">
                            Situation au ${currentDate}
                        </div>
                    </div>
                </div>
            `;
        }

        // Récupération des départements en vigilance
        const departmentsInVigilance = currentPeriod.timelaps?.domain_ids
            .filter(domain => domain.domain_id !== "FRA")
            .filter(domain => domain.phenomenon_items.some(item => item.phenomenon_max_color_id > 1))
            .sort((a, b) => {
                // Trier d'abord par niveau de vigilance le plus élevé
                const maxColorA = Math.max(...a.phenomenon_items.map(p => p.phenomenon_max_color_id));
                const maxColorB = Math.max(...b.phenomenon_items.map(p => p.phenomenon_max_color_id));
                if (maxColorB !== maxColorA) return maxColorB - maxColorA;
                // Puis par ordre alphabétique du nom du département
                return this.getDepartmentName(a.domain_id).localeCompare(this.getDepartmentName(b.domain_id));
            });

        // Création du HTML pour les départements en vigilance
        const departmentsHTML = departmentsInVigilance
            .map(dept => this.createDepartmentAlertHTML(dept))
            .join('');

        // Affichage des commentaires de vigilance
        const commentsHTML = currentPeriod.text_items?.text
            ?.map(text => `<div class="alert-comment">${text}</div>`)
            .join('') || '';

        return `
            <div class="alerts-container">
                <div class="departments-list">
                    <h3>Départements en vigilance</h3>
                    ${departmentsHTML}
                </div>
                <div class="alert-comments">
                    <h3>Commentaires</h3>
                    ${commentsHTML}
                </div>
            </div>
        `;
    }

    createDepartmentAlertHTML(dept) {
        // Filtrer et trier les phénomènes par niveau de vigilance
        const risks = dept.phenomenon_items
            .filter(p => p.phenomenon_max_color_id > 1)
            .sort((a, b) => b.phenomenon_max_color_id - a.phenomenon_max_color_id)
            .map(p => this.createRiskHTML(p))
            .join('');

        const maxVigilanceLevel = Math.max(...dept.phenomenon_items.map(p => p.phenomenon_max_color_id));

        // Récupération et validation des dates
        let validityHTML = '';
        const firstPhenomenon = dept.phenomenon_items[0];
        const firstTimelaps = firstPhenomenon?.timelaps_items?.[0];
        
        if (firstTimelaps?.begin_time && firstTimelaps?.end_time) {
            try {
                const beginDate = new Date(firstTimelaps.begin_time);
                const endDate = new Date(firstTimelaps.end_time);
                
                if (!isNaN(beginDate.getTime()) && !isNaN(endDate.getTime())) {
                    validityHTML = `
                        <div class="department-validity">
                            Validité: ${beginDate.toLocaleTimeString('fr-FR', {
                                hour: '2-digit',
                                minute: '2-digit',
                                timeZone: 'Europe/Paris'
                            })} 
                            à ${endDate.toLocaleTimeString('fr-FR', {
                                hour: '2-digit',
                                minute: '2-digit',
                                timeZone: 'Europe/Paris'
                            })}
                        </div>
                    `;
                }
            } catch (e) {
                console.warn('Erreur lors du formatage des dates de validité:', e);
            }
        }

        return `
            <div class="department-alert vigilance-level-${maxVigilanceLevel}">
                <div class="department-name">${this.getDepartmentName(dept.domain_id)}</div>
                <div class="department-risks">${risks}</div>
                ${validityHTML}
            </div>
        `;
    }

    getDepartmentName(deptCode) {
        const departments = {
            '01': 'Ain', '02': 'Aisne', '03': 'Allier', '04': 'Alpes-de-Haute-Provence',
            '05': 'Hautes-Alpes', '06': 'Alpes-Maritimes', '07': 'Ardèche', '08': 'Ardennes',
            '09': 'Ariège', '10': 'Aube', '11': 'Aude', '12': 'Aveyron', '13': 'Bouches-du-Rhône',
            '14': 'Calvados', '15': 'Cantal', '16': 'Charente', '17': 'Charente-Maritime',
            '18': 'Cher', '19': 'Corrèze', '2A': 'Corse-du-Sud', '2B': 'Haute-Corse',
            '21': 'Côte-d\'Or', '22': 'Côtes-d\'Armor', '23': 'Creuse', '24': 'Dordogne',
            '25': 'Doubs', '26': 'Drôme', '27': 'Eure', '28': 'Eure-et-Loir', '29': 'Finistère',
            '30': 'Gard', '31': 'Haute-Garonne', '32': 'Gers', '33': 'Gironde', '34': 'Hérault',
            '35': 'Ille-et-Vilaine', '36': 'Indre', '37': 'Indre-et-Loire', '38': 'Isère',
            '39': 'Jura', '40': 'Landes', '41': 'Loir-et-Cher', '42': 'Loire', '43': 'Haute-Loire',
            '44': 'Loire-Atlantique', '45': 'Loiret', '46': 'Lot', '47': 'Lot-et-Garonne',
            '48': 'Lozère', '49': 'Maine-et-Loire', '50': 'Manche', '51': 'Marne',
            '52': 'Haute-Marne', '53': 'Mayenne', '54': 'Meurthe-et-Moselle', '55': 'Meuse',
            '56': 'Morbihan', '57': 'Moselle', '58': 'Nièvre', '59': 'Nord', '60': 'Oise',
            '61': 'Orne', '62': 'Pas-de-Calais', '63': 'Puy-de-Dôme', '64': 'Pyrénées-Atlantiques',
            '65': 'Hautes-Pyrénées', '66': 'Pyrénées-Orientales', '67': 'Bas-Rhin',
            '68': 'Haut-Rhin', '69': 'Rhône', '70': 'Haute-Saône', '71': 'Saône-et-Loire',
            '72': 'Sarthe', '73': 'Savoie', '74': 'Haute-Savoie', '75': 'Paris',
            '76': 'Seine-Maritime', '77': 'Seine-et-Marne', '78': 'Yvelines', '79': 'Deux-Sèvres',
            '80': 'Somme', '81': 'Tarn', '82': 'Tarn-et-Garonne', '83': 'Var', '84': 'Vaucluse',
            '85': 'Vendée', '86': 'Vienne', '87': 'Haute-Vienne', '88': 'Vosges',
            '89': 'Yonne', '90': 'Territoire de Belfort', '91': 'Essonne',
            '92': 'Hauts-de-Seine', '93': 'Seine-Saint-Denis', '94': 'Val-de-Marne',
            '95': 'Val-d\'Oise'
        };
        return departments[deptCode] || `Département ${deptCode}`;
    }

    createRiskHTML(phenomenon) {
        const phenomenonNames = {
            1: 'Vent violent',
            2: 'Pluie-Inondation',
            3: 'Orages',
            4: 'Crues',
            5: 'Neige-Verglas',
            6: 'Canicule',
            7: 'Grand froid',
            8: 'Avalanches',
            9: 'Vagues-Submersion'
        };

        const levelNames = {
            2: 'Vigilance jaune',
            3: 'Vigilance orange',
            4: 'Vigilance rouge'
        };

        return `
            <div class="risk-item risk-level-${phenomenon.phenomenon_max_color_id}">
                ${phenomenonNames[phenomenon.phenomenon_id] || 'Phénomène inconnu'} - 
                ${levelNames[phenomenon.phenomenon_max_color_id] || 'Niveau inconnu'}
            </div>
        `;
    }

    displayError(message) {
        console.error('🔥 Erreur détaillée:', message);
        
        const container = document.getElementById('departments-container');
        container.innerHTML = `
            <div class="error-message">
                <div class="error-title">Erreur de chargement</div>
                <div class="error-details">
                    <span id="error-message-text"></span><br>
                    Heure: <span id="error-time-text"></span><br>
                    URL: <span id="error-url-text"></span><br>
                </div>
                <div class="error-retry">
                    Nouvelle tentative dans quelques minutes...
                </div>
            </div>
        `;

        const messageEl = document.getElementById('error-message-text');
        const timeEl = document.getElementById('error-time-text');
        const urlEl = document.getElementById('error-url-text');

        if (messageEl) {
            messageEl.textContent = String(message);
        }
        if (timeEl) {
            timeEl.textContent = new Date().toLocaleString('fr-FR');
        }
        if (urlEl) {
            urlEl.textContent = window.location.href;
        }

        // Tentative de récupération après 30 secondes
        setTimeout(() => {
            console.log('🔄 Tentative de récupération après erreur...');
            this.updateWeather();
        }, 30000);
    }

    // Fonction pour nettoyer les ressources
    cleanup() {
        console.log('🧹 Nettoyage des ressources');
        
        // Nettoyage des URLs de blob
        this.currentBlobUrls.forEach(url => {
            try {
                URL.revokeObjectURL(url);
            } catch (e) {
                console.error('Erreur lors du nettoyage des URLs:', e);
            }
        });
        this.currentBlobUrls = [];

        // Nettoyage des intervalles
        Object.values(this.intervals).forEach(interval => {
            try {
                clearInterval(interval);
            } catch (e) {
                console.error('Erreur lors du nettoyage des intervalles:', e);
            }
        });
        this.intervals = {};

        // Nettoyage de l'intervalle de défilement
        if (this.scrollInterval) {
            try {
                clearInterval(this.scrollInterval);
                this.scrollInterval = null;
            } catch (e) {
                console.error('Erreur lors du nettoyage du défilement:', e);
            }
        }

        // Nettoyage des blobs
        this.imageJBlob = null;
        this.imageJ1Blob = null;
        this.vigilanceDataJ = null;
        this.vigilanceDataJ1 = null;
    }
}

// Fonction utilitaire pour charger le token
async function loadApiToken() {
    const resp = await fetch('./js/.env.json');
    const data = await resp.json();
    CONFIG.API_TOKEN = data.API_TOKEN;
}

// Initialisation avec gestion du nettoyage
document.addEventListener('DOMContentLoaded', async () => {
    await loadApiToken();
    const app = new WeatherApp();
    window.addEventListener('beforeunload', () => {
        app.cleanup();
    });
});
