const brand='<img src="./aferia.png" alt="Aferia">',foot=$('footer'),header=$('header')
const apiBase='https://aferia-api.aresta-mobilidade.workers.dev'
const maxDatasets=60,maxRuns=800,maxRows=500000,maxWorkspaceBytes=50*1024*1024,maxCompressedWorkspaceBytes=20*1024*1024
let account=null,workspaceRevision=0
async function api(path,init={}){
 const headers=new Headers(init.headers||{})
 if(typeof init.body==='string'&&!headers.has('Content-Type'))headers.set('Content-Type','application/json')
 const response=await fetch(apiBase+path,{...init,headers,credentials:'include'})
 const data=await response.json().catch(()=>({}))
 if(!response.ok)throw Error(data.error||'Não foi possível concluir a solicitação. Tente novamente.')
 return {data,response}
}
async function save(next){
 if(account==='demo'){sources=next;return}
 if(!account)throw Error('Entre na sua conta para salvar as alterações.')
 const runCount=next.reduce((n,s)=>n+s.runs.length,0),rowCount=next.reduce((n,s)=>n+s.runs.reduce((m,r)=>m+r.rows.length,0),0)
 if(next.length>maxDatasets)throw Error('Cada conta aceita até 60 conjuntos.')
 if(runCount>maxRuns)throw Error('O histórico da conta aceita até 800 versões.')
 if(rowCount>maxRows)throw Error('O histórico da conta aceita até 500 mil linhas.')
 let body=JSON.stringify(next),type='application/json'
 if(new TextEncoder().encode(body).byteLength>maxWorkspaceBytes)throw Error('O espaço de trabalho excede 50 MB descompactados.')
 if('CompressionStream'in window){body=await new Response(new Blob([body]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();if(body.byteLength>maxCompressedWorkspaceBytes)throw Error('O histórico compactado excede 20 MB. Exporte versões antigas antes de salvar.');type='application/gzip'}
 const {data}=await api('/api/workspace',{method:'PUT',headers:{'Content-Type':type,'If-Match':String(workspaceRevision)},body})
 workspaceRevision=Number(data.revision)||workspaceRevision+1
 sources=next
}
async function loadWorkspace(){
 const {data,response}=await api('/api/workspace')
 workspaceRevision=Number(data.revision||response.headers.get('ETag')?.replaceAll('"',''))||0
 return Array.isArray(data)?data:Array.isArray(data.sources)?data.sources:[]
}
function runAction(action,el,event){
 if(action==='this.parentElement.remove()'){el.parentElement.remove();return}
 if(action==='dlg.close()'){dlg.close();return}
 if(action==="header.classList.toggle('menuOpen')"){header.classList.toggle('menuOpen');return}
 if(action==="document.body.classList.toggle('expanded')"){document.body.classList.toggle('expanded');return}
 if(action==='filter=+this.value;showIssues()'){filter=+el.value;showIssues();return}
 const m=action.match(/^([\w$]+)\((.*)\)$/s)
 if(!m)return
 const args=m[2]?m[2].split(',').map(v=>{
  v=v.trim()
  if(v==='event')return event
  if(v==='this')return el
  if(v==='+this.value')return +el.value
  if(v==='this.value')return el.value
  if(v==='true')return true
  if(v==='false')return false
  if(/^['"].*['"]$/.test(v))return v.slice(1,-1)
  if(v!==''&&Number.isFinite(Number(v)))return Number(v)
  return undefined
 }):[]
 const fn=window[m[1]]
 if(typeof fn==='function')fn(...args)
}
document.addEventListener('click',e=>{const el=e.target.closest('[data-action]');if(el)runAction(el.dataset.action,el,e)})
document.addEventListener('change',e=>{const el=e.target.closest('[data-onchange]');if(el)runAction(el.dataset.onchange,el,e)})
document.addEventListener('input',e=>{const el=e.target.closest('[data-oninput]');if(el)runAction(el.dataset.oninput,el,e)})
document.addEventListener('submit',e=>{const el=e.target.closest('[data-submit]');if(el){e.preventDefault();runAction(el.dataset.submit,el,e)}})
function artwork(){
 let lines=''
 for(let i=0;i<61;i++){
 let d=''
 for(let j=0;j<=180;j++){
 let t=j*Math.PI/90,r=6+i*3.72,s=r/230
 let x=260+r*(.83+.07*Math.cos(3*t+1))*Math.cos(t)+27*Math.sin(2*t+.4)*s+32*(1-s)
 let y=255+r*(1+.05*Math.cos(t*4))*Math.sin(t)+30*s*Math.cos(t)-37*(1-s)
 d+=(j?'L':'M')+x.toFixed(1)+' '+y.toFixed(1)
 }
 lines+='<path d="'+d+'Z"/>'
 }
 return `<svg viewBox="0 0 520 520" class=print aria-hidden=true><defs><linearGradient id=ink x1="0" y1="0" x2=".9" y2=".5"><stop stop-color="#bd5279"/><stop offset=".57" stop-color="#541831"/><stop offset="1" stop-color="#84234b"/></linearGradient><g id=lines transform="rotate(22 260 260)" fill="none" stroke-width="2.1">${lines}</g><clipPath id=scan><rect y="224" width="520" height="46"/></clipPath></defs><use href="#lines" stroke="url(#ink)"/><use href="#lines" stroke="#269bad" stroke-width="3" clip-path="url(#scan)"/><path d="M12 248H508" stroke="#249aac"/><circle cx="345" cy="248" r="8" fill="white" stroke="#208994" stroke-width="4"/></svg>`
}
const art=artwork()
let caseIndex=0
function landing(){
 account=null;workspaceRevision=0;sources=[];dlg.close();dlg.innerHTML='';document.body.className='public studio'
 header.className=''
 header.innerHTML='<nav>'+brand+'<div class="line push" id="links">'+['Recursos','Como funciona','Privacidade','Dúvidas'].map((n,i)=>btn(n,'jump('+i+')')).join('')+'</div>'+btn('Entrar','login()','log-in','primary')+btn('Menu',"header.classList.toggle('menuOpen')",'menu','hamb')+'</nav>'
 main.innerHTML=`<section class=cover><div class=pitch><div class=eyebrow>QUALIDADE DE DADOS</div><h1>Cada versão <br>tem uma <br><em>assinatura.</em></h1><p>Descubra o que mudou no seu CSV, encontre erros e acompanhe a qualidade dos dados a cada nova entrega.</p>
 <div class=line>${btn('Acessar plataforma','login()','arrow-up-right','primary')}${btn('Explorar painel','enterDemo()','play')}</div><small class=line>${icon('shield-check')} Seus dados acompanham sua conta.</small></div>
 <div class=visual><img class=plates src="versoes.webp" alt="Camadas de vidro vinho e azul com a impressão digital da Aferia" fetchpriority=high><div class=proof><span class=prooficon>${icon('fingerprint')}</span><div><small>Pedidos de venda</small><b>96,4% <span>de qualidade</span></b></div><svg viewBox="0 0 76 38" aria-hidden=true><path d="M3 33L14 24L25 26L38 15L50 18L72 5" fill="none" stroke="#08765b" stroke-width="2.5" stroke-linecap="round"/><circle cx="72" cy="5" r="3.5" fill="#08765b"/></svg></div></div></section>
 <section class=features>${[['scan-line','Validação por regra','Localize a linha e a coluna do erro.'],['git-compare','Comparação de versões','Veja o que mudou entre dois lotes.'],['chart-no-axes-combined','Evolução da qualidade','Acompanhe tendências e atrasos.']].map(([i,t,p],k)=>`<button data-action="jump(${[1,4,0][k]})"><span class="square s${k}">${icon(i)}</span><span><b>${t}</b><small>${p}</small></span></button>`).join('')}</section><p id=notice role=alert></p>`
 main.insertAdjacentHTML('beforeend',showcase())
 previewLot(0,false);scrollTo(0,0)
}
function jump(i){
 header.classList.remove('menuOpen')
 document.getElementById(['recursos','fluxo','privacidade','duvidas','exemplo'][i]).scrollIntoView({behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'})
}
function showcase(){
 return `<div class=story>
 <section id=exemplo class=lab><div class=labintro><div class=eyebrow>COMPARAÇÃO DE LOTES</div><h2>O que mudou <br>no <em>novo lote?</em></h2><p>Escolha uma base e veja onde a validação encontrou problemas. Depois, compare o resultado com o arquivo corrigido.</p><div class=choices>${['Pedidos de venda','Cadastro de clientes','Estoque central'].map((n,i)=>btn(n,'previewLot('+i+',false)',symbols[i])).join('')}</div></div><div id=sheet aria-live=polite></div></section>
 <section id=fluxo class=block><div class=eyebrow>COMO FUNCIONA</div><h2>Da primeira regra à <em>próxima entrega.</em></h2>
 <div class=steps>${[['database','Cadastre a origem','Informe quem entrega a base, quando ela deve chegar e qual coluna identifica cada registro.'],['sliders-horizontal','Defina as regras','Escolha campos obrigatórios, tipos, intervalos e valores permitidos. Classifique cada desvio como atenção ou falha.'],['file-up','Valide o CSV','Importe o arquivo e abra cada ocorrência para conferir a linha, a coluna e o valor recebido.'],['git-compare','Confira a nova versão','Após corrigir o arquivo na origem, importe outra vez e veja quais problemas foram resolvidos.']].map(([ic,t,p],i)=>`<div><div class=row><span class=square>${icon(ic)}</span><code>0${i+1}</code></div><h3>${t}</h3><p>${p}</p></div>`).join('')}</div></section>
 <section class=block id=recursos><div class=eyebrow>POR DENTRO DA AFERIA</div><h2>Uma visão da base. <br><em>Outra de cada detalhe.</em></h2>
 <div class=mosaic><div class=wine><div class=line>${icon('chart-no-axes-combined')} HISTÓRICO DE QUALIDADE</div><h3>O problema voltou?</h3><p>Compare as últimas sete versões e descubra se uma queda na qualidade é pontual ou recorrente.</p>
 <div class=charthead><strong>98%</strong><span>+4 p.p. na última versão</span></div>
 <svg class=spark viewBox="0 0 480 206" role=img aria-label="Qualidade das sete versões: 76%, 82%, 79%, 88%, 90%, 94% e 98%"><defs><linearGradient id=mist x1="0" x2="0" y1="0" y2="1"><stop stop-color="#90e7ed" stop-opacity=".38"/><stop offset="1" stop-color="#90e7ed" stop-opacity="0"/></linearGradient></defs>
 ${[0,1,2,3].map(i=>`<path d="M20 ${20+48*i}H460" stroke="#ffffff38" stroke-dasharray="4 6"/>`).join('')}
 <path d="M20 135 93 106 166 121 239 78 312 68 385 49 458 30V166H20Z" fill="url(#mist)"/><path d="M20 135 93 106 166 121 239 78 312 68 385 49 458 30" stroke="#a9e2e8" stroke-width="3" stroke-linejoin="round" fill="none"/>
 ${[135,106,121,78,68,49,30].map((y,i)=>`<circle cx="${20+i*73}" cy="${y}" r="5" fill="#521c32" stroke="#a9e2e8" stroke-width="3"/><text x="${20+i*73}" y="192" text-anchor="middle" fill="white" font-family="M" font-size="14">V${i+1}</text>`).join('')}</svg></div>
 <div class=ice>${icon('calendar-clock')}<h3>Entregas sob controle</h3><p>Veja a próxima entrega prevista e identifique as bases atrasadas pelo intervalo de atualização.</p><div class=slip>${icon("clock-3")}<b>Cadastro de clientes</b><span class="tag warn">Em atraso</span></div></div>
 <div class=rose>${icon('columns-3')}<h3>Perfil das colunas</h3><p>Identifique campos vazios e valores repetidos antes de usar a planilha.</p><div class=row><b>E-mail</b><b>92% preenchidos</b></div><div class=bar><div style="width:92%"></div></div></div></div>
 <div class=downloads><span class=downloadIcon>${icon("files")}</span><div><h3>Leve o diagnóstico para a equipe</h3><p>Baixe as ocorrências da base selecionada em CSV ou o relatório completo em JSON.</p></div><div class=line>${btn('Erros CSV','exampleReport(true)','download')}${btn('Relatório JSON','exampleReport(false)','file-json')}</div></div></section>
 <section id=privacidade class=privacy><img class=lock src="privacidade.webp" loading=lazy alt="Cadeado em vidro vinho e azul"><div><div class=eyebrow>PRIVACIDADE</div><h2>Seus dados acompanham <em>sua conta.</em></h2><p>As bases e os históricos ficam armazenados na Cloudflare e são isolados por conta. O acesso exige login, e os arquivos não ficam expostos publicamente.</p><p>Use uma senha forte e encerre a sessão ao acessar em um dispositivo compartilhado.</p></div></section>
 <section id=duvidas class=faq><div><div class=eyebrow>DÚVIDAS FREQUENTES</div><h2>Antes de <em>começar.</em></h2></div><div>${[
 ['Quais arquivos posso importar?','Arquivos CSV em UTF-8 de até 2 MB, com os nomes das colunas na primeira linha. Use vírgula, ponto e vírgula, tabulação ou barra vertical como separador. Em Importações, baixe um modelo com os campos do seu conjunto.'],
 ['Como é calculada a nota?','A nota é a porcentagem de linhas sem ocorrências. Se 3 de 100 linhas tiverem problemas, a nota será 97%, mesmo que uma linha tenha vários erros. Uma divergência no cabeçalho zera a nota.'],
 ['E se a ordem das linhas mudar?','Defina uma coluna com valores únicos, como o código do pedido. Se a chave faltar ou se repetir, a comparação seguirá a posição das linhas e mostrará um aviso.'],
 ['A Aferia corrige os dados automaticamente?','A Aferia aponta os problemas e preserva as versões. Corrija a base na origem e importe o novo CSV para confirmar a correção.'],
 ['Preciso manter a página aberta?','O histórico fica salvo após fechar a página. Os prazos são recalculados ao abrir o painel. A importação é manual e os avisos aparecem dentro da plataforma.'],
 ['Posso acessar em outro computador?','Sim. Entre com o mesmo e-mail e senha para acessar suas bases e versões. Você pode alterar a senha na área da conta. A recuperação por e-mail ainda não está disponível; guarde sua senha em local seguro.']
 ].map(([q,a])=>`<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</div></section>
 <section class=closing><div><h2>Como está a qualidade<br>da sua <em>próxima entrega?</em></h2><div class=line>${btn('Criar conta','login(true)','arrow-up-right')}${btn('Conhecer o painel','enterDemo()','play')}</div></div><div class=mark>${art.replaceAll('id=lines','id=lines2').replaceAll('#lines','#lines2').replaceAll('id=ink','id=ink2').replaceAll('#ink','#ink2').replaceAll('id=scan','id=scan2').replaceAll('#scan','#scan2')}</div></section></div>`
}
function caseData(i){
 const s=seed()[i],a=Papa.parse(sample(i,0,0),{delimiter:';'}).data
 const good=run(s,Papa.unparse(a,{delimiter:';'}),'corrigido.csv')
 const examples=[[[3,1,'-15'],[10,2,'Cancelado'],[17,3,'']],[[2,3,'ana@'],[6,2,'Premium'],[25,3,''],[37,1,'abc']],[[7,1,'-4'],[11,2,'Oeste'],[15,4,'2026-02-31']]][i]
 examples.forEach(([n,c,v])=>a[n][c]=v)
 const bad=run(s,Papa.unparse(a,{delimiter:';'}),'recebido.csv')
 return {...s,runs:[good,bad]}
}
function previewLot(i,fixed){
 caseIndex=i
 const {runs:[good,bad]}=caseData(i),r=fixed?good:bad,d=compare(good,bad)
 document.querySelectorAll('.choices button').forEach((b,j)=>b.setAttribute('aria-pressed',i===j))
 $('#sheet').innerHTML=`<div class=row><b class=line>${icon('file-spreadsheet')}${r.file}</b><small>50 linhas</small></div><div class="row score"><div><small>Índice de qualidade</small><strong>${pct(r.score)}</strong></div><span class="tag ${fixed?'ok':'bad'}">${fixed?d.resolvidos.length+' resolvidas':r.errors.length+' ocorrências'}</span></div><div class=bar><div style="width:${r.score}%;background:${fixed?'#08765b':'#962d50'}"></div></div><div class=checks>${bad.errors.map(e=>`<div><span class="tag ${fixed?'ok':e.level==='Falha'?'bad':'warn'}">${fixed?'Resolvido':e.level}</span><div><b>Linha ${e.n} · ${e.c}</b><small>${fixed?'Valor corrigido':e.msg}</small></div><code>${esc(fixed?good.rows[e.n-2].a[good.head.indexOf(e.c)]:e.v||'vazio')}</code></div>`).join('')}</div>${btn(fixed?'Voltar ao lote recebido':'Ver versão corrigida','previewLot('+i+','+!fixed+')',fixed?'undo-2':'git-compare','primary')}`
 refresh()
}
function exampleReport(csv){
 const temp=caseData(caseIndex)
 exportRun(0,1,csv,2,temp)
}
function togglePassword(b){
 const el=b.previousElementSibling,show=el.type==='password'
 el.type=show?'text':'password'
 b.setAttribute('aria-label',show?'Ocultar senha':'Mostrar senha')
 b.innerHTML=icon(show?'eye-off':'eye');refresh()
}
function login(create=false){
 dlg.close();document.body.className='public auth';header.className=''
 header.innerHTML='<nav>'+brand+btn('Voltar ao início','landing()','arrow-left','push')+'</nav>'
 main.innerHTML=`<section class="login ${create?'signup':''}"><div class=artpanel><div><div class=kicker>${icon('fingerprint')} AFERIA &nbsp; / &nbsp; QUALIDADE DE DADOS</div><h2>Qualidade em<br><em>cada versão.</em></h2></div></div>
 <form data-submit="access(event,${create})"><div class=welcome><h1>${create?'Criar conta':'Fazer login'}</h1><p>${create?'Crie sua conta para guardar bases e históricos com acesso protegido.':'Acesse suas bases, regras e histórico de validações.'}</p></div>
 <label for=mail>E-mail</label><div class=field>${icon('mail')}<input type=email autocomplete=username id=mail required placeholder="nome@empresa.com"></div>
 <label for=pass>Senha</label><div class=field>${icon('lock-keyhole')}<input id=pass type=password autocomplete="${create?'new':'current'}-password" required minlength="${create?12:1}" placeholder="${create?'Mínimo de 12 caracteres':'Digite sua senha'}"><button type=button aria-label="Mostrar senha" data-action="togglePassword(this)">${icon('eye')}</button></div>
 ${create?'<label for=repeat>Confirmar senha</label><div class=field>'+icon('lock-keyhole')+'<input type=password autocomplete=new-password id=repeat required minlength=12 placeholder="Repita a senha"></div>':''}
 <p role=alert id=notice></p><button class=primary>${create?'Criar e entrar':'Entrar'}${icon('arrow-right')}</button>
 <div class=switch>${create?'Já tem conta?':'Primeiro acesso?'} ${btn(create?'Já tenho conta':'Criar conta','login('+!create+')','','link')}</div>
 <div class=divide>ou</div>${btn('Acessar sem conta','enterDemo()','user-round','guest')}</form></section>`
 refresh();scrollTo(0,0)
}
function notice(e){if($('#notice'))$('#notice').textContent=e.message}
async function enterDemo(){account='demo';workspaceRevision=0;sources=seed();go(0)}
async function access(event,create){
 event.preventDefault();let form=event.target
 try{
 let id=$('#mail').value.trim().toLowerCase(),pass=$('#pass').value
 if(create&&pass!==$('#repeat').value)fail('As senhas precisam ser iguais.')
 form.querySelector('.primary').disabled=true
 let body
 if(create){const salt=AferiaCrypto.newSalt(),verifier=await AferiaCrypto.deriveVerifier(pass,salt);body={email:id,passwordSalt:salt,passwordVerifier:verifier,passwordLength:pass.length}}
 else{const challenge=await api('/auth/challenge',{method:'POST',body:JSON.stringify({email:id})});body={email:id,passwordVerifier:await AferiaCrypto.deriveVerifier(pass,challenge.data.passwordSalt)}}
 const {data}=await api(create?'/auth/register':'/auth/login',{method:'POST',body:JSON.stringify(body)})
 if(!form.isConnected)return
 account=data.user.email;sources=await loadWorkspace();go(0)
 }catch(e){notice(e)}finally{const button=form.querySelector('.primary');if(button)button.disabled=false}
}
async function signOut(){try{if(account&&account!=='demo')await api('/auth/logout',{method:'POST',body:'{}'})}catch{}account=null;workspaceRevision=0;sources=[];landing()}
async function resumeSession(){try{const {data}=await api('/auth/me');account=data.user.email;sources=await loadWorkspace();go(0)}catch{landing()}}
function changePassword(){modal('Alterar senha','<form data-submit="updatePassword(event)"><label>Senha atual<input type=password id=current-pass required autocomplete=current-password></label><label>Nova senha<input type=password id=new-pass required minlength=12 autocomplete=new-password></label><label>Confirmar nova senha<input type=password id=repeat-pass required minlength=12 autocomplete=new-password></label><button class=primary type=submit>Salvar nova senha</button></form>')}
async function updatePassword(event){event.preventDefault();const form=event.target
 try{const currentPassword=$('#current-pass').value,newPassword=$('#new-pass').value
 if(newPassword!==$('#repeat-pass').value)fail('As senhas precisam ser iguais.')
 const challenge=await api('/auth/challenge',{method:'POST',body:JSON.stringify({email:account})}),newSalt=AferiaCrypto.newSalt()
 const currentVerifier=await AferiaCrypto.deriveVerifier(currentPassword,challenge.data.passwordSalt)
 const newVerifier=await AferiaCrypto.deriveVerifier(newPassword,newSalt)
 await api('/auth/password',{method:'POST',body:JSON.stringify({currentVerifier,newSalt,newVerifier,newPasswordLength:newPassword.length})})
 modal('Senha alterada','<p>A nova senha já está ativa.</p>'+btn('Concluir','dlg.close()','check','primary'))
 }catch(e){error(e)}finally{if(form.isConnected)form.querySelector('button[type=submit]').disabled=false}
}
pages.push('Ocorrências','Comparar versões','Prazos','Perfil das colunas','Relatórios','Responsáveis','Importações')
icons.push('scan-search','git-compare','calendar-clock','columns-3','file-chart-column','contact-round','upload')
const descriptions=['Acompanhe a evolução e identifique problemas nas suas bases.','Gerencie as fontes e suas frequências de atualização.','Defina os critérios e a gravidade de cada ocorrência.','Veja a sequência de validações e abra os resultados.','Investigue os problemas da última versão de cada conjunto.','Escolha dois lotes do mesmo conjunto para conferir mudanças.','Confira as próximas entregas e as atualizações atrasadas.','Explore preenchimento, diversidade e erros na última importação.','Baixe os resultados por versão ou exporte um resumo consolidado.','Acompanhe as entregas e os problemas de cada responsável.','Escolha uma base e envie um CSV em UTF-8 de até 2 MB.']
const group=[['Monitoramento',0,4,6,5],['Dados',1,10,2,7],['Gestão',3,8,9]]
function go(p,idx=-1){
 document.body.className='inside';page=p;filter=idx;dlg.close();dlg.innerHTML=''
 header.innerHTML='<div class=mobilebar>'+btn('Menu',"document.body.classList.toggle('expanded')",'menu')+brand+btn('Sair','signOut()','log-out')+'</div><aside><div class=logo>'+brand+'</div>'+group.map(([t,...a])=>'<small>'+t+'</small>'+a.map(i=>btn(pages[i]+(i===6&&sources.some(late)?'<b>'+sources.filter(late).length+'</b>':''),'go('+i+')',icons[i],i===p?'active':'')).join('')).join('')+'<div class=user>'+icon('circle-user-round')+'<span>'+esc(account==='demo'?'Demonstração':account)+'</span>'+btn('Senha','changePassword()','key-round')+btn('Sair','signOut()','log-out')+'</div></aside>'
 main.innerHTML=`<div class="row head"><div><h1>${p?pages[p]:'Qualidade dos dados'}</h1><p>${descriptions[p]}</p></div><div class=line>${btn('Novo conjunto','edit(-1)','plus',sources.length?'':'primary')}${sources.length?btn('Importar CSV','upload()','upload','primary'):''}</div></div>`+
 (!sources.length?'<article class=stack><h2>Cadastre a primeira base</h2><p>Comece pelo nome, responsável e colunas do arquivo. Depois, configure as regras e importe o CSV.</p>'+btn('Criar conjunto','edit(-1)','database')+'</article>':[overview,cards,ruleCards,historyView,problems,versions,due,profile,reports,people,imports][p]())
 refresh();scrollTo(0,0)
}
const latest=()=>sources.map(s=>s.runs[0]).filter(Boolean)
function overview(){
 let a=latest(),e=a.flatMap(r=>r.errors)
 return '<div class=kpis>'+[[sources.length,'Conjuntos',1,'database'],[a.reduce((n,r)=>n+r.rows.length,0).toLocaleString('pt-BR'),'Linhas atuais',7,'rows-3'],[e.length,'Ocorrências',4,'scan-search'],[sources.filter(late).length,'Em atraso',6,'calendar-clock']].map(([v,t,p,i],k)=>`<button data-action="go(${p})"><span class="square s${k}">${icon(i)}</span><span><strong>${v}</strong><small>${t}</small></span></button>`).join('')+'</div>'+dashboard()
}
const grid=items=>items.length?'<div class=grid>'+items.join('')+'</div>':'<article>Nenhum registro encontrado.</article>'
function problems(){
 return '<div class="line section">'+pick(filter,'filter=+this.value;showIssues()')+'<select id=level aria-label="Nível" data-onchange="showIssues()">'+opts(['Todos os níveis',...levels])+'</select><input id=search placeholder="Coluna, valor ou problema" aria-label="Pesquisar" data-oninput="showIssues()"></div><section id=found>'+issueList('',0,0)+'</section>'
}
function showIssues(start=0){$('#found').innerHTML=issueList($('#search').value.toLowerCase(),$('#level').selectedIndex,start);refresh()}
function issueList(q,l,start){
 let a=[]
 sources.forEach((s,i)=>{if(filter<0||filter===i)for(let e of s.runs[0]?.errors||[])if((!l||e.level===levels[l-1])&&[e.c,e.v,e.msg,s.name].join(' ').toLowerCase().includes(q))a.push([s,i,e])})
 return '<div class="row section"><b>'+count(a.length,'ocorrência','ocorrências')+'</b>'+(start?btn('Anteriores','showIssues('+(start-24)+')'):'')+(a.length>start+24?btn('Próximas','showIssues('+(start+24)+')'):'')+'</div>'+grid(a.slice(start,start+24).map(([s,i,e])=>`<article class=card><div class=row><span class="tag ${e.level===levels[0]?'bad':'warn'}">${e.level}</span><small>Linha ${e.n}</small></div><h3>${esc(e.c)}</h3><div>${esc(e.msg)}<p class=mono>${esc(e.v||'(vazio)')}</p></div><small>${esc(s.name)} · ${esc(s.owner)}</small>${btn('Ver validação','result('+i+',0)','arrow-up-right')}</article>`))
}
function versions(){
 let i=filter<0?0:filter,s=sources[i],a=s.runs
 const list=k=>a.map((r,j)=>`<option value="${j}" ${j===k?'selected':''}>V${a.length-j} · ${esc(r.file)} · ${date(r.time)}</option>`).join('')
 return `<article class=stack><label>Conjunto${pick(i,'go(5,+this.value)',false)}</label>${a.length<2?'<p>Importe ao menos duas versões.</p>'+btn('Importar','upload('+i+')','upload'):`<div class=two><label>Versão de referência<select id=old>${list(1)}</select></label><label>Versão analisada<select id=newer>${list(0)}</select></label></div><p id=warn role=alert></p>${btn('Comparar versões','checkVersions('+i+')','git-compare','primary')}`}</article><div class=section></div>`+grid(a.map((r,j)=>`<article class=card><small>V${a.length-j} · ${date(r.time)}</small><h3>${esc(r.file)}</h3><strong>${pct(r.score)}</strong><p>${r.rows.length} linhas · ${count(r.errors.length,'ocorrência','ocorrências')}</p>${btn('Ver resultado','result('+i+','+j+')')}</article>`))
}
function checkVersions(i){let x=+$('#old').value,y=+$('#newer').value;if(x===y)$('#warn').textContent='Escolha versões diferentes.';else result(i,y,x)}
const deadline=s=>(s.runs[0]?.time??s.created)+s.freq*day
function due(){return grid(sources.map((s,i)=>[s,i]).sort(([a],[b])=>deadline(a)-deadline(b)).map(([s,i])=>`<article class=card><div class=row><span class="tag ${late(s)?'bad':'ok'}">${late(s)?'Em atraso':'Em dia'}</span><small>${esc(s.owner)}</small></div><h3>${esc(s.name)}</h3><div>Entrega prevista<p>${date(deadline(s))}</p></div><small>Última entrega · ${s.runs.length?date(s.runs[0].time):'Pendente'}</small><div class=row>${btn('Editar prazo','edit('+i+')','','link')}${btn('Importar','upload('+i+')','upload')}</div></article>`))}
function profile(){
 let i=filter<0?0:filter,r=sources[i].runs[0]
 return '<div class="line section">'+pick(i,'go(7,+this.value)',false)+(r?esc(r.file)+' · '+r.rows.length+' linhas':'Sem importações')+'</div>'+(r?grid(r.head.map((c,k)=>{
 let a=r.rows.map(x=>x.a[k]?.trim()).filter(Boolean),n=Math.round(1000*a.length/r.rows.length)/10
 return `<article class=card><h3>${esc(c)}</h3><div><strong>${pct(n)}</strong> preenchidos<div class=bar><div style="width:${n}%"></div></div></div><p>${new Set(a).size} distintos · ${r.rows.length-a.length} vazios</p><div class=row>${count(r.errors.filter(e=>e.c===c).length,'ocorrência','ocorrências')}${btn('Regras','edit('+i+')','sliders-horizontal')}</div></article>`
 })):btn('Importar','upload('+i+')'))
}
function reports(){
 return '<div class="row section">'+pick(filter,'go(8,+this.value)')+btn('Resumo CSV','summaryCSV()','download')+'</div>'+grid(sources.flatMap((s,i)=>filter<0||filter===i?s.runs.map((r,j)=>`<article class=card><small>${esc(s.name)} · ${date(r.time)}</small><h3>${esc(r.file)}</h3><strong>${pct(r.score)}</strong><div class=line>${btn('Erros CSV','exportRun('+i+','+j+',true)','download')}${btn('Relatório JSON','exportRun('+i+','+j+',false)','download')}</div></article>`):[]))
}
function summaryCSV(){download('resumo.csv','\uFEFF'+Papa.unparse([['Conjunto','Arquivo','Data','Linhas','Nota (%)','Ocorrências'],...sources.flatMap((s,i)=>filter<0||filter===i?s.runs.map(r=>[s.name,r.file,date(r.time),r.rows.length,r.score,r.errors.length]):[])],{delimiter:';',escapeFormulae:true}))}
function people(){return grid([...new Set(sources.map(s=>s.owner))].map(o=>{
 let a=sources.filter(s=>s.owner===o)
 return `<article class=card><span class=square>${icon('user-round')}</span><h3>${esc(o)}</h3><p>${count(a.length,'base','bases')} · ${a.filter(late).length} em atraso</p><div class=owners>${a.map(s=>btn(esc(s.name),'edit('+sources.indexOf(s)+')','pencil')).join('')}</div></article>`
}))}
function imports(){return grid(sources.map((s,i)=>`<article class=card><h3>${esc(s.name)}</h3><p>${esc(s.cols.join(' · '))}</p><small>${count(s.rules.length,'regra','regras')} · ${count(s.runs.length,'versão','versões')}</small><div class=row>${btn('Modelo','model('+i+')','download')}${btn('Importar','upload('+i+')','upload','primary')}</div></article>`))}
resumeSession().catch(()=>landing())

function ruleCards(){
 return '<div class="line section">'+pick(filter,'go(2,+this.value)')+'</div>'+grid(sources.flatMap((s,i)=>{
 if(filter>=0&&filter!==i)return []
 return [['Estrutura','Cabeçalho e largura','','Falha'],...s.rules].map(([c,t,v,l],k)=>{
 const r=s.runs[0],idx=r?.rules.findIndex(a=>a.join('\0')===[c,k?t:'Colunas',v,l].join('\0'))
 const n=r?.errors.filter(x=>x.i===idx).length
 return `<article class=card><small>${esc(s.name)}</small><h3>${esc(c)}</h3><b>${esc(t)} ${esc(v)}</b><span class="tag ${idx>=0?n?l==='Falha'?'bad':'warn':'ok':''}">${idx>=0?n?l+' · '+n:'Aprovado':'Sem validação'}</span>${btn(k?'Editar regras':'Configurar conjunto','edit('+i+')','pencil')}</article>`
 })
 }))
}
