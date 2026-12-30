// Les préparations définissent les colonnes. Les séances viennent du carnet.
const prepBoard = (() => {
  const col=(key,title,pace='')=>({key,title,pace,choices:[]});
  const boards=[
    {id:'general',name:'Prépa générale',cols:[
      col('vma','VMA','3′00″–3′05″'),
      col('vo2max','VO₂','3′05″–3′15″'),
      col('seuil','Seuil','3′25″–3′30″'),
      col('cotes','Côtes',''),
      col('long','Sortie longue',''),
      col('mixed','Mixtes','')
    ],extras:[col('ef','Footings EF',''),
      col('strength','Musculation','')]},
    {id:'prep-0',name:'Prépa 5 km',cols:[
      col('vo2max','VO₂/VMA','3′00″–3′05″'),
      col('spe5','Spé 5 km','3′09″'),
      col('seuil','Seuil','3′20″–3′25″'),
      col('sprints','Vitesse',''),
      col('lactic','Lactique',''),
      col('long','Sortie longue',''),
      col('mixed','Mixtes','')
    ],extras:[col('light','Activation',''),
      col('ef','Footings EF',''),
      col('strength','Musculation','')]},
    {id:'prep-1',name:'Prépa 10 km',cols:[
      col('vo2max','VO₂/VMA','3′00″–3′05″'),
      col('spe10','Spé 10 km','3′16″'),
      col('seuil','Seuil','3′20″–3′25″'),
      col('sprints','Vitesse',''),
      col('long','Sortie longue',''),
      col('mixed','Mixtes','')
    ],extras:[col('ef','Footings EF',''),
      col('strength','Musculation','')]},
    {id:'prep-2',name:'Prépa semi-marathon',cols:[
      col('vo2max','VO₂','3′05″–3′10″'),
      col('spe21','Spé 21 km','3′33″'),
      col('seuil','Seuil','3′35″–3′45″'),
      col('long','Sortie longue','')
    ],extras:[col('ef','Footings EF',''),
      col('strength','Musculation','')]},
    {id:'prep-3',name:'Prépa marathon',cols:[
      col('vo2max','VO₂','3′05″–3′15″'),
      col('spe42','Spé 42 km','3′55″'),
      col('seuil','Seuil','3′25″–3′35″'),
      col('long','Sortie longue','')
    ],extras:[col('ef','Footings EF',''),
      col('strength','Musculation','')]},
    {id:'prep-4',name:'Prépa trail',cols:[
      col('hills','Côtes',''),
      col('technical','Terrain technique',''),
      col('long','Sortie longue','')
    ],extras:[col('ef','Footings EF',''),
      col('strength','Musculation','')]}
  ];
  const columns=b=>[...b.cols,...b.extras];
  let selected='general';
  const targets={
    general:[10,10,1965], 'prep-0':[5,5,945], 'prep-1':[10,10,1965],
    'prep-2':[21,21.0975,4500], 'prep-3':[42,42.195,9600]
  };
  function target(id,profile){
    const ref=targets[id];
    if(!ref)return;
    const [distance,km,base]=ref;
    const time=seconds(profile?.['goal'+distance] || '');
    if(!(time>0 && Number.isFinite(time)))return;
    return {distance,time,pace:time/km,ratio:time/base};
  }
  function splitTime(value){
    const n=Math.round(value);
    return n<60?n+'″':Math.floor(n/60)+'′'+String(n%60).padStart(2,'0')+'″';
  }
  function scaled(text,g){
    return text.replace(/(?:(\d+)′)?(\d+)″/g,(_,m,s)=>splitTime(((Number(m)||0)*60+Number(s))*g.ratio));
  }
  function trainingPace(type,profile,percent=100){
    if(type==='vma'){
      const speed=Number(profile?.vma);
      return speed>0 && percent>0 ? 3600/(speed*percent/100) : null;
    }
    if(type!=='seuil')return null;
    // Riegel : T2/T1 = (D2/D1)^1,06. Estimer la distance parcourue en une heure.
    const ref=['prep-1','prep-2'].map(id=>target(id,profile)).filter(Boolean)
      .sort((a,b)=>Math.abs(a.time-3600)-Math.abs(b.time-3600))[0];
    return ref ? ref.pace*Math.pow(3600/ref.time,1-1/1.06) : null;
  }
  function adapt(t,profile,id){
    if(t.sport!=='running')return t;
    const refs=t.preps || [];
    const key=refs.includes(id)?id:refs.find(k=>String(targets[k]?.[0])===String(profile?.focus))
      || refs.find(k=>target(k,profile));
    const g=target(key,profile);
    const token=/\b(?:AS(5|10|21|42)|(?:(\d{1,3}(?:[.,]\d+)?)\s*%\s*(?:de\s+(?:la\s+)?)?)?(VMA|seuil))\b/gi;
    const explicit=token.test(t.detail);
    let detail=t.detail.replace(token,(match,d,percent,type,offset,source)=>{
      if(/^\s*\([^)]*\/km\)/i.test(source.slice(offset+match.length)))return match;
      const pace=d?target(Object.keys(targets).find(k=>String(targets[k][0])===d),profile)?.pace
        :trainingPace(type.toLowerCase(),profile,percent?Number(percent.replace(',','.')):100);
      return pace?match+' ('+splitTime(pace)+'/km)':match;
    });
    if(t.shared && !explicit && t.category==='quality' && !/\/km/i.test(detail)){
      const spec={spe5:'prep-0',spe10:'prep-1',spe21:'prep-2',spe42:'prep-3'}[t.intensity];
      const goal=spec?target(spec,profile):g;
      const col=boards.find(b=>b.id===key)?.cols.find(c=>c.key===t.intensity);
      const training=trainingPace(t.intensity,profile);
      const pace=training?splitTime(training):goal && (spec?splitTime(goal.pace):col?.pace && scaled(col.pace,goal));
      if(pace)detail+=' · '+pace+'/km';
    }
    return {...t,detail:detail.length<=300?detail:t.detail};
  }
  function get(id,profile=data.profile){
    const base=boards.find(b=>b.id===id);
    if(!base)return;
    const g=target(id,profile);
    const copy=c=>{
      const training=trainingPace(c.title==='VO₂/VMA'?'vma':c.key,profile);
      const pace=training?splitTime(training):!g?c.pace:c.key==='spe'+g.distance?splitTime(g.pace):scaled(c.pace,g);
      return {...c,choices:[],pace};
    };
    const b={...base,cols:base.cols.map(copy),extras:base.extras.map(copy)};
    b.profile=profile;
    b.goal=g?chrono(profile['goal'+g.distance])+' · '+splitTime(g.pace)+'/km':'';
    const pool=new Map(workoutLibrary.items().filter(t=>t.preps?.includes(id)).map(t=>[t.id,t]));
    const alternate={vma:'vo2max',activation:'light',cotes:'hills',hills:'cotes',easy:'ef'};
    for(const t of pool.values()){
      const key=['running','trail'].includes(t.sport)
        ? (t.category==='quality'?t.intensity:t.category) : t.sport==='strength'?'strength':'custom';
      const find=k=>columns(b).find(c=>c.key===k);
      let c=find(key) || find(alternate[key]) || find('custom');
      if(!c){
        c=copy(col('custom','Autres séances','',0,[]));
        b.extras.push(c);
      }
      c.choices.push({...adapt(t,profile,id),text:t.name});
    }
    b.extras.find(c=>c.key==='ef').choices.unshift({
      id:'free-ef',name:'Footing EF',text:'EF libre',sport:'running',category:'ef',
      detail:'Endurance fondamentale',minutes:'',km:'',intensity:''
    });
    return b;
  }
  function picks(b,c){
    // Les anciens indices numériques ne correspondent plus aux modèles personnels.
    return (data.boardPicks?.[b.id]?.[c.key] || [])
      .map(id=>c.choices.findIndex(t=>t.id===id)).filter(i=>i>=0);
  }
  function model(b){
    const rows=[];
    const preferred={long:[6],ef:[0,2,4,5],strength:[2,4],light:[5]};
    const order=[...columns(b)].sort((a,b)=>(a.key==='long'?-1:preferred[a.key]?1:0)-(b.key==='long'?-1:preferred[b.key]?1:0));
    for(const c of order) for(const i of picks(b,c)){
      const t=c.choices[i];
      if(!t) continue;
      const day=[...(preferred[c.key]||[1,3,5]),0,1,2,3,4,5,6].find(d=>!rows.some(r=>r.day===d)) ?? rows.length%7;
      rows.push({...t,day});
    }
    return {id:b.id,name:b.name,rows:rows.sort((a,b)=>a.day-b.day)};
  }
  const descriptions={
    general:'1 VMA ou VO₂ + 1 seuil, mixte ou côtes + 1 SL + footings EF + 1 muscu',
    'prep-0':'1 spé + 1 VO₂, vitesse, seuil, lactique ou mixte + 1 SL + footings EF',
    'prep-1':'1 spé + 1 seuil ou mixte + 1 VO₂ ou vitesse + 1 SL + footings EF',
    'prep-2':'1 spé ou seuil + 1 VMA/VO₂ + 1 SL',
    'prep-3':'1 spé + 1 seuil ou VO₂ + 1 SL + footings EF',
    'prep-4':'1 côtes + 1 technique + 1 SL + footing EF'
  };
  function memo(id){
    const text=data.boardDescriptions?.[id] ?? descriptions[id];
    return `<span class="board-memo"><span data-memo-text> · ${esc(text)}</span>
      <button type="button" data-memo="edit">Modifier</button></span>
      <div class="board-memo-edit" hidden>
        <label>Mon mémo pour cette préparation<textarea rows="2" maxlength="400">${esc(text)}</textarea></label>
        <button type="button" data-memo="save">Enregistrer</button>
        <button type="button" data-memo="cancel">Annuler</button>
        <button type="button" data-memo="default">Texte d’origine</button>
      </div>`;
  }
  function header(b,c){
    return `<strong>${c.title}</strong><small>${c.pace?c.pace+'/km':''}</small>${counter(b,c)}`;
  }
  function counter(b,c){
    const n=picks(b,c).length;
    return `<div class="board-count"><button type="button" data-adjust="-1" aria-label="Retirer une séance · ${c.title}" ${n?'':'disabled'}>−</button>
      <output>${n}</output><button type="button" data-adjust="1" aria-label="Ajouter une séance · ${c.title}" ${n>=7 || !c.choices.length?'disabled':''}>+</button></div>`;
  }
  function choices(b,c){
    const ids=picks(b,c);
    return c.choices.map((t,i)=>{
      if(t.id==='free-ef')return '<small>Le bouton + ajoute un footing sans durée ni distance.</small>';
      const count=ids.filter(j=>j===i).length;
      return `<button type="button" class="board-option" data-choice="${i}" aria-pressed="${!!count}">
        <span>${count?'✓':'•'}</span><span>${esc(t.text)}${count>1?' × '+count:''}</span></button>`;
    }).join('');
  }
  function table(b){
    const {rows}=model(b);
    const n=rows.length;
    return `<div class="board" data-board="${b.id}">
      <div class="board-caption"><b>SEMAINE TYPE ${b.name.toUpperCase()}</b>${memo(b.id)}
        ${b.goal?`<em>Objectif · ${esc(b.goal)}</em>`:b.id==='prep-4'?'':'<em>Allures de référence · objectif absent du profil</em>'}</div>
      <div class="scroll"><table class="prep-table" style="min-width:${b.cols.length*148}px">
        <thead><tr>${b.cols.map(c=>`<th scope="col" data-column="${c.key}">${header(b,c)}</th>`).join('')}</tr></thead>
        <tbody><tr>${b.cols.map(c=>`<td data-column="${c.key}">${choices(b,c)}</td>`).join('')}</tr></tbody>
      </table></div>
      <div class="board-extras">${b.extras.map(c=>`<div data-column="${c.key}"><div>${header(b,c)}</div>
        <div>${choices(b,c)}</div></div>`).join('')}</div>
      <div class="board-summary"><strong aria-live="polite">${n} séance${n>1?'s':''}</strong>
      ${columns(b).filter(c=>picks(b,c).length).map(c=>picks(b,c).length+' '+c.title).join(' · ')}
      <button type="button" data-reset-board>Réinitialiser</button></div>
      ${n?`<section class="board-details"><h3>Détail de la sélection</h3>
        ${rows.map(t=>{
          const info=[t.minutes && durationLabel(t.minutes),t.km && displayDistance(t.km,t.sport)].filter(Boolean);
          const detail=esc(t.detail).replace(/\d+′\d+″(?:–\d+′\d+″)?\/km/g,'<strong>$&</strong>');
          return `<article><b>${esc(t.name)}</b> <small>${esc(info.join(' · '))}</small><div>${detail}</div></article>`;
        }).join('')}</section>`:''}
      <p class="muted">Pour remplir le tableau, crée un modèle dans la bibliothèque et coche cette préparation. Clique sur les séances pour les choisir ou les retirer. Les boutons − et + ajustent le nombre par type. ${b.goal?'Allures indicatives calculées selon l’objectif du profil. Les allures indiquées dans la sélection sont reprises dans le planning.':''}</p>
      ${n>7?'<p>Plusieurs séances seront programmées le même jour. Vérifie les horaires.</p>':''}</div>`;
  }
  function page(){
    return `<section class="panel board-panel">
      <div class="heading"><h1>Semaines types</h1>
      <label>Préparation<select id="board-select">${boards.map(b=>`<option value="${b.id}" ${selected===b.id?'selected':''}>${b.name}</option>`).join('')}</select></label></div>
      <div id="board-view">${table(get(selected))}</div>
      <div class="actions" data-week-id="${selected}">
        <button class="dark" data-week-action="plan">Programmer ma sélection</button>
        <button data-week-action="edit">Enregistrer une semaine personnalisée</button>
        <button data-board-library="${selected}">Voir ces séances dans la bibliothèque</button></div></section>`;
  }
  document.addEventListener('change',e=>{
    if(e.target.id!=='board-select')return;
    selected=e.target.value;
    render();
  });
  document.addEventListener('click',e=>{
    const action=e.target.closest('[data-memo]')?.dataset.memo;
    if(action && data){
      const board=e.target.closest('[data-board]');
      const id=board.dataset.board;
      const editor=board.querySelector('.board-memo-edit');
      const field=editor.querySelector('textarea');
      if(action==='default'){
        field.value=descriptions[id];
        field.focus();
        return;
      }
      if(action==='save'){
        const value=field.value.trim() || descriptions[id];
        (data.boardDescriptions??={})[id]=value;
        board.querySelector('[data-memo-text]').textContent=' · '+value;
        void save();
      }
      field.value=data.boardDescriptions?.[id] ?? descriptions[id];
      editor.hidden=action!=='edit';
      board.querySelector('.board-memo').hidden=!editor.hidden;
      if(editor.hidden)board.querySelector('[data-memo="edit"]').focus();
      else field.focus();
      return;
    }
    const button=e.target.closest('[data-choice],[data-adjust],[data-reset-board]');
    if(!button || !data)return;
    const root=button.closest('[data-board]');
    const b=get(root.dataset.board,contexts.get(root) || data.profile);
    const saved=data.boardPicks??={};
    const config=saved[b.id]??={};
    if(button.hasAttribute('data-reset-board')) delete saved[b.id];
    else{
      const c=columns(b).find(c=>c.key===button.closest('[data-column]').dataset.column);
      const ids=[...picks(b,c)];
      const i=Number(button.dataset.choice);
      if(button.dataset.adjust==='-1')ids.pop();
      else if(ids.includes(i)) ids.splice(ids.lastIndexOf(i),1);
      else {
        if(ids.length>=7 || model(b).rows.length>=21){
          alert('Maximum 7 séances par type et 21 par semaine.');
          return;
        }
        const available=c.choices.findIndex((_,j)=>!ids.includes(j));
        ids.push(Number.isInteger(i)?i:c.key==='ef' || available<0?0:available);
      }
      config[c.key]=ids.map(i=>c.choices[i].id);
    }
    const parent=root.parentElement;
    const offset=root.querySelector('.scroll').scrollLeft;
    const caption=root.querySelector('.board-caption');
    root.outerHTML=table(b);
    parent.querySelector('.board-caption').replaceWith(caption);
    contexts.set(parent.querySelector('.board'),b.profile);
    parent.querySelector('.board .scroll').scrollLeft=offset;
    if(button.dataset.adjust)parent.querySelector(`[data-column="${button.closest('[data-column]').dataset.column}"] [data-adjust="${button.dataset.adjust}"]`)?.focus({preventScroll:true});
    void save();
  });
  const contexts=new WeakMap();
  return {boards,adapt,model,get,page,table,contexts};
})();
