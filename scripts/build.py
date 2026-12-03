#!/usr/bin/env python3
"""Valide les recettes et génère le site statique.

    python scripts/build.py            # valide puis génère dist/
    python scripts/build.py --check    # valide uniquement

Sort avec le code 1 à la première série d'erreurs : rien n'est généré si une
recette est invalide.

Le site généré est du HTML complet (une page par recette), lisible sans CSS ni
JavaScript. `site/app.js` n'ajoute que du confort : portions, minuteurs,
recherche.
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
import unicodedata
from html import escape
from pathlib import Path
from string import Template

import yaml
from jsonschema import Draft202012Validator

RACINE = Path(__file__).resolve().parent.parent
RECETTES = RACINE / "recettes"
SCHEMA = RACINE / "schema" / "recette.schema.json"
SITE = RACINE / "site"
IMAGES = RACINE / "images"
DIST = RACINE / "dist"
GABARITS = ("index.html", "recette.html")

SLUG = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")
REFERENCE = re.compile(r"\{([^{}]*)\}")
INSECABLE = " "

# Ordre et libellé d'affichage des catégories (les identifiants viennent du schéma).
CATEGORIES = [
    ("plats-principaux", "Plats principaux"),
    ("accompagnements", "Accompagnements"),
    ("salades", "Salades"),
    ("sauces", "Sauces"),
    ("bases", "Bases"),
    ("petit-dejeuner", "Petit déjeuner"),
    ("desserts", "Desserts"),
]

# Libellés des unités. À garder identiques à ceux de site/app.js.
UNITES = {"g": "g", "kg": "kg", "ml": "ml", "cl": "cl", "l": "l", "cc": "c. à c.", "cs": "c. à s."}


# ---------- Validation ----------


def controler(recette: dict) -> list[str]:
    """Règles que le schéma JSON ne sait pas exprimer."""
    erreurs = []
    ingredients = {}
    for ing in recette["ingredients"]:
        if ing["id"] in ingredients:
            erreurs.append(f"identifiant d'ingrédient en double : {ing['id']}")
        ingredients[ing["id"]] = ing
        if "quantite_max" in ing and ing["quantite_max"] <= ing["quantite"]:
            erreurs.append(f"{ing['id']} : quantite_max doit dépasser quantite")

    for numero, etape in enumerate(recette["etapes"], start=1):
        for ref in REFERENCE.findall(etape["texte"]):
            if ref not in ingredients:
                erreurs.append(f"étape {numero} : {{{ref}}} ne correspond à aucun ingrédient")
            elif "quantite" not in ingredients[ref]:
                erreurs.append(f"étape {numero} : {{{ref}}} référence un ingrédient sans quantité")
    return erreurs


def charger() -> tuple[list[dict], list[str]]:
    schema = json.loads(SCHEMA.read_text(encoding="utf-8"))
    validateur = Draft202012Validator(schema)
    declarees = set(schema["properties"]["categorie"]["enum"])
    connues = {identifiant for identifiant, _ in CATEGORIES}
    erreurs = []
    if declarees != connues:
        erreurs.append(
            "build.py : CATEGORIES ne correspond pas au schéma "
            f"({sorted(declarees ^ connues)})"
        )

    recettes = []
    fichiers = sorted(RECETTES.glob("*"))
    for fichier in fichiers:
        nom = fichier.name
        if fichier.suffix != ".yaml" or not SLUG.match(fichier.stem):
            erreurs.append(f"{nom} : nom de fichier invalide (attendu : slug-en-minuscules.yaml)")
            continue
        try:
            recette = yaml.safe_load(fichier.read_text(encoding="utf-8"))
        except yaml.YAMLError as exc:
            erreurs.append(f"{nom} : YAML illisible ({exc})")
            continue

        soucis = [
            f"{'/'.join(str(p) for p in e.absolute_path) or 'racine'} : {e.message}"
            for e in sorted(validateur.iter_errors(recette), key=lambda e: list(e.absolute_path))
        ]
        if not soucis:
            soucis = controler(recette)
            image = recette.get("image")
            if image and not (IMAGES / image["fichier"]).is_file():
                soucis.append(f"image introuvable : images/{image['fichier']}")
        if soucis:
            erreurs.extend(f"{nom} : {s}" for s in soucis)
            continue
        recettes.append({"slug": fichier.stem, **recette})

    if not fichiers:
        erreurs.append("aucune recette trouvée dans recettes/")
    return recettes, erreurs


# ---------- Mise en forme ----------


def nombre(valeur: float) -> str:
    return f"{valeur:g}".replace(".", ",")


def quantite(ing: dict) -> str:
    """Quantité affichée, ex. « 800 g », « 2–3 c. à s. », « 1 pincée »."""
    texte = nombre(ing["quantite"])
    if "quantite_max" in ing:
        texte += "–" + nombre(ing["quantite_max"])
    unite = ing.get("unite")
    if unite == "pincée":
        plusieurs = ing.get("quantite_max", ing["quantite"]) >= 2
        texte += INSECABLE + ("pincées" if plusieurs else "pincée")
    elif unite:
        texte += INSECABLE + UNITES[unite]
    return texte


def duree(minutes: int) -> str:
    if minutes < 60:
        return f"{minutes}{INSECABLE}min"
    heures, reste = divmod(minutes, 60)
    return f"{heures}{INSECABLE}h{INSECABLE}{reste:02d}" if reste else f"{heures}{INSECABLE}h"


def duree_iso(minutes: int) -> str:
    heures, reste = divmod(minutes, 60)
    return "PT" + (f"{heures}H" if heures else "") + (f"{reste}M" if reste or not heures else "")


def portions(recette: dict) -> str:
    n = recette["portions"]
    unite = recette.get("portion_unite") or ("personnes" if n > 1 else "personne")
    return f"{n} {unite}"


def normaliser(texte: str) -> str:
    """Minuscules sans accents, pour la recherche côté navigateur."""
    decompose = unicodedata.normalize("NFD", texte)
    return "".join(c for c in decompose if unicodedata.category(c) != "Mn").lower()


def balise_quantite(ing: dict) -> str:
    """<span> portant la quantité et de quoi la recalculer en JavaScript."""
    attributs = f' data-q="{ing["quantite"]:g}"'
    if "quantite_max" in ing:
        attributs += f' data-qmax="{ing["quantite_max"]:g}"'
    if "unite" in ing:
        attributs += f' data-u="{escape(ing["unite"])}"'
    return f'<span class="qte"{attributs}>{escape(quantite(ing))}</span>'


def texte_etape(texte: str, ingredients: dict, html: bool) -> str:
    """Remplace chaque {id} par la quantité de l'ingrédient."""
    if not html:
        return REFERENCE.sub(lambda m: quantite(ingredients[m.group(1)]), texte)
    return REFERENCE.sub(lambda m: balise_quantite(ingredients[m.group(1)]), escape(texte))


def ligne_ingredient(ing: dict) -> str:
    note = f" ({ing['note']})" if "note" in ing else ""
    if "quantite" in ing:
        return f"{quantite(ing)} {ing['nom']}{note}"
    return f"{ing['nom']}{note}"


# ---------- Pages ----------


def html_infos(recette: dict) -> str:
    temps = recette.get("temps", {})
    lignes = [("Portions", f'<dd id="portions" data-unite="{escape(recette.get("portion_unite", ""))}">'
               f"{escape(portions(recette))}</dd>")]
    for cle, libelle in (("preparation", "Préparation"), ("cuisson", "Cuisson"), ("repos", "Repos")):
        if cle in temps:
            lignes.append((libelle, f"<dd>{escape(duree(temps[cle]))}</dd>"))
    if "materiel" in recette:
        lignes.append(("Matériel", f"<dd>{escape(', '.join(recette['materiel']))}</dd>"))
    if "tags" in recette:
        lignes.append(("Mots-clés", f"<dd>{escape(', '.join(recette['tags']))}</dd>"))
    return "\n".join(f"        <div><dt>{libelle}</dt>{dd}</div>" for libelle, dd in lignes)


def html_ingredients(recette: dict) -> str:
    # Regroupe les ingrédients consécutifs d'un même groupe.
    groupes: list[tuple[str | None, list[dict]]] = []
    for ing in recette["ingredients"]:
        groupe = ing.get("groupe")
        if not groupes or groupes[-1][0] != groupe:
            groupes.append((groupe, []))
        groupes[-1][1].append(ing)

    blocs = []
    for groupe, ingredients in groupes:
        if groupe:
            blocs.append(f'          <h3 class="groupe">{escape(groupe)}</h3>')
        blocs.append('          <ul class="ingredients">')
        for ing in ingredients:
            note = f' <span class="note">({escape(ing["note"])})</span>' if "note" in ing else ""
            # Sans quantité, une cellule vide garde les noms alignés.
            qte = balise_quantite(ing) if "quantite" in ing else '<span class="qte"></span>'
            blocs.append(f"            <li>{qte} <span>{escape(ing['nom'])}{note}</span></li>")
        blocs.append("          </ul>")
    return "\n".join(blocs)


def html_etapes(recette: dict, ingredients: dict) -> str:
    lignes = []
    for etape in recette["etapes"]:
        lignes.append("          <li>")
        lignes.append(f"            <h3>{escape(etape['titre'])}</h3>")
        lignes.append(f"            <p>{texte_etape(etape['texte'], ingredients, html=True)}</p>")
        if "minuteur" in etape:
            secondes = etape["minuteur"]
            libelle = duree(secondes // 60) if secondes % 60 == 0 else (
                f"{secondes // 60}{INSECABLE}min{INSECABLE}{secondes % 60:02d}"
            )
            lignes.append(
                f'            <p class="minuteur" data-secondes="{secondes}">Minuteur : {escape(libelle)}</p>'
            )
        lignes.append("          </li>")
    return "\n".join(lignes)


def json_ld(recette: dict, ingredients: dict, categories: dict) -> str:
    temps = recette.get("temps", {})
    donnees = {
        "@context": "https://schema.org",
        "@type": "Recipe",
        "name": recette["titre"],
        "inLanguage": "fr",
        "recipeCategory": categories[recette["categorie"]],
        "recipeYield": portions(recette),
        "recipeIngredient": [ligne_ingredient(i) for i in recette["ingredients"]],
        "recipeInstructions": [
            {
                "@type": "HowToStep",
                "name": etape["titre"],
                "text": texte_etape(etape["texte"], ingredients, html=False),
            }
            for etape in recette["etapes"]
        ],
    }
    # Seuls les temps connus sont publiés : pas de durée inventée.
    if "preparation" in temps:
        donnees["prepTime"] = duree_iso(temps["preparation"])
    if "cuisson" in temps:
        donnees["cookTime"] = duree_iso(temps["cuisson"])
    if "tags" in recette:
        donnees["keywords"] = ", ".join(recette["tags"])
    if "image" in recette:
        donnees["image"] = f"../../images/{recette['image']['fichier']}"
    # « </ » ne doit pas apparaître dans un <script>.
    return json.dumps(donnees, ensure_ascii=False, indent=2).replace("</", "<\\/")


def html_photo(recette: dict) -> str:
    image = recette.get("image")
    if not image:
        return ""
    legende = ""
    if "credit" in image:
        credit = escape(image["credit"])
        if "source" in image:
            credit = f'<a href="{escape(image["source"])}">{credit}</a>'
        legende = f"<figcaption>Photo : {credit}</figcaption>"
    return (
        '        <figure class="photo">'
        f'<img src="../../images/{escape(image["fichier"])}" alt="{escape(image["alt"])}">'
        f"{legende}</figure>"
    )


def html_navigation(recettes: list[dict], prefixe: str) -> str:
    """Liens vers les catégories de l'accueil ; `prefixe` y ramène depuis une recette."""
    utilisees = {r["categorie"] for r in recettes}
    return "\n".join(
        f'        <li><a href="{prefixe}#{identifiant}">{escape(nom)}</a></li>'
        for identifiant, nom in CATEGORIES
        if identifiant in utilisees
    )


def page_recette(recette: dict, gabarit: Template, categories: dict, navigation: str) -> str:
    ingredients = {i["id"]: i for i in recette["ingredients"]}
    notes = ""
    if "notes" in recette:
        notes = (
            '          <section class="notes" aria-labelledby="titre-notes">\n'
            '            <h2 id="titre-notes">Notes</h2>\n'
            f'            <p>{escape(recette["notes"])}</p>\n'
            "          </section>"
        )
    photo = html_photo(recette)
    return gabarit.substitute(
        navigation=navigation,
        classe_entete="entete avec-photo" if photo else "entete",
        categorie_id=recette["categorie"],
        categorie_nom=escape(categories[recette["categorie"]]),
        photo=photo,
        titre=escape(recette["titre"]),
        description=escape(f"{recette['titre']} : recette pour {portions(recette)}."),
        json_ld=json_ld(recette, ingredients, categories),
        portions=recette["portions"],
        infos=html_infos(recette),
        ingredients=html_ingredients(recette),
        etapes=html_etapes(recette, ingredients),
        notes=notes,
    )


def page_accueil(recettes: list[dict], gabarit: Template) -> str:
    sections = []
    for identifiant, nom in CATEGORIES:
        dans_categorie = [r for r in recettes if r["categorie"] == identifiant]
        if not dans_categorie:
            continue
        sections.append(f'    <section aria-labelledby="{identifiant}">')
        sections.append(f'      <h2 id="{identifiant}">{escape(nom)}</h2>')
        sections.append('      <ul class="liste">')
        for r in dans_categorie:
            temps = r.get("temps", {})
            meta = [portions(r)]
            if "preparation" in temps:
                meta.append(f"préparation {duree(temps['preparation'])}")
            if "cuisson" in temps:
                meta.append(f"cuisson {duree(temps['cuisson'])}")
            index = normaliser(" ".join([r["titre"], *r.get("tags", []), *(i["nom"] for i in r["ingredients"])]))
            sections.append(
                f'        <li data-index="{escape(index)}">'
                f'<a href="recettes/{r["slug"]}/">{escape(r["titre"])}</a> '
                f'<span class="meta">{escape(", ".join(meta))}</span></li>'
            )
        sections.append("      </ul>")
        sections.append("    </section>")
    total = len(recettes)
    return gabarit.substitute(
        description=f"{total} recettes de cuisine, avec portions ajustables et minuteurs.",
        slugs=json.dumps([r["slug"] for r in recettes]),
        compte=f"{total} recette{'s' if total > 1 else ''}",
        navigation=html_navigation(recettes, ""),
        sections="\n".join(sections),
    )


def generer(recettes: list[dict]) -> None:
    recettes = sorted(recettes, key=lambda r: normaliser(r["titre"]))
    categories = dict(CATEGORIES)
    if DIST.exists():
        shutil.rmtree(DIST)
    shutil.copytree(SITE, DIST, ignore=shutil.ignore_patterns(*GABARITS))

    accueil = Template((SITE / "index.html").read_text(encoding="utf-8"))
    (DIST / "index.html").write_text(page_accueil(recettes, accueil), encoding="utf-8")

    if IMAGES.is_dir():
        shutil.copytree(IMAGES, DIST / "images")

    gabarit = Template((SITE / "recette.html").read_text(encoding="utf-8"))
    navigation = html_navigation(recettes, "../../")
    for recette in recettes:
        dossier = DIST / "recettes" / recette["slug"]
        dossier.mkdir(parents=True)
        (dossier / "index.html").write_text(page_recette(recette, gabarit, categories, navigation), encoding="utf-8")

    # Données brutes, conservées pour qui veut les réutiliser.
    utilisees = {r["categorie"] for r in recettes}
    donnees = {
        "categories": [{"id": i, "nom": n} for i, n in CATEGORIES if i in utilisees],
        "recettes": recettes,
    }
    (DIST / "recettes.json").write_text(
        json.dumps(donnees, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="valide sans générer le site")
    args = parser.parse_args()

    recettes, erreurs = charger()
    if erreurs:
        print(f"{len(erreurs)} erreur(s) :", file=sys.stderr)
        for erreur in erreurs:
            print(f"  - {erreur}", file=sys.stderr)
        return 1

    print(f"{len(recettes)} recette(s) valide(s).")
    if not args.check:
        generer(recettes)
        print(f"Site généré dans {DIST.relative_to(RACINE)}/")
    return 0


if __name__ == "__main__":
    sys.exit(main())
