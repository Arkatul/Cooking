(() => {
  'use strict';

  const UNITES = { g: 'g', kg: 'kg', ml: 'ml', cl: 'cl', l: 'l', cc: 'c. à c.', cs: 'c. à s.' };
  const INSECABLE = ' ';

  const vue = document.getElementById('vue');
  const compteur = document.getElementById('compteur');

  let donnees = null;
  const filtre = { q: '', cat: '' };
  const portionsChoisies = new Map(); // slug -> nombre de portions choisi
  const minuteursActifs = new Set(); // identifiants setInterval
  let contexteAudio = null;
  let verrouEcran = null;

  // ---------- Utilitaires ----------

  const echapper = (texte) =>
    String(texte).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const normaliser = (texte) => texte.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  const virgule = (n) => String(n).replace('.', ',');

  // Arrondi d'une quantité mise à l'échelle : assez précis pour cuisiner, sans fausse précision.
  function arrondir(n) {
    if (n >= 100) return Math.round(n / 5) * 5;
    if (n >= 10) return Math.round(n);
    if (n >= 1) return Math.round(n * 10) / 10;
    return Math.round(n * 100) / 100;
  }

  function quantite(ingredient, facteur) {
    if (ingredient.quantite == null) return '';
    // Au nombre de portions d'origine, on affiche la valeur exacte de la recette.
    const afficher = (v) => virgule(facteur === 1 ? v : arrondir(v * facteur));
    let texte = afficher(ingredient.quantite);
    if (ingredient.quantite_max != null) texte += '–' + afficher(ingredient.quantite_max);
    if (ingredient.unite === 'pincée') {
      const plusieurs = (ingredient.quantite_max ?? ingredient.quantite) * facteur >= 2;
      texte += INSECABLE + (plusieurs ? 'pincées' : 'pincée');
    } else if (ingredient.unite) {
      texte += INSECABLE + UNITES[ingredient.unite];
    }
    return texte;
  }

  function duree(minutes) {
    if (minutes < 60) return `${minutes}${INSECABLE}min`;
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m ? `${h}${INSECABLE}h${INSECABLE}${String(m).padStart(2, '0')}` : `${h}${INSECABLE}h`;
  }

  function lignesTemps(recette) {
    const t = recette.temps || {};
    return [
      t.preparation && `Préparation ${duree(t.preparation)}`,
      t.cuisson && `Cuisson ${duree(t.cuisson)}`,
      t.repos && `Repos ${duree(t.repos)}`,
    ].filter(Boolean);
  }

  function portionsBase(recette) {
    if (recette.portion_unite) return `${recette.portions} ${recette.portion_unite}`;
    return `${recette.portions} ${recette.portions > 1 ? 'personnes' : 'personne'}`;
  }

  function libellePortions(recette) {
    const unite = recette.portion_unite || 'personnes';
    return unite.charAt(0).toUpperCase() + unite.slice(1);
  }

  // ---------- Liste ----------

  function correspond(recette) {
    if (filtre.cat && recette.categorie !== filtre.cat) return false;
    const mots = normaliser(filtre.q).split(/\s+/).filter(Boolean);
    return mots.every((mot) => recette.index.includes(mot));
  }

  function carte(recette) {
    const meta = [portionsBase(recette), ...lignesTemps(recette)];
    return `<li><a class="carte" href="#/${recette.slug}">
      <h3>${echapper(recette.titre)}</h3>
      <p class="meta">${meta.map((m) => `<span>${echapper(m)}</span>`).join('')}</p>
    </a></li>`;
  }

  function majResultats() {
    const trouvees = donnees.recettes.filter(correspond);
    const blocs = donnees.categories
      .map((categorie) => {
        const recettes = trouvees.filter((r) => r.categorie === categorie.id);
        if (!recettes.length) return '';
        return `<h2 class="rubrique">${echapper(categorie.nom)}</h2>
          <ul class="grille">${recettes.map(carte).join('')}</ul>`;
      })
      .join('');
    document.getElementById('resultats').innerHTML =
      blocs || '<p class="etat">Aucune recette ne correspond.</p>';
    const total = donnees.recettes.length;
    compteur.textContent =
      trouvees.length === total
        ? `${total} recette${total > 1 ? 's' : ''}`
        : `${trouvees.length} sur ${total}`;
  }

  function afficherListe() {
    document.title = 'Recettes';
    const puce = (id, nom) =>
      `<button class="puce" type="button" data-cat="${id}" aria-pressed="${filtre.cat === id}">${echapper(nom)}</button>`;
    vue.innerHTML = `
      <input class="recherche" type="search" value="${echapper(filtre.q)}"
        placeholder="Chercher une recette, un ingrédient, un tag…" aria-label="Chercher une recette">
      <div class="filtres" role="group" aria-label="Catégories">
        ${puce('', 'Toutes')}${donnees.categories.map((c) => puce(c.id, c.nom)).join('')}
      </div>
      <div id="resultats"></div>`;

    vue.querySelector('.recherche').addEventListener('input', (e) => {
      filtre.q = e.target.value;
      majResultats();
    });
    vue.querySelector('.filtres').addEventListener('click', (e) => {
      const bouton = e.target.closest('.puce');
      if (!bouton) return;
      filtre.cat = bouton.dataset.cat;
      vue.querySelectorAll('.puce').forEach((p) => p.setAttribute('aria-pressed', p === bouton));
      majResultats();
    });
    majResultats();
  }

  // ---------- Recette ----------

  function afficherRecette(recette) {
    document.title = `${recette.titre} · Recettes`;
    compteur.textContent = '';
    const parId = new Map(recette.ingredients.map((i) => [i.id, i]));
    const temps = lignesTemps(recette);

    let groupeCourant;
    const ingredients = recette.ingredients
      .map((i) => {
        const entete =
          i.groupe && i.groupe !== groupeCourant ? `<li class="groupe">${echapper(i.groupe)}</li>` : '';
        groupeCourant = i.groupe;
        return `${entete}<li><label>
          <input type="checkbox">
          <span class="qte" data-ing="${i.id}"></span>
          <span>${echapper(i.nom)}${i.note ? `<span class="note">${echapper(i.note)}</span>` : ''}</span>
        </label></li>`;
      })
      .join('');

    const etapes = recette.etapes
      .map((e) => {
        const texte = echapper(e.texte).replace(
          /\{([a-z0-9-]+)\}/g,
          (_, id) => `<span class="qte" data-ing="${id}"></span>`
        );
        const minuteur = e.minuteur
          ? `<button class="minuteur" type="button" data-secondes="${e.minuteur}"></button>`
          : '';
        return `<li><h3>${echapper(e.titre)}</h3><p>${texte}</p>${minuteur}</li>`;
      })
      .join('');

    vue.innerHTML = `<article class="recette">
      <a class="retour" href="#/">← Toutes les recettes</a>
      <h1>${echapper(recette.titre)}</h1>
      ${temps.length ? `<p class="meta">${temps.map((t) => `<span>${echapper(t)}</span>`).join('')}</p>` : ''}
      ${recette.tags ? `<ul class="tags">${recette.tags.map((t) => `<li>${echapper(t)}</li>`).join('')}</ul>` : ''}
      <div class="colonnes">
        <section class="panneau" aria-label="Ingrédients">
          <h2>Ingrédients</h2>
          <div class="portions">
            <button type="button" data-pas="-1" aria-label="Diminuer les portions">−</button>
            <output aria-live="polite"></output>
            <button type="button" data-pas="1" aria-label="Augmenter les portions">+</button>
          </div>
          <ul class="ingredients">${ingredients}</ul>
          ${recette.materiel ? `<p class="materiel">Matériel : ${echapper(recette.materiel.join(', '))}</p>` : ''}
        </section>
        <section aria-label="Préparation">
          <h2>Préparation</h2>
          <ol class="etapes">${etapes}</ol>
          ${recette.notes ? `<p class="notes">${echapper(recette.notes)}</p>` : ''}
          <button class="veille" type="button" aria-pressed="false" hidden>Garder l'écran allumé</button>
        </section>
      </div>
    </article>`;

    const sortie = vue.querySelector('.portions output');
    const moins = vue.querySelector('[data-pas="-1"]');

    function majQuantites() {
      const n = portionsChoisies.get(recette.slug) ?? recette.portions;
      const facteur = n / recette.portions;
      vue.querySelectorAll('[data-ing]').forEach((el) => {
        el.textContent = quantite(parId.get(el.dataset.ing), facteur);
      });
      sortie.textContent = `${libellePortions(recette)} : ${n}`;
      sortie.classList.toggle('modifie', n !== recette.portions);
      moins.disabled = n <= 1;
    }

    vue.querySelector('.portions').addEventListener('click', (e) => {
      const bouton = e.target.closest('button');
      if (!bouton) return;
      const n = (portionsChoisies.get(recette.slug) ?? recette.portions) + Number(bouton.dataset.pas);
      portionsChoisies.set(recette.slug, Math.max(1, n));
      majQuantites();
    });

    vue.querySelectorAll('.minuteur').forEach(preparerMinuteur);
    preparerVeille(vue.querySelector('.veille'));
    majQuantites();
    window.scrollTo(0, 0);
    vue.focus({ preventScroll: true });
  }

  // ---------- Minuteurs ----------

  function horloge(secondes) {
    const h = Math.floor(secondes / 3600);
    const m = Math.floor((secondes % 3600) / 60);
    const s = secondes % 60;
    const mmss = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return h ? `${h}:${mmss}` : mmss;
  }

  function bip() {
    try {
      contexteAudio = contexteAudio || new (window.AudioContext || window.webkitAudioContext)();
      [0, 0.35, 0.7].forEach((decalage) => {
        const oscillateur = contexteAudio.createOscillator();
        const gain = contexteAudio.createGain();
        oscillateur.frequency.value = 880;
        gain.gain.value = 0.2;
        oscillateur.connect(gain).connect(contexteAudio.destination);
        oscillateur.start(contexteAudio.currentTime + decalage);
        oscillateur.stop(contexteAudio.currentTime + decalage + 0.2);
      });
    } catch (erreur) {
      /* pas de son disponible : l'état visuel suffit */
    }
  }

  function preparerMinuteur(bouton) {
    const total = Number(bouton.dataset.secondes);
    let intervalle = null;

    function repos() {
      bouton.className = 'minuteur';
      bouton.textContent = `⏱ Minuteur ${duree(Math.round(total / 60))}`;
    }

    function arreter() {
      clearInterval(intervalle);
      minuteursActifs.delete(intervalle);
      intervalle = null;
    }

    bouton.addEventListener('click', () => {
      if (intervalle) {
        arreter();
        repos();
        return;
      }
      if (bouton.classList.contains('fini')) {
        repos();
        return;
      }
      // Créer le contexte audio pendant le clic : les navigateurs l'exigent pour autoriser le son.
      try {
        contexteAudio = contexteAudio || new (window.AudioContext || window.webkitAudioContext)();
        contexteAudio.resume();
      } catch (erreur) {
        /* sans importance */
      }
      const fin = Date.now() + total * 1000;
      bouton.classList.add('actif');
      const tic = () => {
        const reste = Math.ceil((fin - Date.now()) / 1000);
        if (reste <= 0) {
          arreter();
          bouton.className = 'minuteur fini';
          bouton.textContent = '✓ Terminé';
          bip();
          return;
        }
        bouton.textContent = `⏱ ${horloge(reste)} · arrêter`;
      };
      intervalle = setInterval(tic, 250);
      minuteursActifs.add(intervalle);
      tic();
    });

    repos();
  }

  function arreterMinuteurs() {
    minuteursActifs.forEach(clearInterval);
    minuteursActifs.clear();
  }

  // ---------- Écran allumé ----------

  async function relacherVerrou() {
    if (!verrouEcran) return;
    try {
      await verrouEcran.release();
    } catch (erreur) {
      /* déjà relâché */
    }
    verrouEcran = null;
  }

  function preparerVeille(bouton) {
    if (!('wakeLock' in navigator)) return;
    bouton.hidden = false;
    bouton.addEventListener('click', async () => {
      if (verrouEcran) {
        await relacherVerrou();
      } else {
        try {
          verrouEcran = await navigator.wakeLock.request('screen');
        } catch (erreur) {
          verrouEcran = null;
        }
      }
      bouton.setAttribute('aria-pressed', Boolean(verrouEcran));
      bouton.textContent = verrouEcran ? "✓ L'écran reste allumé" : "Garder l'écran allumé";
    });
  }

  // ---------- Navigation ----------

  function router() {
    arreterMinuteurs();
    relacherVerrou();
    const correspondance = location.hash.match(/^#\/([a-z0-9-]+)$/);
    const recette = correspondance && donnees.recettes.find((r) => r.slug === correspondance[1]);
    if (recette) afficherRecette(recette);
    else afficherListe();
  }

  fetch('recettes.json')
    .then((reponse) => {
      if (!reponse.ok) throw new Error(`HTTP ${reponse.status}`);
      return reponse.json();
    })
    .then((json) => {
      donnees = json;
      donnees.recettes.forEach((r) => {
        r.index = normaliser([r.titre, ...(r.tags || []), ...r.ingredients.map((i) => i.nom)].join(' '));
      });
      window.addEventListener('hashchange', router);
      router();
    })
    .catch((erreur) => {
      vue.innerHTML = `<p class="etat">Impossible de charger les recettes (${echapper(erreur.message)}).</p>`;
    });
})();
