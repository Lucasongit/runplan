// Le carnet actif reste toujours celui de la personne connectée.
const coaching = (() => {
  let home = { links: [], sessions: [] };
  let link = '', start = '', summary = null, message = '', problem = '', request = 0;
  let writing = false, loaded = false;
  let overview = new Map();
  const current = () => home.links.find(x => x.id === link && x.active && x.asCoach);
  const sessions = w => home.sessions.filter(x => monday(x.date) === w)
    .map(x => ({ ...x, title: sessionTitle(x) }));
  function calendar(day) {
    return home.sessions.filter(s => s.date === day && !data.removedSessions.includes(s.id) &&
      !data.logs.some(x => x.session === s.id)).sort(byStartTime).map(s =>
      `<button class="sport-${esc(s.sport)}" data-session="${esc(s.id)}" data-day="${day}">Coach · ${esc(sessionTitle(s))}</button>`).join('');
  }
  async function rpc(op, args = {}) {
    const owner = carnetUserId;
    const { data: result, error } = await supabaseClient.rpc('runplan_coaching', {op, args});
    if (!owner || owner !== carnetUserId) throw Error('Session terminée.');
    if (error) throw Error(error.code === 'PGRST202'
      ? 'Coaching à activer dans Supabase avec la migration du 29 décembre.' : error.message);
    return result;
  }

  async function refresh() {
    if (!data || writing) return;
    const token = ++request;
    const before = JSON.stringify(home.sessions);
    try {
      const result = await rpc('home');
      if (token !== request || !data) return;
      home = result;
      problem = '';
      if (!current()) link = '';
      const cards = new Map();
      if (!link && view === 'coaching') {
        await Promise.all(home.links.filter(x => x.active && x.asCoach).map(async x => {
          try {
            const info = await rpc('week',{link:x.id,date:monday(today)});
            const done = info.logs.filter(s => s.status === 'done');
            const pending = info.logs.length - done.length + info.sessions.length;
            const km = displayDistance(total(done.filter(isRunning),'km'),'running');
            const race = info.races.find(r => r.date >= today);
            cards.set(x.id, `Cette semaine · ${km} à pied · ${done.length} réalisée(s) · ${pending} à faire` +
              (race ? ` · ${race.name} le ${fmt(race.date)}` : ''));
          } catch (e) { cards.set(x.id,e.message); }
        }));
      }
      const next = link && view === 'coaching' ? await rpc('week', { link, date: start }) : null;
      if (token !== request || !data) return;
      summary = next;
      overview = cards;
    } catch (e) {
      if (token !== request || !data) return;
      problem = e.message;
      summary = null;
      overview.clear();
    }
    loaded = true;
    const count = home.links.filter(x => !x.asCoach && !x.active).length;
    document.querySelector('[data-view="coaching"]').textContent = count ? `Coaching (${count})` : 'Coaching';
    if (view === 'coaching') {
      const draft = app.querySelector('[name="email"]')?.value;
      render();
      if (draft && app.querySelector('[name="email"]')) app.querySelector('[name="email"]').value = draft;
    } else if (['plan','calendar'].includes(view) && before !== JSON.stringify(home.sessions) &&
        !dialog.open && !app.contains(document.activeElement)) render();
  }

  const btn = (op, label, id = '', cls = '') =>
    `<button type="button" class="${cls}" data-coach="${op}" data-id="${esc(id)}">${label}</button>`;
  function card(person) {
    const { id, email, active, asCoach, health } = person;
    const action = asCoach ? (active ? btn('open','Voir la semaine',id,'dark') : '') :
      `<label class="coach-check"><input type="checkbox" ${health ? 'checked' : ''}> Partager mon sommeil et ma VFC</label>
      ${btn('accept',active ? 'Mettre à jour' : 'Accepter',id,'dark')}`;
    return `<article class="coach-person">
      <div><strong>${esc(email)}</strong><p class="muted">${active ?
        (health ? 'Suivi actif · sommeil et VFC inclus' : 'Suivi actif · sport uniquement') :
        (asCoach ? 'En attente de réponse' : 'Demande de coaching')}</p>
        ${overview.has(id) ? esc(overview.get(id)) : ''}</div>
      <div class="actions">${action}
      ${btn('remove',active ? 'Arrêter le suivi' : asCoach ? 'Annuler' : 'Refuser',id)}</div></article>`;
  }
  function page() {
    const active = current();
    const status = `<p role="status" class="${problem ? 'error' : 'muted'}">${esc(problem || message || (!loaded ? 'Chargement…' : ''))}</p>`;
    const top = `<div class="heading"><h1>Coaching</h1>${btn('refresh','Actualiser')}</div>${status}`;
    if (active) return `<section class="panel coach-page">${top}
      ${btn('back','Tous les suivis')}<h2>${esc(active.email)}</h2>
      <div class="heading"><div class="actions">${btn('prev','Précédente')}${btn('today','Cette semaine')}${btn('next','Suivante')}</div>
      ${summary ? btn('new','+ Programmer une séance',start === monday(today) ? today : start,'dark') : ''}</div>
      ${summary ? weekLibrary.picker('coach') + schedule() : problem ? '' : '<p>Chargement de la semaine…</p>'}</section>`;
    const coaches = home.links.filter(x => !x.asCoach);
    const athletes = home.links.filter(x => x.asCoach);
    return `<section class="panel coach-page">${top}
      <h2>Mes coachs</h2>
      <p>En acceptant, tu partages tes séances enregistrées et leur contenu prévu, les distances, durées, dénivelés, courses et objectifs de course. Ton coach peut programmer des séances. Tes notes privées et tes accès Garmin restent confidentiels.</p>
      ${coaches.map(card).join('') || '<p class="muted">Aucune demande reçue.</p>'}
      </section><section class="panel coach-page">
      <h2>Mes athlètes</h2><form data-coaching="invite" class="actions">
      <label>E-mail du compte Runplan<input name="email" type="email" maxlength="254" required placeholder="athlete@exemple.fr"></label>
      <button class="dark">Proposer un suivi</button></form>
      <p class="muted">La demande apparaît dans l’onglet Coaching de l’athlète. Aucun e-mail n’est envoyé.</p>
      ${athletes.map(card).join('')}</section>`;
  }

  function schedule() {
    const done = summary.logs.filter(x => x.status === 'done');
    const pending = summary.logs.filter(x => x.status === 'todo');
    const all = [...summary.logs, ...summary.sessions];
    const race = summary.races[0];
    const days = Array.from({length:7}, (_,i) => {
      const day = add(start,i);
      const h = summary.health?.[day];
      const health = [h?.sleep ? 'Sommeil ' + sleepLabel(Number(h.sleep)) : '',
        h?.hrv ? 'VFC ' + esc(h.hrv) + ' ms' : ''].filter(Boolean).join(' · ');
      const rows = all.filter(x => x.date === day).sort(byStartTime).map(x => {
        const sport = sportOf(x);
        const km = x.status === 'todo' ? x.plannedKm : x.km;
        const minutes = x.status === 'todo' ? x.plannedMinutes : x.minutes;
        const metrics = [startHour(x).replace(':','h'), sportNames[sport],
          km && hasDistance(sport) ? displayDistance(km,sport) : '', minutes ? durationLabel(minutes) : '',
          elevationText(x)].filter(Boolean).join(' · ');
        return `<div class="coach-work sport-${esc(sport)}">
          <strong>${x.status === 'done' ? '✓ Réalisée' : 'À faire'} · ${esc(sessionTitle(x))}</strong>
          <div>${esc(metrics)}</div><div class="coach-note">${esc(x.detail || x.plannedDetail)}</div>
          ${x.editable ? btn('edit','Modifier',x.id) : ''}</div>`;
      }).join('');
      return `<article class="coach-day"><div><strong>${esc(fr(day,{weekday:'long',day:'numeric',month:'short'}))}</strong>
        <div class="muted">${health}</div>${btn('new','+ Séance',day)}</div>
        <div>${rows || '<p class="muted">Aucune séance enregistrée</p>'}</div></article>`;
    }).join('');
    return `<h2>Du ${fmt(start)} au ${fmt(add(start,6))}</h2>
      <div class="coach-totals"><b>${done.length} réalisée(s)</b><b>${pending.length + summary.sessions.length} à faire</b>
      <b>${displayDistance(total(done.filter(isRunning),'km'),'running')} à pied</b>
      <b>${durationLabel(total(done,'minutes'))} de sport</b></div>
      ${race ? `<p>Prochaine course · ${esc(race.name)} · ${fmt(race.date)} ${race.objective ? ' · ' + esc(race.objective) : ''}</p>` : ''}
      <p class="muted">Les suggestions automatiques non enregistrées ne sont pas incluses. Tu peux modifier tes séances tant que l’athlète ne les a pas reprises.</p>${days}`;
  }

  function editor(day, existing) {
    const x = existing || { date:day, sport:'running', category:'ef' };
    const inputs = field('Date','date',x.date,'type="date" min="'+firstSessionDate+'" required') +
      field('Départ (facultatif)','startTime',startHour(x).replace(':','h'),'pattern="([01][0-9]|2[0-3])[h:][0-5][0-9]" placeholder="08h30"') +
      select('Sport','sport',sportNames,x.sport) + select('Catégorie','category',categories[x.sport],x.category) +
      field('Distance','km',distanceInput(x.km,x.sport),'type="number" step="0.001" min="0.001"') +
      durationField('Durée prévue','plannedTime',x.minutes) +
      `<label class="wide">Consignes du coach<textarea name="detail" maxlength="300" rows="5" required>${esc(x.detail)}</textarea></label>`;
    openForm((existing ? 'Modifier' : 'Programmer')+' · '+esc(current().email),'coach-editor',inputs,false);
    const form = dialog.querySelector('form');
    form.dataset.coaching = 'save';
    form.dataset.link = link;
    form.dataset.id = x.id || '';
    form.dataset.version = x.version || '';
    if (existing) form.querySelector('.actions').insertAdjacentHTML('beforeend',btn('delete','Supprimer',x.id));
    const {sport, category, km} = form.elements;
    function unit() {
      const label = km.closest('label');
      label.hidden = km.disabled = !hasDistance(sport.value);
      label.firstChild.textContent = sport.value === 'swim' ? 'Distance (m)' : 'Distance (km)';
      km.max = sport.value === 'swim' ? '250000' : '250';
    }
    unit();
    sport.addEventListener('change', () => {
      category.replaceChildren(...Object.entries(categories[sport.value]).map(([k,v])=>new Option(v,k)));
      km.value = '';
      unit();
    });
    workoutLibrary.tools(form,{coach:true,profile:summary.goals || {},canApply:!existing});
  }

  async function write(op,args,form) {
    if (writing) return;
    writing = true;
    ++request;
    const modal = form?.id === 'coach-editor';
    try {
      await rpc(op,args);
      message = {invite:'Si le compte est confirmé, la demande apparaît dans Coaching.',
        accept:'Partage enregistré.', remove:'Lien supprimé.', save:'Séance enregistrée.', delete:'Séance supprimée.'}[op];
      problem = '';
      if (modal && form.isConnected) dialog.close();
      if (op === 'invite') form.reset();
      if (op === 'save') start = monday(args.date);
    } catch (error) {
      if (modal && form.isConnected) {
        form.querySelector('.error').textContent = error.message;
        return;
      }
      message = error.message;
    } finally { writing = false; }
    await refresh();
  }

  document.addEventListener('submit', event => {
    const form = event.target;
    if (!form.dataset.coaching) return;
    event.preventDefault();
    const values = Object.fromEntries(new FormData(form));
    if (form.dataset.coaching === 'invite') return void write('invite',values,form);
    const minutes = values.plannedTime ? durationMinutes(values.plannedTime) : null;
    if (minutes > 2000 || !values.detail.trim()) {
      form.querySelector('.error').textContent = 'Ajoute des consignes et limite la durée à 33h20.';
      return;
    }
    void write('save',{ link:form.dataset.link,id:form.dataset.id,version:form.dataset.version,
      date:values.date, sport:values.sport, category:values.category,
      detail:values.detail.trim(),startTime:values.startTime.replace('h',':'),minutes,
      km:values.km ? Number(values.km)/(values.sport==='swim'?1000:1) : null },form);
  });
  document.addEventListener('click', event => {
    const b = event.target.closest('[data-coach]');
    if (!b || writing || !data) return;
    const {coach:op,id} = b.dataset;
    message = '';
    if (op === 'remove') {
      if (confirm('Supprimer ce lien ? Les séances déjà envoyées resteront dans le carnet.'))
        void write(op,{link:id});
      return;
    }
    if (op === 'accept') return void write(op,{link:id,health:b.closest('article').querySelector('input').checked});
    if (op === 'delete') {
      if (confirm('Supprimer cette séance du planning ?'))
        void write(op,{link:b.form.dataset.link,id,version:b.form.dataset.version},b.form);
      return;
    }
    if (op === 'new') return editor(id);
    if (op === 'edit') {
      const s = summary?.sessions.find(x=>x.id===id && x.editable);
      if (s) editor(s.date,s);
      return;
    }
    if (op === 'back') link = '';
    if (op === 'open') { link=id; start=monday(today); }
    if (op === 'today') start=monday(today);
    if (op === 'prev' || op === 'next') start=add(start,op==='prev'?-7:7);
    summary=null;
    render();
    void refresh();
  });
  function planTemplate(id) {
    if (!current() || !summary || writing) return;
    const recipient = link, mondayDate = start;
    weekLibrary.open(id,'coach',start,{
      email:current().email, goals:summary.goals || {}, occupied:[...summary.logs,...summary.sessions,...summary.races],
      async occupiedFor(date) {
        const info=await rpc('week',{link:recipient,date});
        return [...info.logs,...info.sessions,...info.races];
      },
      async send(rows,selectedWeek) {
        if (writing || recipient!==link || mondayDate!==start) throw Error('Rouvre la semaine de ton athlète.');
        writing=true;
        ++request;
        try {
          const {error}=await supabaseClient.rpc('runplan_coach_week',{
            link_id:recipient, week_start:selectedWeek, sessions:rows,
          });
          if (error) throw Error(error.message);
          start=selectedWeek;
          message=rows.length+' séance(s) programmée(s).';
        } finally { writing=false; }
        await refresh();
      },
    });
  }
  return {page,refresh,sessions,calendar,planTemplate};
})();
