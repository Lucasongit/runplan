// Une semaine type reste privée. Seules les copies datées sont envoyées à l’athlète.
const weekLibrary = (() => {
  const days=['Lundi','Mardi','Mercredi','Jeudi','Vendredi','Samedi','Dimanche'];
  const run=(day,category,minutes,detail,sport='running')=>({day,category,minutes,detail,sport});
  let showing=false;
  const models=()=>[...prepBoard.boards.map(b=>prepBoard.model(prepBoard.get(b.id))),...(data.weekTemplates || [])];
  const options=(pairs,chosen)=>pairs.map(([value,name])=>
    `<option value="${esc(value)}" ${String(value)===String(chosen)?'selected':''}>${esc(name)}</option>`).join('');
  const totals=rows=>{
    const km=rows.reduce((n,r)=>n+Number(r.km||0),0);
    const minutes=rows.reduce((n,r)=>n+Number(r.minutes||0),0);
    return [rows.length+' séance(s)',minutes?durationLabel(minutes):'',km?displayDistance(km,'running'):''].filter(Boolean).join(' · ');
  };
  function tabs(){
    return `<div class="week-tabs"><button data-wtab="single" aria-pressed="${!showing}">Séances</button>
      <button data-wtab="week" aria-pressed="${showing}">Semaines types</button></div>`;
  }
  function page(){
    return prepBoard.page() + `<section class="panel"><div class="heading"><h2>Mes semaines personnalisées</h2>
      <button class="primary" data-week-action="new">+ Créer une semaine</button></div>
      <div class="library-grid">${(data.weekTemplates || []).map(t=>{
        return `<article class="library-card sport-${t.id==='prep-4'?'trail':'running'}" data-week-id="${esc(t.id)}">
          <h2>${esc(t.name)}</h2><small>${totals(t.rows)}</small>
          <div class="week-preview">${days.map((day,i)=>`<div><b>${day.slice(0,3)}.</b><span>${esc(t.rows.filter(r=>r.day===i)
            .map(r=>[categoryLabel(r.sport,r.category),r.minutes?durationLabel(r.minutes):''].join(' ')).join(' + ') || 'Repos')}</span></div>`).join('')}</div>
          <div class="actions"><button class="dark" data-week-action="plan">Programmer</button>
          <button data-week-action="edit">Modifier</button>
          <button data-week-action="copy">Dupliquer</button><button data-week-action="delete">Supprimer</button></div></article>`;
      }).join('')}</div></section>`;
  }
  function picker(target){
    return `<label class="week-picker">Programmer une semaine type
      <select data-week-picker="${target}"><option value="">Choisir dans la bibliothèque…</option>
      ${options(models().map(t=>[t.id,t.name]))}</select></label>`;
  }
  function weekBar(w){
    const name=data.weekly[w]?.templateName;
    return picker('plan') + (name?`<p>Modèle appliqué · ${esc(name)} <button data-week-action="restore">Réafficher les suggestions</button></p>`:'');
  }

  function open(id,mode,initial,coach,ready=false){
    const profile=coach?coach.goals || {}:data.profile;
    const board=prepBoard.get(id,profile);
    if(board && !ready && (coach || view!=='library')){
      openForm(esc(coach?'Composer pour '+coach.email:'Composer ma semaine'),'board-dialog','',false);
      const form=dialog.querySelector('form');
      form.querySelector('.formgrid').innerHTML='<div class="wide">'+prepBoard.table(board)+'</div>';
      prepBoard.contexts.set(form.querySelector('.board'),profile);
      form.querySelector('.dark').textContent='Répartir sur la semaine';
      form.onsubmit=e=>{e.preventDefault();open(id,mode,initial,coach,true);};
      return;
    }
    const source=board?prepBoard.model(board):models().find(x=>x.id===id);
    const editing=mode==='edit'||mode==='copy';
    const overwrite=mode==='edit' && source && !board;
    const title=editing?(overwrite?'Modifier la semaine':'Créer une semaine type'):coach?'Programmer pour '+coach.email:'Programmer ma semaine';
    const name=source ? source.name + (mode==='copy'?' (copie)':'') : '';
    let start=monday(initial);
    const simple=!editing;
    const library=workoutLibrary.sorted(profile,board?.id);
    openForm(esc(title),'week-editor','',false);
    const form=dialog.querySelector('form');
    const grid=form.querySelector('.formgrid');
    grid.innerHTML=`<div class="wide">
      ${editing?field('Nom du modèle','weekName',name,'required maxlength="80"'):
        `<div class="week-calendar">
          <button type="button" data-shift="-7" aria-label="Semaine précédente">‹</button>
          <label>Semaine<input type="date" name="weekDate" required value="${start}" min="${monday(firstSessionDate)}"></label>
          <button type="button" data-shift="7" aria-label="Semaine suivante">›</button>
        </div><p data-range aria-live="polite"></p>`}
      <div data-days></div>
      ${editing?`<div class="week-add"><label>Ajouter une séance<select data-source><option value="">Séance libre</option>${options(library.map(t=>[t.id,t.name]))}</select></label>
      <button type="button" data-add>+ Ajouter</button></div>
      <strong data-total></strong>`:'<small class="muted">Les séances et courses enregistrées sont conservées.'+(coach?'':' Les suggestions automatiques seront masquées cette semaine.')+'</small>'}</div>`;
    const list=grid.querySelector('[data-days]');
    const submit=form.querySelector('.dark');
    submit.textContent=editing?'Enregistrer le modèle':coach?'Envoyer la semaine':'Ajouter au planning';
    const error=form.querySelector('.error');
    const blocks=()=>Array.from(list.children);
    const val=(el,key)=>el.querySelector('[data-k="'+key+'"]');
    const sessions=new WeakMap();
    function read(el){
      if(simple){
        const r=sessions.get(el);
        return {day:Number(val(el,'day').value),sport:r.sport,category:r.category,intensity:r.intensity||'',
          startTime:r.startTime||'',detail:r.detail,minutes:r.minutes||null,km:r.km||null};
      }
      const sport=val(el,'sport').value;
      const km=val(el,'km').value;
      const time=val(el,'minutes').value;
      return {day:Number(val(el,'day').value),sport,category:val(el,'category').value,intensity:el.dataset.intensity || '',
        startTime:val(el,'hour').value.replace('h',':'),detail:val(el,'detail').value.trim(),
        minutes:time && val(el,'minutes').validity.valid?durationMinutes(time):null,
        km:hasDistance(sport)&&km?Number(km)/(sport==='swim'?1000:1):null};
    }
    const coachWeeks=new Map([[initial,coach?.occupied]]);
    function occupied(){
      if(editing) return [];
      if(coach) return coachWeeks.get(start) || [];
      return [...logsFor(start),...data.races,...coaching.sessions(start).filter(s=>
        !data.removedSessions.includes(s.id)&&!data.logs.some(x=>x.session===s.id))];
    }
    function update(){
      const rows=blocks().map(read);
      if(editing)grid.querySelector('[data-total]').textContent=totals(rows);
      if(simple){
        for(const el of blocks()){
          const select=val(el,'day');
          days.forEach((day,i)=>select.options[i].textContent=day+' '+fmt(add(start,i)));
        }
        grid.querySelector('[data-shift="-7"]').disabled=start<=monday(firstSessionDate);
        const busy=occupied();
        const clashes=days.filter((_,i)=>rows.some(r=>r.day===i)&&busy.some(x=>x.date===add(start,i)));
        grid.querySelector('[data-range]').textContent='Du '+fmt(start)+' au '+fr(add(start,6),{day:'numeric',month:'long',year:'numeric'})+
          (clashes.length?' · Jours déjà occupés : '+clashes.join(', '):'');
      }
    }
    function append(r){
      if(list.children.length>=21){error.textContent='Maximum 21 séances par semaine.';return;}
      if(simple){
        const row=document.createElement('label');
        row.className='week-assignment';
        sessions.set(row,r);
        row.innerHTML=`<span><b>${esc(r.name || sessionTitle(r))}</b><small>${esc(r.detail)}</small></span>
          <select data-k="day">${options(days.map((d,i)=>[i,d]),r.day)}</select>`;
        list.append(row);
        return;
      }
      const el=document.createElement('fieldset');
      el.dataset.intensity=r.intensity || '';
      el.className='week-slot';
      el.innerHTML=`<label>Jour<select data-k="day">${options(days.map((d,i)=>[i,d]),r.day)}</select></label>
        <label>Sport<select data-k="sport">${options(Object.entries(sportNames),r.sport)}</select></label>
        <label>Catégorie<select data-k="category"></select></label>
        <label>Départ<input data-k="hour" placeholder="08h30" pattern="([01][0-9]|2[0-3])[h:][0-5][0-9]" value="${esc((r.startTime||'').replace(':','h'))}"></label>
        <label>Durée<input data-k="minutes" pattern="${esc(durationPattern(false))}" placeholder="00h45" value="${r.minutes?durationLabel(r.minutes):''}"></label>
        <label><span>Distance</span><input data-k="km" type="number" value="${esc(distanceInput(r.km,r.sport))}"></label>
        <label class="week-detail">Consignes<textarea rows="2" data-k="detail" maxlength="300" required>${esc(r.detail)}</textarea></label>
        <button type="button" data-drop>Retirer</button>`;
      const sport=val(el,'sport'), km=val(el,'km');
      function sync(category){
        val(el,'category').innerHTML=options(Object.entries(categories[sport.value]),category);
        km.disabled=km.parentElement.hidden=!hasDistance(sport.value);
        const swim=sport.value==='swim';
        km.min=km.step=swim?'1':'0.001';
        km.max=swim?'250000':'250';
        km.previousElementSibling.textContent=swim?'Distance (m)':'Distance (km)';
      }
      sync(r.category);
      sport.onchange=()=>{km.value='';el.dataset.intensity='';sync();update();};
      val(el,'category').onchange=()=>{el.dataset.intensity='';};
      el.querySelector('[data-drop]').onclick=()=>{el.remove();update();};
      list.append(el);
    }

    (source?.rows || [run(0,'ef',45,'')]).forEach(append);
    if(simple && !list.children.length){
      error.textContent='Sélectionne au moins une séance dans le tableau.';
      submit.disabled=true;
    }
    if(editing)grid.querySelector('[data-add]').onclick=()=>{
      const t=library.find(t=>t.id===grid.querySelector('[data-source]').value);
      const day=days.findIndex((_,i)=>!blocks().some(el=>read(el).day===i));
      append({...t || run(0,'ef',null,''),day:day<0?6:day});
      update();
      list.lastElementChild?.scrollIntoView({block:'nearest'});
    };
    if(simple){
      const date=form.elements.weekDate;
      async function choose(value){
        if(!value)return;
        start=monday(value);
        date.value=start;
        if(coach){
          const requested=start;
          submit.disabled=true;
          update();
          try{
            if(!coachWeeks.has(requested))coachWeeks.set(requested,await coach.occupiedFor(requested));
          }catch{
            if(requested===start)error.textContent='Impossible de charger cette semaine. Sélectionne-la à nouveau.';
            return;
          }
          if(requested!==start)return;
          submit.disabled=!list.children.length;
        }
        error.textContent='';
        update();
      }
      date.onchange=()=>choose(date.value);
      for(const button of grid.querySelectorAll('[data-shift]'))
        button.onclick=()=>choose(add(start,Number(button.dataset.shift)));
    }
    list.oninput=update;
    update();
    let pending=false;
    form.onsubmit=async e=>{
      e.preventDefault();
      if(pending || submit.disabled) return;
      const rows=blocks().map(read).sort((a,b)=>a.day-b.day || byStartTime(a,b));
      if(!rows.length || rows.some(r=>!r.detail || r.detail.length>300 || r.minutes===0 || r.minutes>2000)){
        error.textContent='Prévois au moins une séance, des consignes par séance et des durées facultatives de 00h01 à 33h20.';
        return;
      }
      if(editing){
        const title=form.elements.weekName.value.trim();
        if(!title){error.textContent='Indique un nom.';return;}
        const key=overwrite?id:uid();
        data.weekTemplates=[...(data.weekTemplates||[]).filter(t=>t.id!==key),{id:key,name:title,rows}];
        dialog.close();save();render();return;
      }
      if(form.elements.weekDate) start=monday(form.elements.weekDate.value);
      const dated=rows.map(({day,...r})=>({...r,date:add(start,day)}));
      const busy=occupied();
      for(const [i,r] of dated.entries()){
        if(r.date<firstSessionDate){error.textContent='Choisis une semaine plus récente.';return;}
        const duplicate=[...busy,...dated.slice(0,i)].some(x=>x.date===r.date && sportOf(x)===r.sport &&
          (x.startTime||'')===r.startTime && (x.detail || x.plannedDetail)===r.detail);
        if(duplicate){error.textContent='Doublon le '+fmt(r.date)+' · Choisis un autre jour pour cette séance.';return;}
      }
      pending=true;
      submit.disabled=true;
      try{
        if(coach){
          await coach.send(dated,start);
        }else{
          data.logs.push(...dated.map(r=>({
            id:uid(),planned:true,status:'todo',date:r.date,startTime:r.startTime,
            sport:r.sport,category:r.category,intensityType:r.intensity,title:sessionTitle(r),
            plannedDetail:r.detail,plannedKm:r.km || '',plannedMinutes:r.minutes || '',
            km:'',minutes:'',note:'',elevation:'',avgHr:'',fatigue:'',pain:'',
          })));
          data.weekly[start]={...data.weekly[start],templateName:name};
          week=start;view='plan';save();render();
        }
        if(form.isConnected) dialog.close();
      }catch(err){
        error.textContent=err.message;
      }finally{pending=false;submit.disabled=false;}
    };
  }
  document.addEventListener('change',e=>{
    const target=e.target.dataset.weekPicker;
    const value=e.target.value;
    if(!target||!value) return;
    e.target.value='';
    if(target==='coach') coaching.planTemplate(value);
    else open(value,'plan',week);
  });
  document.addEventListener('click',e=>{
    const b=e.target.closest('[data-wtab],[data-week-action]');
    if(!data || !b) return;
    if(b.dataset.wtab){showing=b.dataset.wtab==='week';render();return;}
    const action=b.dataset.weekAction;
    const id=b.closest('[data-week-id]')?.dataset.weekId;
    if(action==='restore'){
      delete data.weekly[week].templateName;
      save();render();return;
    }
    if(action==='delete'){
      if(confirm('Supprimer ce modèle ? Les séances déjà programmées seront conservées.')){
        data.weekTemplates=data.weekTemplates.filter(t=>t.id!==id);
        save();render();
      }
      return;
    }
    open(id,action==='new'?'edit':action,week);
  });
  return {tabs,active:()=>showing,page,open,picker,weekBar,showSingles:()=>{showing=false;}};
})();
