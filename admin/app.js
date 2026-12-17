const $ = s => document.querySelector(s);
const api = async (p, opt) => { const r = await fetch(p, opt); return r.json(); };
let current = null, bots = [], logTimer = null, META = { platforms: [] }, view = "onboarding";
function toast(m, bad){ const t=$("#toast"); t.textContent=m; t.className="toast"+(bad?" bad":""); setTimeout(()=>t.className="toast hidden",2600); }
function esc(s){ return (s==null?"":String(s)).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c])); }
function platLabel(id){ const p=META.platforms.find(x=>x.id===id); return p?p.label:id; }

function showView(v){
  view=v; ["dashboard","onboarding","detail","cap"].forEach(x=>$("#"+x).classList.toggle("hidden",x!==v));
  clearInterval(logTimer);
}

async function boot(){
  META = await api("/api/meta").catch(()=>({platforms:[{id:"feishu",label:"飞书",ready:true}]}));
  document.title = META.title || "AI 数字员工中枢";
  $("#brand-name").textContent = (META.en||"Cowork");
  $("#brand-sub").textContent = META.tagline || "AI 数字员工中枢";
  $("#n-platform").innerHTML = (META.platforms||[]).map(p=>`<option value="${p.id}" ${p.ready?"":"disabled"}>${esc(p.label)}${p.ready?"":"（即将支持）"}</option>`).join("");
  await refresh();
  await loadCaps();
  const raw=decodeURIComponent((location.hash||"").replace(/^#\/?/,""));const parts=raw.split("/");const h=parts[0];const tab=parts[1];const hit=h&&bots.find(b=>b.name===h);
  if(h==="cap"){ showView("cap"); loadCaps(); } else if(hit){ select(hit.name); if(tab) setTimeout(()=>switchTab(tab),250); } else if(bots.length){ loadDashboard(); showView("dashboard"); } else showView("onboarding");
  const ping=await fetch("/api/bots").then(r=>r.ok).catch(()=>false);
  $("#conn").className="conn"+(ping?"":" bad");
}

async function refresh(){
  const d=await api("/api/bots"); bots=d.bots||[];
  $("#bot-count").textContent=bots.length;
  const nav=$("#bot-list"); nav.innerHTML="";
  for(const b of bots){
    const el=document.createElement("div");
    el.className="bot-row"+(current===b.name?" active":"");
    el.innerHTML=`<span class="st-dot ${b.running?"on":""}"></span><span class="bn">${esc(b.name)}<em class="b-plat">${esc(b.role||b.platformLabel||b.platform)}</em></span><span class="tag ${b.configured?"ok":"warn"}">${b.running?"在岗":(b.configured?"就绪":"待配")}</span>`;
    el.onclick=()=>select(b.name); nav.appendChild(el);
  }
}

async function loadDashboard(){
  const dash = await api("/api/dashboard").catch(()=>({}));
  $("#stats").innerHTML = [
    {v:(dash.onDuty??0)+" / "+(dash.total??bots.length), l:"在岗员工"},
    {v:(dash.records??0), l:"累计工作记录"},
    {v:(dash.activeChats??0), l:"活跃会话"},
    {v:(dash.today??0), l:"今日处理"},
  ].map(s=>`<div class="stat"><b>${s.v}</b><span>${s.l}</span></div>`).join("");
  const grid=$("#team-grid");
  if(!bots.length){ grid.innerHTML='<div class="empty-state">团队还没有成员</div>'; return; }
  grid.innerHTML="";
  for(const b of bots){
    const c=document.createElement("div"); c.className="emp-card";
    c.innerHTML=`<div class="emp-top"><span class="avatar">${esc((b.name||"?").slice(0,1))}</span><span class="st-dot ${b.running?"on":""}">${b.running?"在岗":"离岗"}</span></div>
      <div class="emp-name">${esc(b.name)}</div><div class="emp-role">${esc(b.role||"未设岗位")}</div>
      <div class="emp-foot"><span class="tag ${b.configured?"ok":"warn"}">${esc(b.department||b.platformLabel||b.platform)}</span><span class="muted">${b.workload||0} 条记录</span></div>`;
    c.onclick=()=>select(b.name); grid.appendChild(c);
  }
}

async function select(name){
  current=name; showView("detail");
  const d=await api("/api/bots/"+encodeURIComponent(name)); if(d.error){toast(d.error,1);return;}
  const c=d.cfg||{}, st=d.status||{};
  $("#d-name").textContent=name; $("#d-avatar").textContent=(name||"?").slice(0,1);
  $("#d-role").textContent = c.role || "未设岗位";
  $("#d-dept").textContent = "🏢 "+(c.department||"未分组"); $("#d-dept").className="badge dept";
  const plat=c.platform||"feishu"; $("#d-plat").textContent="💬 "+platLabel(plat); $("#d-plat").className="badge plat";
  setRun(st.running);
  $("#c-role").value=c.role||""; $("#c-dept").value=c.department||""; $("#c-plat").value=platLabel(plat);
  $("#c-appid").value=c.appId||""; $("#c-secret").value=c.appSecret||"";
  $("#c-model").value=c.model||""; $("#c-sandbox").value=c.sandbox||"workspace-write";
  $("#c-allow").value=(c.allowedUsers||c.allowedOpenIds||[]).join(", ");
  $("#c-soul").value=c.soul||"";
  $("#c-reasoning").value=c.reasoningEffort||"low";
  renderMcps(c.enabledMcps||[]);
  renderSkills(c.enabledSkills||[]);
  setCfg(c); window._hist=d.history||[]; renderHist();
  window._sched=c.schedules||[]; renderSched();
  await refresh(); switchTab("cfg");
}
function setRun(run){ window._running=run; const b=$("#d-run"); b.textContent=run?"● 在岗":"○ 离岗"; b.className="badge "+(run?"run":"stop"); const t=$("#btn-toggle"); if(t){ t.textContent=run?"下岗":"上岗"; t.className="btn "+(run?"danger":"green"); } }
function setCfg(c){ const ok=!!(c.appId&&String(c.appId).startsWith("cli_")&&!String(c.appId).includes("填")&&c.appSecret&&!String(c.appSecret).includes("填")); const b=$("#d-cfg"); b.textContent=ok?"工牌就绪":"待配工牌"; b.className="badge cfg "+(ok?"ok":"warn");
  $("#cfg-hint").innerHTML= ok? "工牌就绪。确认平台后台已开启机器人能力、事件推送（飞书＝长连接）、并已发布版本，然后点「上岗」。" : "还差接入工牌（App ID / Secret）。到平台开放后台复制过来。";
}
function renderHist(){
  const box=$("#hist-list"), H=(window._hist||[]).slice().reverse(); // 时间顺序：旧在上、最新在下
  if(!H.length){ box.innerHTML='<div class="empty-state"><div class="big">🗂️</div>还没有工作记录。<br>员工上岗后，在群里 @ 它，问答与🧠工作日志会实时出现在这里。</div>'; return; }
  box.innerHTML="";
  for(const h of H){
    const card=document.createElement("div"); card.className="h-card";
    card.innerHTML=`<div class="h-in">👤 ${esc(h.input)}</div><div class="h-out">🤖 ${esc(h.output)}</div><div class="h-meta muted">${new Date(h.ts).toLocaleString()} · 会话 ${(esc(h.chatId||"")).slice(-8)} · ${((h.elapsedMs||0)/1000).toFixed(1)}s</div>`;
    if(h.sessionId){
      const more=document.createElement("button"); more.className="link"; more.textContent="展开工作日志 ▾";
      more.onclick=async()=>{
        const ex=card.querySelector(".turns"); if(ex){ ex.classList.toggle("hidden"); more.textContent=ex.classList.contains("hidden")?"展开工作日志 ▾":"收起工作日志 ▴"; return; }
        const t=await api("/api/sessions/"+encodeURIComponent(h.sessionId)+"/turns");
        const div=document.createElement("div"); div.className="turns";
        if(!t.found) div.innerHTML='<div class="muted">未找到该会话文件（可能已清理）。</div>';
        else {
          const all=(t.turns||[]);
          const renderTurn=x=>{
            if(x.role==="reasoning") return `<div class="turn think"><b>🧠 内部思考</b><details><summary class="muted">展开思考</summary><div>${esc(x.text)}</div></details></div>`;
            if(x.role==="tool") return `<div class="turn tool"><b>🔧 工具调用 · ${esc(x.tool)}</b><details><summary class="muted">展开参数</summary><div>${esc(JSON.stringify(x.args||"").slice(0,1200))}</div></details></div>`;
            if(x.role==="user") return `<div class="turn u"><b>👤 用户</b>${esc(x.text)}</div>`;
            return `<div class="turn a"><b>🤖 回复</b>${esc(x.text)}</div>`;
          };
          if(!all.length) div.innerHTML='<div class="muted">暂无可展示的中间步骤。</div>';
          else {
            const LIM=12, recent=all.slice(-LIM), older=all.length-LIM; // 时间顺序：旧→新
            div.innerHTML=(older>0?`<button class="link load-older">▸ 展开更早的 ${older} 条</button>`:"")+recent.map(renderTurn).join("");
            const lb=div.querySelector(".load-older"); if(lb) lb.onclick=()=>{ div.innerHTML=all.map(renderTurn).join(""); scrollHistBottom(); };
          }
        }
        card.appendChild(div); more.textContent="收起工作日志 ▴";
      };
      card.appendChild(more);
    }
    box.appendChild(card);
  }
}
async function loadHist(){ if(!current)return; const d=await api("/api/bots/"+encodeURIComponent(current)+"/history"); window._hist=d.history||[]; renderHist(); scrollHistBottom(); }
function scrollHistBottom(){ const m=document.querySelector(".main"); if(m) requestAnimationFrame(()=>{ m.scrollTop=m.scrollHeight; }); }
async function loadLog(){ if(!current)return; const d=await api("/api/bots/"+encodeURIComponent(current)+"/log"); const b=$("#log-box"); b.textContent=d.log||"(暂无运行输出)"; b.scrollTop=1e9; }
async function loadSched(){ if(!current)return; const d=await api("/api/bots/"+encodeURIComponent(current)); window._sched=(d.cfg||{}).schedules||[]; renderSched(); }
function switchTab(t){
  document.querySelectorAll("#detail .tab").forEach(x=>x.classList.toggle("active",x.dataset.tab===t));
  ["cfg","hist","sched","log"].forEach(k=>$("#tab-"+k).classList.toggle("hidden",k!==t));
  clearInterval(logTimer); if(t==="hist")loadHist(); if(t==="sched")loadSched(); if(t==="log"){loadLog(); logTimer=setInterval(loadLog,2000);}
}
async function save(){ if(!current)return;
  const cfg={role:$("#c-role").value.trim(),department:$("#c-dept").value.trim(),appId:$("#c-appid").value.trim(),appSecret:$("#c-secret").value.trim(),model:$("#c-model").value.trim(),sandbox:$("#c-sandbox").value,soul:$("#c-soul").value.trim(),reasoningEffort:$("#c-reasoning").value,enabledMcps:[].slice.call(document.querySelectorAll("#c-mcps input:checked")).map(x=>x.value),enabledSkills:[].slice.call(document.querySelectorAll("#c-skills input:checked")).map(x=>x.value),allowedUsers:$("#c-allow").value.split(",").map(s=>s.trim()).filter(Boolean)};
  await api("/api/bots/"+encodeURIComponent(current),{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify(cfg)});
  toast("档案已保存"); const d=await api("/api/bots/"+encodeURIComponent(current)); const c=d.cfg||cfg; $("#d-role").textContent=c.role||"未设岗位"; $("#d-dept").textContent="🏢 "+(c.department||"未分组"); setCfg(c); refresh();
}
async function act(kind){ if(!current)return; const d=await api("/api/bots/"+encodeURIComponent(current)+"/"+kind,{method:"POST"});
  if(d.ok) toast(kind==="start"?"员工已上岗":"员工已下岗"); else toast(d.msg||d.error||"操作失败",1); setTimeout(()=>select(current),900);
}
async function del(){ if(!current||!confirm("确认解雇「"+current+"」？该员工的所有本地配置将被删除，不可撤销。"))return; await api("/api/bots/"+encodeURIComponent(current),{method:"DELETE"}); current=null; toast("已解雇"); await refresh(); if(!bots.length) showView("onboarding"); else { loadDashboard(); showView("dashboard"); } }
function openModal(){ $("#modal").classList.remove("hidden"); ["n-name","n-role","n-dept","n-appid","n-secret"].forEach(i=>$("#"+i).value=""); const first=(META.platforms.find(p=>p.ready)||{}).id; if(first)$("#n-platform").value=first; $("#n-name").focus(); }
async function createBot(){ const name=$("#n-name").value.trim(); if(!name){toast("姓名必填",1);return;}
  const body={name,platform:$("#n-platform").value,role:$("#n-role").value.trim()||undefined,department:$("#n-dept").value.trim()||undefined,appId:$("#n-appid").value.trim()||undefined,appSecret:$("#n-secret").value.trim()||undefined};
  const d=await api("/api/bots",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
  $("#modal").classList.add("hidden"); if(d.error){toast(d.error,1);return;} toast("已办理入职"); current=name; await refresh(); select(name);
}

$("#btn-new").onclick=openModal; $("#btn-new2").onclick=openModal; $("#m-cancel").onclick=()=>$("#modal").classList.add("hidden"); $("#m-ok").onclick=createBot;
$("#btn-save").onclick=save; $("#btn-toggle").onclick=()=>act(window._running?"stop":"start"); $("#btn-del").onclick=del;
$("#btn-guide").onclick=()=>$("#guide").classList.remove("hidden"); $("#g-close").onclick=()=>$("#guide").classList.add("hidden");
$("#btn-log-refresh").onclick=loadLog;
$("#brand-name").closest(".brand").onclick=()=>{ if(bots.length){loadDashboard();showView("dashboard");} else showView("onboarding"); };
document.querySelectorAll("#detail .tab").forEach(t=>t.onclick=()=>switchTab(t.dataset.tab));
document.querySelectorAll(".modal").forEach(m=>m.onclick=e=>{ if(e.target===m) m.classList.add("hidden"); });
// ===== 能力库 =====
let CAPS={mcps:[],skills:[]}, editingId=null;
async function loadCaps(){ CAPS=await api("/api/capabilities").catch(()=>({mcps:[],skills:[]})); renderCaps(); loadSkills(); }
function renderCaps(){ const box=$("#cap-list"); if(!box)return; const ms=CAPS.mcps||[];
  box.innerHTML= ms.length? ms.map(m=>`<div class="cap-item"><div class="cap-info"><b>${esc(m.label||m.id)}</b> <code>${esc(m.id)}</code> <span class="tag">${esc(m.type||"stdio")}</span><div class="muted">${esc(m.description||"")}</div></div><div class="cap-act"><button class="btn-quiet" data-e="${esc(m.id)}">编辑</button><button class="btn-quiet danger" data-d="${esc(m.id)}">删除</button></div></div>`).join("") : '<div class="empty-state">还没有能力，点右上「＋ 新增 MCP」</div>';
  box.querySelectorAll("[data-e]").forEach(b=>b.onclick=()=>editCap(b.dataset.e));
  box.querySelectorAll("[data-d]").forEach(b=>b.onclick=async()=>{ if(confirm("删除能力 "+b.dataset.d+"？")){ CAPS.mcps=CAPS.mcps.filter(m=>m.id!==b.dataset.d); await saveCaps(); } }); }
function renderMcps(sel){ const box=$("#c-mcps"); if(!box)return; const ms=CAPS.mcps||[];
  box.innerHTML= ms.length? ms.map(m=>`<label class="chip"><input type="checkbox" value="${esc(m.id)}" ${sel.includes(m.id)?"checked":""}> ${esc(m.label||m.id)}</label>`).join("") : '<span class="muted">能力库为空，先去「能力库」添加</span>'; }
function editCap(id){ const m=(CAPS.mcps||[]).find(x=>x.id===id); if(!m)return; editingId=id; $("#cap-list").classList.add("hidden"); $("#cap-form").classList.remove("hidden"); $("#cap-form-title").textContent="编辑 MCP"; $("#f-id").value=m.id; $("#f-id").disabled=true; $("#f-label").value=m.label||""; $("#f-type").value=m.type||"stdio"; $("#f-cmd").value=m.type==="http"?(m.url||""):(m.command||""); $("#f-args").value=(m.args||[]).join(" "); $("#f-env").value=Object.entries(m.env||{}).map(([k,v])=>k+"="+v).join("\n"); $("#f-desc").value=m.description||""; }
function formToMcp(){ const type=$("#f-type").value; const m={ id:$("#f-id").value.trim(), label:$("#f-label").value.trim(), type, description:$("#f-desc").value.trim() }; const env={}; $("#f-env").value.split("\n").forEach(l=>{const i=l.indexOf("=");if(i>0)env[l.slice(0,i).trim()]=l.slice(i+1).trim()}); if(type==="http"){ m.url=$("#f-cmd").value.trim(); } else { m.command=$("#f-cmd").value.trim(); m.args=$("#f-args").value.trim()?$("#f-args").value.trim().split(/\s+/):[]; if(Object.keys(env).length)m.env=env; } return m; }
async function saveCap(){ const m=formToMcp(); if(!m.id){toast("ID必填",1);return;} if(editingId){ CAPS.mcps=CAPS.mcps.map(x=>x.id===editingId?m:x);} else { if((CAPS.mcps||[]).some(x=>x.id===m.id)){toast("ID已存在",1);return;} CAPS.mcps.push(m);} await saveCaps(); closeForm(); }
async function saveCaps(){ await api("/api/capabilities",{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify(CAPS)}); toast("能力库已保存"); renderCaps(); }
function closeForm(){ $("#cap-form").classList.add("hidden"); $("#cap-list").classList.remove("hidden"); editingId=null; $("#f-id").disabled=false; }

$("#btn-cap").onclick=()=>{ showView("cap"); loadCaps(); };
$("#btn-cap-add").onclick=()=>{ editingId=null; $("#cap-list").classList.add("hidden"); $("#cap-form").classList.remove("hidden"); $("#cap-form-title").textContent="新增 MCP"; ["f-id","f-label","f-cmd","f-args","f-env","f-desc"].forEach(i=>$("#"+i).value=""); $("#f-id").disabled=false; $("#f-type").value="stdio"; };
$("#f-save").onclick=saveCap; $("#f-cancel").onclick=closeForm;
// ===== Skill 管理 =====
let SKILLS=[];
async function loadSkills(){ const d=await api("/api/skills").catch(()=>({skills:[]})); SKILLS=d.skills||[]; renderSkillList(); }
function renderSkillList(){ const box=$("#skill-list"); if(!box)return; box.innerHTML= SKILLS.length? SKILLS.map(s=>`<div class="skill-item"><b>${esc(s.id)}</b><span class="muted">${esc(s.description||"")}</span></div>`).join("") : '<div class="muted">暂无 skill（点右上「＋ 新增 Skill」）</div>'; }
function renderSkills(sel){ const box=$("#c-skills"); if(!box)return; sel=sel||[]; box.innerHTML= SKILLS.length? SKILLS.map(s=>`<label class="chip"><input type="checkbox" value="${esc(s.id)}" ${sel.includes(s.id)?"checked":""}> ${esc(s.id)}</label>`).join("") : '<span class="muted">全局暂无 skill</span>'; }
$("#btn-skill-add").onclick=()=>{ $("#skill-form").classList.remove("hidden"); $("#s-id").value=""; $("#s-md").value=""; };
$("#s-cancel").onclick=()=>$("#skill-form").classList.add("hidden");
$("#s-save").onclick=async()=>{ const id=$("#s-id").value.trim(); if(!id){toast("ID必填",1);return;} const r=await api("/api/skills",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id,content:$("#s-md").value||undefined})}); if(r.ok){toast("Skill 已创建"); $("#skill-form").classList.add("hidden"); loadSkills();} else toast(r.error||"失败",1); };
$("#btn-gensoul").onclick=async()=>{ if(!current)return; const b=$("#btn-gensoul"); b.disabled=true; const old=b.textContent; b.textContent="生成中…"; const r=await api("/api/bots/"+encodeURIComponent(current)+"/gen-soul",{method:"POST"}); b.disabled=false; b.textContent=old; if(r.soul){ $("#c-soul").value=r.soul; toast("已生成草案，可微调后保存"); } else toast("生成失败",1); };
$("#btn-rename").onclick=async()=>{ if(!current)return; const nn=prompt("输入新名称：",current); if(!nn||nn===current)return; const r=await api("/api/bots/"+encodeURIComponent(current)+"/rename",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({name:nn})}); if(r.ok){ toast("已改名"); current=r.name; await refresh(); select(r.name); } else toast(r.error||"改名失败",1); };
$("#btn-reset").onclick=async()=>{ if(!current)return; if(!confirm("重置「"+current+"」？将清空对话上下文与工作记录，下次对话为全新会话（不可恢复）。"))return; const r=await api("/api/bots/"+encodeURIComponent(current)+"/reset",{method:"POST"}); toast(r.ok?"已重置上下文":"失败"); };
// ===== 工作计划 =====
function renderSched(){ const box=$("#sched-list"); if(!box)return; const S=window._sched||[];
  box.innerHTML= S.length? S.map((s,i)=>`<div class="sched-item ${s.enabled===false?"off":""}"><div class="sched-main"><b>${esc(s.name||"未命名")}</b><code>${esc(s.cron)}</code><div class="muted">${esc(s.prompt||"")}</div><div class="muted">→ 群 ${esc((s.chatId||"").slice(-10))} · ${s.source==="chat"?"对话创建":"手动"}</div></div><div class="sched-act"><button class="btn-quiet" data-t="${i}">${s.enabled===false?"启用":"停用"}</button><button class="btn-quiet danger" data-d="${i}">删除</button></div></div>`).join("") : '<div class="empty-state">还没有工作计划。<br>在群里对员工说「每天9点提醒我…」即可自动创建，这里可查看、停用或删除。</div>';
  box.querySelectorAll("[data-t]").forEach(b=>b.onclick=()=>{const i=+b.dataset.t;S[i].enabled=S[i].enabled===false;saveSched();});
  box.querySelectorAll("[data-d]").forEach(b=>b.onclick=()=>{if(confirm("删除该计划？")){S.splice(+b.dataset.d,1);saveSched();}}); }
async function saveSched(){ await api("/api/bots/"+encodeURIComponent(current),{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({schedules:window._sched})}); renderSched(); }
boot();
