/* ── Interface et état du carnet ── */

const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const firstSessionDate = '2026-11-08';
 
const defaults = {
  level: 'Intermédiaire',
  volume: 30,
  ref: '',
  goal5: '',
  goal10: '',
  goal21: '',
  focus: '10',
  quality: 1,
  long: 1,
  easy: 2,
};
let data;

const syncStatus = document.querySelector('#sync-status');
const syncRetry = document.querySelector('#sync-retry');
const newCarnet = () => ({ profile: { ...defaults }, races: [], logs: [], weeks: {} });

/* ── Compatibilité avec les anciens carnets ── */

// Le sommeil est désormais stocké par jour. La version de l’échelle évite de convertir deux fois les notes de fatigue et de douleur.

function migrate() {
  data.preparations ??= [];
  data.removedSessions ??= [];
  data.health ??= {};
  data.garmin ??= { activities: {}, health: {} };
  data.weekly ??= {};
  const previousLogs = data.logs;
  data.logs = [];
  let migrated = data.feedbackScale !== 5;
  const oldScale = migrated;
  data.feedbackScale = 5;
  for (const entry of previousLogs) {
    if (entry.sleep !== '' && entry.sleep != null) {
      const day = (data.health[entry.date] ??= {});
      if (day.sleep == null || day.sleep === '') day.sleep = entry.sleep;
    }
    if (Object.hasOwn(entry, 'sleep')) {
      delete entry.sleep;
      migrated = true;
    }
    if (entry.date < firstSessionDate) {
      migrated = true;
      continue;
    }
    if (entry.status === 'skip') {
      entry.status = 'todo';
      migrated = true;
    }
    if (oldScale) {
      for (const key of ['fatigue', 'pain']) {
        if (entry[key] !== '' && entry[key] != null && Number.isFinite(Number(entry[key])))
          entry[key] = String(Math.max(0, Math.min(5, Math.ceil(Number(entry[key]) / 2))));
      }
    }
    if (recognizeStoredSki(entry)) migrated = true;
    data.logs.push(entry);
  }
  for (const [week, plan] of Object.entries(data.weeks)) {
    if (week < '2026-11-02') {
      delete data.weeks[week];
      migrated = true;
      continue;
    }
    const sessions = plan.sessions.filter((x) => x.date >= firstSessionDate);
    if (sessions.length !== plan.sessions.length) {
      plan.sessions = sessions;
      migrated = true;
    }
  }
  return migrated;
}

/* ── Dates locales et navigation ── */

const iso = (d) =>
  [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
const weekNumber = (start, day) =>
  Math.round((Date.parse(monday(day)) - Date.parse(monday(start))) / 604800000) + 1;

function isoWeek(day) {
  // Le jeudi détermine l’année ISO, et le 4 janvier appartient à la semaine 1.
  const year = add(monday(day), 3).slice(0, 4);
  return weekNumber(year + '-01-04', day);
}

// Midi en heure locale évite de décaler le jour lors de la conversion d’une date sans heure.
const date = (s) => new Date(s + 'T12:00:00');

function add(s, n) {
  const d = date(s);
  d.setDate(d.getDate() + n);
  return iso(d);
}

function monday(s) {
  return add(s, -((date(s).getDay() + 6) % 7));
}
let today = iso(new Date());

let statsPeriod = 'all';
const statsBatchSize = 10;
let statsWeekLimit = statsBatchSize;
let statsSport = 'running';
let view = 'plan';

let week = monday(today);
let month = today.slice(0, 7) + '-01';
const fr = (s, opts) => date(s).toLocaleDateString('fr-FR', opts);
const fmt = (s) => fr(s, { day: 'numeric', month: 'short' });
const num = (n) => Number(n.toFixed(1)).toLocaleString('fr-FR');

/* ── Sports, catégories et unités ── */

const names = {
  quality: 'Intensités',
  long: 'Sortie longue',
  easy: 'Footing',
  tempo: 'Tempo',
  ef: 'EF',
  paceReminder: 'Rappel d’allures',
  activation: 'Activation',
  race: 'Course',
};
const intensityTypes = {
  '': 'Non précisé',
  seuil: 'Seuil',
  vma: 'VMA',
  vo2max: 'VO₂max',
  cotes: 'Côtes',
  sprints: 'Sprints',
  mixed: 'Mixte',
  lactic: 'Lactique',
  spe10: 'Spé 10 km',
  spe5: 'Spé 5 km',
  spe21: 'Spé 21 km',
  spe42: 'Spé 42 km',
  spe3000: 'Spé 3 000 m',
};
const sports = {
  trail: 'Trail',
  hiking: 'Rando / Marche',
  bike: 'Vélo',
  swim: 'Natation',
  climb: 'Escalade',
  ski: 'Ski',
  strength: 'Musculation',
  other: 'Autre sport',
};
const sportNames = { running: 'Course à pied', ...sports };
const categories = {
  running: names,
  hiking: { hike: 'Rando', walk: 'Marche' },
  trail: {
    ef: 'EF',
    outing: 'Sortie trail',
    easy: 'Footing trail',
    long: 'Sortie longue',
    hills: 'Côtes',
    technical: 'Terrain technique',
    quality: 'Intensités',
    hike: 'Rando-course',
    race: 'Course',
  },
  bike: {
    mtb: 'VTT',
    endurance: 'Endurance',
    intervals: 'Fractionné',
    recovery: 'Récupération',
    other: 'Autre',
  },
  swim: { endurance: 'Endurance', technique: 'Technique', intervals: 'Fractionné', other: 'Autre' },
  climb: { boulder: 'Bloc', route: 'Voie', technique: 'Technique', other: 'Autre' },
  ski: { alpine: 'Ski alpin', touring: 'Ski de randonnée', nordic: 'Ski de fond', unspecified: 'Ski' },
  strength: { lower: 'Bas du corps', upper: 'Haut du corps', full: 'Corps entier', other: 'Autre' },
  other: { other: 'Autre' },
};
function sportOf(entry) {
  // Les anciens carnets rangeaient le trail parmi les catégories de course.
  if ((!entry.sport || entry.sport === 'running') && (entry.category || entry.type) === 'trail')
    return 'trail';
  return entry.sport || (Object.hasOwn(sports, entry.type) ? entry.type : 'running');
}
function categoryOf(entry) {
  const sport = sportOf(entry);
  const category = entry.category || entry.type;
  if (sport === 'trail') return Object.hasOwn(categories.trail, category) ? category : 'outing';
  return entry.category || (sport === 'running' ? entry.type : 'other');
}
const runningSport = (sport) => sport === 'running' || sport === 'trail';
const isRunning = (entry) => runningSport(sportOf(entry));
const hasDistance = (sport) => !['climb', 'strength'].includes(sport);
const hasElevation = (sport) => runningSport(sport) || ['bike', 'ski', 'hiking'].includes(sport);

// Le carnet conserve les distances en kilomètres. La natation se saisit et se lit en mètres.
const displayDistance = (value, sport) =>
  sport === 'swim'
    ? Math.round(Number(value) * 1000).toLocaleString('fr-FR') + ' m'
    : Number(value).toLocaleString('fr-FR', {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }) + ' km';
const distanceInput = (value, sport) =>
  value && sport === 'swim' ? Math.round(Number(value) * 1000) : value;
const categoryLabel = (sport, category) =>
  categories[sport]?.[category] || sportNames[sport] || 'Séance';
const sessionTitle = (entry) =>
  sportOf(entry) === 'other' && entry.customSport
    ? entry.customSport
    : categoryLabel(sportOf(entry), categoryOf(entry));
const activityLabel = (entry) => sportNames[sportOf(entry)] + ' · ' + sessionTitle(entry);

/* ── Courses, objectifs et phases de préparation ── */

const distances = { '5': 5, '10': 10, '21': 21.0975 };
const formats = {
  '5': '5 km',
  '10': '10 km',
  '21': 'Semi-marathon',
  '42': 'Marathon',
  trail: 'Trail',
  free: 'Format libre',
};
const goalFormats = { '5': '5 km', '10': '10 km', '21': 'Semi-marathon', '42': 'Marathon' };
const distanceName = (d) => formats[d];
const customRace = (d) => d === 'trail' || d === 'free';
const priorities = { main: 'Principale', intermediate: 'Intermédiaire' };
const racePriority = (race) => race.priority || 'main';
const priorityLabel = (race) => priorities[racePriority(race)];
const prepEnd = (p) => add(p.start, Number(p.weeks) * 7 - 1);
const prepFor = (week) => data.preparations.find((p) => p.start <= week && week <= prepEnd(p));
const phaseFor = (p, n) =>
  p?.phases.find((x) => Number(x.first) <= n && n < Number(x.first) + Number(x.length));
const phaseTypes = {
  base: 'Développement',
  specific: 'Spécifique',
  easy: 'Assimilation',
  taper: 'Affûtage',
  recovery: 'Récupération',
};
const raceKm = (r) =>
  r.distance === '42' ? 42.195 : customRace(r.distance) ? Number(r.km) : distances[r.distance];
const kmLabel = (km) => km.toLocaleString('fr-FR', { maximumFractionDigits: 3 }) + ' km';

function raceLabel(r) {
  const label = distanceName(r.distance);
  if (customRace(r.distance))
    return (
      label +
      ' · ' +
      kmLabel(raceKm(r)) +
      ' · ' +
      Number(r.elevation).toLocaleString('fr-FR') +
      ' m D+'
    );
  return r.distance === '42' ? label + ' · ' + kmLabel(raceKm(r)) : label;
}

function raceDetail(r) {
  const goal = data.profile['goal' + r.distance];
  if (Object.hasOwn(goalFormats, r.distance) && goal)
    return 'Objectif ' + chrono(goal) + ' · ' + pace(seconds(goal) / raceKm(r));
  return (
    distanceName(r.distance) +
    (customRace(r.distance) ? ' · ' + Number(r.elevation).toLocaleString('fr-FR') + ' m D+' : '') +
    (r.description ? ' · ' + r.description : '')
  );
}

/* ── Connexion et synchronisation avec Supabase ── */

const supabaseUrl = 'https://xxigmvkvyabpwgdvyftl.supabase.co';
const supabasePublishableKey = 'sb_publishable_RUIn3Kbpy-GQ0uM7TQPWpQ_QXkLch0M';

// Supabase consomme le fragment de l'URL à l'initialisation.
const linkFailed = new URLSearchParams(location.hash.slice(1)).has('error');
let passwordLink = (() => {
  const fragment = new URLSearchParams(location.hash.slice(1));
  return fragment.has('access_token') && ['invite', 'recovery'].includes(fragment.get('type'));
})();
const supabaseClient = window.supabase.createClient(supabaseUrl, supabasePublishableKey);
const nav = document.querySelector('nav');
const account = document.querySelector('#account');
let firstProfile = false;

let carnetUserId;
let cloudRevision = null;
let saveRequested = false;
let saveInProgress = false;

function showLogin() {
  data = null;
  syncRetry.hidden = true;
  syncStatus.textContent = '';

  app.innerHTML = `
    <form class="panel access-panel" id="runplan-login">
      <h2>Connexion à Runplan</h2>
      <p class="muted">Accès sur invitation. Utilise l’adresse qui a reçu ton invitation.</p>
      <p><label>E-mail <input name="email" type="email"
        autocomplete="username" required></label></p>
      <p><label>Mot de passe <input name="password" type="password"
        autocomplete="current-password" required></label></p>
      <div class="actions"><button type="submit" class="dark">Se connecter</button>
      <button type="button" id="reset-password">Mot de passe oublié</button></div>
      <p role="status">${linkFailed ? 'Lien expiré ou invalide. Demande un nouveau lien.' : ''}</p>
    </form>
  `;

  const form = document.querySelector('#runplan-login');
  form.querySelector('#reset-password').addEventListener('click', async (event) => {
    const email = form.elements.email;
    if (!email.reportValidity()) return;
    const button = event.currentTarget;
    button.disabled = true;
    const status = form.querySelector('[role="status"]');
    try {
      const { error } = await supabaseClient.auth.resetPasswordForEmail(email.value.trim(), {
        redirectTo: location.origin + location.pathname,
      });
      status.textContent = error ? error.message : 'Si ton compte existe, un lien va arriver par e-mail.';
    } catch {
      status.textContent = 'Envoi impossible. Vérifie ta connexion.';
    } finally { button.disabled = false; }
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const fields = new FormData(form);
    const button = form.querySelector('button');
    const status = form.querySelector('[role="status"]');
    button.disabled = true;
    status.textContent = 'Connexion…';

    try {
      const { error } = await supabaseClient.auth.signInWithPassword({
        email: fields.get('email'),
        password: fields.get('password'),
      });
      if (error) throw error;
      await loadCarnet();
    } catch (error) {
      status.textContent = error.message;
      button.disabled = false;
    }
  });
}

function showPasswordForm() {
  app.innerHTML = `<form class="panel access-panel" id="set-password">
    <h2>Choisis ton mot de passe</h2>
    <p><label>Nouveau mot de passe (12 caractères minimum)
      <input type="password" name="password" minlength="12" autocomplete="new-password" required></label></p>
    <p><label>Confirmation
      <input type="password" name="repeat" autocomplete="new-password" required></label></p>
    <button class="dark">Enregistrer et ouvrir mon carnet</button><p role="status"></p></form>`;
  const form = app.querySelector('form');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const status = form.querySelector('[role="status"]');
    const password = form.elements.password.value;
    if (password !== form.elements.repeat.value) {
      status.textContent = 'Les deux mots de passe doivent être identiques.';
      return;
    }
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      const { error } = await supabaseClient.auth.updateUser({ password });
      if (error) throw error;
      passwordLink = false;
      await loadCarnet();
    } catch (error) {
      status.textContent = error.message;
      button.disabled = false;
    }
  });
}

// Recharger entièrement la page pour ne conserver aucun état de l'ancien carnet.
supabaseClient.auth.onAuthStateChange((event, session) => {
  if (carnetUserId && (event === 'SIGNED_OUT' || (session && session.user.id !== carnetUserId))) {
    carnetUserId = null;
    data = null;
    saveRequested = false;
    clearTimeout(recapTimer);
    dialog.close();
    app.replaceChildren();
    account.hidden = nav.hidden = true;
    location.replace(location.pathname);
  }
});

document.querySelector('#logout').addEventListener('click', async (event) => {
  saveRecap();
  if (saveInProgress || saveRequested || garminBusy) {
    syncStatus.textContent = 'Termine la synchronisation ou réessaie la sauvegarde avant de te déconnecter.';
    return;
  }
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const { error } = await supabaseClient.auth.signOut({ scope: 'local' });
    if (error) throw error;
  } catch (error) {
    syncStatus.textContent = error.message;
    button.disabled = false;
  }
});

// Une session valide détermine quel carnet charger. Un nouveau profil est créé en mémoire au premier accès.

async function loadCarnet() {
  app.textContent = 'Chargement du carnet…';
  syncRetry.hidden = true;

  try {
    const { data: auth, error: authError } = await supabaseClient.auth.getSession();
    if (authError) throw authError;

    if (!auth.session) {
      passwordLink = false;
      showLogin();
      return;
    }

    carnetUserId = auth.session.user.id;
    document.querySelector('#account-email').textContent = auth.session.user.email;
    account.hidden = false;
    if (passwordLink) return showPasswordForm();

    const { data: row, error } = await supabaseClient
      .from('carnets')
      .select('payload, revision')
      .eq('user_id', carnetUserId)
      .maybeSingle();

    if (error) throw error;

    await workoutLibrary.syncShared();
    data = row ? row.payload : newCarnet();
    cloudRevision = row ? row.revision : null;
    firstProfile = !row;
    nav.hidden = firstProfile;
    if (firstProfile) view = 'profile';
    migrate();
    void coaching.refresh();
    render();
    syncStatus.textContent = 'Carnet connecté à Supabase';
  } catch (error) {
    console.error(error);
    data = null;
    app.textContent = 'Impossible de charger le carnet. ' + error.message;
    syncRetry.hidden = false;
  }
}

// Une seule écriture à la fois. Si une modification arrive pendant la requête, la boucle envoie ensuite le dernier état du carnet.
const save = async () => {
  saveRequested = true;
  if (saveInProgress) return;

  saveInProgress = true;
  syncRetry.hidden = true;
  syncStatus.textContent = 'Enregistrement…';

  try {
    while (saveRequested) {
      saveRequested = false;
      const payload = JSON.parse(JSON.stringify(data));

      if (cloudRevision === null) {
        const { error } = await supabaseClient
          .from('carnets')
          .insert({ user_id: carnetUserId, payload, revision: 1 });

        if (error?.code === '23505') {
          throw new Error('Un autre appareil a déjà créé le carnet.');
        }
        if (error) throw error;
        cloudRevision = 1;
      } else {
        // La révision doit encore correspondre à celle que nous avons lue pour éviter d’écraser une modification distante.
        const { data: updated, error } = await supabaseClient
          .from('carnets')
          .update({ payload, revision: cloudRevision + 1 })
          .eq('user_id', carnetUserId)
          .eq('revision', cloudRevision)
          .select('revision')
          .maybeSingle();

        if (error) throw error;
        if (!updated) {
          throw new Error('Le carnet a été modifié sur un autre appareil.');
        }
        cloudRevision = updated.revision;
      }
    }

    syncStatus.textContent = 'Enregistré sur Supabase';
  } catch (error) {
    saveRequested = true;
    syncStatus.textContent = error.message + ' Changements non enregistrés.';
    syncRetry.hidden = false;
  } finally {
    saveInProgress = false;
  }
};

syncRetry.addEventListener('click', () => {
  if (data) void save();
  else void loadCarnet();
});

window.addEventListener('beforeunload', (event) => {
  if (saveInProgress || saveRequested) event.preventDefault();
});

/* ── Formatage et construction des champs HTML ── */

// Échapper les valeurs variables avant de les insérer dans le HTML des vues.
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const normalizeTime = (value) => String(value).replace(/[h']/g, ':').replace(/"$/, '');
const seconds = (s) =>
  normalizeTime(s)
    .split(':')
    .reduce((t, x) => t * 60 + Number(x), 0);
const clock = (s) =>
  String(Math.floor(Math.round(s) / 60)).padStart(2, '0') + "'" +
  String(Math.round(s) % 60).padStart(2, '0') + '"';
const chrono = (value) => value ? activityDuration(seconds(value) / 60, true) : '';
const pace = (s) => clock(Math.round(s)) + ' /km';
const total = (entries, k) => entries.reduce((sum, x) =>
  k === 'km' && !hasDistance(sportOf(x)) ? sum : sum + Number(x[k] || 0), 0);
const logsFor = (w) => data.logs.filter((x) => monday(x.date) === w);
const uid = () => crypto.randomUUID();
const linkId = (w, i, type, index) => [w, i, type, index].join('-');
const field = (title, name, value, attr = '') =>
  '<label>' + title + '<input name="' + name + '" value="' + esc(value) + '" ' + attr + '></label>';
const select = (title, name, values, value) =>
  '<label>' +
  title +
  '<select name="' +
  name +
  '">' +
  Object.entries(values)
    .map(
      ([k, v]) =>
        '<option value="' +
        esc(k) +
        '" ' +
        (String(value) === k ? 'selected' : '') +
        '>' +
        esc(v) +
        '</option>',
    )
    .join('') +
  '</select></label>';
const inputNumber = (min, max, step = 1) =>
  'type="number" min="' + min + '" max="' + max + '" step="' + step + '" required';
const optionalTimeFormat =
  `pattern="[0-9]{1,3}(:[0-5][0-9](:[0-5][0-9])?|h[0-5][0-9]'[0-5][0-9]&quot;?|'[0-5][0-9]&quot;?)" placeholder="00h45'00&quot;"`;
const timeFormat = 'required ' + optionalTimeFormat;

/* ── Planification hebdomadaire ── */

// Une entrée du journal liée à une séance remplace sa version générée. Les suppressions restent mémorisées même après recalcul.

function plan(w) {
  const result = generatePlan(w);
  const linked = new Set(data.logs.map((x) => x.session).filter(Boolean));
  const coached = coaching.sessions(w);
  const hasWeek = data.weekly?.[w]?.templateName || coached.some(s => s.weekTemplate);
  const suggestions = hasWeek ? result.sessions.filter(s => s.id.startsWith('race-')) : result.sessions;
  const base = [...suggestions, ...coached].filter(
    (s) => s.date >= firstSessionDate && !data.removedSessions.includes(s.id) && !linked.has(s.id),
  );
  const edited = logsFor(w)
    .filter((x) => x.session || x.planned || x.status === 'todo')
    .map((x) => ({
      id: x.session || x.id,
      entry: x,
      date: x.date,
      sport: sportOf(x),
      type: categoryOf(x),
      category: categoryOf(x),
      title: x.title,
      km: Number(x.plannedKm ?? result.sessions.find((s) => s.id === x.session)?.km ?? 0),
      detail: x.plannedDetail ?? result.sessions.find((s) => s.id === x.session)?.detail ?? '',
    }));
  return { ...result, sessions: [...base, ...edited].sort((a, b) => a.date.localeCompare(b.date) || byStartTime(a, b)) };
}

// La clé de chaque semaine est la date de son lundi. Un plan déjà enregistré prime sur le calcul automatique.

function generatePlan(w) {
  if (data.weeks[w]) return data.weeks[w];
  const p = data.profile,
    end = add(w, 6);
  const races = data.races
    .filter((r) => r.date >= w && r.date <= end)
    .sort((a, b) => a.date.localeCompare(b.date));
  const future = data.races
    .filter((r) => r.date > end && racePriority(r) === 'main')
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  const recent = data.races.some(
    (r) => racePriority(r) === 'main' && r.date >= add(w, -7) && r.date < w,
  );
  const lead = future ? Math.round((date(future.date) - date(end)) / 86400000) : Infinity;
  const mainRace = races.find((r) => racePriority(r) === 'main');
  const focus = (mainRace || future)?.distance || p.focus;
  const preparation = prepFor(w);
  const customPhase = phaseFor(preparation, preparation ? weekNumber(preparation.start, w) : 0);
  const cycle = Math.floor(
    (Date.UTC(...w.split('-').map((n, i) => (i === 1 ? Number(n) - 1 : Number(n)))) / 86400000 -
      4) /
      7,
  );
  const phase = mainRace
    ? 'Affûtage'
    : customPhase
      ? phaseTypes[customPhase.type]
      : lead <= 7
        ? 'Affûtage'
        : recent
          ? 'Récupération'
          : lead <= 28
            ? 'Spécifique'
            : cycle % 4 === 0
              ? 'Assimilation'
              : 'Développement';

  // Les séances intenses qui dépassent le plafond du niveau deviennent des séances faciles.
  let q = Number(p.quality),
    l = Number(p.long),
    e = Number(p.easy);
  const qualityCap = { Débutant: 1, Intermédiaire: 2, Confirmé: 3 }[p.level];
  e += Math.max(0, q - qualityCap);
  q = Math.min(q, qualityCap);
  const previous = logsFor(add(w, -7));
  const running = previous.filter(isRunning);
  const completed = running.filter((x) => x.status === 'done');
  const sleep = Object.entries(data.health)
    .filter(([day, x]) => day >= add(w, -7) && day < w && x.sleep !== '' && x.sleep != null)
    .map(([, x]) => x);
  const pain = previous.some((x) => Number(x.pain) >= 2);
  const tired =
    previous.some((x) => Number(x.fatigue) >= 4) ||
    (sleep.length && total(sleep, 'sleep') / sleep.length < 6);
  const volume = total(completed, 'km');
  const low = completed.length >= 3 && volume < p.volume * 0.65;
  let factor = { Affûtage: 0.67, Récupération: 0.62, Assimilation: 0.82 }[phase] || 1;
  let reason =
    'Le profil et la phase déterminent la charge prévue. Renseigne tes séances pour ajuster les semaines suivantes.';
  if (running.length)
    reason =
      'La semaine précédente compte ' +
      completed.length +
      ' séance(s) réalisée(s) et ' +
      num(volume) +
      ' km. La charge suit la phase prévue.';
  const qualityRest = new Set();
  if (phase === 'Affûtage') {
    q = Math.min(q, races.length ? 1 : 2);
    if (races.length) {
      l = 0;
      for (const r of races) {
        for (let offset = -2; offset <= 1; offset++) qualityRest.add(add(r.date, offset));
      }
    }
  }
  if (phase === 'Récupération') {
    e += q + l;
    q = 0;
    l = 0;
  }
  if (pain || tired || low) {
    const cut = pain ? q : Math.min(q, 1);
    e += cut;
    q -= cut;
    factor *= pain ? 0.75 : 0.85;
    reason = pain
      ? 'Douleur signalée (au moins 2/5) : intensités retirées et volume réduit.'
      : tired
        ? 'Fatigue élevée ou sommeil court : charge et intensité réduites.'
        : 'Volume réalisé bas : charge réduite sans rattrapage.';
  }
  if (races.length && !mainRace) {
    q = Math.min(q, 1);
    l = 0;
    for (const r of races) {
      for (let offset = -1; offset <= 1; offset++) qualityRest.add(add(r.date, offset));
    }
  }
  const target = Math.round(Number(p.volume) * factor);
  const raceRows = races.map((r) => ({
    id: 'race-' + r.id,
    date: r.date,
    sport: r.distance === 'trail' ? 'trail' : 'running',
    type: 'race',
    title: r.name,
    km: raceKm(r),
    detail: priorityLabel(r) + ' · ' + raceDetail(r),
  }));
  const occupied = new Set(races.map((r) => r.date));
  const work = [];
  const ref = seconds(p.ref) / 10;
  const easyPace = pace(ref + 45) + ' à ' + pace(ref + 105);
  const spec =
    focus === '42' && p.goal42
      ? pace(seconds(p.goal42) / 42.195)
      : Object.hasOwn(distances, focus)
        ? pace(
            Math.max(
              ref * { 5: 0.956, 10: 1, 21: 1.06 }[focus],
              seconds(p['goal' + focus]) / distances[focus],
            ),
          )
        : 'effort de course maîtrisé';
  const intervals = {
    '5': ['Fractionné 5 km', '5 à 6 × 800 m à ' + spec + ' · récup. 2 min'],
    '10': ['Fractionné 10 km', '4 à 5 × 1 km à ' + spec + ' · récup. 2 min'],
    '21': ['Blocs spécifiques semi', '3 × 10 min à ' + spec + ' · récup. 3 min'],
    '42': ['Blocs à effort marathon', '2 × 15 min à ' + spec + ' · récup. 4 min'],
    trail: [
      'Montées à effort régulier',
      '4 × 5 min en montée sur terrain similaire · récup. en descente',
    ],
    free: ['Blocs sur terrain similaire', '3 × 6 min à effort soutenu et régulier · récup. 3 min'],
  };
  const place = (type, order) => {
    const day = order.find(
      (x) =>
        !occupied.has(add(w, x)) &&
        (type !== 'quality' ||
          (!qualityRest.has(add(w, x)) &&
            !work.some(
              (y) =>
                y.type === 'quality' && Math.abs((date(y.date) - date(add(w, x))) / 86400000) < 1.5,
            ))),
    );
    if (day === undefined) return;
    const d = add(w, day);
    occupied.add(d);
    const index = work.filter((x) => x.type === type).length;
    let title = names[type],
      detail = easyPace + ' · aisance respiratoire';
    if (type === 'quality') {
      if (phase === 'Affûtage') {
        title = 'Rappel d’allure';
        detail = '3 × 2 min à ' + spec + ' · récup. 2 min, en aisance';
      } else if (phase === 'Spécifique' && index === 0) {
        [title, detail] = intervals[focus];
      } else if (p.level === 'Débutant') {
        title = 'Accélérations courtes';
        detail = '5 × 1 min à effort soutenu · récup. 2 min';
      } else if (index === 0) {
        title = 'Seuil contrôlé';
        detail = '3 × 8 min à ' + pace(ref + 10) + ' · récup. 2 min';
      } else {
        title = 'Intervalles courts';
        detail = '6 à 8 × 2 min à ' + pace(ref * 0.96) + ' · récup. 90 s';
      }
      detail += ' · échauffement et retour au calme';
    }
    if (type === 'easy' && (pain || tired || phase === 'Récupération'))
      title = 'Footing de récupération';
    work.push({ id: linkId(w, day, type, index), date: d, type, title, detail });
  };
  for (let i = 0; i < q; i++)
    place(
      'quality',
      [
        [1, 0, 2, 3, 4, 5, 6],
        [3, 4, 2, 5, 0, 1, 6],
        [5, 6, 4, 2, 0, 3, 1],
      ][i],
    );
  for (let i = 0; i < l; i++) place('long', [6, 5, 4, 3, 2, 1, 0]);
  for (let i = 0; i < e; i++) place('easy', [0, 2, 4, 5, 6, 1, 3]);
  const weights = { quality: 1.2, long: 1.65, easy: 1 };
  const budget = Math.max(0, target - total(raceRows, 'km'));
  const weight = work.reduce((n, s) => n + weights[s.type], 0);
  for (const s of work) {
    s.km = Math.round(((budget * weights[s.type]) / weight) * 10) / 10;
    if (s.type === 'quality' && s.km < (phase === 'Affûtage' ? 5 : 9)) {
      s.type = 'easy';
      s.title = 'Footing souple';
      s.detail = easyPace + ' · aisance respiratoire';
    }
  }
  return {
    phase,
    reason,
    focus,
    sessions: [...work.filter((x) => x.km > 0), ...raceRows].sort((a, b) =>
      a.date.localeCompare(b.date),
    ),
  };
}

/* ── Présentation des activités ── */

const elevationLabel = (value) => Math.round(Number(value) / 10) * 10;
function elevationText(entry, table = '') {
  if (!entry || !hasElevation(sportOf(entry))) return '';
  const sport = sportOf(entry);
  if (table === 'week' && sport === 'running') return '';
  const downhill = sport === 'ski' && categoryOf(entry) === 'alpine' &&
    entry.descent != null && entry.descent !== '';
  const value = downhill ? entry.descent : entry.elevation;
  if (value == null || value === '') return '';
  const metres = table && sport === 'ski' ? Math.round(value / 50) * 50
    : downhill ? Math.round(value) : elevationLabel(value);
  return metres + (table === 'week' ? 'd' : ' m D') + (downhill ? '−' : '+');
}
const isRaceActivity = (entry) =>
  categoryOf(entry) === 'race' || entry.session?.startsWith('race-');

function activityDuration(minutes, race = false) {
  if (!race) return durationLabel(minutes);
  const seconds = Math.round(Number(minutes) * 60);
  return durationLabel(Math.floor(seconds / 60)) + "'" + String(seconds % 60).padStart(2, '0') + '"';
}

function activityPace(sport, km, minutes) {
  if (!(Number(km) > 0 && Number(minutes) > 0)) return '';
  if (runningSport(sport)) return clock((minutes * 60) / km) + ' min/km';
  if (sport === 'bike') return num((km * 60) / minutes) + ' km/h';
  if (sport === 'swim') return clock((minutes * 6) / km) + ' /100 m';
  return '';
}

function row(s) {
  const entry = s.entry;
  const sport = sportOf(entry || s);
  const done = entry?.status === 'done';
  const km = done ? Number(entry.km) : s.km;
  const minutes = done ? Number(entry.minutes) : Number(entry?.plannedMinutes);
  const label = sportNames[sport];
  const title = sessionTitle(entry || s);
  const details = [
    label,
    entry?.category === 'quality' && entry.intensityType ? intensityTypes[entry.intensityType] : '',
    km && hasDistance(sport) ? displayDistance(km, sport) : '',
    minutes ? activityDuration(minutes, done && isRaceActivity(entry)) : '',
    activityPace(sport, km, minutes),
    elevationText(entry),
    entry?.avgHr ? entry.avgHr + ' bpm' : '',
    s.detail,
  ]
    .filter(Boolean)
    .map(esc)
    .join(' · ');
  const action = entry
    ? 'data-log="' + esc(entry.id) + '"'
    : 'data-session="' + esc(s.id) + '" data-day="' + s.date + '"';
  return (
    '<div class="row sport-session sport-' +
    sport +
    '"><div class="date">' +
    fr(s.date, { weekday: 'short' }) +
    '<strong>' +
    date(s.date).getDate() +
    '</strong></div><div class="info"><h3>' +
    esc(title) +
    '</h3><small>' +
    details +
    '</small>' +
    (entry?.intervals || [])
      .map((block) => '<small class="interval-summary">' + esc(intervalSummary(block)) + '</small>')
      .join('') +
    '</div><button ' +
    action +
    '>' +
    (done ? 'Réalisée' : 'À faire · Modifier') +
    '</button></div>'
  );
}

/* ── Import des activités et des données de santé Garmin ── */

let garminBusy = false;
let garminStatus = '';

// Le registre relie les identifiants Garmin aux entrées du carnet pour éviter les doublons lors des imports suivants.

function skiCategory(session) {
  const name = [session.activityType?.typeKey, session.typeKey, session.customSport,
    session.type, session.category, session.title, session.activityName]
    .filter(Boolean).join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[_-]/g, ' ');
  if (!/\b(?:ski|skiing|skimo|skis)\b/.test(name) ||
      /\b(?:nautique|water|jet|roller|roues|erg|snowboard|apres ski|prepa ski)\b/.test(name)) return null;
  let category;
  if (/\b(?:rando|randonnee|touring|backcountry|mountaineering|skimo)\b/.test(name)) category = 'touring';
  else if (/\b(?:fond|nordique|nordic|cross country|xc|skating|classique|classic)\b/.test(name)) category = 'nordic';
  else if (/\b(?:alpin|alpine|resort|downhill|piste)\b/.test(name)) category = 'alpine';
  return category || 'unspecified';
}

function recognizeStoredSki(entry, incoming) {
  if (entry.status !== 'done') return false;
  const sport = sportOf(entry);
  if (sport === 'ski' && Object.hasOwn(categories.ski, entry.category) &&
      entry.category !== 'unspecified') return false;
  if (sport !== 'other' && sport !== 'ski' && (entry.sport || entry.type || entry.category)) return false;
  if (entry.customSport && !skiCategory({ customSport: entry.customSport })) return false;
  const category = incoming?.sport === 'ski' && Object.hasOwn(categories.ski, incoming.category)
    ? incoming.category : skiCategory(entry);
  if (!category || (entry.sport === 'ski' && entry.category === category)) return false;
  entry.sport = 'ski';
  entry.category = category;
  return true;
}

function identifyGarminSport(session) {
  if (sportOf(session) === 'trail')
    return { ...session, sport: 'trail', category: categoryOf(session) };
  const normalized = { ...session };
  return recognizeStoredSki(normalized) ? normalized : session;
}

function refreshGarminActivity(entry, incoming, previous) {
  let updated = false;
  if (entry.date !== incoming.date) return false;
  if (incoming.sport === 'ski') updated = recognizeStoredSki(entry, incoming);
  if (sportOf(entry) === 'other' && !entry.customSport && incoming.sport !== 'other' &&
      Object.hasOwn(sportNames, incoming.sport) && Object.hasOwn(categories[incoming.sport], incoming.category)) {
    entry.sport = incoming.sport;
    entry.category = incoming.category;
    updated = true;
  }
  for (const key of ['km', 'minutes', 'elevation', 'descent', 'avgHr', 'startTime']) {
    if (key === 'km' && !hasDistance(sportOf(entry))) continue;
    const value = incoming[key];
    if (value == null || value === '') continue;
    const current = entry[key];
    const untouched = previous[key] != null && String(current) === String(previous[key]);
    const oldTotal = incoming.runsOnly && entry.id === incoming.id && previous[key] == null &&
      incoming.alpineTotals?.[key] != null && String(current) === String(incoming.alpineTotals[key]);
    if ((current == null || (current === '' && previous[key] == null) || untouched || oldTotal) &&
        String(current) !== String(value)) {
      entry[key] = value;
      updated = true;
    }
    if (String(entry[key]) === String(value)) previous[key] = value;
  }
  return updated;
}

function mergeGarmin(result) {
  const registry = data.garmin;
  const snapshots = (registry.measurements ??= {});
  const byId = new Map(data.logs.map((entry) => [entry.id, entry]));
  const linked = new Set(Object.values(registry.activities));
  let added = 0,
    matched = 0,
    updated = 0,
    missingRuns = 0,
    changed = false;
  for (const raw of result.sessions) {
    let incoming = identifyGarminSport(raw);
    if (incoming.sport === 'ski' && incoming.category === 'alpine' && !incoming.runsOnly) {
      const runs = alpineRunTotals(raw.splitSummaries);
      if (!runs) {
        const existing = byId.get(registry.activities[incoming.id] ?? incoming.id);
        if (existing?.date === incoming.date && recognizeStoredSki(existing, incoming)) updated++;
        missingRuns++;
        continue;
      }
      incoming = { ...incoming, alpineTotals: { km: raw.km, minutes: raw.minutes }, ...runs, runsOnly: true };
    }
    if (Object.hasOwn(registry.activities, incoming.id)) {
      const existing = byId.get(registry.activities[incoming.id]);
      if (existing) {
        const previous = (snapshots[incoming.id] ??= {});
        const before = JSON.stringify(previous);
        if (refreshGarminActivity(existing, incoming, previous)) updated++;
        if (JSON.stringify(previous) !== before) changed = true;
      }
      continue;
    }
    const candidates = data.logs.filter(
      (entry) =>
        entry.status === 'done' &&
        entry.date === incoming.date &&
        sportOf(entry) === incoming.sport &&
        !linked.has(entry.id) &&
        !entry.id.startsWith('garmin-') &&
        incoming.minutes > 0 &&
        entry.minutes > 0 &&
        Math.abs(entry.minutes - incoming.minutes) <= 2 &&
        (incoming.km > 0
          ? entry.km > 0 && Math.abs(entry.km - incoming.km) <= Math.max(0.05, incoming.km * 0.02)
          : entry.title.toLowerCase() === incoming.title.toLowerCase()),
    );
    const existing =
      byId.get(incoming.id) ||
      (candidates.length === 1 ? candidates[0] : null);
    if (existing) {
      matched++;
    } else {
      const entry = { ...incoming };
      delete entry.splitSummaries;
      delete entry.alpineTotals;
      delete entry.runsOnly;
      data.logs.push(entry);
      byId.set(entry.id, entry);
      added++;
    }
    const id = existing?.id || incoming.id;
    refreshGarminActivity(existing || incoming, incoming, (snapshots[incoming.id] = {}));
    registry.activities[incoming.id] = id;
    linked.add(id);
    changed = true;
  }
  for (const [day, metrics] of Object.entries(result.health)) {
    for (const [key, value] of Object.entries(metrics)) {
      if (value === '') continue;
      const record = (data.health[day] ??= {});
      const previous = (registry.health[day] ??= {});
      if (
        record[key] == null ||
        record[key] === '' ||
        String(record[key]) === String(previous[key])
      ) {
        if (record[key] !== value || previous[key] !== value) {
          record[key] = value;
          previous[key] = value;
          changed = true;
        }
      }
    }
  }
  const paired = workoutMatching.run();
  if (changed || updated || paired) save();
  return { added, matched, updated, missingRuns, paired };
}

async function callGarmin(params = {}) {
  const { data: auth, error } = await supabaseClient.auth.getSession();

  if (error || !auth?.session || auth.session.user.id !== carnetUserId) {
    throw new Error('Connecte-toi à Runplan pour utiliser Garmin.');
  }

  const url = new URL('/functions/v1/garmin', supabaseUrl);
  url.search = new URLSearchParams(params).toString();

  return fetch(url, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + auth.session.access_token,
      apikey: supabasePublishableKey,
    },
  });
}

// Contrairement à la synchronisation, ne crée aucune séance et ne corrige jamais une mesure.
function fillGarminGaps(result) {
  const empty = (value) => value == null || String(value).trim() === '';
  const byId = new Map(data.logs.map((entry) => [entry.id, entry]));
  let filled = 0, checked = 0, missingElevation = 0;
  const checkedIds = new Set();
  const skiIssues = [];
  function fill(record, key, value) {
    if (!empty(record[key]) || empty(value)) return;
    if (key === 'startTime') {
      if (!/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(value)) return;
    } else if (!['number', 'string'].includes(typeof value) || !Number.isFinite(Number(value)) || Number(value) < 0) return;
    record[key] = value;
    filled++;
  }
  for (const raw of result.sessions) {
    if (!raw.id) continue;
    const entry = byId.get(data.garmin.activities[raw.id] ?? raw.id);
    if (!entry || entry.status !== 'done' || entry.date !== raw.date) continue;
    checked++;
    checkedIds.add(entry.id);
    const sport = sportOf(entry);
    const alpine = sport === 'ski' && categoryOf(entry) === 'alpine';
    const measures = alpine && !raw.runsOnly ? alpineRunTotals(raw.splitSummaries) : raw;
    if (hasDistance(sport)) fill(entry, 'km', measures?.km);
    fill(entry, 'minutes', measures?.minutes);
    fill(entry, 'startTime', raw.startTime);
    fill(entry, 'avgHr', raw.avgHr);
    if (hasElevation(sport)) {
      fill(entry, 'elevation', empty(raw.elevation) ? raw.elevationGain ?? raw.summaryDTO?.elevationGain : raw.elevation);
      if (alpine) fill(entry, 'descent', garminDescent(raw));
      if (empty(entry[alpine ? 'descent' : 'elevation'])) missingElevation++;
    }
  }
  for (const [day, metrics] of Object.entries(result.health || {})) {
    const record = data.health[day];
    if (!record || !metrics) continue;
    for (const key of ['steps', 'sleep', 'sleepScore', 'hrv']) fill(record, key, metrics[key]);
  }
  for (const entry of data.logs) {
    if (entry.status !== 'done' || sportOf(entry) !== 'ski' || categoryOf(entry) !== 'alpine' ||
        !empty(entry.descent)) continue;
    skiIssues.push(fmt(entry.date) + (checkedIds.has(entry.id)
      ? ' (D− absent des données reçues)' : ' (aucune activité Garmin associée dans la réponse)'));
  }
  if (filled) save();
  return `${checked} séance(s) vérifiée(s), ${filled} champ(s) complété(s) au total.` +
    (missingElevation ? ` Dénivelé indisponible pour ${missingElevation} séance(s).` : '') +
    (skiIssues.length ? ' Ski alpin : ' + skiIssues.join(', ') + '.' : '') +
    (result.partialHealth ? ' Certaines données Santé sont indisponibles.' : '');
}

async function syncGarmin(gapsOnly = false) {
  if (garminBusy || !data) return;
  garminBusy = true;
  garminStatus = gapsOnly ? 'Vérification des champs vides…' : 'Import Garmin en cours…';
  renderGarminStatus();
  try {
    const response = await callGarmin();
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Garmin est indisponible.');
    if (!result.configured) {
      garminStatus = 'Garmin n’est pas configuré pour ce compte. Tu peux saisir tes séances manuellement.';
      return;
    }
    if (gapsOnly) {
      garminStatus = fillGarminGaps(result);
      render();
      return;
    }
    await coaching.refresh();
    const { added, matched, updated, missingRuns, paired } = mergeGarmin(result);
    garminStatus =
      (added || matched || updated || missingRuns || paired
        ? added + ' ajoutée(s), ' + updated + ' mise(s) à jour, ' + matched + ' rapprochée(s) du journal.'
        : 'Activités Garmin à jour.') +
      (paired ? ' ' + paired + ' association(s) au planning.' : '') +
      (missingRuns ? ' Ski alpin : ' + missingRuns + ' sortie(s) ignorée(s), détail des descentes indisponible.' : '') +
      (result.partialHealth ? ' Certaines données Santé sont indisponibles.' : '');
    if (
      view === 'log' ||
      view === 'health' ||
      view === 'plan' ||
      view === 'stats' ||
      view === 'calendar'
    )
      render();
  } catch (error) {
    garminStatus = error instanceof TypeError ? 'Connexion Garmin indisponible.' : error.message;
  } finally {
    garminBusy = false;
    renderGarminStatus();
  }
}

function renderGarminStatus() {
  for (const label of app.querySelectorAll('[data-garmin-status]'))
    label.textContent = garminStatus;
  for (const button of app.querySelectorAll('[data-action="garmin"], [data-action="garmin-gaps"]')) button.disabled = garminBusy;
}

function garminControls() {
  return (
    '<div class="actions"><button data-action="garmin" ' +
    (garminBusy ? 'disabled' : '') +
    '>Synchroniser Garmin</button><button data-action="garmin-gaps" ' +
    (garminBusy ? 'disabled' : '') +
    '>Compléter les champs vides</button><span class="muted" data-garmin-status role="status">' +
    esc(garminStatus) +
    '</span></div>'
  );
}

/* ── Navigation et rendu des vues ── */

// Chaque vue produit le contenu de #app. La navigation et la fenêtre de saisie restent en place.

function render() {
  for (const b of document.querySelectorAll('nav button')) {
    b.classList.toggle('active', b.dataset.view === view);
    if (b.dataset.view === view) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  app.innerHTML = {
    plan: planView,
    calendar: calendarView,
    log: logView,
    library: workoutLibrary.page,
    stats: statsView,
    profile: profileView,
    health: healthView,
    coaching: coaching.page,
  }[view]();
}

/* ── Semaine et calendrier ── */

function visibleActivity(item) {
  const activity = item.entry || item;
  return activity.status === 'done' || activity.date >= monday(today) ||
    workoutMatching.explicit(item) || Boolean(data.weeks[monday(item.date)]);
}

function refreshDay() {
  const day = iso(new Date());
  if (day === today) return;
  today = day;
  if (data && ['plan', 'calendar', 'log'].includes(view)) render();
}

function scheduleMidnight() {
  const next = new Date();
  next.setHours(24, 0, 0, 0);
  setTimeout(() => {
    refreshDay();
    scheduleMidnight();
  }, next.getTime() - Date.now());
}
scheduleMidnight();
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    refreshDay();
    if (data && !dialog.open) void coaching.refresh();
  }
});

function startHour(session) {
  return (session.entry?.startTime ?? session.startTime ?? '').replace('h', ':').slice(0, 5);
}

function byStartTime(a, b) {
  return (startHour(a) || '24:00').localeCompare(startHour(b) || '24:00');
}

function weeklyDuration(minutes, step = 10) {
  const rounded = Math.round(minutes / step) * step;
  return durationLabel(rounded);
}

function weekGrid(start, planned, completed) {
  const garminIds = workoutMatching.imported();
  const days = Array.from({ length: 7 }, (_, i) => add(start, i));
  const shortDate = (date) => fr(date, { day: '2-digit', month: '2-digit' });
  const number = ' ' + isoWeek(start);
  const items = [...planned, ...completed.map((entry) => ({ date: entry.date, entry }))];
  const headers = days.map((date) => `<th scope="col">${fr(date, { weekday: 'long' })}</th>`).join('');
  const cells = days.map((date) => {
    const buttons = items.filter((s) => s.date === date).sort(byStartTime).map((s) => {
      const entry = s.entry;
      const done = entry?.status === 'done';
      const activity = entry || s;
      const sport = sportOf(activity);
      const intensity = isRunning(activity) && categoryOf(activity) === 'quality'
        ? activity.intensityType
        : '';
      const title = (intensity && intensityTypes[intensity]) || sessionTitle(activity);
      const km = done ? Number(entry.km) : s.km;
      const minutes = Number(done ? entry.minutes : entry?.plannedMinutes ?? s.minutes);
      const stats = [
        km && hasDistance(sport) ? displayDistance(km, sport) : '',
        elevationText(activity, 'week'),
        minutes && (sport === 'ski' || (isRunning(activity) && !isRaceActivity(activity)))
          ? weeklyDuration(minutes, 5)
          : minutes ? activityDuration(minutes, done && isRaceActivity(entry)) : '',
      ].filter(Boolean).join(' ~ ');
      const action = entry
        ? `data-log="${esc(entry.id)}"`
        : `data-session="${esc(s.id)}" data-day="${date}"`;
      const showContent = isRunning(activity) || sport === 'bike' || sport === 'hiking';
      const label = showContent || sport === 'other' ? title : sportNames[sport];
      let detail = showContent || (entry?.session || s.id)?.startsWith('coach-')
        ? entry?.plannedDetail ?? s.detail ?? ''
        : title !== label && title !== 'Autre' ? title : '';
      const race = (entry?.session || s.id)?.startsWith('race-');
      const movable = !race && !entry?.planMatch;
      if (race) {
        // Les courses du calendrier incluent parfois le dénivelé dans le descriptif.
        detail = detail.replace(/ · ([\d\s]+) m D\+/, sport === 'running' || stats.includes('d+') ? '' : ' · $1d+');
      }
      return `<button type="button" ${action} draggable="${movable}" class="sport-${esc(sport)}${isRaceActivity(activity) ? ' sport-race' : ''}${done ? '' : ' pending'}">
        ${done ? '' : date < today ? '<span class="todo-label missed">Non réalisée</span>' : '<span class="todo-label">À faire</span>'}
        ${(entry?.session || s.id)?.startsWith('coach-') ? '<small>Coach</small>' : ''}
        <strong>${done && start >= monday(today) ? '<span aria-label="Effectuée">✓</span> ' : ''}${esc(label)}</strong>
        ${detail ? `<span>${esc(detail).replace(/\r?\n/g, '<br>')}</span>` : ''}
        ${stats ? `<em>(${esc(stats)})</em>` : ''}
        ${done ? workoutMatching.badge(entry,planned,garminIds) : ''}
      </button>`;
    }).join('');
    return `<td data-date="${date}">${buttons}</td>`;
  }).join('');
  return `<div class="scroll"><table class="week-grid">
    <caption>SEMAINE${number} (${shortDate(start)} au ${shortDate(days[6])})</caption>
    <thead><tr>${headers}</tr></thead><tbody><tr>${cells}</tr></tbody>
  </table></div>`;
}

function moveWeekSession(button, date) {
  const { log, session } = button.dataset;
  if (log) {
    const entry = data.logs.find(x => x.id === log);
    if (!entry) return;
    entry.date = date;
  } else {
    const original = plan(week).sessions.find(s => s.id === session && !s.entry);
    if (!original) return;
    data.weeks[week] = generatePlan(week);
    data.logs.push({
      ...original, id: uid(), session, date, planned: true, status: 'todo',
      sport: sportOf(original), category: categoryOf(original),
      plannedKm: original.km || '', plannedMinutes: original.minutes || '',
      plannedDetail: original.detail || '', km: '', minutes: '',
    });
  }
  save();
  render();
}

let draggedSession;
function clearWeekDrag() {
  app.querySelector('.week-grid .drop-target')?.classList.remove('drop-target');
  draggedSession = null;
}
app.addEventListener('dragstart', event => {
  const button = event.target.closest('.week-grid button[draggable="true"]');
  if (!button) return;
  draggedSession = button;
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', button.innerText);
});
app.addEventListener('dragend', clearWeekDrag);
function weekDestination(event) {
  const cell = event.target.closest('.week-grid td[data-date]');
  if (draggedSession?.isConnected && cell && cell !== draggedSession.closest('td') &&
      cell.dataset.date >= firstSessionDate) return cell;
}
app.addEventListener('dragover', event => {
  if (!draggedSession) return;
  const cell = weekDestination(event);
  const previous = app.querySelector('.week-grid .drop-target');
  if (previous !== cell) previous?.classList.remove('drop-target');
  if (!cell) return;
  event.preventDefault();
  cell.classList.add('drop-target');
});
app.addEventListener('drop', event => {
  if (!draggedSession) return;
  event.preventDefault();
  const cell = weekDestination(event);
  const button = draggedSession;
  clearWeekDrag();
  if (cell) moveWeekSession(button, cell.dataset.date);
});

let recapTimer;
document.addEventListener('input', (event) => {
  if (event.target.id !== 'week-recap') return;
  data.weekly[week] ??= {};
  data.weekly[week].recap = event.target.value;
  clearTimeout(recapTimer);
  recapTimer = setTimeout(saveRecap, 600);
});
document.addEventListener('change', (event) => {
  if (event.target.id !== 'week-recap') return;
  saveRecap();
});
function saveRecap() {
  if (!recapTimer) return;
  clearTimeout(recapTimer);
  recapTimer = null;
  void save();
}

function planView() {
  const p = plan(week),
    sessions = p.sessions,
    entries = logsFor(week);
  const running = entries.filter((x) => x.status === 'done' && isRunning(x));
  const km = total(running, 'km'),
    target = total(sessions.filter(isRunning), 'km');
  // Le plan contient les suggestions et les séances déjà enregistrées.
  const plannedSessions = sessions.filter((session) => session.entry?.status !== 'done' && visibleActivity(session));

  const completedSessions = entries.filter((entry) => entry.status === 'done');
  const runningDuration = weeklyDuration(total(running, 'minutes'));
  const totalDuration = weeklyDuration(total(completedSessions, 'minutes'));
  const upcoming = data.races
    .filter((r) => r.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date));
  const goals = Object.keys(goalFormats)
    .filter((k) => data.profile['goal' + k])
    .map(
      (k) =>
        '<div class="goal"><span>' +
        distanceName(k) +
        '</span><strong>' +
        esc(chrono(data.profile['goal' + k])) +
        '</strong></div>',
    )
    .join('');
  return (
    '<section class="hero"><div><div class="eyebrow">Carnet de course</div><h1>Ma semaine</h1><p>' +
    fmt(week) +
    ' au ' +
    fmt(add(week, 6)) +
    ' · ' +
    p.phase +
    ' · ' +
    distanceName(p.focus) +
    weekPrepLabel(week) +
    '</p></div><button class="primary" data-action="activity">+ Ajouter une séance</button></section>' +
    '<div class="metrics"><div class="metric"><small>Distance prévue</small><b>' +
    num(target) +
    ' km</b></div><div class="metric"><small>Distance réalisée</small><b>' +
    num(km) +
    ' km</b><div class="meter"><span style="width:' +
    Math.min(100, (km / (target || 1)) * 100) +
    '%"></span></div></div><div class="metric"><small>Temps total (tous sports)</small><b>' +
    totalDuration +
    '</b></div><div class="metric"><small>Temps de course à pied</small><b>' +
    runningDuration +
    '</b></div></div>' +
    '<section class="panel"><div class="heading"><h2>Séances de la semaine</h2>' +
    controls('week') +
    '</div>' +
    weekLibrary.weekBar(week) +
    weekGrid(week, plannedSessions, completedSessions) +
    '<label class="week-recap"><u>Récap</u><textarea id="week-recap" rows="2" maxlength="500" placeholder="Comment as-tu vécu la semaine ? Fatigue, sensations, progrès…">' +
    esc(data.weekly[week]?.recap || '') +
    '</textarea></label><div class="week-totals">(' + num(km) + ' km – ' + totalDuration +
    ')</div><small>Enregistrement automatique · L’assistant IA reçoit ce récap pour cette semaine et la suivante.</small></section>' +
    '<aside class="week-info"><section class="panel callout"><h2>Ajustement du plan</h2><p>' +
    esc(p.reason) +
    '</p>' +
    (add(week, 6) >= today
      ? '<div class="actions"><button class="dark" data-action="assistant">Assistant IA</button></div>'
      : '') +
    '</section>' +
    nextWeekPanel(week) +
    '<section class="panel"><h2>Prochaines courses</h2>' +
    (upcoming.map((r) => {
      const prep = data.preparations.find((p) => p.id === r.prepId);
      return `<button type="button" class="upcoming-race" data-race="${esc(r.id)}">
        <strong>${esc(r.name)}</strong>
        <span>${fmt(r.date)} · ${esc(raceLabel(r))} · ${priorityLabel(r)}</span>
        ${r.objective ? `<small>Objectif · ${esc(r.objective)}</small>` : ''}
        ${prep ? `<small>Prépa · ${esc(prep.name)}</small>` : ''}
      </button>`;
    }).join('') || '<p class="muted">Aucune course programmée.</p>') +
    '<div class="actions"><button data-action="race">+ Ajouter une course</button></div></section><section class="panel"><div class="heading"><h2>Mes objectifs</h2></div>' +
    goals +
    '</section></aside>'
  );
}

function controls(type) {
  return (
    '<div class="weeknav"><button data-step="' +
    type +
    ':-1" aria-label="Période précédente">‹</button><button data-step="' +
    type +
    ':0">Aujourd’hui</button><button data-step="' +
    type +
    ':1" aria-label="Période suivante">›</button></div>'
  );
}

function calendarView() {
  const start = monday(month),
    next = new Date(date(month));
  next.setMonth(next.getMonth() + 1);
  const end = iso(next);
  const count = Math.ceil(Math.round((date(end) - date(start)) / 86400000) / 7) * 7;
  let cells = '';
  for (let i = 0; i < count; i++) {
    const d = add(start, i);
    const activities = data.logs.filter((x) => x.date === d && x.status === 'done').sort(byStartTime);
    const races = data.races.filter((race) => race.date === d);
    cells +=
      '<div class="cell ' +
      (d === today ? 'today' : '') +
      '"><small>' +
      date(d).getDate() +
      '</small>' +
      coaching.calendar(d) +
      races
        .filter((race) => !activities.some((x) => x.session === 'race-' + race.id))
        .map((race) => `<button class="sport-race" data-race="${esc(race.id)}">${esc(race.name)}</button>`)
        .join('') +
      activities
        .map((x) => {
          const race = races.find((r) => x.session === 'race-' + r.id);
          const color = isRaceActivity(x) ? 'race' : sportOf(x);
          const label = x.planMatch ? workoutMatching.status(x) : '';
          return `<button class="sport-${esc(color)}" data-log="${esc(x.id)}"
            aria-label="${esc(race?.name || activityLabel(x))} ${label}">${esc(race?.name || sessionTitle(x))}
            ${label ? `<span class="match-badge ${label === 'Adaptée' ? 'adjusted' : ''}">${label}</span>` : ''}</button>`;
        })
        .join('') +
      '</div>';
  }
  const legend =
    '<ul class="calendar-legend" aria-label="Couleurs par sport">' +
    Object.entries({ race: 'Compétition', ...sportNames })
      .map(([key, name]) => '<li class="sport-' + key + '">' + name + '</li>')
      .join('') +
    '</ul>';
  return (
    '<section class="panel"><div class="heading"><h1>Calendrier</h1><button class="primary" data-action="race">+ Ajouter une course</button></div><div class="heading"><h2>' +
    fr(month, { month: 'long', year: 'numeric' }) +
    '</h2>' +
    controls('month') +
    '</div>' +
    legend +
    '<div class="calendar">' +
    ['Lun.', 'Mar.', 'Mer.', 'Jeu.', 'Ven.', 'Sam.', 'Dim.']
      .map((x) => '<small>' + x + '</small>')
      .join('') +
    cells +
    '</div></section><section class="panel"><h2>Mes courses</h2>' +
    (data.races
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date))
      .map(
        (r) =>
          '<div class="row"><div class="info"><h3>' +
          esc(r.name) +
          '</h3><small>' +
          fr(r.date, { dateStyle: 'long' }) +
          ' · ' +
          esc(raceLabel(r)) +
          ' · ' +
          priorityLabel(r) +
          '</small>' +
          (r.objective ? '<p>Objectif · ' + esc(r.objective) + '</p>' : '') +
          (r.description ? '<p class="muted">' + esc(r.description) + '</p>' : '') +
          '</div><button data-race="' +
          esc(r.id) +
          '">Modifier</button></div>',
      )
      .join('') || '<p class="empty">Aucune course programmée.</p>') +
    '</section>'
  );
}

/* ── Journal, profil, statistiques et préparations ── */

function logView() {
  const entries = data.logs.filter((entry) => entry.status === 'done');
  return (
    '<section class="panel"><div class="heading"><h1>Journal</h1><button class="primary" data-action="activity">+ Ajouter une séance</button></div>' +
    garminControls() +
    workoutMatching.review() +
    (entries.length
      ? '<div class="scroll"><table><thead><tr>' +
        [
          'Date',
          'Séance',
          'Distance',
          'Durée',
          'Allure',
          'Dénivelé',
          'FC moy.',
          'Fatigue',
          'Douleurs',
          '',
        ]
          .map((x) => '<th scope="col">' + x + '</th>')
          .join('') +
        '</tr></thead><tbody>' +
        entries
          .sort((a, b) => b.date.localeCompare(a.date) || byStartTime(a, b))
          .map(
            (x) =>
              '<tr><td>' +
              fmt(x.date) +
              '</td><td>' +
              esc(sessionTitle(x)) +
              workoutMatching.badge(x) +
              '<br><small>' +
              esc(sportNames[sportOf(x)]) +
              '</small></td><td>' +
              (x.km && hasDistance(sportOf(x)) ? displayDistance(x.km, sportOf(x)) : '—') +
              '</td><td>' +
              (x.minutes ? sportOf(x) === 'ski' ? weeklyDuration(x.minutes, 5) : activityDuration(x.minutes, isRaceActivity(x)) : '—') +
              '</td><td>' +
              (activityPace(sportOf(x), x.km, x.minutes) || '—') +
              '</td>' +
              '<td>' +
              (elevationText(x, 'history') || '—') +
              '</td><td>' +
              (x.avgHr ? esc(x.avgHr) + ' bpm' : '—') +
              '</td>' +
              ['fatigue', 'pain']
                .map(
                  (k) => '<td>' + (x[k] === '' || x[k] == null ? '—' : esc(x[k]) + ' /5') + '</td>',
                )
                .join('') +
              '<td><button data-log="' +
              esc(x.id) +
              '">Modifier</button></td></tr>',
          )
          .join('') +
        '</tbody></table></div>'
      : '<p class="empty">Ton journal est vide. Ajoute une séance libre ou saisis une séance depuis ton plan.</p>') +
    '</section>'
  );
}

function profileView() {
  const p = data.profile;
  return (
    '<section class="panel"><h1>Profil &amp; objectifs</h1>' +
    (firstProfile ? '<p>Bienvenue sur Runplan ! Personnalise les valeurs proposées et saisis tes chronos pour créer ton carnet. Garmin est facultatif.</p>' : '') +
    '<form id="profile"><h2 class="plain">Niveau actuel</h2><div class="formgrid">' +
    select(
      'Niveau',
      'level',
      { 'Débutant': 'Débutant', 'Intermédiaire': 'Intermédiaire', 'Confirmé': 'Confirmé' },
      p.level,
    ) +
    field('Volume habituel (km/semaine)', 'volume', p.volume, inputNumber(1, 250, 0.1)) +
    field('Temps récent sur 10 km', 'ref', chrono(p.ref), timeFormat) +
    select('Distance prioritaire sans course prévue', 'focus', goalFormats, p.focus) +
    '</div><h2 class="plain">Chronos cibles et VMA</h2><div class="formgrid">' +
    field('VMA en km/h (facultatif)', 'vma', p.vma || '', 'type="number" min="1" max="40" step="0.01" placeholder="Ex. 18"') +
    Object.keys(goalFormats)
      .map((k) =>
        field(
          k === '42' ? 'Marathon (facultatif)' : distanceName(k),
          'goal' + k,
          chrono(p['goal' + k]),
          k === '42' ? optionalTimeFormat : timeFormat,
        ),
      )
      .join('') +
    '</div><p class="muted plain">Le seuil est estimé sur une heure à partir du chrono cible le plus proche de 1 h entre le 10 km et le semi-marathon.</p><h2 class="plain">Séances par semaine</h2><div class="formgrid">' +
    field('Séances d’intensités', 'quality', p.quality, inputNumber(0, 3)) +
    field('Sorties longues', 'long', p.long, inputNumber(0, 1)) +
    field('Footings', 'easy', p.easy, inputNumber(0, 7)) +
    '</div><p class="muted plain">Les semaines d’affûtage, de récupération et les retours du journal peuvent modifier cette répartition.</p><p class="error" role="alert"></p><div class="actions"><button class="dark">Enregistrer le profil</button></div></form></section>'
  );
}

function weekPrepLabel(w) {
  const p = prepFor(w);
  if (!p) return '';
  const n = weekNumber(p.start, w),
    phase = phaseFor(p, n);
  return (
    ' · ' + esc(p.name) + ' · Préparation ' + n + '/' + p.weeks + (phase ? ' · ' + esc(phaseTypes[phase.type]) : '')
  );
}

function durationLabel(minutes) {
  const m = Math.round(minutes);
  return String(Math.floor(m / 60)).padStart(2, '0') + 'h' + String(m % 60).padStart(2, '0');
}

function volumeChart(weeks, key, sport, available = true) {
  const duration = key === 'minutes';
  const title = duration ? 'Durée hebdomadaire' : 'Distance hebdomadaire';
  if (!available) {
    return `<section class="panel"><h2>${title}</h2><p class="empty">Aucune distance enregistrée pour ce sport.</p></section>`;
  }
  const meters = !duration && sport === 'swim';
  const values = weeks.map((row) => row[key] * (meters ? 1000 : 1));
  const rough = Math.max(Math.max(...values) / 4, duration ? 5 : meters ? 100 : 0.1);
  const scale = 10 ** Math.floor(Math.log10(rough));
  const step = duration
    ? [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240].find((n) => n >= rough) || Math.ceil(rough / 60) * 60
    : [1, 2, 2.5, 5, 10].find((n) => n * scale >= rough) * scale;
  const ticks = [4, 3, 2, 1, 0].map((n) => {
    const value = n * step;
    return '<span>' + (duration ? weeklyDuration(value, 5) : value.toLocaleString('fr-FR')) + '</span>';
  }).join('');
  const stride = Math.ceil(weeks.length / 10);
  const bars = weeks.map((row, i) => {
    const weekLabel = 'S' + isoWeek(row.w);
    const value = duration ? weeklyDuration(row.minutes, 5) : displayDistance(row.km, sport);
    const description = weekLabel + ' · ' + fmt(row.w) + ' au ' + fmt(add(row.w, 6)) + ' · ' + value;
    return `<button type="button" class="volume-bar" aria-label="${esc(description)}">
      <span style="height:${100 * values[i] / (4 * step)}%"></span>
      <small aria-hidden="true">${i % stride === 0 ? weekLabel : ''}</small>
    </button>`;
  }).join('');
  const fullDate = (day) => date(day).toLocaleDateString('fr-FR');
  return `<section class="panel volume-chart ${key}">
    <h2>${title}${duration ? '' : meters ? ' (m)' : ' (km)'}</h2>
    <div class="volume-plot">
      <div class="volume-axis" aria-hidden="true">${ticks}</div>
      <div class="volume-bars">${bars}</div>
    </div>
    <output>${fullDate(weeks[0].w)} au ${fullDate(add(weeks.at(-1).w, 6))}</output>
  </section>`;
}

function showVolumeValue(event) {
  const bar = event.target.closest('.volume-bar');
  if (bar) bar.closest('.volume-chart').querySelector('output').textContent = bar.getAttribute('aria-label');
}
app.addEventListener('pointerover', showVolumeValue);
app.addEventListener('focusin', showVolumeValue);
app.addEventListener('click', showVolumeValue);

function statsView() {
  const running = runningSport(statsSport);
  const allSports = statsSport === 'all';
  const showPhases = allSports || statsSport === 'running';
  const showElevation = allSports || hasElevation(statsSport);
  const formatDuration = (minutes) => weeklyDuration(minutes, 5);
  const elevation = (rows) => {
    const parts = [];
    for (const [key, label] of [['elevation', 'D+'], ['descent', 'D−']]) {
      const measured = rows.filter((x) => x[key] != null && x[key] !== '' &&
        (key === 'elevation' || (sportOf(x) === 'ski' && categoryOf(x) === 'alpine')));
      if (measured.length) parts.push(Math.round(total(measured, key)).toLocaleString('fr-FR') + ' m ' + label);
    }
    return parts.join(' · ') || '—';
  };
  const prep = data.preparations.find((p) => p.id === statsPeriod);
  const options = {
    all: 'Tout l’historique',
    ...Object.fromEntries(data.preparations.map((p) => [p.id, p.name])),
  };
  const entries = data.logs.filter(
    (l) =>
      (allSports || (statsSport === 'running' ? isRunning(l) : sportOf(l) === statsSport)) &&
      (!prep || (l.date >= prep.start && l.date <= prepEnd(prep))),
  );
  const done = entries.filter((l) => l.status === 'done');
  const km = total(done, 'km'),
    minutes = total(done, 'minutes');
  const showDistance = hasDistance(statsSport) &&
    (!['strength', 'other'].includes(statsSport) || km > 0);
  const timed = done.filter((entry) => entry.km > 0 && entry.minutes > 0);
  const average = activityPace(statsSport, total(timed, 'km'), total(timed, 'minutes'));
  const metrics = [
    ...(showDistance ? [['Distance', displayDistance(km, statsSport)]] : []),
    [running ? 'Temps couru' : 'Durée totale', formatDuration(minutes)],
    ['Séances réalisées', done.length],
    ...(running || statsSport === 'swim' ? [['Allure moyenne', average || '—']] : []),
    ...(statsSport === 'bike' ? [['Vitesse moyenne', average || '—']] : []),
    ...(showElevation ? [['Dénivelé', elevation(done)]] : []),
  ];
  const rowsByWeek = new Map();
  for (const entry of done) {
    const start = monday(entry.date);
    if (!rowsByWeek.has(start)) rowsByWeek.set(start, []);
    rowsByWeek.get(start).push(entry);
  }
  // Conserver les semaines de repos entre la première activité et la semaine actuelle.
  const first = entries.reduce((earliest, x) =>
    x.date <= today && (!earliest || x.date < earliest) ? x.date : earliest, null);
  const historyLength = first ? weekNumber(first, today) : 0;
  const weeks = prep
    ? Array.from({ length: Number(prep.weeks) }, (_, i) => add(prep.start, 7 * i))
    : Array.from({ length: Math.min(historyLength, statsWeekLimit) }, (_, i) => add(monday(today), -7 * i));
  const summarizeWeek = (w) => {
    const rows = rowsByWeek.get(w) || [];
    const currentPrep = prep || prepFor(w);
    return {
      w,
      preparation: currentPrep?.abbreviation || currentPrep?.name || '—',
      phase: currentPrep && phaseFor(currentPrep, weekNumber(currentPrep.start, w)),
      count: rows.length,
      km: total(rows, 'km'),
      minutes: total(rows, 'minutes'),
      elevation: showElevation ? elevation(rows) : null,
    };
  };
  const byWeek = weeks.map(summarizeWeek);
  const chartWeeks = prep ? byWeek : Array.from({ length: statsBatchSize }, (_, i) =>
    summarizeWeek(add(monday(today), 7 * (i + 1 - statsBatchSize))));
  const max = Math.max(1, ...byWeek.map((x) => x.km));
  return (
    '<section class="panel"><div class="heading"><h1>Statistiques</h1>' +
    select('Période', 'statsPeriod', options, statsPeriod) +
    select('Sport', 'statsSport', { all: 'Tous les sports', running: 'Course à pied (trail inclus)', ...sports }, statsSport) +
    '</div><div class="metrics stats-metrics">' +
    metrics
      .map(
        ([label, value]) =>
          '<div class="metric"><small>' + label + '</small><b>' + value + '</b></div>',
      )
      .join('') +
    '</div></section><div class="volume-charts">' +
    (showDistance ? volumeChart(chartWeeks, 'km', statsSport) : '') +
    volumeChart(chartWeeks, 'minutes', statsSport) +
    '</div><section class="panel"><h2>Volume par semaine</h2>' +
    (byWeek.length
      ? '<div class="scroll"><table><thead><tr><th>Semaine</th>' +
        (showPhases && !prep ? '<th>Prépa</th>' : '') +
        (showPhases ? '<th>Phase</th>' : '') +
        (showDistance ? '<th>Distance</th>' : '') +
        '<th>Durée</th>' + (showElevation ? '<th>Dénivelé</th>' : '') + '<th>Séances</th></tr></thead><tbody>' +
        byWeek
          .map(
            (x) =>
              '<tr><th scope="row">' +
              'S' + isoWeek(x.w) + ' · ' +
              fmt(x.w) +
              ' au ' +
              fmt(add(x.w, 6)) +
              '</th>' +
              (showPhases && !prep ? '<td>' + esc(x.preparation) + '</td>' : '') +
              (showPhases ? '<td>' + esc(phaseTypes[x.phase?.type] || '—') + '</td>' : '') +
              (showDistance
                ? '<td>' +
                  displayDistance(x.km, statsSport) +
                  '<div class="meter" aria-hidden="true"><span style="width:' +
                  (100 * x.km) / max +
                  '%"></span></div></td>'
                : '') +
              '<td>' +
              formatDuration(x.minutes) +
              '</td>' +
              (showElevation ? '<td>' + x.elevation + '</td>' : '') +
              '<td>' +
              x.count +
              '</td></tr>',
          )
          .join('') +
        '</tbody></table></div>'
      : '<p class="empty">Aucune séance sur cette période.</p>') +
    (!prep && historyLength > statsWeekLimit
      ? '<div class="actions"><button type="button" data-action="older-weeks">Voir les semaines précédentes</button></div>'
      : '') +
    '</section>'
  );
}


/* ── Suivi de la santé ── */

const healthNumber = (value) =>
  value == null || value === '' || !Number.isFinite(Number(value)) ? null : Number(value);
const healthValue = (value, unit = '') =>
  value === null ? '—' : value.toLocaleString('fr-FR') + unit;
const sleepLabel = (hours) => (hours === null ? '—' : durationLabel(hours * 60));

// Une valeur manquante doit rester distincte d’une mesure égale à zéro.

function healthChart(end, key, title, format, css = '') {
  const start = add(end, -13);
  const days = Array.from({ length: 14 }, (_, i) => add(start, i));
  const values = days.map((day) => healthNumber(data.health[day]?.[key]));
  const present = values.filter((value) => value !== null);
  const maximum = Math.max(1, ...present);
  const bars = days
    .map((day, i) => {
      const value = values[i];
      const label =
        fr(day, { day: 'numeric', month: 'short' }) +
        ' · ' +
        (value === null ? 'Aucune donnée' : format(value));
      const height = value === null ? 0 : Math.max(2, (100 * value) / maximum);
      return (
        '<button type="button" class="chart-day" data-chart-day="' +
        day +
        '" data-chart-key="' +
        key +
        '" aria-pressed="' +
        (healthChartDay === day) +
        '" aria-label="' +
        esc(label) +
        '"><span class="chart-bar" style="height:' +
        height +
        '%"></span></button>'
      );
    })
    .join('');
  const selection = healthChartDay
    ? fr(healthChartDay, { dateStyle: 'full' }) +
      ' · ' +
      (healthNumber(data.health[healthChartDay]?.[key]) === null
        ? 'Aucune donnée'
        : format(healthNumber(data.health[healthChartDay][key])))
    : '';
  return (
    '<figure class="health-chart ' +
    css +
    '"><figcaption><strong>' +
    title +
    '</strong></figcaption>' +
    (present.length
      ? '<div class="chart-labels"><span>0</span><span>Max. ' + format(maximum) + '</span></div>'
      : '<p class="muted">Aucune donnée sur cette période.</p>') +
    '<div class="chart-bars">' +
    bars +
    '</div><div class="chart-labels"><span>' +
    fmt(start) +
    '</span><span>' +
    fmt(end) +
    '</span></div>' +
    '<p class="chart-selection" aria-live="polite">' +
    esc(selection) +
    '</p></figure>'
  );
}
let healthChartEnd = today;
let healthChartDay = null;

function healthView() {
  const rows = Object.entries(data.health)
    .filter(([, x]) =>
      ['sleep', 'steps', 'hrv', 'sleepScore'].some((key) => healthNumber(x[key]) !== null),
    )
    .sort(([a], [b]) => b.localeCompare(a));
  const value = (n, unit) => healthValue(healthNumber(n), unit);
  return (
    '<section class="panel"><div class="heading"><h1>Santé</h1><button class="primary" data-action="health">+ Ajouter une journée</button></div>' +
    garminControls() +
    '<div class="heading"><h2>Évolution sur 14 jours</h2>' +
    '<div class="weeknav"><button data-chart-step="-14" aria-label="14 jours précédents">‹</button><span>' +
    fmt(add(healthChartEnd, -13)) +
    ' au ' +
    fmt(healthChartEnd) +
    '</span><button data-chart-step="14" aria-label="14 jours suivants" ' +
    (healthChartEnd === today ? 'disabled' : '') +
    '>›</button></div>' +
    '</div>' +
    '<div class="health-charts">' +
    healthChart(healthChartEnd, 'sleep', 'Sommeil', sleepLabel) +
    healthChart(healthChartEnd, 'steps', 'Pas', healthValue, 'steps') +
    '</div>' +
    (rows.length
      ? '<div class="scroll"><table><thead><tr><th>Date</th><th>Score de sommeil</th><th>Sommeil</th><th>VFC nocturne</th><th>Pas</th><th></th></tr></thead><tbody>' +
        rows
          .map(
            ([day, x]) =>
              '<tr><th scope="row">' +
              fr(day, { dateStyle: 'long' }) +
              '</th><td>' +
              value(x.sleepScore, ' / 100') +
              '</td><td>' +
              sleepLabel(healthNumber(x.sleep)) +
              '</td><td>' +
              value(x.hrv, ' ms') +
              '</td><td>' +
              value(x.steps) +
              '</td><td><button data-health="' +
              esc(day) +
              '">Modifier</button></td></tr>',
          )
          .join('') +
        '</tbody></table></div>'
      : '<p class="empty">Aucune donnée journalière enregistrée.</p>') +
    '</section>'
  );
}

/* ── Préparation de la semaine suivante ── */

function weeklySummary(w) {
  const entries = logsFor(w).filter((entry) => entry.status === 'done');
  const days = Array.from({ length: 7 }, (_, i) => add(w, i));
  return {
    runningKm: total(entries.filter(isRunning), 'km'),
    sports: Object.keys(sportNames)
      .map((sport) => {
        const sessions = entries.filter((entry) => sportOf(entry) === sport);
        return {
          sport,
          count: sessions.length,
          minutes: total(sessions, 'minutes'),
          km: total(sessions, 'km'),
        };
      })
      .filter((row) => row.count),
    sessions: entries
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date) || byStartTime(a, b))
      .map((entry) => ({
        date: entry.date,
        title: sessionTitle(entry),
        sport: sportOf(entry),
        category: categoryOf(entry),
        km: Number(entry.km || 0),
        minutes: Number(entry.minutes || 0),
        elevation: entry.elevation || null,
        fatigue: entry.fatigue === '' ? null : entry.fatigue,
        race: isRaceActivity(entry),
      })),
    restDays: days.filter((day) => day <= today && !entries.some((entry) => entry.date === day)),
  };
}

function weekScheduleTable(start, sessions) {
  const rows = Array.from({ length: 7 }, (_, index) => {
    const day = add(start, index);
    const dayLabel = esc(
      fr(day, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      }),
    );
    const daySessions = sessions.filter((session) => session.date === day).sort(byStartTime);

    if (!daySessions.length) {
      return `<tr><th scope="row">${dayLabel}</th>
        <td colspan="4">Aucune séance prévue</td></tr>`;
    }

    return daySessions
      .map((session) => {
        const sport = sportOf(session);
        const title = ['trail', 'bike'].includes(sport) ? sessionTitle(session.entry || session)
          : session.title || categoryLabel(sport, session.type || session.category);
        const distance =
          session.km && hasDistance(sport) ? displayDistance(session.km, sport) : '—';
        const minutes = session.minutes ?? session.entry?.plannedMinutes;
        const duration = minutes ? sport === 'ski' ? weeklyDuration(minutes, 5) : durationLabel(minutes) : '—';

        return `<tr>
        <th scope="row">${dayLabel}</th>
        <td>${esc(title)}</td>
        <td>${esc(distance)}</td>
        <td>${esc(duration)}</td>
        <td>${esc(session.detail || '—')}</td>
      </tr>`;
      })
      .join('');
  }).join('');

  return `<div class="scroll">
    <table>
      <thead><tr>
        <th>Jour</th><th>Séance</th><th>Distance</th>
        <th>Durée</th><th>Détails</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>`;
}

function nextWeekPanel(start) {
  const next = add(start, 7);
  const end = add(next, 6);
  const saved = data.weekly[start] || {};
  const heading = `<h2>Préparer la semaine suivante</h2>
    <p class="muted">Semaine ${isoWeek(next)} · du ${fmt(next)} au ${fmt(end)}</p>`;
  if (end < today) {
    return `<section class="panel">${heading}
      <p>${esc(saved.guidance || 'Cette semaine est passée.')}</p></section>`;
  }
  return `<section class="panel">${heading}
    <form id="weekly-comments">
      <label>Commentaires et préférences
        <textarea name="guidance" rows="4" maxlength="500" placeholder="Repos lundi, piste mercredi et sortie longue samedi…">${esc(saved.guidance || '')}</textarea>
      </label>
      <small>L’assistant IA tiendra compte de ces commentaires, de tes séances et du récap de la semaine affichée.</small>
      <div class="actions">
        <button type="submit" class="dark" name="intent" value="generate">Proposer la semaine suivante</button>
        <button type="submit" name="intent" value="save">Enregistrer les commentaires</button>
        ${saved.draft ? '<button type="submit" name="intent" value="review">Revoir la proposition</button>' : ''}
      </div>
    </form>
  </section>`;
}

/* ── Assistant de planification ── */

function assistantContext(w) {
  const current = plan(w);
  const allowedStart = w > today ? w : today;
  const sessions = current.sessions.map((s) => ({
    id: s.id,
    date: s.date,
    title: s.title,
    category: s.type,
    sport: sportOf(s),
    km: s.km,
    minutes: Number(s.entry?.plannedMinutes || s.minutes || 0),
    detail: s.detail,
    editable:
      s.date >= allowedStart &&
      sportOf(s) === 'running' &&
      s.type !== 'race' &&
      !s.id.startsWith('race-') &&
      !s.id.startsWith('coach-') &&
      s.entry?.status !== 'done',
  }));
  const history = data.logs
    .filter(
      (x) => x.status === 'done' && x.date >= add(w, -21) && x.date <= today && x.date <= add(w, 6),
    )
    .slice(-60)
    .map((x) => ({
      date: x.date,
      sport: sportOf(x),
      category: categoryOf(x),
      km: Number(x.km || 0),
      minutes: Number(x.minutes || 0),
      fatigue: x.fatigue === '' ? null : x.fatigue,
      pain: x.pain === '' ? null : x.pain,
    }));
  const upcomingRaces = data.races
    .filter((x) => x.date >= w && x.date <= add(w, 42))
    .map((x) => ({ date: x.date, format: x.distance, km: raceKm(x), priority: racePriority(x) }));
  return {
    week: w,
    weeklyRecaps: [add(w, -7), w].flatMap((date) => {
      const recap = data.weekly[date]?.recap?.trim();
      return recap ? [{ week: date, recap }] : [];
    }),
    start: allowedStart,
    end: add(w, 6),
    phase: current.phase,
    focus: current.focus,
    profile: data.profile,
    sessions,
    history,
    upcomingRaces,
  };
}

function openAssistant(target = week, source = null, reviewOnly = false) {
  const context = assistantContext(target);
  const weekly = source === null ? null : data.weekly[source];

  dialog.innerHTML =
    '<form id="assistant"><div class="heading"><h2>Assistant IA</h2><button type="button" data-action="close" aria-label="Fermer">×</button></div>' +
    '<p>Semaine du ' +
    fmt(target) +
    ' au ' +
    fmt(context.end) +
    '</p><label>Contraintes ou objectifs de la semaine<textarea name="guidance" rows="3" maxlength="500" placeholder="Par exemple, repos mardi et sortie longue samedi">' +
    esc(weekly?.guidance || '') +
    '</textarea></label>' +
    '<p class="muted">OpenAI reçoit ton profil sportif, tes courses, ton plan, tes entraînements récents, tes récaps de la semaine précédente et de la semaine ciblée, ainsi que tes contraintes pour préparer la proposition.</p>' +
    '<p class="error" role="status"></p><div id="assistant-review"></div><div class="actions"><button class="dark">Proposer un ajustement</button></div></form>';
  const form = dialog.querySelector('form');
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    proposeWeek(form, context.week, source);
  });
  dialog.showModal();
  if (reviewOnly && weekly?.draft) {
    if (JSON.stringify(weekly.draft.context) !== JSON.stringify(context)) {
      form.querySelector('.error').textContent =
        'Le plan a changé. Génère une nouvelle proposition.';
    } else renderProposal(form, weekly.draft.proposal, context, source);
  } else if (source !== null) void proposeWeek(form, target, source);
}

// Vérifier la proposition avant de permettre son application au carnet.

function validateProposal(proposal, context) {
  if (
    typeof proposal?.summary !== 'string' ||
    proposal.summary.length > 1000 ||
    !Array.isArray(proposal.changes) ||
    proposal.changes.length > 14
  )
    throw new Error('Proposition invalide.');
  const ids = new Set();
  const editable = new Map(context.sessions.filter((s) => s.editable).map((s) => [s.id, s]));
  for (const change of proposal.changes) {
    const { action, id, date, category, title, km, minutes, detail } = change;
    if (action !== 'add') {
      if (!['update', 'remove'].includes(action) || !editable.has(id) || ids.has(id))
        throw new Error('Une séance ciblée ne peut pas être modifiée.');
      ids.add(id);
    }
    if (action === 'remove') continue;
    if (
      !Array.from({ length: 7 }, (_, i) => add(context.week, i)).includes(date) ||
      date < context.start ||
      !(Object.hasOwn(names, category) || category === 'trail') ||
      category === 'race' ||
      typeof title !== 'string' ||
      !title.trim() ||
      title.length > 100 ||
      typeof detail !== 'string' ||
      detail.length > 300 ||
      !Number.isFinite(km) ||
      km < 0 ||
      km > 250 ||
      !Number.isFinite(minutes) ||
      minutes < 0 ||
      minutes > 2000
    ) {
      throw new Error('Une modification contient une date ou des valeurs invalides.');
    }
  }
}

function applyProposal(proposal, previous, source = null) {
  const context = assistantContext(previous.week);
  if (JSON.stringify(previous) !== JSON.stringify(context))
    throw new Error('Le plan a changé. Génère une nouvelle proposition.');
  validateProposal(proposal, context);
  const sessions = new Map(plan(context.week).sessions.map((s) => [s.id, s]));
  data.weeks[context.week] = generatePlan(context.week);
  for (const change of proposal.changes) {
    const original = change.action === 'add' ? null : sessions.get(change.id);
    const entry = original?.entry;
    if (change.action === 'remove') {
      const sessionId = entry?.session || (entry ? null : original.id);
      if (sessionId && !data.removedSessions.includes(sessionId))
        data.removedSessions.push(sessionId);
      if (entry) data.logs = data.logs.filter((x) => x.id !== entry.id);
      continue;
    }
    const next = {
      ...entry,
      id: entry?.id || uid(),
      session: entry?.session || (original && !entry ? original.id : null),
      planned: true,
      status: 'todo',
      sport: change.category === 'trail' ? 'trail' : 'running',
      category: change.category === 'trail' ? 'outing' : change.category,
      title: change.title.trim(),
      date: change.date,
      plannedKm: change.km || '',
      plannedMinutes: change.minutes || '',
      plannedDetail: change.detail,
    };
    data.logs = [...data.logs.filter((x) => x.id !== next.id), next];
  }
  if (source !== null) {
    delete data.weekly[source].draft;
    view = 'plan';
    week = context.week;
    history.replaceState(null, '', location.pathname + location.search);
  }
  save();
  dialog.close();
  render();
}

async function proposeWeek(form, w, source = null) {
  const context = assistantContext(w);
  const status = form.querySelector('.error'),
    review = form.querySelector('#assistant-review');
  const button = form.querySelector('button[type="submit"], button.dark');
  button.disabled = true;
  review.replaceChildren();
  status.textContent = 'Préparation de la proposition…';
  try {
    const guidance = form.elements.guidance.value.trim();
    const bilan =
      source === null ? {} : { reviewWeek: source, weeklySummary: weeklySummary(source) };
    const { data: auth, error: authError } = await supabaseClient.auth.getSession();

    if (authError || !auth?.session || auth.session.user.id !== carnetUserId) {
      throw new Error('Connecte-toi à Runplan pour utiliser l’assistant.');
    }

    const response = await fetch(new URL('/functions/v1/assistant', supabaseUrl), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + auth.session.access_token,
        apikey: supabasePublishableKey,
      },
      body: JSON.stringify({ ...context, ...bilan, guidance }),
    });
    const proposal = await response.json();
    if (!response.ok) throw new Error(proposal.error || 'La proposition est indisponible.');
    validateProposal(proposal, context);
    status.textContent = '';
    if (source !== null) {
      data.weekly[source] = { ...data.weekly[source], guidance, draft: { proposal, context } };
      save();
      render();
    }
    renderProposal(form, proposal, context, source);
  } catch (error) {
    status.textContent =
      error instanceof TypeError ? 'Connexion interrompue. Réessaie.' : error.message;
  } finally {
    button.disabled = false;
  }
}

function renderProposal(form, proposal, context, source) {
  const review = form.querySelector('#assistant-review');
  const status = form.querySelector('.error');

  review.innerHTML = '<h3>Proposition</h3><p>' + esc(proposal.summary) + '</p>';
  if (!proposal.changes.length) return;
  const changesById = new Map(
    proposal.changes
      .filter((change) => change.action !== 'add')
      .map((change) => [change.id, change]),
  );

  const preview = plan(context.week).sessions.flatMap((session) => {
    const change = changesById.get(session.id);
    if (change?.action === 'remove') return [];
    if (change?.action === 'update') {
      return [
        {
          ...session,
          ...change,
          sport: 'running',
          type: change.category,
        },
      ];
    }
    return [session];
  });

  preview.push(
    ...proposal.changes
      .filter((change) => change.action === 'add')
      .map((change) => ({
        ...change,
        sport: 'running',
        type: change.category,
      })),
  );

  review.innerHTML +=
    weekScheduleTable(context.week, preview) +
    '<button type="button" class="primary">Appliquer les modifications</button>';
  review.querySelector('button').addEventListener('click', () => {
    try {
      applyProposal(proposal, context, source);
    } catch (error) {
      status.textContent = error.message;
    }
  });
}

/* ── Durées et blocs de fractionné ── */

function durationMinutes(value) {
  const parts = normalizeTime(value).split(':').map(Number);
  const [hours, minutes, seconds = 0] = parts;
  return hours * 60 + (minutes || 0) + seconds / 60;
}

const durationPattern = (race) => '[0-9]{1,2}[h:][0-5][0-9]' + (race ? `([:'][0-5][0-9]"?)?` : '');
const durationExample = (race) => race ? `00h45'00"` : '00h45';
function durationField(label, name, minutes, seconds = false) {
  const value = minutes === '' || minutes == null ? '' : activityDuration(minutes, seconds);
  return field(
    label,
    name,
    value,
    `pattern="${esc(durationPattern(seconds))}" placeholder="${esc(durationExample(seconds))}"`,
  );
}
const intervalCategories = new Set(['quality', 'intervals', 'paceReminder', 'activation']);
function intervalTime(value) {
  return String(value ?? '').replace(/\b\d{1,3}:[0-5]\d(?::[0-5]\d)?\b/g,
    (time) => time.split(':').length === 3 ? chrono(time) : clock(seconds(time)));
}
const intervalCount = 'type="number" min="1" max="99" step="1" required';
const intervalText = 'maxlength="60"';
const intervalUnits = { m: 'Distance (m)', km: 'Distance (km)', time: 'Durée' };

function intervalIntensity(values = {}, legacy = false) {
  const wrapper = document.createElement('fieldset');
  wrapper.className = 'interval-intensity';
  wrapper.innerHTML =
    '<legend></legend><div class="formgrid">' +
    field('Nombre de répétitions', 'i_reps', values.reps ?? 1, intervalCount) +
    select('Type de contenu', 'i_unit', intervalUnits, values.unit || 'm') +
    field(
      'Contenu par répétition',
      'i_effort',
      intervalTime(values.effort),
      intervalText + ` required placeholder="400 ou 02'00&quot;"`,
    ) +
    select(
      'Type de cible',
      'i_targetType',
      { pace: 'Allure', time: 'Chrono' },
      values.targetType || 'pace',
    ) +
    field('Cible', 'i_target', intervalTime(values.target), intervalText + ` placeholder="03'30&quot;/km ou 01'24&quot;"`) +
    select(
      'Type de moyenne',
      'i_averageType',
      { pace: 'Allure', time: 'Durée' },
      values.averageType || 'pace',
    ) +
    field(
      'Moyenne réalisée',
      'i_average',
      intervalTime(values.average),
      intervalText + ` placeholder="03'28&quot;/km ou 01'23&quot;"`,
    ) +
    '</div><fieldset><legend>Récupération entre répétitions</legend><div class="interval-recovery">' +
    select(
      'Mode',
      'i_recoveryMode',
      { rest: 'Repos', active: 'Active', unspecified: 'Non précisé' },
      values.recoveryMode || (legacy ? 'unspecified' : 'rest'),
    ) +
    select(
      'Type',
      'i_recoveryUnit',
      intervalUnits,
      values.recoveryUnit || (/(?:km|m)\s*$/.test(values.recovery || '') ? 'm' : 'time'),
    ) +
    field('Valeur', 'i_recovery', intervalTime(values.recovery), intervalText + ` placeholder="01'00&quot; ou 200"`) +
    '</div></fieldset><button type="button" class="interval-remove-intensity">Supprimer cette intensité</button>';
  return wrapper;
}

function intervalBlock(block = {}) {
  const wrapper = document.createElement('fieldset');
  wrapper.dataset.intervalBlock = '';
  wrapper.className = 'interval-block';
  wrapper.innerHTML =
    '<legend></legend><div class="interval-sets">' +
    field('Nombre de blocs identiques', 'b_sets', block.sets ?? 1, intervalCount) +
    '</div><div class="interval-intensities"></div><button type="button" class="interval-add-intensity">+ Ajouter une autre intensité</button>' +
    '<div class="interval-footer"><button type="button" class="interval-remove-block">Supprimer ce bloc</button>' +
    field(
      'Récup. entre les blocs',
      'b_between',
      intervalTime(block.between),
      intervalText + ` placeholder="03'00&quot;"`,
    ) +
    '</div>';
  const list = wrapper.querySelector('.interval-intensities');
  const refresh = () => {
    [...list.children].forEach((row, index) => {
      row.querySelector('legend').textContent = 'Intensité ' + (index + 1);
      row.querySelector('.interval-remove-intensity').hidden = list.children.length < 2;
    });
  };
  const add = (values, legacy) => {
    const row = intervalIntensity(values, legacy);
    row.querySelector('.interval-remove-intensity').addEventListener('click', () => {
      row.remove();
      refresh();
    });
    list.append(row);
    refresh();
    return row;
  };
  const intensities = block.intensities?.length ? block.intensities : [block];
  for (const row of intensities) add(row, !block.intensities && Boolean(block.reps));
  wrapper
    .querySelector('.interval-add-intensity')
    .addEventListener('click', () => add().querySelector('[name="i_reps"]').focus());
  return wrapper;
}

function setupIntervals(form, blocks) {
  const editor = form.querySelector('.interval-editor');
  const list = editor.querySelector('.interval-blocks');
  const refresh = () => {
    const rows = [...list.children];
    rows.forEach((block, i) => {
      block.querySelector('legend').textContent = 'Bloc ' + (i + 1);
      const count = block.querySelector('[name="b_sets"]');
      const between = block.querySelector('[name="b_between"]');
      const show = i < rows.length - 1 || Number(count.value) > 1;
      between.closest('label').hidden = !show;
      between.disabled = !show;
    });
  };
  const add = (values) => {
    const block = intervalBlock(values);
    block.querySelector('.interval-remove-block').addEventListener('click', () => {
      block.remove();
      refresh();
    });
    block.querySelector('[name="b_sets"]').addEventListener('input', refresh);
    list.append(block);
    refresh();
    return block;
  };
  for (const block of blocks) add(block);
  editor
    .querySelector('.interval-add')
    .addEventListener('click', () => add().querySelector('[name="b_sets"]').focus());
  return {
    editor,
    replace(blocks) {
      list.replaceChildren();
      for (const block of blocks) add(block);
    },
  };
}

// Regrouper les champs dynamiques par bloc pour retrouver la structure conservée dans le journal.

function readIntervals(form) {
  if (
    form.elements.sport?.value === 'other' ||
    !intervalCategories.has(form.elements.category.value)
  )
    return [];
  return [...form.querySelectorAll('[data-interval-block]')].map((block) => {
    const between = block.querySelector('[name="b_between"]');
    const intensities = [...block.querySelectorAll('.interval-intensity')].map((row) =>
      Object.fromEntries(
        [...row.querySelectorAll('[name^="i_"]')].map((input) => [
          input.name.slice(2),
          input.value.trim(),
        ]),
      ),
    );
    return {
      sets: block.querySelector('[name="b_sets"]').value,
      between: between.disabled ? '' : between.value.trim(),
      intensities,
    };
  });
}

function intervalSummary(block) {
  const value = (amount, unit) =>
    unit === 'time' || /[a-z]/i.test(amount) ? amount : amount + ' ' + unit;
  const rows = (block.intensities || [block])
    .map((row) => {
      const work = row.reps + ' × ' + value(row.effort, row.unit);
      const recovery =
        row.recovery &&
        'récup. ' +
          (row.recoveryMode === 'active'
            ? 'active '
            : row.recoveryMode === 'rest'
              ? 'au repos '
              : '') +
          value(row.recovery, row.recoveryUnit || 'time');
      return [
        work,
        row.target && (row.targetType === 'time' ? 'chrono cible ' : 'cible ') + row.target,
        row.average && (row.averageType === 'time' ? 'durée moy. ' : 'moy. ') + row.average,
        recovery,
      ]
        .filter(Boolean)
        .join(' · ');
    })
    .join(' + ');
  const work = Number(block.sets) > 1 ? block.sets + ' × (' + rows + ')' : rows;
  return intervalTime([work, block.between && 'entre blocs ' + block.between].filter(Boolean).join(' · '));
}

/* ── Tours Garmin et détection du fractionné ── */

const lapSpeed = (lap) => (lap.meters > 0 && lap.seconds > 0 ? lap.meters / lap.seconds : 0);

function lapMetrics(lap) {
  return {
    Distance: lap.meters == null ? '—' : Math.round(lap.meters).toLocaleString('fr-FR') + ' m',
    Durée: lap.seconds == null ? '—' : activityDuration(lap.seconds / 60, true),
    'FC moyenne': lap.hr == null ? '—' : lap.hr + ' bpm',
    Allure: lapSpeed(lap) > 0 ? clock(1000 / lapSpeed(lap)) + ' min/km' : '—',
  };
}

function drawGarminLaps(panel, laps) {
  const max = Math.max(1, ...laps.map(lapSpeed));
  const chart = panel.querySelector('.lap-chart');
  const heading = panel.querySelector('.lap-selection');
  const details = panel.querySelector('.lap-details');
  chart.innerHTML = laps
    .map(
      (lap, i) =>
        '<button type="button" aria-label="Circuit ' +
        (i + 1) +
        '" aria-pressed="false">' +
        '<span class="lap-bar" aria-hidden="true" style="height:' +
        Math.round((lapSpeed(lap) / max) * 100) +
        '%"></span><span>' +
        (i + 1) +
        '</span></button>',
    )
    .join('');
  const buttons = [...chart.querySelectorAll('button')];
  const select = (index) => {
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
    heading.textContent = 'Circuit ' + (index + 1) + ' sur ' + laps.length;
    details.innerHTML = Object.entries(lapMetrics(laps[index]))
      .map(([label, value]) => '<div><dt>' + label + '</dt><dd>' + esc(value) + '</dd></div>')
      .join('');
  };
  buttons.forEach((button, i) => button.addEventListener('click', () => select(i)));
  select(0);
}

function setupGarminLaps(anchor, id) {
  const panel = document.createElement('section');
  panel.className = 'interval-editor';
  panel.innerHTML =
    '<h3>Circuits Garmin</h3><p class="muted" role="status"></p>' +
    '<button type="button" hidden>Réessayer</button><div class="lap-scroll"><div class="lap-chart" role="group" aria-label="Circuits, par vitesse moyenne" hidden></div></div>' +
    '<div aria-live="polite"><strong class="lap-selection"></strong><dl class="lap-details"></dl></div>';
  anchor.before(panel);
  const status = panel.querySelector('p'),
    retry = panel.querySelector('button');
  const load = async () => {
    retry.hidden = true;
    status.textContent = 'Chargement des circuits Garmin…';
    try {
      const response = await callGarmin({ lapActivity: id });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Garmin indisponible.');
      if (!panel.isConnected) return;
      if (!result.laps?.length) {
        status.textContent =
          result.configured === false
            ? 'Connexion Garmin à configurer.'
            : 'Garmin ne fournit aucun circuit détaillé pour cette activité.';
        return;
      }
      status.textContent = result.source + ' · Hauteur des barres proportionnelle à la vitesse.';
      panel.querySelector('.lap-chart').hidden = false;
      drawGarminLaps(panel, result.laps);
    } catch (error) {
      status.textContent =
        error instanceof TypeError ? 'Connexion Garmin indisponible.' : error.message;
      retry.hidden = false;
    }
  };
  retry.addEventListener('click', load);
  void load();
}

function setupGarminDetection(form, entry, intervals) {
  if (!entry || !isRunning(entry) || entry.status !== 'done') return;
  const imported =
    Object.entries(data.garmin?.activities || {}).find(([, id]) => id === entry.id)?.[0] ||
    entry.id;
  const match = /^garmin-(\d{1,18})$/.exec(imported);
  if (!match) return;
  setupGarminLaps(intervals.editor, match[1]);
  const panel = document.createElement('div');
  panel.className = 'interval-editor';
  panel.innerHTML =
    '<button type="button">Détecter les intervalles Garmin</button><p class="muted" role="status"></p>';
  const button = panel.querySelector('button'),
    status = panel.querySelector('p');
  intervals.editor.before(panel);
  button.addEventListener('click', async () => {
    button.disabled = true;
    status.textContent = 'Lecture des données Garmin…';
    try {
      const response = await callGarmin({ intervalActivity: match[1] });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Garmin indisponible.');
      if (!form.isConnected) return;
      if (!result.blocks?.length) {
        status.textContent = 'Garmin ne fournit pas assez de détails pour proposer un découpage.';
        return;
      }
      if (
        intervals.editor.querySelector('[data-interval-block]') &&
        !confirm('Remplacer les blocs de cette fiche par la proposition Garmin ?')
      ) {
        status.textContent = 'Blocs actuels conservés.';
        return;
      }
      form.elements.sport.value = sportOf(entry);
      form.elements.sport.dispatchEvent(new Event('change'));
      form.elements.category.value = 'quality';
      form.elements.category.dispatchEvent(new Event('change'));
      intervals.replace(result.blocks);
      status.textContent =
        result.source + ' : vérifie les blocs proposés puis enregistre la séance.';
    } catch (error) {
      status.textContent =
        error instanceof TypeError ? 'Connexion Garmin indisponible.' : error.message;
    } finally {
      button.disabled = false;
    }
  });
}

/* ── Formulaires de saisie ── */

function openForm(title, id, fields, edit) {
  dialog.innerHTML =
    '<form id="' +
    id +
    '"><div class="heading"><h2>' +
    title +
    '</h2><button type="button" data-action="close" aria-label="Fermer">×</button></div><div class="formgrid">' +
    fields +
    '</div><p class="error" role="alert"></p><div class="actions"><button class="dark">Enregistrer</button>' +
    (edit ? '<button type="button" data-action="remove">Supprimer</button>' : '') +
    '</div></form>';
  if (!dialog.open) dialog.showModal();
}
let editing, selected;

function activity(log, s, model = null) {
  editing = log;
  selected = s;
  const a = log || {
    date: s?.date || (view === 'plan' && week !== monday(today) ? week : today),
    sport: s?.sport,
    category: s?.category,
    startTime: s?.startTime,
    plannedMinutes: s?.minutes,
    title: s?.title || '',
    type: s?.type || 'easy',
    status: s ? 'todo' : 'done',
  };
  const sport = sportOf(a),
    category = categoryOf(a);
  openForm(
    model ? 'Programmer · ' + esc(model.name) : log || s ? 'Modifier la séance' : 'Ajouter une séance',
    'activity',
    field('Date', 'date', a.date, 'type="date" min="' + firstSessionDate + '" required') +
      field('Heure de départ', 'startTime', startHour(a).replace(':', 'h'),
        'pattern="([01][0-9]|2[0-3])[h:][0-5][0-9]" placeholder="08h30"') +
      select('Sport', 'sport', sportNames, sport) +
      field(
        'Nom du sport',
        'customSport',
        a.customSport,
        'maxlength="60" placeholder="Ex. aviron"',
      ) +
      select('Catégorie', 'category', categories[sport], category) +
      select('Type d’intensité', 'intensityType', intensityTypes, a.intensityType || '') +
      select('Statut', 'status', { todo: 'À faire', done: 'Réalisée' }, a.status) +
      field(
        'Distance prévue (km)',
        'plannedKm',
        distanceInput(a.plannedKm ?? s?.km, sport),
        'type="number" min="0.001" max="250" step=".001"',
      ) +
      durationField('Durée prévue', 'plannedTime', a.plannedMinutes) +
      '<label class="wide">Contenu<textarea name="plannedDetail" rows="5" maxlength="300">' +
      esc(a.plannedDetail ?? s?.detail ?? '') +
      '</textarea></label>' +
      field(
        'Distance réelle (km)',
        'km',
        distanceInput(a.km, sport),
        'type="number" min="0.001" max="250" step=".001"',
      ) +
      durationField(
        'Durée réelle',
        'actualTime',
        a.minutes,
        isRaceActivity(a) || s?.type === 'race',
      ) +
      field('FC moyenne (bpm)', 'avgHr', a.avgHr, 'type="number" min="1" max="300" step="1"') +
      field(
        'Dénivelé positif (m)',
        'elevation',
        a.elevation == null || a.elevation === '' ? '' : elevationLabel(a.elevation),
        'type="number" min="0" step="1"',
      ) +
      field('Dénivelé négatif (m)', 'descent', a.descent, 'type="number" min="0" step="1"') +
      field('Notes', 'note', a.note, 'maxlength="300"') +
      '<fieldset class="interval-editor"><legend>Intervalles</legend><div class="interval-blocks"></div><button class="interval-add" type="button">+ Ajouter un bloc</button></fieldset>',
    log || s,
  );
  const form = dialog.querySelector('form');
  const fields = form.elements;
  workoutMatching.panel(form, log);
  const intervals = setupIntervals(form, a.intervals || []);
  setupGarminDetection(form, a, intervals);
  let previousSport = sport;
  const syncFields = () => {
    const current = fields.sport.value;
    fields.customSport.disabled = fields.customSport.closest('label').hidden = current !== 'other';
    fields.category.disabled = fields.category.closest('label').hidden = current === 'other';
    fields.intensityType.disabled = fields.intensityType.closest('label').hidden = !(
      runningSport(current) && fields.category.value === 'quality'
    );
    const pending = fields.status.value === 'todo';
    for (const panel of form.querySelectorAll('.interval-editor')) panel.hidden = pending;
    intervals.editor.disabled = intervals.editor.hidden =
      pending || current === 'other' || !intervalCategories.has(fields.category.value);
    const unit = current === 'swim' ? 'm' : 'km';
    const race =
      fields.category.value === 'race' || s?.type === 'race' || a.session?.startsWith('race-');
    const time = fields.actualTime;
    time.pattern = durationPattern(race);
    time.placeholder = durationExample(race);
    if (!race && normalizeTime(time.value).split(':').length === 3)
      time.value = durationLabel(seconds(time.value) / 60);
    for (const [key, show] of Object.entries({
      plannedKm: pending && hasDistance(current),
      plannedTime: pending,
      km: !pending && hasDistance(current),
      actualTime: !pending,
      avgHr: !pending,
      elevation: !pending && hasElevation(current),
      descent: !pending && current === 'ski' && fields.category.value === 'alpine',
      note: !pending,
    })) {
      const input = fields[key];
      const label = input.closest('label');
      label.hidden = !show;
      input.disabled = !show;
      if (key === 'km' || key === 'plannedKm') {
        label.firstChild.textContent =
          (key === 'km' ? 'Distance réelle' : 'Distance prévue') + ' (' + unit + ')';
        input.min = current === 'swim' ? '1' : '0.001';
        input.step = current === 'swim' ? '1' : '0.001';
        input.max = current === 'swim' ? '250000' : '250';
      }
    }
  };
  fields.status.addEventListener('change', syncFields);
  fields.category.addEventListener('change', syncFields);
  fields.sport.addEventListener('change', () => {
    const current = fields.sport.value;
    fields.category.replaceChildren(
      ...Object.entries(categories[current]).map(([value, label]) => new Option(label, value)),
    );
    if (current === 'swim' || previousSport === 'swim') {
      for (const key of ['plannedKm', 'km']) {
        const input = fields[key];
        if (input.value)
          input.value =
            current === 'swim'
              ? Math.round(Number(input.value) * 1000)
              : Number(input.value) / 1000;
      }
    }
    previousSport = current;
    syncFields();
  });
  syncFields();
  const content = fields.plannedDetail;
  const fitContent = () => {
    content.style.height = 'auto';
    content.style.height = content.scrollHeight + 2 + 'px';
  };
  content.addEventListener('input', fitContent);
  fitContent();
  workoutLibrary.tools(form, {canApply: !log && !s, model});
}

function health(day) {
  selected = null;
  editing = day;
  const entry = data.health[day] || {};
  const sleep = healthNumber(entry.sleep);
  openForm(
    day ? 'Modifier la journée' : 'Ajouter une journée',
    'health',
    field('Date', 'date', day || today, 'type="date" required') +
      field(
        'Sommeil (00h00)',
        'sleepTime',
        sleep === null ? '' : sleepLabel(sleep),
        'pattern="[0-9]{2}h[0-5][0-9]" placeholder="07h42"',
      ) +
      field('VFC nocturne (ms)', 'hrv', entry.hrv, 'type="number" min="0" step="1"') +
      field(
        'Score de sommeil (sur 100)',
        'sleepScore',
        entry.sleepScore,
        'type="number" min="0" max="100" step="1"',
      ) +
      field('Pas', 'steps', entry.steps, 'type="number" min="0" step="1"'),
    day,
  );
}

function race(r) {
  editing = r;
  selected = null;
  openForm(
    r ? 'Modifier la course' : 'Ajouter une course',
    'race',
    field('Nom de la course', 'name', r?.name, 'required maxlength="100"') +
      field('Date', 'date', r?.date || today, 'type="date" required') +
      select('Format', 'distance', formats, r?.distance || data.profile.focus) +
      select('Priorité', 'priority', priorities, r ? racePriority(r) : 'main') +
      field('Objectif (facultatif)', 'objective', r?.objective, 'maxlength="120" placeholder="Ex. moins de 45 min ou top 10"') +
      field('Distance (km)', 'km', r?.km, 'type="number" min="0.001" step="0.001"') +
      field(
        'Dénivelé positif (m D+)',
        'elevation',
        r?.elevation,
        'type="number" min="0" step="1"',
      ) +
      field('Décris la course en une phrase', 'description', r?.description, 'maxlength="240"') +
      '<div class="wide race-prep"></div>',
    r,
  );
  const form = dialog.querySelector('form');
  const sync = () => {
    const format = form.elements.distance.value;
    for (const name of ['km', 'elevation', 'description']) {
      const input = form.elements[name];
      const show = name === 'description' ? format === 'free' : customRace(format);
      input.closest('label').hidden = !show;
      input.disabled = !show;
      input.required = show;
    }
  };
  sync();
  form.elements.distance.addEventListener('change', sync);
  setupRacePrep(form, r);
}

function setupRacePrep(form, race) {
  const panel = form.querySelector('.race-prep');
  const choices = { '': 'Sans préparation', new: '+ Créer une préparation' };
  for (const p of data.preparations)
    choices[p.id] = p.name + ' · ' + p.start + ' (' + p.weeks + ' sem.)';
  panel.innerHTML = select('Préparation', 'prep-id', choices, race?.prepId || '');
  const picker = panel.querySelector('select');
  const drafts = new Map();

  function showPrep() {
    const key = picker.value;
    for (const [id, draft] of drafts) draft.hidden = draft.disabled = id !== key;
    if (!key || drafts.has(key)) return;
    const prep = data.preparations.find((p) => p.id === key);
    const date = form.elements.date.value || today;
    const editor = document.createElement('fieldset');
    editor.className = 'prep-editor';
    editor.innerHTML =
      '<div class="formgrid">' +
      field('Nom de la préparation', 'prep-name', prep?.name || form.elements.name.value, 'required maxlength="100"') +
      field('Abréviation (statistiques)', 'prep-abbreviation', prep?.abbreviation, 'placeholder="Ex. MdP 2027"') +
      field('Début (lundi)', 'prep-start', prep?.start || add(monday(date), -49), 'type="date" required') +
      field('Nombre de semaines', 'prep-weeks', prep?.weeks || 8, inputNumber(1, 104)) +
      '</div><h3>Phases</h3><div class="prep-phases"></div>' +
      '<button type="button" class="add-phase">+ Ajouter une phase</button>';
    const phases = editor.querySelector('.prep-phases');
    function addPhase(phase) {
      const row = document.createElement('div');
      row.className = 'formgrid prep-phase';
      row.dataset.id = phase?.id || uid();
      const last = phases.lastElementChild;
      const first = last ? Number(last.querySelector('[name="prep-first"]').value) +
        Number(last.querySelector('[name="prep-length"]').value) : 1;
      row.innerHTML =
        '<div class="wide">' + select('Type de phase', 'prep-type', phaseTypes, phase?.type || 'specific') + '</div>' +
        field('Première semaine', 'prep-first', phase?.first || first, inputNumber(1, 104)) +
        field('Durée (semaines)', 'prep-length', phase?.length || 1, inputNumber(1, 104)) +
        '<button class="wide" type="button">Retirer cette phase</button>';
      row.querySelector('button').onclick = () => row.remove();
      phases.append(row);
    }
    (prep?.phases || []).slice().sort((a, b) => a.first - b.first).forEach(addPhase);
    editor.querySelector('.add-phase').onclick = () => addPhase();
    if (prep) {
      const shared = data.races.some((r) => r.id !== race?.id && r.prepId === key);
      if (shared) {
        editor.insertAdjacentHTML('beforeend', '<p class="muted">Cette préparation est partagée avec une autre course. Tes modifications s’appliqueront aux deux.</p>');
      } else {
        editor.insertAdjacentHTML('beforeend', '<p><label><input type="checkbox" name="prep-delete"> Supprimer cette préparation et ses phases à l’enregistrement</label></p>');
      }
    }
    drafts.set(key, editor);
    panel.append(editor);
  }
  picker.addEventListener('change', showPrep);
  showPrep();
}

function saveRacePrep(form, race, error) {
  const key = form.elements['prep-id'].value;
  if (!key) return true;
  const editor = form.querySelector('.prep-editor:not([hidden])');
  const existing = data.preparations.find((p) => p.id === key);
  const others = data.preparations.filter((p) => p.id !== key);
  if (existing && editor.querySelector('[name="prep-delete"]')?.checked) {
    if (!confirm('Supprimer cette préparation et toutes ses phases ?')) return false;
    data.preparations = others;
    if (statsPeriod === key) statsPeriod = 'all';
    return true;
  }
  const value = (name, root = editor) => root.querySelector('[name="prep-' + name + '"]').value.trim();
  const prep = {
    ...existing, id: existing?.id || uid(), name: value('name'),
    abbreviation: value('abbreviation'),
    start: value('start'), weeks: Number(value('weeks')),
    phases: [...editor.querySelectorAll('.prep-phase')].map((row) => ({
      id: row.dataset.id, type: value('type', row),
      first: Number(value('first', row)), length: Number(value('length', row)),
    })).sort((a, b) => a.first - b.first),
  };
  if (!prep.name)
    error.textContent = 'Donne un nom à la préparation.';
  else if (monday(prep.start) !== prep.start)
    error.textContent = 'Choisis un lundi pour le début de la préparation.';
  else if (others.some((p) => p.start <= prepEnd(prep) && prep.start <= prepEnd(p)))
    error.textContent = 'Cette période chevauche une autre préparation.';
  else if (prep.phases.some((p) => p.first + p.length - 1 > prep.weeks))
    error.textContent = 'Une phase dépasse la durée de la préparation.';
  else if (prep.phases.some((p, i, rows) => i && rows[i - 1].first + rows[i - 1].length > p.first))
    error.textContent = 'Deux phases se chevauchent.';
  else {
    data.preparations = [...others, prep];
    race.prepId = prep.id;
    return true;
  }
  return false;
}

/* ── Événements et démarrage ── */

function handleChange(event) {
  if (event.target.name === 'statsPeriod') {
    statsPeriod = event.target.value;
    statsWeekLimit = statsBatchSize;
    render();
  }
  if (event.target.name === 'statsSport') {
    statsSport = event.target.value;
    statsWeekLimit = statsBatchSize;
    render();
  }
}

// Les boutons sont recréés à chaque rendu. Un seul écouteur sur le document traite aussi les clics sur leurs enfants.
function handleClick(event) {
  const b = event.target.closest('button');
  if (!b) return;
  const a = b.dataset;
  if (!data) return;
  if (a.action === 'older-weeks') {
    statsWeekLimit += statsBatchSize;
    render();
    return;
  }
  if (a.chartStep) {
    healthChartEnd = [today, add(healthChartEnd, Number(a.chartStep))].sort()[0];
    healthChartDay = null;
    render();
    app
      .querySelector('[data-chart-step="' + (healthChartEnd === today ? -14 : a.chartStep) + '"]')
      ?.focus();
    return;
  }
  if (a.chartDay) {
    healthChartDay = a.chartDay;
    render();
    app
      .querySelector('[data-chart-day="' + a.chartDay + '"][data-chart-key="' + a.chartKey + '"]')
      ?.focus();
    return;
  }
  if (a.view) {
    view = a.view;
    if (view === 'coaching') void coaching.refresh();
    history.replaceState(null, '', location.pathname + location.search);
    render();
    return;
  }
  if (a.step) {
    const [part, step] = a.step.split(':'),
      n = Number(step);
    if (part === 'week') week = n ? add(week, 7 * n) : monday(today);
    else {
      const d = date(n ? month : today.slice(0, 7) + '-01');
      d.setMonth(d.getMonth() + n);
      month = iso(d);
    }
    render();
    return;
  }
  if (a.session) {
    const s = plan(monday(a.day)).sessions.find((x) => x.id === a.session);
    if (!s) { render(); return; }
    activity(
      data.logs.find((x) => x.session === a.session),
      s,
    );
    return;
  }
  if (a.log) {
    const entry = data.logs.find((x) => x.id === a.log);
    const original =
      entry.session &&
      generatePlan(monday(entry.date)).sessions.find((x) => x.id === entry.session);
    activity(entry, original);
    return;
  }
  if (a.race) {
    race(data.races.find((x) => x.id === a.race));
    return;
  }
  if (a.action === 'race') race();
  if (a.action === 'activity') activity();
  if (a.action === 'assistant') openAssistant();
  if (a.action === 'garmin') void syncGarmin();
  if (a.action === 'garmin-gaps') void syncGarmin(true);
  if (a.health || a.action === 'health') health(a.health);
  if (a.action === 'close') dialog.close();
  if (a.action === 'remove' && (editing || selected)) {
    const formId = dialog.querySelector('form').id;
    if (formId === 'health') {
      delete data.health[editing];
      save();
      dialog.close();
      render();
      return;
    }
    if (formId === 'activity') {
      if (editing?.status === 'done' && !confirm('Supprimer cette séance réalisée du journal ?'))
        return;
      const sessionId = editing?.planMatch ? null : selected?.id || editing?.session;
      if (editing?.planMatch) workoutMatching.detach(editing);
      if (sessionId && !data.removedSessions.includes(sessionId))
        data.removedSessions.push(sessionId);
      if (editing) data.logs = data.logs.filter((x) => x.id !== editing.id);
      save();
      dialog.close();
      render();
      return;
    }
    const isRace = formId === 'race';
    const k = isRace ? 'races' : 'logs';
    if (isRace) delete data.weeks[monday(editing.date)];
    data[k] = data[k].filter((x) => x.id !== editing.id);
    save();
    dialog.close();
    render();
  }
}

// Les préférences de la semaine suivante sont enregistrées avec la semaine affichée.
function handleSubmit(event) {
  const form = event.target;
  if (!data || ['assistant','library-editor','week-editor','board-dialog'].includes(form.id) || form.hasAttribute('data-coaching')) return;
  if (form.id === 'weekly-comments') {
    event.preventDefault();
    const guidance = form.elements.guidance.value.trim();
    const saved = data.weekly[week] || {};
    const intent = event.submitter?.value;
    if (guidance !== saved.guidance) {
      data.weekly[week] = { ...saved, guidance };
      save();
    }
    if (intent === 'generate' || intent === 'review')
      openAssistant(add(week, 7), week, intent === 'review');
    return;
  }
  event.preventDefault();
  const x = Object.fromEntries(new FormData(form)),
    error = form.querySelector('.error');
  if (form.id === 'profile') {
    const count = Number(x.quality) + Number(x.long) + Number(x.easy);
    if (count < 1 || count > 7) {
      error.textContent = 'Choisis entre 1 et 7 séances au total.';
      return;
    }
    if (
      ['ref', 'goal5', 'goal10', 'goal21', ...(x.goal42 ? ['goal42'] : [])].some(
        (k) => seconds(x[k]) <= 0,
      )
    ) {
      error.textContent = 'Indique des chronos supérieurs à zéro.';
      return;
    }
    for (const key of ['ref', 'goal5', 'goal10', 'goal21', 'goal42'])
      if (x[key]) x[key] = normalizeTime(x[key]);
    data.profile = x;
    firstProfile = false;
    nav.hidden = false;
    view = 'plan';

    // Conserver les semaines passées et recalculer les plans à venir avec le nouveau profil.
    for (const day of Object.keys(data.weeks)) {
      if (day >= monday(today)) delete data.weeks[day];
    }
  } else if (form.id === 'health') {
    const minutes = durationMinutes(x.sleepTime.replace('h', ':'));
    if (minutes > 1440) {
      error.textContent = 'Le sommeil doit être inférieur ou égal à 24 h.';
      return;
    }
    x.sleep = x.sleepTime === '' ? '' : String(minutes / 60);
    if ([x.sleep, x.hrv, x.sleepScore, x.steps].every((n) => n === '')) {
      error.textContent = 'Renseigne au moins une donnée.';
      return;
    }
    if (editing && editing !== x.date && data.health[x.date]) {
      error.textContent = 'Cette journée existe déjà.';
      return;
    }
    if (editing && editing !== x.date) delete data.health[editing];
    const previous = data.health[x.date] || {};
    data.health[x.date] = {
      ...previous,
      ...Object.fromEntries(
        ['sleep', 'hrv', 'sleepScore', 'steps'].map((k) => [
          k,
          x[k] || (!editing ? previous[k] : '') || '',
        ]),
      ),
    };
    dialog.close();
  } else if (form.id === 'race') {
    if (!x.name.trim()) {
      error.textContent = 'Indique le nom de la course.';
      return;
    }
    x.id = editing?.id || uid();
    x.objective = x.objective.trim();
    if (!x.objective) delete x.objective;
    if (x.distance === 'free') {
      x.description = x.description.trim();
      if (!x.description) {
        error.textContent = 'Décris la course en une phrase.';
        return;
      }
    }
    for (const key of Object.keys(x)) if (key.startsWith('prep-')) delete x[key];
    if (!saveRacePrep(form, x, error)) return;
    for (const day of [editing?.date, x.date].filter(Boolean)) delete data.weeks[monday(day)];
    data.races = [...data.races.filter((r) => r.id !== x.id), x];
    dialog.close();
  } else {
    // Saisie d’une activité. Les données prévues et les mesures réalisées peuvent coexister dans la même entrée.
    if (editing?.planMatch) {
      if (x.status !== 'done' || x.date !== editing.date || x.sport !== sportOf(editing)) {
        error.textContent = 'Dissocie la séance avant de modifier le jour, le sport ou le statut.';
        return;
      }
      x.planMatch = editing.planMatch;
    }
    if (editing?.skipPlanMatch) x.skipPlanMatch = true;
    if (x.sport === 'other') x.category = 'other';
    if (x.sport === 'other' && x.customSport?.trim()) x.customSport = x.customSport.trim();
    else delete x.customSport;
    x.title = editing?.title || sessionTitle(x);
    x.fatigue = editing?.fatigue ?? '';
    x.pain = editing?.pain ?? '';
    if (x.status === 'done') {
      x.plannedKm = form.elements.plannedKm.value;
      x.plannedTime = form.elements.plannedTime.value;
    }
    x.startTime = x.startTime.replace('h', ':');
    const intervals = x.status === 'todo' ? editing?.intervals || [] : readIntervals(form);

    // Les champs temporaires du fractionné sont déjà regroupés dans intervals.
    for (const key of Object.keys(x))
      if (key.startsWith('b_') || key.startsWith('i_')) delete x[key];
    if (intervals.length) x.intervals = intervals;
    if (x.sport === 'swim') {
      for (const key of ['plannedKm', 'km']) if (x[key]) x[key] = String(Number(x[key]) / 1000);
    }
    if (!hasDistance(x.sport)) {
      x.km = '';
      x.plannedKm = '';
    }
    if (!hasElevation(x.sport)) x.elevation = '';
    if (x.elevation != null && x.elevation !== '')
      x.elevation = String(elevationLabel(x.elevation));
    x.minutes = x.actualTime ? String(durationMinutes(x.actualTime)) : '';
    x.plannedMinutes = x.plannedTime ? String(durationMinutes(x.plannedTime)) : '';
    delete x.actualTime;
    delete x.plannedTime;
    if (Number(x.minutes) > 2000 || Number(x.plannedMinutes) > 2000) {
      error.textContent = 'La durée maximale est de 33 h 20 min.';
      return;
    }
    if (x.status === 'done' && !Number(x.minutes)) {
      error.textContent = 'Indique la durée réelle.';
      return;
    }
    if (x.status === 'done' && isRunning(x) && !Number(x.km)) {
      error.textContent = 'Indique la distance réelle.';
      return;
    }
    if (x.date < firstSessionDate) {
      error.textContent = 'Choisis une date à partir du 8 novembre 2026.';
      return;
    }
    if (x.status === 'todo') {
      x.note = editing?.note ?? '';
      if (hasElevation(x.sport)) x.elevation = editing?.elevation ?? '';
      if (x.sport === 'ski' && x.category === 'alpine') x.descent = editing?.descent ?? '';
      x.km = '';
      x.minutes = '';
      x.avgHr = '';
    }
    x.id = editing?.id || uid();
    x.session = editing?.session || selected?.id || null;
    x.planned = x.status === 'todo' || Boolean(editing?.planned || editing?.status === 'todo');
    if (selected) {
      const w = monday(selected.date);
      data.weeks[w] = generatePlan(w);
    }
    const index = data.logs.findIndex((l) => l.id === x.id);
    if (index < 0) data.logs.push(x);
    else data.logs[index] = x;
    if (view === 'library' || (view === 'plan' && !editing && !selected)) {
      week = monday(x.date);
      view = 'plan';
    }
    dialog.close();
  }
  save();
  render();
}

document.addEventListener('change', handleChange);
document.addEventListener('click', handleClick);
document.addEventListener('submit', handleSubmit);

void loadCarnet();
