// Les modèles ne contiennent ni données Garmin, ni retour personnel, ni date.
const workoutLibrary = (() => {
  const examples = [
    ['VMA courte', 'running', 'quality', '12 × 400 m, récupération 1 min entre les répétitions.', 'vma'],
    ['Seuil', 'running', 'quality', '3 × 10 min au seuil, récupération 2 min entre les blocs.', 'seuil'],
    ['Spécifique 10 km', 'running', 'quality', '5 × 1 000 m à allure 10 km, récupération 1 min 30.', 'spe10'],
    ['Rappel d’allures', 'running', 'paceReminder', '3 × 1 000 m à allure de compétition, récupération 2 min.'],
    ['Activation', 'running', 'activation', '30 min en endurance fondamentale puis 5 lignes droites.'],
    ['Sortie longue', 'running', 'long', 'Inclure 3 × 15 min à allure marathon.', '', 105],
    ['Côtes en trail', 'trail', 'hills', '6 × 2 min en montée, récupération en descente.'],
    ['Endurance à vélo', 'bike', 'endurance', 'Rouler en aisance respiratoire sur un parcours vallonné.', '', 90],
  ].map(([name,sport,category,detail,intensity='',minutes=''],i) =>
    ({id:'example-'+i,name,sport,category,detail,intensity,minutes,km:''}));
  const items = () => data.templates ?? examples;
  const find = id => items().find(t=>t.id===id);
  const sorted = () => items().slice().sort((a,b) =>
    Number(!!b.favorite)-Number(!!a.favorite) || a.name.localeCompare(b.name,'fr'));
  const normalize = value => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  const label = t => [t.customSport || sportNames[t.sport], categoryLabel(t.sport,t.category),
    intensityTypes[t.intensity] && t.intensity ? intensityTypes[t.intensity] : '',
    t.km ? displayDistance(t.km,t.sport) : '', t.minutes ? durationLabel(t.minutes) : ''].filter(Boolean).join(' · ');
  function store(t) {
    data.templates = [...items().filter(x=>x.id!==t.id), t];
    void save();
  }
  let query = '', filter = '', categoryFilter = '', favorites = false;
  function categoryOptions() {
    const groups = filter ? [categories[filter]] : Object.values(categories);
    const names = [...new Set(groups.flatMap(group => Object.values(group)))];
    return Object.fromEntries([['','Toutes les catégories'],
      ...names.sort((a,b)=>a.localeCompare(b,'fr')).map(name=>[name,name])]);
  }

  function cards() {
    const list = sorted().filter(t => (!filter || t.sport===filter) && (!favorites || t.favorite) &&
      (!categoryFilter || categoryLabel(t.sport,t.category)===categoryFilter) &&
      normalize([t.name,label(t),t.detail].join(' ')).includes(normalize(query.trim())));
    return list.map(t => `<article class="library-card sport-${esc(t.sport)}" data-model="${esc(t.id)}">
      <div class="heading"><h2>${esc(t.name)}</h2>
      <button type="button" class="lib-star" data-lib="favorite" aria-label="Favori · ${esc(t.name)}" aria-pressed="${!!t.favorite}">${t.favorite?'★':'☆'}</button></div>
      <small>${esc(label(t))}</small><p>${esc(t.detail)}</p>
      <div class="actions"><button class="dark" data-lib="plan">Programmer</button>
      <button data-lib="edit">Modifier</button><button data-lib="copy">Dupliquer</button>
      <button data-lib="delete">Supprimer</button></div></article>`).join('') ||
      '<p class="muted">Aucun modèle à afficher. Vérifie les filtres ou crée une séance type.</p>';
  }
  function page() {
    return `<section class="panel"><div class="heading"><h1>Bibliothèque de séances</h1>
      <button class="primary" data-lib="create">+ Créer un modèle</button></div>
      <p class="muted">Programme une copie pour toi ou sélectionne un modèle depuis Coaching. Les séances déjà programmées restent inchangées.</p>
      <div class="library-tools"><label>Rechercher<input id="lib-query" type="search" value="${esc(query)}" placeholder="Nom, catégorie, consigne…"></label>
      ${select('Sport','libSport',{'':'Tous les sports',...sportNames},filter)}
      ${select('Catégorie','libCategory',categoryOptions(),categoryFilter)}
      <label class="lib-check"><input id="lib-favorites" type="checkbox" ${favorites?'checked':''}> Favoris uniquement</label></div>
      <div class="library-grid">${cards()}</div></section>`;
  }
  function update() {
    const grid=app.querySelector('.library-grid');
    if(grid) grid.innerHTML=cards();
  }
  function editor(t={}, copy=false) {
    const sport=t.sport || 'running';
    openForm(copy?'Dupliquer le modèle':t.id?'Modifier le modèle':'Créer un modèle','library-editor',
      field('Nom du modèle','modelName',copy ? (t.name.slice(0,70)+' (copie)') : t.name,'required maxlength="80"') +
      select('Sport','sport',sportNames,sport) +
      field('Nom du sport','customSport',t.customSport,'maxlength="60"') +
      select('Catégorie','category',categories[sport],t.category || 'ef') +
      select('Type d’intensité','intensityType',intensityTypes,t.intensity || '') +
      field('Distance','km',distanceInput(t.km,sport),'type="number" step=".001" min=".001"') +
      durationField('Durée prévue','plannedTime',t.minutes) +
      `<label class="wide">Consignes<textarea name="detail" maxlength="300" rows="5" required>${esc(t.detail)}</textarea></label>`, false);
    const form=dialog.querySelector('form');
    const f=form.elements;
    function sync(){
      const s=f.sport.value;
      f.customSport.closest('label').hidden=f.customSport.disabled=s!=='other';
      f.category.closest('label').hidden=s==='other';
      f.intensityType.closest('label').hidden=f.intensityType.disabled=!(runningSport(s) && f.category.value==='quality');
      f.km.closest('label').hidden=f.km.disabled=!hasDistance(s);
      f.km.closest('label').firstChild.textContent=s==='swim'?'Distance (m)':'Distance (km)';
      f.km.max=s==='swim'?'250000':'250';
      f.km.min=f.km.step=s==='swim'?'1':'0.001';
    }
    f.sport.addEventListener('change',()=>{
      f.category.replaceChildren(...Object.entries(categories[f.sport.value]).map(([k,v])=>new Option(v,k)));
      f.km.value=f.intensityType.value='';
      sync();
    });
    f.category.addEventListener('change',sync);
    sync();
    form.addEventListener('submit',e=>{
      e.preventDefault();
      const model=read(form,false);
      if(!model) return;
      store({...model,id:copy || !t.id ? uid():t.id, favorite:!copy && !!t.favorite});
      query=filter=categoryFilter=''; favorites=false;
      dialog.close();
      render();
    });
  }

  function read(form,isActivity) {
    const f=form.elements, sport=f.sport.value;
    const name=f.modelName.value.trim();
    const distance=isActivity ? f.plannedKm : f.km;
    let detail=(isActivity ? f.plannedDetail : f.detail).value.trim();
    // Pour un fractionné réalisé sans consignes, conserver les blocs sous forme
    // de texte réutilisable, sans les moyennes mesurées pendant l'effort.
    if(isActivity && !detail && f.status.value==='done'){
      detail=readIntervals(form).map(block=>intervalSummary({
        ...block, intensities:block.intensities.map(row=>({...row,average:''})),
      })).join('\n');
    }
    const error=form.querySelector('.error');
    if(!name || !detail || detail.length>300 || name.length>80){
      error.textContent='Donne un nom au modèle et indique les consignes dans le champ Contenu (300 caractères maximum).';
      return;
    }
    if(!distance.reportValidity() || !f.plannedTime.reportValidity()) return;
    const minutes=f.plannedTime.value ? durationMinutes(f.plannedTime.value) : '';
    if (minutes>2000 || minutes===0) {
      error.textContent='La durée doit être comprise entre 00h01 et 33h20.';
      return;
    }
    return {name,sport,category:sport==='other'?'other':f.category.value,
      customSport:sport==='other'?f.customSport?.value.trim() || '':'',
      intensity:f.intensityType && !f.intensityType.disabled ? f.intensityType.value:'',
      detail,minutes,km:hasDistance(sport) && distance.value ? Number(distance.value)/(sport==='swim'?1000:1):''};
  }

  function apply(form,t,isCoach) {
    const f=form.elements;
    if(!isCoach){
      f.status.value='todo';
      f.status.dispatchEvent(new Event('change'));
    }
    f.sport.value=t.sport;
    f.sport.dispatchEvent(new Event('change'));
    f.category.value=t.category;
    f.category.dispatchEvent(new Event('change'));
    if(!isCoach) {
      f.intensityType.value=t.intensity || '';
      f.customSport.value=t.customSport || '';
    }
    const distance=isCoach ? f.km : f.plannedKm;
    distance.value=distanceInput(t.km,t.sport) || '';
    f.plannedTime.value=t.minutes ? durationLabel(t.minutes) : '';
    const content=isCoach ? f.detail : f.plannedDetail;
    const hint = t.customSport || (t.intensity && intensityTypes[t.intensity]);
    const prefix = coachPrefix(hint,t.detail);
    content.value=isCoach && prefix.length+t.detail.length<=300 ? prefix+t.detail : t.detail;
    content.dispatchEvent(new Event('input',{bubbles:true}));
  }

  function coachPrefix(hint,detail) {
    return hint && !normalize(detail).includes(normalize(hint)) ? hint+' · ' : '';
  }

  // Contrôles sans attribut name pour ne jamais les copier dans une activité.
  function tools(form,{coach=false,canApply=false,model=null}={}) {
    const grid=form.querySelector('.formgrid');
    if(canApply && items().length) {
      const picker=document.createElement('label');
      picker.className='wide lib-picker';
      picker.innerHTML=`Bibliothèque de séances<select data-picker><option value="">Choisir un modèle…</option>
        ${sorted().map(t=>`<option value="${esc(t.id)}">${t.favorite?'★ ':''}${esc(t.name)} · ${esc(t.customSport || sportNames[t.sport])}</option>`).join('')}</select>`;
      grid.prepend(picker);
      const input=picker.querySelector('select');
      input.addEventListener('change',()=>{
        const t=find(input.value);
        if(t) apply(form,t,coach);
      });
      if(model){input.value=model.id; apply(form,model,coach);}
    }
    const box=document.createElement('details');
    box.className='wide lib-save';
    box.innerHTML=`<summary>Enregistrer comme modèle</summary>
      <p class="muted">Le modèle reprend le sport, la catégorie, les consignes et les objectifs prévus.${coach ? '' : ' Si le contenu est vide, les intervalles sont repris en texte sans les moyennes réalisées.'}</p>
      <label>Nom du modèle<input id="modelName" maxlength="80" placeholder="Ex. Seuil 3 × 10 min"></label>
      <button type="button">Ajouter à la bibliothèque</button><span role="status"></span>`;
    grid.append(box);
    box.querySelector('button').addEventListener('click',()=>{
      const t=read(form,!coach);
      if(!t) return;
      store({...t,id:uid()});
      form.querySelector('.error').textContent='';
      box.querySelector('[role=status]').textContent='Modèle enregistré';
      box.querySelector('input').value='';
    });
  }
  document.addEventListener('input',e=>{
    if(e.target.id==='lib-query'){query=e.target.value;update();}
  });
  document.addEventListener('change',e=>{
    if(e.target.name==='libSport'){
      filter=e.target.value;
      const options=categoryOptions();
      if(!Object.hasOwn(options,categoryFilter)) categoryFilter='';
      app.querySelector('[name="libCategory"]').replaceChildren(
        ...Object.entries(options).map(([value,name])=>new Option(name,value,false,value===categoryFilter)));
      update();
    }
    if(e.target.name==='libCategory'){categoryFilter=e.target.value;update();}
    if(e.target.id==='lib-favorites'){favorites=e.target.checked;update();}
  });
  document.addEventListener('click',e=>{
    const button=e.target.closest('[data-lib]');
    if(!button || !data) return;
    const action=button.dataset.lib;
    if(action==='create') return editor();
    const t=find(button.closest('[data-model]')?.dataset.model);
    if(!t) return;
    if(action==='plan') return activity(null,null,t);
    if(action==='edit' || action==='copy') return editor(t,action==='copy');
    if(action==='favorite') {store({...t,favorite:!t.favorite});update();}
    if(action==='delete' && confirm('Supprimer le modèle « '+t.name+' » ? Les séances programmées seront conservées.')){
      data.templates=items().filter(x=>x.id!==t.id);
      void save();
      update();
    }
  });
  return {page,tools};
})();
