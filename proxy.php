<?php
// Ne pas afficher les erreurs dans le body (corromprait les réponses JSON/image)
ini_set('display_errors', 0);
error_reporting(E_ALL);

// Log function
function writeLog($message) {
    $logFile = __DIR__ . '/proxy_debug.log';
    file_put_contents($logFile, date('Y-m-d H:i:s') . " - " . $message . "\n", FILE_APPEND);
}

writeLog("--- Nouvelle requête ---");
writeLog("Method: " . $_SERVER['REQUEST_METHOD']);
writeLog("Query string: " . $_SERVER['QUERY_STRING']);

// CORS headers
header('Access-Control-Allow-Origin: *');  // On accepte toutes les origines pour le test
header('Access-Control-Allow-Methods: GET, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, apikey');
header('Access-Control-Max-Age: 86400');

// Gérer les requêtes OPTIONS
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    writeLog("Requête OPTIONS - Réponse 204");
    exit();
}

$url = isset($_GET['url']) ? $_GET['url'] : '';
$apiKey = isset($_GET['apikey']) ? $_GET['apikey'] : '';

writeLog("URL demandée: " . $url);

if (empty($url)) {
    writeLog("Erreur: URL manquante");
    http_response_code(400);
    die('URL parameter is required');
}

// Vérifier que l'URL est de Météo France
if (!preg_match('/^https:\/\/public-api\.meteofrance\.fr\//', $url)) {
    writeLog("Erreur: URL non autorisée: " . $url);
    http_response_code(403);
    die('URL non autorisée');
}

$ch = curl_init();
curl_setopt_array($ch, [
    CURLOPT_URL => $url,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_FOLLOWLOCATION => true,
    CURLOPT_SSL_VERIFYPEER => true,
    CURLOPT_HTTPHEADER => ['apikey: ' . $apiKey],
    CURLOPT_VERBOSE => true
]);

// Capture des logs CURL
$verbose = fopen('php://temp', 'w+');
curl_setopt($ch, CURLOPT_STDERR, $verbose);

$response = curl_exec($ch);
$error = curl_error($ch);
$info = curl_getinfo($ch);

// Log des informations CURL
rewind($verbose);
$verboseLog = stream_get_contents($verbose);
writeLog("CURL verbose log: " . $verboseLog);
writeLog("CURL info: " . print_r($info, true));

if ($error) {
    writeLog("Erreur CURL: " . $error);
    http_response_code(500);
    die('Erreur proxy: ' . $error);
}

// Définir le bon type de contenu
$contentType = $info['content_type'];
if (strpos($url, 'vignettenationale') !== false) {
    $contentType = 'image/png';
}

writeLog("Content-Type renvoyé: " . $contentType);
writeLog("Taille de la réponse: " . strlen($response) . " octets");

http_response_code($info['http_code']);
header('Content-Type: ' . $contentType);
// Ajout des headers pour désactiver le cache côté client/player
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');
header('Expires: 0');
echo $response;