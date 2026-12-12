const count=(n,s,p)=>n+' '+(n===1?s:p),pct=n=>n.toLocaleString('pt-BR')+'%'
const $=s=>document.querySelector(s),main=$('main'),dlg=$('dialog'),day=86400000
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const icon=n=>n?'<i data-lucide="'+n+'"></i>':'',btn=(t,f,i='',c='')=>`<button type="button" class="${c}" data-action="${esc(f)}">${icon(i)}${t}</button>`,opts=(a,v)=>a.map(x=>`<option ${x===v?'selected':''}>${esc(x)}</option>`).join('')
const date=(t,short=false)=>new Date(t).toLocaleString('pt-BR',short?{day:'2-digit',month:'2-digit'}:{dateStyle:'short',timeStyle:'short'})
const fail=m=>{throw Error(m)},types=['Obrigatório','Sem duplicidade','Número','Inteiro','Data ISO','E-mail','Valores permitidos','Intervalo'],levels=['Falha','Atenção']
let sources=[],page=0,filter=-1,selected=-1
const num=v=>/^[+-]?\d+(?:[.,]\d+)?$/.test(v)?Number(v.replace(',','.')):NaN
function parse(text){
 text=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')
 if(/[\0�]/.test(text))fail('Use um arquivo CSV em UTF-8.')
 let offset=0,line=1,headerLine=1,head,rows=[],sep=Papa.parse(text.split('\n').find(x=>x.trim())||'',{delimitersToGuess:[',',';','\t','|']}).meta.delimiter
 Papa.parse(text,{delimiter:sep,newline:'\n',step:r=>{
 let n=line,raw=text.slice(offset,r.meta.cursor);offset=r.meta.cursor;line+=(raw.match(/\n/g)||[]).length
 if(r.errors.length)fail('Linha '+n+': verifique as aspas e o formato CSV.')
 if(!raw.trim())return
 if(!head){headerLine=n;head=r.data.map(v=>v.trim());if(head.includes('')||new Set(head).size!==head.length)fail('Cabeçalho vazio ou repetido na linha '+n)}
 else rows.push({n,a:r.data})
 }})
 if(!rows.length)fail('Inclua cabeçalho e ao menos um registro.')
 return {head,rows,headerLine}
}
function run(s,text,file,time=Date.now()){
 const {head,rows,headerLine}=parse(text),prev=s.runs[0],errors=[],rules=[['Estrutura','Colunas','','Falha'],...s.rules]
 const expected=s.cols,missing=expected.filter(c=>!head.includes(c)),extra=head.filter(c=>!expected.includes(c))
 function add(i,n,c,v,msg){errors.push({i,n,c,v,msg,level:rules[i][3]})}
 for(const c of missing)add(0,headerLine,c,'','Coluna ausente')
 for(const c of extra)add(0,headerLine,c,'','Coluna inesperada')
 for(const r of rows)if(r.a.length!==head.length)add(0,r.n,head[r.a.length]||'#'+(head.length+1),r.a[head.length]??'',r.a.length+' campos, esperados '+head.length)
 s.rules.forEach(([c,t,p],j)=>{
 let k=head.indexOf(c),i=j+1
 if(k<0){add(i,headerLine,c,'','Coluna ausente');return}
 let values=p.split('|').map(x=>x.trim()),seen=new Map()
 for(const {a,n} of rows){
 let v=(a[k]??'').trim(),bad=false
 if(!v)bad=t===types[0]
 else switch(t){
 case types[1]:if(seen.has(v)){let first=seen.get(v);if(first)add(i,first,c,v,'Valor repetido');seen.set(v,0);bad=true}else seen.set(v,n);break
 case types[2]:bad=!Number.isFinite(num(v));break
 case types[3]:bad=!/^[+-]?\d+$/.test(v);break
 case types[4]:bad=!/^\d{4}-\d\d-\d\d$/.test(v)||isNaN(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v;break
 case types[5]:bad=!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v);break
 case types[6]:bad=!values.includes(v);break
 case types[7]:bad=!(num(v)>=num(values[0])&&num(v)<=num(values[1]))
 }
 if(bad)add(i,n,c,v,['Preenchimento obrigatório','Valor repetido','Esperado número','Esperado inteiro','Use AAAA-MM-DD','E-mail inválido','Permitidos: '+p,'Intervalo: '+p][types.indexOf(t)])
 }
 })
 const score=errors.some(e=>e.n===headerLine)?0:Math.round(1000*(1-new Set(errors.map(e=>e.n)).size/rows.length))/10
 return {id:crypto.randomUUID(),file,time,headerLine,head,rows,rules,errors,score,key:s.key}
}
function compare(a,b){
 if(!b)return null
 const valid=r=>{let k=r.head.indexOf(a.key),ids=r.rows.map(x=>x.a[k]?.trim());return ids.every(Boolean)&&new Set(ids).size===ids.length}
 let keyed=a.key&&valid(a)&&valid(b),changes=[],added=0
 function index(r){
 let ids=new Map([[r.headerLine,'header']]),map=new Map()
 r.rows.forEach(({n,a:cells},i)=>{let id=keyed?cells[r.head.indexOf(a.key)].trim():String(i+1);ids.set(n,id);map.set(id,cells)})
 let issues=new Map(r.errors.map(e=>[JSON.stringify([e.n===r.headerLine,ids.get(e.n),e.c,r.rules[e.i],e.msg]),e]))
 return {map,issues}
 }
 let x=index(a),y=index(b)
 for(let [id,row] of x.map){
 let old=y.map.get(id);if(!old){added++;continue}
 a.head.forEach((c,k)=>{let j=b.head.indexOf(c);if(j>=0&&row[k]!==old[j])changes.push({id,c,antes:old[j],depois:row[k]})})
 }
 const diff=(x,y)=>[...x.issues].filter(([k])=>!y.issues.has(k)).map(([,e])=>e)
 return {base:b.file,metodo:keyed?'Chave '+a.key:'Posição da linha (chave ausente ou repetida)',saldo:a.rows.length-b.rows.length,adicionados:added,removidos:b.rows.length-x.map.size+added,colunasNovas:a.head.filter(c=>!b.head.includes(c)),colunasRemovidas:b.head.filter(c=>!a.head.includes(c)),alteracoes:changes,novos:diff(x,y),resolvidos:diff(y,x)}
}
const demo=[
 ['Pedidos de venda','ERP comercial','Marina Costa',1,'valor','status','Pago|Aberto',[10,7,9,5,6,3,2]],
 ['Cadastro de clientes','CRM','Lucas Alves',7,'idade','plano','Pro|Base',[12,9,6,7,5,6,4]],
 ['Estoque central','Depósito SP','Ana Reis',1,'quantidade','setor','Sul|Norte',[9,12,6,4,5,2,0]]]
function sample(i,bad,version){
 let d=demo[i],data=[['id',d[4],d[5],'email','data']]
 for(let j=1;j<=50+version;j++){
 let a=['A'+j,String(j+version),d[6].split('|')[j%2],'contato'+j+'@example.org','2026-10-15']
 if(j<=bad){let k=(j+i)%6;a[[1,2,3,4,1,3][k]]=['-8','Outro','','2026-02-31','abc','invalido'][k]}
 data.push(a)}
 if(bad>=8)data[8][0]=data[7][0]
 return Papa.unparse(data,{delimiter:';'})
}
function seed(){return demo.map(([name,origin,owner,freq,v,c,p,list],i)=>{
 let s={name,origin,owner,freq,created:Date.now()-60*day,key:'id',cols:['id',v,c,'email','data'],rules:[['id',0],['id',1],[v,7,'0|200'],[c,6,p,1],['email',0],['email',5,'',1],['data',4]].map(([c,t,p='',l=0])=>[c,types[t],p,levels[l]]),runs:[]}
 list.forEach((b,j)=>s.runs.unshift(run(s,sample(i,b,j),'lote_0'+(j+1)+'.csv',Date.now()-((6-j)*freq+[.1,8, .4][i])*day)))
 return s})}
const pages=['Visão geral','Conjuntos','Regras','Histórico'],icons=['layout-dashboard','database','sliders-horizontal','history'],symbols=['shopping-bag','users','boxes','database']
function refresh(){if(document.body.classList.contains('inside')){
 const png=new Set([...icons,...symbols,'user-round','rows-3','circle-user-round','log-out','chart-no-axes-column'])
 document.querySelectorAll('i[data-lucide]').forEach(el=>{
 const n=el.dataset.lucide
 if(png.has(n))el.outerHTML='<img alt="" class="png" src="icons/'+n+'.png">'
 })
 }
 lucide.createIcons()}
const pick=(v,f,all=true)=>`<select aria-label="Conjunto" data-onchange="${esc(f)}">${all?'<option value="-1">Todos os conjuntos</option>':''}${sources.map((s,i)=>`<option value="${i}" ${i===v?'selected':''}>${esc(s.name)}</option>`).join('')}</select>`
function late(s){return Date.now()-(s.runs[0]?.time??s.created)>s.freq*day}
function cards(){return '<div class=grid>'+sources.map((s,i)=>{
 if(page===0&&filter>=0&&filter!==i)return ""
 let r=s.runs[0]
 return `<article class=card><div class=row><span class="square s${i%3}">${icon(symbols[i]||symbols[3])}</span><span class="tag ${late(s)?'warn':r?'ok':''}">${late(s)?'Atualização atrasada':r?'Em dia':'Aguardando CSV'}</span></div><div><h3>${esc(s.name)}</h3><small>${esc(s.origin)} · ${esc(s.owner)}</small></div>
 ${page===2?`<b>${count(s.rules.length,'regra','regras')}</b>`+s.rules.map(([c,t,p,l])=>`<div><span class="tag ${l===levels[0]?'bad':'warn'}">${esc(c)}</span> ${t} ${esc(p)}</div>`).join(''):`<div class=row><strong>${r?pct(r.score):'—'}</strong><small>${r?count(r.errors.length,'ocorrência','ocorrências'):'Sem execuções'}</small></div><small>${r?date(r.time)+' · ':''}${s.freq==1?'Diário':'A cada '+s.freq+' dias'}</small>`}
 <div class=row>${page===0&&r?btn('Ver resultado','result('+i+',0)','arrow-up-right','link'):btn('Editar','edit('+i+')','pencil','link')}${page===2?btn('Editar regras','edit('+i+')','settings-2'):btn('Importar','upload('+i+')','upload')}</div></article>`}).join('')+'</div>'}
function dashboard(){
 let set=sources.filter((s,i)=>filter<0||filter===i),runs=set.flatMap(s=>s.runs.slice(0,7)),freq=new Map(),trend=[]
 for(let j=6;j>=0;j--){let a=set.map(s=>s.runs[j]).filter(Boolean);if(a.length)trend.push(Math.round(a.reduce((n,r)=>n+r.score,0)*10/a.length)/10)}
 for(let r of runs)for(let e of r.errors){let t=r.rules[e.i][1];freq.set(t,(freq.get(t)||0)+1)}
 let rank=[...freq].sort((a,b)=>b[1]-a[1]).slice(0,5),delta=+(trend.at(-1)-trend.at(-2)).toFixed(1)
 let min=Math.max(0,Math.floor((Math.min(...trend,95)-2)/10)*10)
 let points=trend.map((v,i)=>[47+i*524/Math.max(1,trend.length-1),14+(100-v)*121/(100-min)])
 let path=points.map(p=>p.join(',')).join(' L')
 return `<div class=split><article class=hero><div class=row><h3>Índice de qualidade</h3>${pick(filter,'go(0,+this.value)')}</div><div class=line><strong>${trend.length?pct(trend.at(-1)):'—'}</strong>${isFinite(delta)?'<span class=tag>'+(delta>0?'+':'')+delta.toLocaleString('pt-BR')+' p.p.</span>':''}</div><small>Média de linhas sem ocorrências · últimas 7 versões por base</small>
 <svg class=chart viewBox="0 0 600 170" role=img aria-label="Evolução em porcentagem: ${trend}"><defs><linearGradient id=g x2="0" y2="1"><stop stop-color="#a9e2e8" stop-opacity=".4"/><stop offset="1" stop-color="#a9e2e8" stop-opacity="0"/></linearGradient></defs>
 ${[0,1,2,3].map(i=>`<path d="M47 ${14+i*40.33}H580" stroke="#ffffff35" stroke-dasharray="4 5"/><text fill="#f6dce5" y="${18+i*40.33}" font-size="13">${Math.round(100-i*(100-min)/3)}%</text>`).join('')}
 ${path?`<path d="M${path} L${points.at(-1)[0]},136 H47Z" fill="url(#g)"/><path d="M${path}" fill="none" stroke="#a9e2e8" stroke-width="3.5" stroke-linejoin="round"/>`:''}
 ${points.map(([x,y],i)=>`<circle cx="${x}" cy="${y}" r="5" fill="#521c32" stroke="#a9e2e8" stroke-width="3"><title>${trend[i]}%</title></circle><text x="${x}" y="162" fill="white" font-size="13" text-anchor="middle">${i===trend.length-1?'Atual':'−'+(trend.length-i-1)}</text>`).join('')}</svg></article>
 <article><div class=row><h2>Falhas frequentes</h2>${icon('chart-no-axes-column')}</div><p>Ocorrências em ${count(runs.length,'execução','execuções')}</p><div class=ranks>${rank.map(([t,n],i)=>`<div class=rank><div class=row>${t}<b class=mono>${n}</b></div><div class=bar><div style="width:${100*n/rank[0][1]}%;background:${['#76233f','#a03c60','#c16a87','#418995','#78bac4'][i]}"></div></div></div>`).join('')||'Nenhuma ocorrência'}</div></article></div>
 <div class="row section"><div class=line><h2>Conjuntos monitorados</h2><span class="tag warn">${sources.filter(late).length} em atraso</span></div>${btn('Gerenciar conjuntos','go(1)','arrow-right','link')}</div>${cards()}`}
function historyView(){
 let a=sources.flatMap((s,i)=>filter<0||i===filter?s.runs.map((r,j)=>({s,i,r,j})):[]).sort((a,b)=>b.r.time-a.r.time)
 return '<div class="row section">'+pick(filter,'go(3,+this.value)')+'</div>'+grid(a.map(({s,i,r,j})=>`<article class=card><div class=row><span class="square s${i%3}">${icon('history')}</span><span class="tag ${r.errors.length?'bad':'ok'}">${count(r.errors.length,'ocorrência','ocorrências')}</span></div><small>${date(r.time)} · ${esc(r.file)}</small><h3>${esc(s.name)}</h3><div class=row><strong>${pct(r.score)}</strong><span>${count(r.rows.length,'linha','linhas')}</span></div>${btn('Abrir resultado','result('+i+','+j+')','arrow-up-right','primary')}</article>`))}
function modal(title,html){
 dlg.innerHTML='<div class=row><h2>'+esc(title)+'</h2>'+btn('Fechar','dlg.close()','x','link')+'</div><hr><div class=stack>'+html+'</div><p id=msg role=alert></p>'
 if(!dlg.open)dlg.showModal();dlg.scrollTop=0;refresh()
}
function error(e){$('#msg').textContent=e.message;$('#msg').scrollIntoView()}
const input=(label,id,v='',type='text')=>`<label>${label}<input id="${id}" type="${type}" value="${esc(v)}"></label>`
function edit(i){
 let s=sources[i]||{cols:[],freq:1,rules:[]}
 modal(i<0?'Novo conjunto':'Editar conjunto',input('Nome','name',s.name)+'<div class=two>'+input('Origem','origin',s.origin)+input('Responsável','owner',s.owner)+'</div>'+input('Atualizar a cada (dias)','freq',s.freq,'number')+input('Colunas esperadas, separadas por vírgula','cols',s.cols.join(', '))+input('Chave opcional de comparação (ativa verificação de duplicidade)','key',s.key)+'<h3>Regras</h3><small>O cabeçalho e o tamanho das linhas são sempre verificados. Campos vazios só falham na regra Obrigatório.</small><div id=rules></div>'+btn('Adicionar regra','addRule()','plus')+btn('Salvar conjunto','commit('+i+')','check','primary'))
 s.rules.forEach(addRule)
}
function addRule([c='',t=types[0],p='',l='Falha']=[]){
 let div=document.createElement('div');div.className='rule line'
 div.innerHTML=`<label>Coluna<input value="${esc(c)}"></label><label>Regra<select data-onchange="parameter(this)">${opts(types,t)}</select></label><label>Nível<select>${opts(levels,l)}</select></label>${btn('Excluir','this.parentElement.remove()','','link')}<label><span></span><input value="${esc(p)}"></label>`
 $('#rules').append(div);parameter(div.querySelector('select'))
}
function parameter(el){let l=el.closest('.rule').lastElementChild;l.hidden=el.selectedIndex<6;l.firstChild.textContent=el.selectedIndex===6?'Valores (A|B|C)':'Mínimo|máximo'}
async function commit(i){try{
 let s={id:crypto.randomUUID(),runs:[],created:Date.now(),...sources[i]}
 for(let k of ['name','origin','owner','freq','cols','key']){s[k]=$('#'+k).value.trim();if(!s[k]&&k!=='key')fail('Preencha os campos do cadastro.')}
 if(sources.some((a,j)=>j!==i&&a.name.toLowerCase()===s.name.toLowerCase()))fail('Nome já cadastrado.')
 if(s.name.length>140||s.origin.length>160||s.owner.length>140)fail('Respeite os limites: nome até 140, origem até 160 e responsável até 140 caracteres.')
 s.freq=+s.freq;if(!Number.isSafeInteger(s.freq)||s.freq<1||s.freq>3650)fail('Use um intervalo inteiro entre 1 e 3.650 dias.')
 s.cols=s.cols.split(',').map(x=>x.trim())
 if(s.cols.length>200||s.cols.some(c=>!c||c.length>160)||new Set(s.cols).size!==s.cols.length||s.key&&!s.cols.includes(s.key))fail('Use até 200 colunas, com nomes de até 160 caracteres, sem repetição, e confira a chave.')
 s.rules=[...dlg.querySelectorAll('.rule')].map(d=>{
 let [c,t,l,p]=[...d.querySelectorAll('input,select')].map(e=>e.value.trim())
 if(!s.cols.includes(c))fail('Coluna da regra não cadastrada: '+c)
 let a=p.split('|').map(v=>v.trim())
 if(p.length>500)fail('O parâmetro da regra pode ter até 500 caracteres.')
 if(t===types[6]&&a.includes(''))fail('Separe os valores com |.')
 if(t===types[7]&&(a.length!==2||!(num(a[0])<=num(a[1]))))fail('Informe mínimo|máximo, por exemplo 0|100.')
 return [c,t,types.indexOf(t)>=6?p:'',l]})
 if(new Set(s.rules.map(a=>JSON.stringify(a.slice(0,3)))).size!==s.rules.length)fail('Regra repetida.')
 if(s.key&&!s.rules.some(r=>r[0]===s.key&&r[1]===types[1]))s.rules.push([s.key,types[1],'','Falha'])
 if(s.rules.length>250)fail('Cada conjunto aceita até 250 regras.')
 let next=sources.slice();next[i<0?next.length:i]=s;await save(next);go(page===2?2:1)
 }catch(e){error(e)}}
function download(name,text){
 let a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type:name.endsWith('csv')?'text/csv;charset=utf-8':'application/json'}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
async function quick(i,b){
 try{
 let s=sources[i],r=run(s,sample(i,b?12:0,b?7:8),b?'lote-com-erros.csv':'lote-corrigido.csv'),next=sources.slice()
 next[i]={...s,runs:[r,...s.runs]};await save(next);go(3,i);result(i,0)
 }catch(e){error(e)}
}
function upload(i=filter<0?0:filter){
 let s=sources[i]
 modal('Importar CSV','<label>Conjunto de dados'+pick(i,'upload(+this.value)',false)+'</label><p>Colunas esperadas · '+esc(s.cols.join(', '))+'</p><label class=drop>Selecione um CSV em UTF-8 (até 2 MB)<input type=file id=file accept=".csv"></label><small>Separadores aceitos: vírgula, ponto e vírgula, tabulação ou |. Cada validação cria uma versão no histórico da conta.</small>'+btn('Validar e salvar','ingest('+i+')','scan-line','primary')+'<hr><h3>Arquivos disponíveis</h3><div class=line>'+btn('Modelo CSV','model('+i+')','download')+(account==='demo'&&i<3?btn('Com erros','example('+i+',1)','download')+btn('Corrigido','example('+i+',0)','download'):'')+'</div>'+(account==='demo'&&i<3?'<hr><h3>Validação rápida</h3><p>Cada validação cria uma nova versão nesta demonstração.</p><div class=line>'+btn('Validar lote com erros','quick('+i+',1)','file-warning')+btn('Validar corrigido','quick('+i+',0)','file-check','primary')+'</div>':''))
}
function model(i){download('modelo.csv','\uFEFF'+Papa.unparse([sources[i].cols],{delimiter:';',escapeFormulae:true}))}
function example(i,b){download(b?'problemas.csv':'corrigido.csv','\uFEFF'+sample(i,b?12:0,b?7:8))}
async function ingest(i){
 let f=$('#file').files[0],button=dlg.querySelector('.primary')
 try{
 if(!f||!f.name.toLowerCase().endsWith('.csv')||f.size>2000000)fail('Selecione um arquivo .csv de até 2 MB.')
 button.disabled=true
 let s=sources[i],r=run(s,await f.text(),f.name),next=sources.slice()
 next[i]={...s,runs:[r,...s.runs]};await save(next);go(3,i);result(i,0)
 }catch(e){error(e)}finally{button.disabled=false}
}
function issues(a){return !a.length?"":"<div class=tiles>"+a.slice(0,100).map(e=>`<div class=issue><b>Linha ${e.n} · ${esc(e.c)}</b> · ${esc(e.msg)}<br><code>${esc(e.v||'(vazio)')}</code></div>`).join('')+(a.length>100?'<p>Primeiros 100. Baixe o relatório para ver todos.</p>':'')+'</div>'}
function result(i,j,baseIndex=j+1){
 let s=sources[i],r=s.runs[j],b=s.runs[baseIndex],d=compare(r,b)
 modal(s.name,`<p>${esc(r.file)} · ${date(r.time)}</p><div class=row><strong>${pct(r.score)}</strong><b>${count(r.rows.length,'linha','linhas')}</b><span class="tag ${r.errors.length?'bad':'ok'}">${count(r.errors.length,'ocorrência','ocorrências')}</span></div><small>Linhas sem ocorrências ÷ total de linhas. Divergência no cabeçalho zera a nota.</small>
 <div class=line>${btn('Erros CSV','exportRun('+i+','+j+',true)','download')}${btn('Relatório JSON','exportRun('+i+','+j+',false,'+baseIndex+')','file-text','primary')}</div>
 <div class=line>${btn('Nova importação','upload('+i+')','upload')}${btn('Ver histórico','go(3,'+i+')','history')}</div><h3>Comparação</h3>${d?`<div class=issue>Base de comparação · ${esc(b.file)} · ${date(b.time)}<p>${esc(d.metodo)}</p>${b.rows.length} → ${count(r.rows.length,'linha','linhas')} · ${count(d.adicionados,'incluída','incluídas')} · ${count(d.removidos,'removida','removidas')}
 <p>Colunas incluídas: ${esc(d.colunasNovas.join(', ')||'—')}<br>Removidas: ${esc(d.colunasRemovidas.join(', ')||'—')}</p>
 <details><summary>${count(d.alteracoes.length,'campo alterado','campos alterados')}</summary><div class="tiles changes">${d.alteracoes.slice(0,100).map(x=>'<p>'+esc(x.id)+' · '+esc(x.c)+': '+esc(x.antes)+' → '+esc(x.depois)+'</p>').join('')}</div>${d.alteracoes.length>100?'Exibindo 100. Consulte o JSON para todas as alterações.':''}</details>
 <details><summary>${count(d.novos.length,'novo problema','novos problemas')}</summary>${issues(d.novos)}</details><details><summary>${count(d.resolvidos.length,'problema resolvido','problemas resolvidos')}</summary>${issues(d.resolvidos)}</details></div>`:'<p>Primeira execução. A próxima será comparada a esta.</p>'}
 <h3>Resultado por regra</h3><div class=tiles>${r.rules.map(([c,t,p,l],k)=>{let a=r.errors.filter(e=>e.i===k);return `<details><summary>${esc(c)} · ${t} ${esc(p)} <span class="tag ${a.length?l==='Falha'?'bad':'warn':'ok'}">${a.length?l+' · '+a.length:'Aprovado'}</span></summary>${issues(a)||'Sem ocorrências'}</details>`}).join('')}</div>`)
}
function exportRun(i,j,csv,baseIndex=j+1,source=sources[i]){
 let s=source,r=s.runs[j],d=compare(r,s.runs[baseIndex]),map=new Map(r.rows.map(x=>[x.n,x.a]))
 if(csv)download('erros.csv','\uFEFF'+Papa.unparse([['Linha','Coluna','Valor','Regra','Nível','Problema','Registro original (JSON)'],...r.errors.map(e=>[e.n,e.c,e.v||'',r.rules[e.i][1],e.level,e.msg,JSON.stringify(map.get(e.n)||r.head)])],{delimiter:';',escapeFormulae:true}))
 else download('relatorio.json',JSON.stringify({conjunto:s.name,arquivo:r.file,data:new Date(r.time),pontuacao:r.score,linhas:r.rows.length,colunas:r.head,regras:r.rules.map(([coluna,tipo,parametro,nivel],k)=>{let erros=r.errors.filter(e=>e.i===k);return {coluna,tipo,parametro,resultado:erros.length?nivel:'Aprovado',erros}}),comparacao:d},null,2))
}
