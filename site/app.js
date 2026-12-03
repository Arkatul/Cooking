// Confort ajouté par-dessus des pages HTML complètes : portions ajustables,
// cases à cocher, minuteurs, écran allumé, recherche. Sans ce script, toutes
// les recettes restent lisibles telles que générées.
(() => {
  'use strict';

  const INSECABLE = ' ';
  // Libellés des unités. À garder identiques à ceux de scripts/build.py.
  const UNITES = { g: 'g', kg: 'kg', ml: 'ml', cl: 'cl', l: 'l', cc: 'c. à c.', cs: 'c. à s.' };

  const virgule = (n) => String(n).replace('.', ',');

  // Arrondi d'une quantité mise à l'échelle : assez précis pour cuisiner, sans fausse précision.
  function arrondir(n) {
    if (n >= 100) return Math.round(n / 5) * 5;
    if (n >= 10) return Math.round(n);
    if (n >= 1) return Math.round(n * 10) / 10;
    return Math.round(n * 100) / 100;
  }

  function texteQuantite(element, facteur) {
    const base = Number(element.dataset.q);
    const max = element.dataset.qmax ? Number(element.dataset.qmax) : null;
    const unite = element.dataset.u;
    // Au nombre de portions d'origine, on affiche la valeur exacte de la recette.
    const afficher = (v) => virgule(facteur === 1 ? v : arrondir(v * facteur));
    let texte = afficher(base);
    if (max !== null) texte += '–' + afficher(max);
    if (unite === 'pincée') {
      texte += INSECABLE + ((max ?? base) * facteur >= 2 ? 'pincées' : 'pincée');
    } else if (unite) {
      texte += INSECABLE + UNITES[unite];
    }
    return texte;
  }

  function bouton(texte, etiquette) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = texte;
    if (etiquette) b.setAttribute('aria-label', etiquette);
    return b;
  }

  // ---------- Recette ----------

  function preparerPortions(article) {
    const base = Number(article.dataset.portions);
    const cellule = document.getElementById('portions');
    const unite = cellule.dataset.unite;
    const quantites = article.querySelectorAll('.qte[data-q]');
    let n = base;

    const moins = bouton('−', 'Diminuer les portions');
    const plus = bouton('+', 'Augmenter les portions');
    const sortie = document.createElement('output');
    const libelle = document.createElement('span');
    cellule.replaceChildren(moins, ' ', sortie, ' ', plus, ' ', libelle);

    function maj() {
      const facteur = n / base;
      quantites.forEach((el) => {
        el.textContent = texteQuantite(el, facteur);
      });
      sortie.textContent = n;
      libelle.textContent = unite || (n > 1 ? 'personnes' : 'personne');
      moins.disabled = n <= 1;
    }

    moins.addEventListener('click', () => {
      n = Math.max(1, n - 1);
      maj();
    });
    plus.addEventListener('click', () => {
      n += 1;
      maj();
    });
    maj();
  }

  function preparerCases(article) {
    article.querySelectorAll('.ingredients li').forEach((li) => {
      const case_ = document.createElement('input');
      case_.type = 'checkbox';
      const texte = document.createElement('span');
      texte.className = 'ligne';
      texte.append(...li.childNodes);
      const etiquette = document.createElement('label');
      etiquette.append(case_, texte);
      li.append(etiquette);
      case_.addEventListener('change', () => texte.classList.toggle('fait', case_.checked));
    });
  }

  function horloge(secondes) {
    const h = Math.floor(secondes / 3600);
    const m = Math.floor((secondes % 3600) / 60);
    const s = secondes % 60;
    const mmss = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return h ? `${h}:${mmss}` : mmss;
  }

  let contexteAudio = null;

  function ouvrirAudio() {
    try {
      contexteAudio = contexteAudio || new (window.AudioContext || window.webkitAudioContext)();
      contexteAudio.resume();
    } catch (erreur) {
      contexteAudio = null; // pas de son disponible : l'état affiché suffit
    }
  }

  function bip() {
    if (!contexteAudio) return;
    [0, 0.35, 0.7].forEach((decalage) => {
      const oscillateur = contexteAudio.createOscillator();
      const gain = contexteAudio.createGain();
      oscillateur.frequency.value = 880;
      gain.gain.value = 0.2;
      oscillateur.connect(gain).connect(contexteAudio.destination);
      oscillateur.start(contexteAudio.currentTime + decalage);
      oscillateur.stop(contexteAudio.currentTime + decalage + 0.2);
    });
  }

  function preparerMinuteur(paragraphe) {
    const total = Number(paragraphe.dataset.secondes);
    const repos = paragraphe.textContent;
    const b = bouton(repos);
    b.className = 'minuteur';
    // Annonce la fin du minuteur aux lecteurs d'écran.
    const annonce = document.createElement('span');
    annonce.setAttribute('role', 'status');
    paragraphe.replaceWith(b, annonce);
    let intervalle = null;

    function arreter(texte) {
      clearInterval(intervalle);
      intervalle = null;
      b.classList.remove('actif');
      b.textContent = texte;
    }

    b.addEventListener('click', () => {
      annonce.textContent = '';
      if (intervalle) {
        arreter(repos);
        return;
      }
      if (b.textContent !== repos) {
        b.textContent = repos;
        return;
      }
      // Le son n'est autorisé par les navigateurs que s'il est préparé pendant un clic.
      ouvrirAudio();
      const fin = Date.now() + total * 1000;
      b.classList.add('actif');
      const tic = () => {
        const reste = Math.ceil((fin - Date.now()) / 1000);
        if (reste <= 0) {
          arreter('Terminé — remettre à zéro');
          annonce.textContent = ' Minuteur terminé.';
          bip();
          return;
        }
        b.textContent = `${horloge(reste)} — arrêter`;
      };
      intervalle = setInterval(tic, 250);
      tic();
    });
  }

  function preparerVeille(article) {
    if (!('wakeLock' in navigator)) return;
    const libelle = "Garder l'écran allumé";
    const b = bouton(libelle);
    b.setAttribute('aria-pressed', 'false');
    let verrou = null;
    b.addEventListener('click', async () => {
      if (verrou) {
        await verrou.release().catch(() => {});
        verrou = null;
      } else {
        verrou = await navigator.wakeLock.request('screen').catch(() => null);
      }
      b.setAttribute('aria-pressed', String(Boolean(verrou)));
    });
    const paragraphe = document.createElement('p');
    paragraphe.className = 'veille';
    paragraphe.append(b);
    article.querySelector('.etapes').before(paragraphe);
  }

  // ---------- Accueil : recherche ----------

  function preparerRecherche(liste) {
    const normaliser = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const lignes = [...liste.querySelectorAll('li[data-index]')];
    const sections = [...liste.querySelectorAll('section')];

    const formulaire = document.createElement('form');
    formulaire.setAttribute('role', 'search');
    formulaire.addEventListener('submit', (e) => e.preventDefault());
    const etiquette = document.createElement('label');
    etiquette.htmlFor = 'recherche';
    etiquette.textContent = 'Chercher une recette, un ingrédient ou un mot-clé';
    const champ = document.createElement('input');
    champ.type = 'search';
    champ.id = 'recherche';
    champ.autocomplete = 'off';
    const resultat = document.createElement('p');
    resultat.setAttribute('role', 'status');
    formulaire.append(etiquette, champ, resultat);
    liste.prepend(formulaire);

    champ.addEventListener('input', () => {
      const mots = normaliser(champ.value).split(/\s+/).filter(Boolean);
      let visibles = 0;
      lignes.forEach((li) => {
        li.hidden = !mots.every((mot) => li.dataset.index.includes(mot));
        if (!li.hidden) visibles += 1;
      });
      sections.forEach((section) => {
        section.hidden = !section.querySelector('li[data-index]:not([hidden])');
      });
      if (!mots.length) resultat.textContent = '';
      else if (!visibles) resultat.textContent = 'Aucune recette ne correspond.';
      else resultat.textContent = `${visibles} recette${visibles > 1 ? 's' : ''} sur ${lignes.length}.`;
    });
  }

  // ---------- Démarrage ----------

  const article = document.querySelector('article[data-portions]');
  if (article) {
    preparerPortions(article);
    preparerCases(article);
    article.querySelectorAll('.minuteur[data-secondes]').forEach(preparerMinuteur);
    preparerVeille(article);
  }

  const liste = document.querySelector('[data-liste]');
  if (liste) preparerRecherche(liste);
})();
