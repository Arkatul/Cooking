# Cooking — specs de travail

Ce repo est la **source de vérité des recettes** et la source du **dashboard de
consultation** publié sur GitHub Pages. Ce fichier décrit le format et les
conventions à respecter pour y écrire.

## Périmètre : rien de personnel ici

Le repo est public. Il ne contient que des recettes et des specs techniques.
Les préférences, le matériel possédé, les goûts et les habitudes de la personne
qui cuisine **ne s'écrivent jamais ici** : ils vivent dans le contexte de la
conversation qui produit la recette. Une recette mentionne le matériel qu'elle
exige (`materiel`), rien de plus.

## Arborescence

| Chemin | Rôle |
|---|---|
| `recettes/<slug>.yaml` | Une recette par fichier. Seule source de vérité. |
| `schema/recette.schema.json` | Schéma JSON des recettes. |
| `scripts/build.py` | Valide les recettes et génère `dist/` : l'accueil, une page HTML par recette (`recettes/<slug>/`) et `recettes.json`. |
| `site/index.html`, `site/recette.html` | Gabarits des pages (`$variables` remplies par le build). |
| `site/style.css` | Feuille de style unique, partagée par toutes les pages. |
| `site/app.js` | Confort uniquement : portions, minuteurs, recherche. Sans dépendance. |
| `.github/workflows/site.yml` | Valide sur chaque PR, publie sur Pages à chaque push sur `main`. |

`dist/` est généré : ne jamais le committer.

## Format d'une recette

```yaml
titre: Chili con carne
categorie: plats-principaux      # voir l'énumération du schéma
portions: 6
portion_unite: pizzas de 35 cm   # seulement si ce ne sont pas des personnes
temps: { preparation: 15, cuisson: 80, repos: 10 }   # minutes, champs connus uniquement
tags: [mijoté, bœuf]
materiel: [cocotte]
ingredients:
  - { id: hache, nom: viande hachée, quantite: 800, unite: g }
  - { id: ail, nom: gousses d'ail, quantite: 2 }
  - { id: roux, nom: roux, quantite: 2, quantite_max: 3, unite: cs }
  - { id: sel, nom: sel, note: au goût }
etapes:
  - titre: Dorer la viande
    texte: Ajouter {hache} de viande hachée et la faire dorer.
  - titre: Mijoter
    texte: Laisser mijoter à feu très doux.
    minuteur: 3600               # secondes
notes: Se congèle bien.
source: Nom de la source, si la recette vient d'ailleurs.
```

Le schéma fait foi. Points à connaître :

- **Slug** : nom de fichier en minuscules, sans accents, mots séparés par des
  tirets. Il sert d'URL (`recettes/chili-con-carne/`) : ne pas le renommer sans raison.
- **`{id}` dans une étape** insère la *quantité* de l'ingrédient (« 800 g »),
  mise à l'échelle selon les portions choisies. Le nom s'écrit en toutes lettres
  après : `{hache} de viande hachée`. Un `{id}` doit désigner un ingrédient qui
  a une `quantite`.
- **Ingrédient compté à l'unité** : pas d'`unite`, le nom porte le mot compté
  (`gousses d'ail`, `feuilles de laurier`, `sachet de cheddar râpé`).
- **Ingrédient sans quantité** (sel, poivre) : ni `quantite` ni `unite`, une
  `note` si utile.
- **`note`** : précision courte sur l'ingrédient (découpe, variante, facultatif).
- **`groupe`** : pour une recette en plusieurs préparations, nom du
  sous-ensemble de l'ingrédient (`groupe: Vinaigrette`). Lister d'abord les
  ingrédients sans groupe, puis chaque groupe d'un seul tenant.

## Conventions de rédaction

- Français, étapes à l'infinitif (« Ajouter », « Faire revenir »).
- **Unités métriques** : `g`, `kg`, `ml`, `cl`, `l`. Cuillères tolérées pour les
  petits volumes : `cc` (à café), `cs` (à soupe). `pincée` existe aussi.
  Températures en °C uniquement. Pas d'unités impériales ni de tasses.
- **Ne rien inventer** : un temps ou un nombre de portions inconnu se demande ou
  s'omet (`temps` est facultatif). `portions` est obligatoire ; pour une
  préparation sans nombre de convives évident, utiliser `portions: 1` avec
  `portion_unite: lot`.
- Les étapes doivent rester justes quand on change les portions : écrire
  « diviser en portions égales » plutôt que « diviser en deux ».
- Un `minuteur` par attente réelle (cuisson, repos, mijotage) ; pour une
  fourchette (« 8 à 12 minutes »), prendre la borne basse.
- Pas d'image liée depuis un site tiers.
- Toute recette ajoutée ou modifiée garde ses étapes complètes : pas de renvoi
  du type « comme la version précédente ».

## Règles du site

Le design suit les principes du Brutalist Web Design et vise WCAG 2.2 AA.
Toute modification de `site/` ou des gabarits doit les conserver :

- Les pages générées sont complètes et lisibles **sans CSS ni JavaScript**. Le
  JavaScript n'ajoute que du confort ; aucune information ne dépend de lui.
- Trois couleurs en variables CSS (`--texte`, `--fond`, `--accent`), en clair et
  en sombre, contraste d'au moins 4,5:1. Polices système. Pas de décoration
  sans fonction ; les liens sont soulignés.
- Mobile d'abord, colonne de lecture de 65ch, taille de base 20 px, interligne 1,5.
- HTML sémantique : un seul `h1` par page, titres sans saut de niveau.
- Chaque recette porte ses données `schema.org/Recipe` en JSON-LD ; seuls les
  temps connus y figurent.
- Les anciennes adresses `#/slug` sont redirigées par l'accueil : ne pas retirer
  ce script, ni changer l'adresse `recettes/<slug>/`.
- Avant de livrer : pages valides au Nu Html Checker (le moteur du validateur
  W3C), rendu vérifié en mobile, écran large, thème sombre et impression.

## Correspondance avec le widget de recette du chat

La structure est volontairement proche de celle du widget de recette utilisé en
conversation, pour passer de l'un à l'autre sans réécriture :

| Repo | Widget |
|---|---|
| `ingredients[].id` (slug lisible) | `id` (4 caractères) |
| `quantite` / `unite` | `amount` / `unit` |
| `cc`, `cs` | `tsp`, `tbsp` |
| `etapes[].texte` avec `{id}` | `content` avec `{id}` |
| `minuteur` (secondes) | `timer_seconds` |
| `portions` | `base_servings` |

## Workflow

1. Travailler sur une branche, jamais directement sur `main`.
2. Valider avant de committer : `pip install -r requirements.txt` puis
   `python scripts/build.py --check`.
3. Pour voir le site : `python scripts/build.py`, puis servir `dist/`
   (`python -m http.server -d dist`).
4. Ouvrir une PR vers `main`. La CI rejoue la validation ; la fusion déclenche
   la publication.

Ajouter une catégorie demande deux modifications : l'énumération `categorie` du
schéma et la liste `CATEGORIES` de `scripts/build.py` (le build échoue si elles
divergent).
