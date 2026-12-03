# Recettes

Recettes de cuisine en YAML structuré, publiées sous forme de dashboard de
consultation : **<https://arkatul.github.io/Cooking/>**

Chaque recette a sa page HTML, lisible sans CSS ni JavaScript et imprimable. Le
JavaScript ajoute la recherche, les portions ajustables et les minuteurs.

## Organisation

| Chemin | Rôle |
|---|---|
| `recettes/` | Une recette par fichier YAML : la source de vérité. |
| `schema/recette.schema.json` | Schéma de validation des recettes. |
| `scripts/build.py` | Valide les recettes et génère le site dans `dist/`. |
| `site/` | Gabarits HTML, feuille de style unique et JavaScript sans dépendance. |

Le format des recettes et les conventions de rédaction sont décrits dans
[`CLAUDE.md`](./CLAUDE.md).

## En local

```sh
pip install -r requirements.txt
python scripts/build.py --check      # valider les recettes
python scripts/build.py              # générer dist/
python -m http.server -d dist        # consulter sur http://localhost:8000
```

Chaque push sur `main` valide les recettes puis publie le site sur GitHub Pages.
