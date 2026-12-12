# Réticule — Annotateur Dermoscopie Mobile (PWA)

Application web mobile hors-ligne dédiée à la **relecture et correction rapide sur smartphone** (entre deux consultations) de pré-annotations dermoscopiques selon la **liste en 7 points d'Argenziano** et la **règle ABCD de Stolz**.

## Utilisation sur smartphone

1. Ouvrez l'application depuis votre navigateur mobile (Safari sur iPhone, Chrome sur Android) :
   `https://opendocforge.github.io/reticule-annotateur/`
2. *(Recommandé)* Ajoutez-la à l'écran d'accueil (**Partager → Sur l'écran d'accueil** sur iOS, ou **Installer l'application** sur Android) pour un lancement instantané, plein écran et hors-ligne.
3. Pour chaque lésion :
   - Vérifiez la photo dermoscopique (double-tap ou bouton `1× / 2× / 3×` pour zoomer, bouton `Repères` pour afficher/masquer les points numérotés).
   - Confirmez en **1 tap** (`Tout confirmer & suivante ✓`) si la pré-annotation vous paraît juste, ou corrigez directement un critère / une couleur / A / B / D / un repère `📍` avant de valider.
   - Option **Aveugle** en haut à droite pour coter sans voir la proposition IA au préalable (mesure et prévention du biais d'automatisation).
4. Depuis le menu **Export ☰**, exportez vos validations au format `.jsonl` (compatible directement avec `tools/annotateur.py accord` dans `opendocforge/dermato`) ou chargez un nouveau lot généré par `tools/preannoter_gemini.py` (`gemini-4-carbon`).

## Données & confidentialité

- **Zéro donnée patient** : ce dépôt ne contient aucune image clinique privée.
- Le lot embarqué (`data/lot_preannote.json`, **300 lésions stratifiées** hors banc d'essai) utilise exclusivement des images publiques de l'**ISIC Archive** sous licence **`CC-0`** (domaine public), présentées **en aveugle** (sans diagnostic histologique) avec repères numérotés discrets (16 px, semi-transparents, insensibles au zoom).
- Vos validations restent stockées uniquement dans le navigateur de votre smartphone (`localStorage`) jusqu'à ce que vous choisissiez de les exporter en `.jsonl`.
