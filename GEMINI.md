# GEMINI.md — Règles Permanentes de Développement (Antigravity IDE)

## 1. Lecture Obligatoire du Contexte
* Avant toute planification ou modification de code, lis *ARCHITECTURE.md* à la racine du dépôt afin de respecter l'arborescence, les noms de dossiers et le découpage des responsabilités.
* Travaille uniquement sur la fonctionnalité demandée dans le prompt courant (une seule brique vérifiable à la fois).

## 2. Règle Anti-Boucle (Priorité Absolue)
* *Arrêt après 2 échecs :* Si une correction ou une compilation échoue *deux fois de suite* sur le même problème, arrête immédiatement de modifier les fichiers. Explique clairement la cause racine (erreur de type, conflit d'état, API obsolète, permission OS) et propose une alternative structurée avant d'écrire une nouvelle ligne de code.
* *Zéro rustine :* Ne contourne jamais un bug de synchronisation avec des setTimeout arbitraires ou des cascades de useEffect. Corrige la machine à états ou le flux de données à la source.

## 3. Contraintes Techniques Strictes
* *Tauri v2 uniquement :* Interdiction absolue d'utiliser la syntaxe ou les paquets de Tauri v1 (@tauri-apps/api/tauri, ancienne allowlist). Utilise exclusivement @tauri-apps/api/core, les plugins officiels @tauri-apps/plugin-* et les permissions granulaires dans src-tauri/capabilities/.
* *Supabase (Architecture BYOC) :*
  * Utilise le format de clé publique *sb_publishable_...* (compatible avec createClient de @supabase/supabase-js).
  * Ne code *jamais* d'URL ou de clé API en dur dans le code source : en production, la configuration provient du jeton Base64 saisi par l'utilisateur (stocké localement) ; en développement, utilise un fallback optionnel via .env.local (VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY).
  * N'expose jamais de clé sb_secret_... ou service_role côté client.
* *Médias & GIFs :* Utilise exclusivement l'API *KLIPY* (jamais Tenor, déprécié). Compresse systématiquement les avatars, bannières et images envoyés par l'utilisateur en *WebP* (ou GIF optimisé) côté client avant l'upload vers Supabase Storage.
* *Audio / Vidéo (WebRTC Hybride) :*
  * Isole toute la logique réseau (offres SDP, réponses, candidats ICE, bascule P2P vers Cloudflare Realtime SFU à 4 utilisateurs et plus) dans une *machine à états TypeScript stricte* sous src/core/webrtc/, totalement séparée des composants React.
  * Configure le codec *Opus à 48 kHz* avec usedtx=1 et useinbandfec=1.

## 4. Qualité, Modularité & Résilience
* *Taille des fichiers :* Chaque fichier doit rester sous *250 lignes* et n'avoir qu'une seule responsabilité. Sépare strictement la logique métier/réseau (src/core/) de l'interface visuelle (src/components/).
* *TypeScript strict :* Aucun type any implicite ou explicite. Définis des interfaces claires pour les tables Supabase, le jeton Base64 et les événements WebRTC.
* *Synchronisation & Déconnexion :* Génère les UUID des messages côté client avant insertion pour garantir la déduplication, et utilise *Supabase Presence* avec heartbeat pour éviter les utilisateurs fantômes dans les salons vocaux.

## 5. Protocole de Réponse dans l'IDE
1. Liste brièvement les fichiers que tu vas créer ou modifier avant d'agir.
2. Applique les modifications de manière propre et incrémentale.
3. Termine chaque intervention en indiquant exactement comment tester le résultat (npm run dev, npm run tauri dev ou requête SQL).
4.
