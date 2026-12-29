// Une seule ligne réalisée reste dans le journal. Le plan est restaurable sans
// toucher à l’identifiant Garmin, aux mesures ni au registre de synchronisation.
const workoutMatching = (() => {
  const planned = s => ({
    km: Number(s.km || 0),
    minutes: Number(s.entry?.plannedMinutes ?? s.minutes ?? 0),
    startTime: startHour(s),
    detail: s.detail || '',
    category: categoryOf(s.entry || s),
    title: s.title || sessionTitle(s.entry || s),
  });
  const explicit = s => Boolean(s.entry || s.id.startsWith('coach-') || s.id.startsWith('race-'));
  const imported = () => new Set(Object.values(data.garmin.activities));
  const isGarmin = (x, ids) => x.id.startsWith('garmin-') || ids.has(x.id);
  const available = x => x.status === 'done' && !x.session && !x.planned &&
    !x.plannedDetail && !Number(x.plannedKm) && !Number(x.plannedMinutes) && !x.planMatch;

  function candidates(x, pool) {
    return pool.filter(s => s.date === x.date && s.entry?.status !== 'done' &&
      s.entry !== x && sportOf(s) === sportOf(x) &&
      (explicit(s) || data.weeks[monday(s.date)] || s.date >= monday(today)));
  }

  function clockMinutes(time) {
    const [h,m] = time.split(':').map(Number);
    return h * 60 + m;
  }

  // Plusieurs indices proches sont préférables à une correspondance forcée.
  function score(x, s) {
    const p = planned(s);
    if (sportOf(x) === 'other' || (isRaceActivity(x) && p.category !== 'race')) return null;
    if (['ski','hiking'].includes(sportOf(x)) && categoryOf(x) !== p.category) return null;
    let points = 0;
    for (const [k, tolerance] of [['km',0.2], ['minutes',0.25]]) {
      if (!(p[k] > 0 && x[k] > 0)) continue;
      const delta = Math.abs(x[k] / p[k] - 1);
      if (delta > tolerance + 1e-8) return null;
      points += 2 - delta / tolerance;
    }
    const hour = startHour(x);
    if (hour && p.startTime) {
      const gap = Math.abs(clockMinutes(hour) - clockMinutes(p.startTime));
      if (gap > 120) return null;
      if (gap <= 30) points += 3;
      else if (gap <= 60) points += 0.5;
    }
    if (points < 0.99) return null;
    return points + (explicit(s) ? 2 : 0) + (p.category === 'race' && isRaceActivity(x) ? 3 : 0);
  }

  function attach(x, s, manual) {
    const p = planned(s);
    const previous = {};
    for (const key of ['category','intensityType','planned','plannedKm','plannedMinutes','plannedDetail','session'])
      previous[key] = x[key] ?? null;
    x.planMatch = { manual, previous, original:s.entry || null, target:p };
    x.planned = true;
    x.session = s.entry ? s.entry.session || null : s.id;
    x.plannedKm = p.km || '';
    x.plannedMinutes = p.minutes || '';
    x.plannedDetail = p.detail;
    // Une catégorie déjà personnalisée par le sportif reste prioritaire.
    const generic = ['easy','outing','other','unspecified'].includes(categoryOf(x));
    if (generic || p.category === 'race') x.category = p.category;
    if (!x.intensityType && s.entry?.intensityType) x.intensityType = s.entry.intensityType;
    if (s.entry) data.logs = data.logs.filter(l => l !== s.entry);
    delete x.skipPlanMatch;
  }

  function detach(x) {
    const {original, previous} = x.planMatch;
    if (original && !data.logs.some(l => l.id === original.id)) data.logs.push(original);
    for (const [k,v] of Object.entries(previous)) {
      if (v == null) delete x[k];
      else x[k] = v;
    }
    delete x.planMatch;
    x.skipPlanMatch = true;
  }

  function run() {
    const ids = imported();
    const weeks = new Map();
    const edges = [];
    for (const x of data.logs) {
      if (!available(x) || !isGarmin(x,ids)) continue;
      const w = monday(x.date);
      if (!weeks.has(w)) weeks.set(w,plan(w).sessions);
      const options = candidates(x,weeks.get(w));
      if (!options.length) continue;
      if (x.skipPlanMatch) continue;
      // Une suggestion calculée ne doit pas prendre la place d’une prescription explicite.
      const scheduled = options.filter(explicit);
      for (const s of scheduled.length ? scheduled : options) {
        const points = score(x,s);
        if (points != null) edges.push({x,s,points});
      }
    }
    // Une association doit être le meilleur choix net dans les deux sens.
    const winners = edges.filter(e => !edges.some(other => other !== e &&
      (other.x === e.x || other.s === e.s) && other.points > e.points - 1));
    for (const {x,s} of winners) attach(x,s,false);
    return winners.length;
  }

  function measures(x,sport) {
    return [x.km > 0 && hasDistance(sport) ? displayDistance(x.km,sport) : '',
      x.minutes > 0 ? activityDuration(x.minutes,false) : ''].filter(Boolean).join(' · ');
  }
  function status(x) {
    const p = x.planMatch?.target || {km:x.plannedKm, minutes:x.plannedMinutes};
    const metrics = ['km','minutes'].filter(k => p[k] > 0 && x[k] > 0);
    if (!metrics.length) return 'Associée';
    return metrics.every(k => Math.abs(x[k] / p[k] - 1) <= 0.100001) ? 'Conforme' : 'Adaptée';
  }

  function badge(x, pending, ids) {
    if (!x.planMatch) {
      if (!ids || !isGarmin(x,ids) || !available(x)) return '';
      return !x.skipPlanMatch && candidates(x,pending).length
        ? '<small class="match-badge adjusted">À vérifier</small>'
        : '<small class="match-badge extra">Hors plan</small>';
    }
    const label = status(x);
    return `<small class="match-badge ${label === 'Adaptée' ? 'adjusted' : ''}">${label} · Prévu ${esc(measures(x.planMatch.target,sportOf(x)) || sessionTitle(x))}</small>`;
  }

  function comparison(x) {
    const p = x.planMatch.target;
    let rows = ['km','minutes'].filter(k => p[k]>0).map(k => {
      const distance = k === 'km';
      const format = n => distance ? displayDistance(n,sportOf(x)) : durationLabel(n);
      const delta = Number(x[k]) - p[k];
      const sign = format(Math.abs(delta)) === format(0) ? '' : delta < 0 ? '−' : '+';
      return `<tr><th>${distance ? 'Distance' : 'Durée'}</th><td>${format(p[k])}</td>
        <td>${x[k]>0 ? format(x[k]) : '—'}</td><td>${x[k]>0 ? sign + format(Math.abs(delta)) : '—'}</td></tr>`;
    }).join('');
    if (p.km > 0 && p.minutes > 0 && x.km > 0 && x.minutes > 0 && isRunning(x)) {
      const pace = y => Math.round(60 * y.minutes / y.km);
      const diff = pace(x) - pace(p);
      rows += `<tr><th>Allure moyenne / km</th><td>${clock(pace(p))}</td><td>${clock(pace(x))}</td>
        <td>${diff > 0 ? '+' : ''}${diff} s</td></tr>`;
    }
    return `<strong>${status(x)} · ${esc(categoryLabel(sportOf(x),p.category))}</strong>
      <p>${esc(p.detail)}</p>${rows ? `<div class="scroll"><table><thead><tr><th>Mesure</th><th>Prévu</th><th>Réalisé</th><th>Écart</th></tr></thead><tbody>${rows}</tbody></table></div>
      <small>Conforme si la distance et la durée disponibles sont à ±10 % des cibles. Intensité et répétitions non évaluées.</small>` : ''}
      <button type="button" data-unpair>Dissocier</button>`;
  }

  function panel(form,x) {
    if (!x || x.status !== 'done' || (!x.planMatch && (!available(x) || !isGarmin(x,imported())))) return;
    const options = x.planMatch ? [] : candidates(x,plan(monday(x.date)).sessions);
    if (!options.length && !x.planMatch) return;
    const buttons = options.map((s,i) => {
      const p = planned(s);
      const info = [s.id.startsWith('coach-') ? 'Coach' : '', p.startTime.replace(':','h'),
        categoryLabel(sportOf(s),p.category), measures(p,sportOf(s)),p.detail].filter(Boolean).join(' · ');
      return `<button type="button" data-pair="${i}">${esc(info)}</button>`;
    }).join('');
    const section = document.createElement('section');
    section.className = 'match-panel';
    section.innerHTML = x.planMatch ? comparison(x) :
      `<strong>Associer à une séance prévue</strong><small>${fmt(x.date)} · Réalisé : ${esc(measures(x,sportOf(x)))}</small>${buttons}`;
    form.querySelector('.formgrid').before(section);
    let dirty = false;
    form.addEventListener('input', () => { dirty = true; });
    section.addEventListener('click', event => {
      const b = event.target.closest('button');
      if (!b || !data.logs.includes(x)) return;
      if (dirty && !confirm('Quitter la fiche sans enregistrer les autres modifications ?')) return;
      if (b.hasAttribute('data-unpair')) detach(x);
      else {
        const chosen = options[Number(b.dataset.pair)];
        const live = candidates(x,plan(monday(x.date)).sessions).find(s=>s.id===chosen.id);
        if (!available(x) || !live) {
          form.querySelector('.error').textContent = 'Séance indisponible. Rouvre la fiche.';
          return;
        }
        attach(x,live,true);
      }
      save();
      dialog.close();
      render();
    });
  }

  function review() {
    const ids = imported();
    const weeks = new Map();
    const rows = [];
    for (const x of data.logs) {
      if (!available(x) || !isGarmin(x,ids) || x.skipPlanMatch) continue;
      const w=monday(x.date);
      if (!weeks.has(w)) weeks.set(w,plan(w).sessions);
      if (candidates(x,weeks.get(w)).length) rows.push(x);
    }
    if (!rows.length) return '';
    return `<details class="match-panel"><summary>Associations à vérifier (${rows.length})</summary>
      <small>Choisis l’activité Garmin puis la séance prévue correspondante.</small>
      ${rows.sort((a,b)=>b.date.localeCompare(a.date)).map(x =>
        `<button type="button" data-log="${esc(x.id)}">${esc([fmt(x.date),startHour(x).replace(':','h'),activityLabel(x),measures(x,sportOf(x))].filter(Boolean).join(' · '))}</button>`
      ).join('')}</details>`;
  }
  return {run, badge, panel, review, detach, imported, explicit, status};
})();

