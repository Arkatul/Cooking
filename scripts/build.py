#!/usr/bin/env python3
"""Valide les recettes et génère le site statique.

    python scripts/build.py            # valide puis génère dist/
    python scripts/build.py --check    # valide uniquement

Sort avec le code 1 à la première série d'erreurs : rien n'est généré si une
recette est invalide.
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
from pathlib import Path

import yaml
from jsonschema import Draft202012Validator

RACINE = Path(__file__).resolve().parent.parent
RECETTES = RACINE / "recettes"
SCHEMA = RACINE / "schema" / "recette.schema.json"
SITE = RACINE / "site"
DIST = RACINE / "dist"

SLUG = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")
REFERENCE = re.compile(r"\{([^{}]*)\}")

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
        if soucis:
            erreurs.extend(f"{nom} : {s}" for s in soucis)
            continue
        recettes.append({"slug": fichier.stem, **recette})

    if not fichiers:
        erreurs.append("aucune recette trouvée dans recettes/")
    return recettes, erreurs


def generer(recettes: list[dict]) -> None:
    if DIST.exists():
        shutil.rmtree(DIST)
    shutil.copytree(SITE, DIST)
    utilisees = {r["categorie"] for r in recettes}
    donnees = {
        "categories": [
            {"id": identifiant, "nom": nom}
            for identifiant, nom in CATEGORIES
            if identifiant in utilisees
        ],
        "recettes": sorted(recettes, key=lambda r: r["titre"].casefold()),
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
