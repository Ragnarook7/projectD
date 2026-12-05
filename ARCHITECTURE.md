# ARCHITECTURE.md — Application Vocale & Chat BYOC (Mono-Serveur)

## 1. Vision & Modèle BYOC (Bring Your Own Cloud)
Application de communication privée, légère et open-source (type Discord) conçue pour un petit groupe d'amis.
* *Zéro serveur centralisé :* Chaque groupe héberge ses propres données sur ses comptes gratuits (*Supabase* + *Cloudflare Realtime*).
* *Connexion par jeton Base64 :* Aucune clé API n'est codée en dur dans l'application. Au premier lancement, l'utilisateur colle un code de configuration Base64 contenant :
  * supabaseUrl : URL du projet Supabase
  * supabasePublishableKey : Clé publique au format sb_publishable_...
  * klipyApiKey : Clé API KLIPY pour les GIFs
* *Contrôle d'accès :* L'inscription d'un nouveau membre exige le *mot de passe global du serveur*, vérifié côté base de données via une fonction PostgreSQL sécurisée (SECURITY DEFINER).

---

## 2. Stack Technique & Contraintes Strictes
* *Client Desktop & Mobile :* *Tauri v2* (Rust + TypeScript) avec *React* et *Tailwind CSS*.
  * Interdiction stricte : Ne jamais utiliser les anciennes API de Tauri v1 (@tauri-apps/api/tauri, tauri.conf.json v1). Utiliser uniquement les plugins officiels Tauri v2 (@tauri-apps/plugin-*).
  * iOS : Déploiement en *PWA via Safari* (pas de capture d'écran native sur iOS ; chat, vocal et réception de stream supportés).
* *Base de données, Auth, Temps réel & Fichiers :* *Supabase* (500 Mo Database + 1 Go Storage).
* *Relais Audio/Vidéo (4 utilisateurs et plus) :* *Cloudflare Realtime SFU* (1 000 Go/mois gratuits).
* *Médias & GIFs :* API *KLIPY* (remplacement strict de Tenor, déprécié) + compression client en *WebP / GIF* avant upload.

---

## 3. Arborescence Modulaire du Dépôt
Chaque fichier doit rester sous *250 lignes* et n'avoir qu'une seule responsabilité :

    discord-byoc/
    ├── GEMINI.md                     # Règles permanentes de l'agent IA
    ├── ARCHITECTURE.md               # Ce plan d'architecture (référence racine)
    ├── .env.local                    # Variables de test en dev (ignoré par Git)
    ├── .github/workflows/build.yml   # Compilation multi-OS (GitHub Actions)
    ├── supabase/
    │   └── schema.sql                # Tables, politiques RLS, RPC et purge pg_cron
    ├── src/                          # Frontend React + TypeScript
    │   ├── core/
    │   │   ├── config/               # Décodage/validation du jeton Base64
    │   │   ├── supabase/             # Client Supabase, Auth, Chat & Presence
    │   │   ├── webrtc/               # Machine à états WebRTC (P2P + Cloudflare SFU)
    │   │   └── media/                # Intégration KLIPY, compression WebP & cache local
    │   ├── components/
    │   │   ├── auth/                 # Écran jeton Base64 + mot de passe serveur
    │   │   ├── chat/                 # Salons textuels, MP, sélecteur GIFs KLIPY
    │   │   ├── voice/                # Contrôles micro, grille vidéo, mode faible connexion
    │   │   └── settings/             # Profil, avatar animé, périphériques audio
    │   └── App.tsx                   # Routeur principal et gestion des états globaux
    └── src-tauri/                    # Backend natif Rust (Tauri v2)
        ├── capabilities/             # Permissions granulaires Tauri v2
        └── src/
            ├── lib.rs                # Point d'entrée Tauri v2 et enregistrement des plugins
            ├── shortcuts.rs          # Raccourcis clavier globaux (Mute / Push-to-Talk)
            └── audio_capture.rs      # Capture audio isolée par processus (Windows WASAPI)

---

## 4. Schéma de Base de Données (Supabase PostgreSQL)
Toutes les tables sont protégées par *Row Level Security (RLS)* : aucun accès en lecture ou écriture n'est autorisé sans session authentifiée valide.

* *server_config* : Stocke le hash du mot de passe serveur et les paramètres globaux (accessible uniquement via fonction RPC verify_server_password).
* *profiles* : id (UUID lié à auth.users), username, avatar_url, banner_url, status, updated_at.
* *channels* : id, name, type (text ou voice), position.
* *messages* : id (UUID généré côté client avant envoi pour déduplication), channel_id, author_id, content, attachment_url, gif_url, created_at.
* *Supabase Storage (Bucket media — 1 Go) :* Stocke les avatars, bannières et fichiers uploadés. Une tâche *pg_cron* purge automatiquement les fichiers de plus de 30 jours (les messages texte dans la base 500 Mo sont conservés).

---

## 5. Architecture Audio / Vidéo Hybride (Machine à États)
Toute la logique WebRTC est isolée dans src/core/webrtc/ via une *machine à états stricte* (interdiction d'enchaîner des useEffect pour gérer la signalisation) :

1. *Mode P2P Mesh (2 à 3 utilisateurs en vocal/stream) :*
   * Connexion directe entre pairs via STUN public (et TURN Cloudflare en secours).
   * Signalisation (offres SDP, réponses, candidats ICE) transitant par *Supabase Realtime Broadcast*.
   * *Confidentialité :* Chiffrement de bout en bout (*DTLS-SRTP) natif entre appareils. Coût quota Cloudflare : **0 Go*.
2. *Bascule automatique vers Cloudflare Realtime SFU (4 utilisateurs et plus) :*
   * Dès qu'un 4ᵉ membre rejoint le salon vocal (détecté via *Supabase Presence), les clients basculent proprement vers une session **Cloudflare SFU* afin d'éviter la saturation de bande passante montante.
   * *Qualité adaptative :* Activation du *Simulcast* permettant aux connexions lentes de basculer sur un flux vidéo réduit sans pénaliser les autres spectateurs.
   * *E2EE optionnel sur SFU :* Chiffrement AES-GCM côté client avant envoi via RTCRtpScriptTransform.
3. *Paramètres Audio :* Codec *Opus à 48 kHz* avec usedtx=1 (coupure de transmission dans les silences) et useinbandfec=1 (correction d'erreurs).

---

## 6. Garde-Fous de Développement
* *Isolation des erreurs :* En cas de déconnexion ou de mise en veille, Supabase Presence nettoie automatiquement les utilisateurs fantômes via heartbeat.
* *Règle anti-boucle :* Si une tentative de correction échoue deux fois sur le même bug, stopper les modifications et diagnostiquer la cause racine avant toute nouvelle écriture.
*
