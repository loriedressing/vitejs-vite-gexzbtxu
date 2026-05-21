import { useState, useEffect, useRef } from "react";

// ─── Constants ────────────────────────────────────────────────────────────────
const URSSAF_LORIE = 0.133;
const URSSAF_CONCI = 0.229;
const PART_CONCI = 0.5;
const SIREN = "102 503 687";
const EMETTEUR = "Loriedressing";
const EMETTEUR_ADDR = "";
const GOOGLE_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbyf8wbraEJt3z2ilmDJVttj6eiVhyJo_aNQ753rdsi8wf_WuQZpU5Hve-PkNAraW9bX/exec";

const INITIAL = {
  articles: [], virements: [], depenses: [], clientes: [],
  dailySnapshots: [],
  soldeInitial: 0,
  nextId: 1, nextVirId: 1, nextDepId: 1,
  nextFactNum: 12,
  nextArtNum: 1,
};

function load() {
  try { const s = localStorage.getItem("lorie_v4"); if (s) return { ...INITIAL, ...JSON.parse(s) }; } catch {}
  return INITIAL;
}
function save(s) { try { localStorage.setItem("lorie_v4", JSON.stringify(s)); } catch {} }

// ─── Theme ────────────────────────────────────────────────────────────────────
const C = {
  bg:"#0f0e17", surface:"#1a1826", card:"#221f33", border:"#2e2a45",
  accent:"#e8c547", text:"#f0ebe8", muted:"#8b85a8", danger:"#e85d75",
  lorie:"#5ecfb1", daffaire:"#c47fd4", conci:"#e8c547", banque:"#5ba4d4",
  closed:"#4a4560",
};

const CSS = `
@import url('https://fonts.googleapis.com/css2?family=DM+Serif+Display&family=DM+Sans:wght@300;400;500;600&display=swap');
*{box-sizing:border-box;margin:0;padding:0;}
body{background:${C.bg};color:${C.text};font-family:'DM Sans',sans-serif;}
input,select,textarea{background:${C.surface};border:1.5px solid ${C.border};color:${C.text};border-radius:8px;padding:8px 12px;font-family:'DM Sans',sans-serif;font-size:14px;width:100%;outline:none;transition:border-color .2s;}
input:focus,select:focus,textarea:focus{border-color:${C.accent};}
input[type=checkbox]{width:auto;cursor:pointer;accent-color:${C.accent};transform:scale(1.3);}
select option{background:${C.card};}
button{cursor:pointer;font-family:'DM Sans',sans-serif;}
::-webkit-scrollbar{width:5px;height:5px;}
::-webkit-scrollbar-track{background:${C.bg};}
::-webkit-scrollbar-thumb{background:${C.border};border-radius:3px;}
table{width:100%;border-collapse:collapse;font-size:13px;}
th{background:${C.border};color:${C.muted};padding:7px 10px;text-align:left;font-weight:600;font-size:11px;text-transform:uppercase;letter-spacing:.05em;white-space:nowrap;}
td{padding:7px 10px;border-bottom:1px solid ${C.border};vertical-align:middle;}
tr:hover td{background:rgba(255,255,255,.02);}
.chip{display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600;white-space:nowrap;}
.chip-v{background:rgba(94,207,177,.15);color:${C.lorie};}
.chip-s{background:rgba(139,133,168,.15);color:${C.muted};}
.chip-r{background:rgba(94,207,177,.15);color:${C.lorie};}
.chip-a{background:rgba(232,197,71,.15);color:${C.accent};}
.chip-c{background:rgba(74,69,96,.3);color:${C.muted};}
@media print{body{background:#fff;color:#000;}th{background:#eee;color:#333;}}
`;

// ─── Helpers ──────────────────────────────────────────────────────────────────
const eur = v => (isNaN(+v)||v===''||v==null) ? '—' : (+v).toFixed(2)+' €';
const fmtD = d => d ? new Date(d).toLocaleDateString('fr-FR') : '—';
const pad  = (n,l=3) => String(n).padStart(l,'0');
const artRef = n => `LD-${pad(n,4)}`;
const factRef = n => `FACT-2026-${pad(n)}`;
const clientPrefix = name => (name||'LD').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z]/g,'').slice(0,3).toUpperCase().padEnd(3,'X');
const artRefFor = (n, name) => `${clientPrefix(name)}-${pad(n,4)}`;

const monthKey = (d = new Date()) => {
  const date = d instanceof Date ? d : new Date(d);
  if (isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}`;
};
const monthLabel = key => {
  if (!key) return 'Sans date';
  const [y,m] = key.split('-');
  return new Date(+y, (+m||1)-1, 1).toLocaleDateString('fr-FR',{month:'long',year:'numeric'});
};
const encaissementDate = a => a.dateArgRecu || a.dateReception || a.dateVirement || a.dateAdded || '';
function buildUrssafRows(articles, depenses){
  const map = {};
  (articles||[]).forEach(a=>{
    if(a.statut !== 'Vendu' || !a.argRecu) return;
    const k = monthKey(encaissementDate(a));
    if(!k) return;
    if(!map[k]) map[k] = {mois:k, caLorie:0, caConci:0, urssafLorie:0, urssafConci:0, total:0, paye:0, reste:0};
    const pv = +a.prixVente || 0;
    if(a.type === 'loriedressing') map[k].caLorie += pv;
    if(a.type === 'conciergerie') map[k].caConci += pv * PART_CONCI;
  });
  (depenses||[]).forEach(d=>{
    const k = monthKey(d.date);
    if(!k) return;
    if(!map[k]) map[k] = {mois:k, caLorie:0, caConci:0, urssafLorie:0, urssafConci:0, total:0, paye:0, reste:0};
    if((d.categorie||'').toLowerCase() === 'urssaf') map[k].paye += (+d.montant || 0);
  });
  return Object.values(map).map(r=>{
    r.urssafLorie = r.caLorie * URSSAF_LORIE;
    r.urssafConci = r.caConci * URSSAF_CONCI;
    r.total = r.urssafLorie + r.urssafConci;
    r.reste = r.total - r.paye;
    return r;
  }).sort((a,b)=>b.mois.localeCompare(a.mois));
}

// ─── Sub-components ───────────────────────────────────────────────────────────
function Stat({label,value,color,sub}){
  return(
    <div style={{background:C.card,border:`1px solid ${color||C.border}`,borderRadius:12,padding:'13px 17px',minWidth:130}}>
      <div style={{color:C.muted,fontSize:11,textTransform:'uppercase',letterSpacing:'.07em',marginBottom:4}}>{label}</div>
      <div style={{color:color||C.text,fontSize:19,fontFamily:"'DM Serif Display',serif"}}>{value}</div>
      {sub&&<div style={{color:C.muted,fontSize:11,marginTop:3}}>{sub}</div>}
    </div>
  );
}

function F({label,children,span}){
  return(
    <div style={{gridColumn:span?`span ${span}`:undefined}}>
      {label&&<div style={{color:C.muted,fontSize:12,marginBottom:5}}>{label}</div>}
      {children}
    </div>
  );
}

function Btn({children,onClick,col,outline,sm,full,danger}){
  const bg=outline?'transparent':(danger?C.danger:(col||C.accent));
  const fc=outline?(danger?C.danger:(col||C.muted)):(danger?'#fff':'#000');
  return(
    <button onClick={onClick} style={{
      background:bg,border:`1.5px solid ${outline?(danger?C.danger:(col||C.border)):'transparent'}`,
      color:fc,padding:sm?'5px 11px':(full?'13px':'8px 16px'),
      width:full?'100%':undefined,borderRadius:8,fontWeight:600,fontSize:sm?12:13,
      transition:'opacity .15s'
    }}>{children}</button>
  );
}

// ─── PDF Generators ───────────────────────────────────────────────────────────
function printHTML(html) {
  const blob = new Blob([html], {type:'text/html'});
  const url = URL.createObjectURL(blob);
  const w = window.open(url,'_blank');
  if(w){ setTimeout(()=>{ w.print(); },600); }
}

function generateBonPDF(cliente, articles, virement, clientes_data) {
  const cd = clientes_data.find(c=>c.name===cliente)||{};
  const date = virement?.date || new Date().toISOString().slice(0,10);
  const montant = virement?.montant || articles.reduce((s,a)=>s+(+a.prixVente||0)*PART_CONCI,0);
  const facture = articles.find(a=>a.facture)?.facture || '';
  const rows = articles.map(a=>{
    const pv = +a.prixVente||0;
    const part = pv*PART_CONCI;
    return `<tr>
      <td style="padding:7px 10px;border-bottom:1px solid #eee;">${a.ref||''}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #eee;">${a.article}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #eee;">${a.facture||''}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #eee;text-align:right;">${pv.toFixed(2)} €</td>
      <td style="padding:7px 10px;border-bottom:1px solid #eee;text-align:right;">${part.toFixed(2)} €</td>
    </tr>`;
  }).join('');

  const html = `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>Bon de versement</title><style>
    body{font-family:Arial,sans-serif;font-size:13px;color:#1a1a1a;margin:0;padding:30px;}
    h1{font-size:22px;margin:0 0 4px;}.header{display:flex;justify-content:space-between;margin-bottom:30px;}.doc-info{text-align:right;}
    .sep{border:none;border-top:2px solid #1a1a1a;margin:18px 0;}.parties{display:flex;gap:40px;margin-bottom:24px;}.partie{flex:1;background:#f8f8f8;padding:14px;border-radius:6px;}
    .partie h3{font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:#777;margin-bottom:8px;}table{width:100%;border-collapse:collapse;margin-bottom:20px;}th{background:#1a1a1a;color:#fff;padding:8px 10px;text-align:left;font-size:12px;}
    .total-box{background:#f0f0f0;padding:14px 18px;border-radius:6px;text-align:right;margin-bottom:24px;}.total-val{font-size:20px;font-weight:700;color:#1a1a1a;}.mentions{font-size:11px;color:#888;border-top:1px solid #ddd;padding-top:14px;margin-top:10px;}
  </style></head><body>
    <div class="header"><div><h1>${EMETTEUR}</h1><div style="color:#555;font-size:12px;margin-top:4px;">SIREN : ${SIREN}</div>${EMETTEUR_ADDR?`<div style="color:#555;font-size:12px;">${EMETTEUR_ADDR}</div>`:''}</div>
    <div class="doc-info"><div style="font-size:18px;font-weight:700;color:#1a1a1a;">BON DE VERSEMENT</div><div style="font-size:13px;color:#555;margin-top:6px;">Date : ${fmtD(date)}</div><div style="font-size:13px;color:#555;">Lieu : France</div>${facture?`<div style="font-size:13px;color:#555;">Facture liée : ${facture}</div>`:''}</div></div>
    <hr class="sep"/><div class="parties"><div class="partie"><h3>Émetteur</h3><strong>${EMETTEUR}</strong><br/>SIREN : ${SIREN}<br/>Micro-entrepreneur</div><div class="partie"><h3>Bénéficiaire</h3><strong>${cd.prenom||''} ${cd.nom||cliente}</strong><br/>${cd.adresse?cd.adresse+'<br/>':''}${cd.email?cd.email+'<br/>':''}</div></div>
    <table><thead><tr><th>Réf.</th><th>Désignation</th><th>N° facture</th><th style="text-align:right;">Prix vente</th><th style="text-align:right;">Part cliente</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="total-box"><div>Montant total versé à la cliente</div><div class="total-val">${(+montant).toFixed(2)} €</div></div>
    <div style="background:#fff8e6;border:1px solid #f0d060;border-radius:6px;padding:14px 18px;margin-bottom:20px;font-size:13px;"><strong>Mode de versement :</strong> Virement bancaire<br/><strong>Note :</strong> ${virement?.note||'Versement de la part client dans le cadre du service de conciergerie Loriedressing.'}</div>
    <div class="mentions">Ce bon de versement atteste du paiement effectué par ${EMETTEUR} (SIREN ${SIREN}) au titre des articles vendus via le service de conciergerie. TVA non applicable, art. 293 B du CGI. Document généré le ${fmtD(new Date().toISOString().slice(0,10))}.</div>
  </body></html>`;
  printHTML(html);
}

function generateFacturePrestationPDF(cliente, articles, clientes_data) {
  const cd = clientes_data.find(c=>c.name===cliente)||{};
  const date = new Date().toISOString().slice(0,10);
  const facture = articles.find(a=>a.facture)?.facture || 'FACTURE À COMPLÉTER';
  const totalVente = articles.reduce((s,a)=>s+(+a.prixVente||0),0);
  const commission = totalVente * PART_CONCI;
  const rows = articles.map(a=>{
    const pv = +a.prixVente||0;
    return `<tr>
      <td style="padding:7px 10px;border-bottom:1px solid #eee;">${a.ref||''}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #eee;">${a.article}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #eee;text-align:right;">${pv.toFixed(2)} €</td>
      <td style="padding:7px 10px;border-bottom:1px solid #eee;text-align:right;">${(pv*PART_CONCI).toFixed(2)} €</td>
    </tr>`;
  }).join('');
  const html = `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>Facture prestation</title><style>
    body{font-family:Arial,sans-serif;font-size:13px;color:#1a1a1a;margin:0;padding:30px;}
    h1{font-size:22px;margin:0 0 4px;}.header{display:flex;justify-content:space-between;margin-bottom:30px;}.doc-info{text-align:right;}.sep{border:none;border-top:2px solid #1a1a1a;margin:18px 0;}.parties{display:flex;gap:40px;margin-bottom:24px;}.partie{flex:1;background:#f8f8f8;padding:14px;border-radius:6px;}.partie h3{font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:#777;margin-bottom:8px;}table{width:100%;border-collapse:collapse;margin-bottom:20px;}th{background:#1a1a1a;color:#fff;padding:8px 10px;text-align:left;font-size:12px;}.total-box{background:#f0f0f0;padding:14px 18px;border-radius:6px;text-align:right;margin-bottom:24px;}.total-val{font-size:22px;font-weight:700;color:#1a1a1a;}.mentions{font-size:11px;color:#888;border-top:1px solid #ddd;padding-top:14px;margin-top:10px;}
  </style></head><body>
    <div class="header"><div><h1>${EMETTEUR}</h1><div style="color:#555;font-size:12px;margin-top:4px;">SIREN : ${SIREN}</div>${EMETTEUR_ADDR?`<div style="color:#555;font-size:12px;">${EMETTEUR_ADDR}</div>`:''}</div>
    <div class="doc-info"><div style="font-size:20px;font-weight:700;color:#1a1a1a;">FACTURE DE PRESTATION</div><div style="font-size:13px;color:#555;margin-top:6px;">N° : ${facture}</div><div style="font-size:13px;color:#555;">Date : ${fmtD(date)}</div><div style="font-size:13px;color:#555;">Lieu : France</div></div></div>
    <hr class="sep"/><div class="parties"><div class="partie"><h3>Prestataire</h3><strong>${EMETTEUR}</strong><br/>SIREN : ${SIREN}<br/>Micro-entrepreneur</div><div class="partie"><h3>Cliente</h3><strong>${cd.prenom||''} ${cd.nom||cliente}</strong><br/>${cd.adresse?cd.adresse+'<br/>':''}${cd.email?cd.email+'<br/>':''}</div></div>
    <table><thead><tr><th>Réf.</th><th>Désignation</th><th style="text-align:right;">Prix vente</th><th style="text-align:right;">Prestation 50%</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="total-box"><div>Total ventes : ${totalVente.toFixed(2)} €</div><div style="margin-top:6px;">Montant prestation Loriedressing</div><div class="total-val">${commission.toFixed(2)} €</div></div>
    <div class="mentions">TVA non applicable, art. 293 B du CGI. Facture émise par ${EMETTEUR}, SIREN ${SIREN}. Prestation de conciergerie correspondant à 50% du prix de vente des articles listés ci-dessus. Document généré le ${fmtD(date)}.</div>
  </body></html>`;
  printHTML(html);
}


function generateCloturePDF(clienteObj, articles, virements) {
  const c = clienteObj || {};
  const cliente = c.name || '';
  const date = new Date().toISOString().slice(0,10);
  const totalVente = articles.reduce((sum,a)=>sum+(+a.prixVente||0),0);
  const partCliente = totalVente * PART_CONCI;
  const partLorie = partCliente;
  const urssaf = partLorie * URSSAF_CONCI;
  const netLorie = partLorie - urssaf;
  const totalVerse = virements.reduce((sum,v)=>sum+(+v.montant||0),0);
  const reste = partCliente - totalVerse;
  const rows = articles.map(a=>{
    const pv = +a.prixVente||0;
    const facturePayee = virements.some(v=>v.facture && v.facture===a.facture);
    return `<tr>
      <td style="padding:7px 10px;border-bottom:1px solid #eee;">${a.ref||''}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #eee;">${a.article}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #eee;">${a.facture||''}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #eee;text-align:right;">${pv.toFixed(2)} €</td>
      <td style="padding:7px 10px;border-bottom:1px solid #eee;text-align:right;">${(pv*PART_CONCI).toFixed(2)} €</td>
      <td style="padding:7px 10px;border-bottom:1px solid #eee;text-align:center;">${facturePayee?'Payée':'Non payée'}</td>
    </tr>`;
  }).join('');
  const html = `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>Clôture conciergerie</title><style>
    body{font-family:Arial,sans-serif;font-size:13px;color:#1a1a1a;margin:0;padding:30px;}
    h1{font-size:22px;margin:0 0 4px;}.header{display:flex;justify-content:space-between;margin-bottom:25px;}.doc-info{text-align:right;}.sep{border:none;border-top:2px solid #1a1a1a;margin:16px 0;}.box{background:#f8f8f8;border-radius:6px;padding:14px;margin-bottom:16px;}table{width:100%;border-collapse:collapse;margin-bottom:20px;}th{background:#1a1a1a;color:#fff;padding:8px 10px;text-align:left;font-size:12px;}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:16px 0;}.stat{background:#f0f0f0;padding:12px;border-radius:6px;}.stat b{display:block;font-size:18px;margin-top:3px;}.mentions{font-size:11px;color:#888;border-top:1px solid #ddd;padding-top:14px;margin-top:10px;}
  </style></head><body>
    <div class="header"><div><h1>${EMETTEUR}</h1><div>SIREN : ${SIREN}</div></div><div class="doc-info"><div style="font-size:20px;font-weight:700;">RÉCAPITULATIF DE CLÔTURE</div><div>Date de clôture : ${fmtD(date)}</div><div>Cliente : ${cliente}</div></div></div>
    <hr class="sep"/><div class="box"><strong>Cliente</strong><br/>${c.prenom||''} ${c.nom||cliente}<br/>${c.adresse?c.adresse+'<br/>':''}${c.email?c.email:''}</div>
    <div class="grid"><div class="stat">Total ventes<b>${totalVente.toFixed(2)} €</b></div><div class="stat">Part cliente<b>${partCliente.toFixed(2)} €</b></div><div class="stat">Déjà versé<b>${totalVerse.toFixed(2)} €</b></div><div class="stat">Reste dû cliente<b>${reste.toFixed(2)} €</b></div><div class="stat">Part Loriedressing brute<b>${partLorie.toFixed(2)} €</b></div><div class="stat">Net Lorie estimé<b>${netLorie.toFixed(2)} €</b></div></div>
    <table><thead><tr><th>Réf.</th><th>Désignation</th><th>Facture</th><th style="text-align:right;">Prix vente</th><th style="text-align:right;">Part cliente</th><th style="text-align:center;">Paiement</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="mentions">Document récapitulatif de clôture généré par ${EMETTEUR}, SIREN ${SIREN}. TVA non applicable, art. 293 B du CGI.</div>
  </body></html>`;
  printHTML(html);
}


function snapshotKey(d=new Date()){
  return d.toISOString().slice(0,10);
}

function cleanSnapshotData(s){
  const copy = {...(s||{})};
  delete copy.dailySnapshots;
  delete copy.lastCloudSave;
  return copy;
}

// ─── Main App ─────────────────────────────────────────────────────────────────
export default function App(){
  const [st,setSt]  = useState(load);
  const [tab,setTab] = useState(0);
  const [conciIdx,setConciIdx] = useState(0);
  const [toast,setToast] = useState(null);
  const [syncStatus,setSyncStatus] = useState('');
  const [cloudReady,setCloudReady] = useState(false);
  const isRestoringRef = useRef(false);
  const autoSaveTimerRef = useRef(null);
  const lastSavedJsonRef = useRef('');
  const [showArt,setShowArt] = useState(true);
  const [showVir,setShowVir] = useState(false);
  const [showDep,setShowDep] = useState(false);
  const BLANK_ART = {type:'loriedressing',statut:'En stock',article:'',facture:'',prixAchat:'',prixSansRemise:'',prixVente:'',dateReception:'',dateVirement:'',cliente:'',argRecu:false,dateArgRecu:'',note:'',factureManuelle:''};
  const [artForm,setArtForm] = useState(BLANK_ART);
  const [virForm,setVirForm] = useState({cliente:'',facture:'',montant:'',date:'',note:''});
  const [depForm,setDepForm] = useState({intitule:'',montant:'',date:'',categorie:'achat stock',note:''});
  const [editArtId,setEditArtId] = useState(null);
  const [editFactVal,setEditFactVal] = useState('');
  const [editPrixId,setEditPrixId] = useState(null);
  const [editPrixVal,setEditPrixVal] = useState('');
  const [selectedFacture,setSelectedFacture] = useState('');
  const [addClienteModal,setAddClienteModal] = useState(false);
  const [newClienteForm,setNewClienteForm] = useState({name:'',nom:'',prenom:'',adresse:'',email:''});
  const [editClienteIdx,setEditClienteIdx] = useState(null);
  const [editClienteForm,setEditClienteForm] = useState({});
  function toast_(msg,ok=true){ setToast({msg,ok}); setTimeout(()=>setToast(null),2800); }

  function creerSnapshotQuotidien(force=false){
    const today = snapshotKey();
    setSt(s=>{
      const snaps = Array.isArray(s.dailySnapshots) ? s.dailySnapshots : [];
      if(!force && snaps.some(x=>x.date===today)) return s;
      const snapshot = {
        date: today,
        createdAt: new Date().toISOString(),
        data: cleanSnapshotData(s)
      };
      const nextSnaps = [...snaps.filter(x=>x.date!==today), snapshot].slice(-30);
      return {...s, dailySnapshots: nextSnaps};
    });
    if(force) toast_('✓ Sauvegarde quotidienne créée');
  }

  function restaurerDernierSnapshot(){
    const snaps = Array.isArray(st.dailySnapshots) ? st.dailySnapshots : [];
    if(!snaps.length){ toast_('Aucune sauvegarde quotidienne disponible', false); return; }
    const last = snaps[snaps.length-1];
    if(!window.confirm(`Restaurer la sauvegarde du ${fmtD(last.date)} ? Les données actuelles seront remplacées.`)) return;
    setSt({...INITIAL, ...last.data, dailySnapshots: snaps});
    toast_('✓ Sauvegarde quotidienne restaurée');
  }

  async function envoyerGoogleSheets(payload, silent=false){
    try{
      const dataToSave = {...payload,lastCloudSave:new Date().toISOString()};
      const json = JSON.stringify(dataToSave);
      if(json===lastSavedJsonRef.current && silent) return;
      setSyncStatus('Sauvegarde...');
      await fetch(GOOGLE_SCRIPT_URL,{method:'POST',mode:'no-cors',headers:{'Content-Type':'text/plain;charset=utf-8'},body:json});
      lastSavedJsonRef.current = json;
      setSyncStatus('Synchronisé');
      if(!silent) toast_('✓ Sauvegarde envoyée vers Google Sheets');
    }catch(err){
      console.error(err);
      setSyncStatus('Erreur sync');
      if(!silent) toast_('Erreur sauvegarde Google Sheets',false);
    }
  }

  async function chargerGoogleSheets({silent=false, confirm=false}={}){
    if(confirm && !window.confirm('Restaurer depuis Google Sheets ? Les données affichées dans cette app seront remplacées.')) return;
    try{
      isRestoringRef.current = true;
      setSyncStatus('Chargement cloud...');
      const res = await fetch(GOOGLE_SCRIPT_URL+'?t='+Date.now());
      const data = await res.json();
      if(!data || Object.keys(data).length===0){
        setCloudReady(true);
        setSyncStatus('Aucune sauvegarde cloud');
        if(!silent) toast_('Aucune sauvegarde trouvée',false);
        return;
      }
      const cleanData = {...INITIAL,...data};
      setSt(cleanData);
      lastSavedJsonRef.current = JSON.stringify({...cleanData,lastCloudSave:data.lastCloudSave});
      setCloudReady(true);
      setSyncStatus('Synchronisé');
      if(!silent) toast_('✓ Données restaurées depuis Google Sheets');
    }catch(err){
      console.error(err);
      setCloudReady(true);
      setSyncStatus('Mode local');
      if(!silent) toast_('Restauration impossible. Vérifie le déploiement Apps Script.',false);
    }finally{
      setTimeout(()=>{ isRestoringRef.current = false; },250);
    }
  }

  useEffect(()=>{ chargerGoogleSheets({silent:true}); },[]);

  useEffect(()=>{
    if(!cloudReady || isRestoringRef.current) return;
    const today = snapshotKey();
    const snaps = Array.isArray(st.dailySnapshots) ? st.dailySnapshots : [];
    if(!snaps.some(x=>x.date===today)) creerSnapshotQuotidien(false);
  },[cloudReady]);

  useEffect(()=>{
    save(st);
    if(!cloudReady || isRestoringRef.current) return;
    if(autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(()=>envoyerGoogleSheets(st,true),1200);
    return ()=>{ if(autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current); };
  },[st,cloudReady]);

  function sauvegarderGoogleSheets(){ envoyerGoogleSheets(st,false); }
  function restaurerGoogleSheets(){ chargerGoogleSheets({silent:false,confirm:true}); }
  function nextFact(){ return factRef(st.nextFactNum||12); }
  function nextArt() { return artRefFor(st.nextArtNum||1, artForm.type==='conciergerie'?artForm.cliente:'LD'); }
  function addArticle(){
    if(!artForm.article.trim()){ toast_('Renseigne l\'article',false); return; }
    if(artForm.type==='conciergerie' && !artForm.cliente){ toast_('Choisis la cliente conciergerie avant de valider',false); return; }
    const ref = artRefFor(st.nextArtNum||1, artForm.type==='conciergerie'?artForm.cliente:'LD');
    let facture = artForm.factureManuelle || artForm.facture;
    let nf = st.nextFactNum||12;
    if(artForm.type==='loriedressing' && artForm.statut==='Vendu' && !facture){ facture = factRef(nf); nf++; }
    const a = {...artForm, facture, ref, id:st.nextId, dateAdded:new Date().toISOString()};
    delete a.factureManuelle;
    setSt(s=>({...s, articles:[...s.articles,a], nextId:s.nextId+1, nextFactNum: nf, nextArtNum:(s.nextArtNum||1)+1 }));
    setArtForm(BLANK_ART);
    toast_('✓ Article ajouté — tous les onglets mis à jour !');
  }
  function delArticle(id){ setSt(s=>({...s,articles:s.articles.filter(a=>a.id!==id)})); toast_('Article supprimé'); }
  function toggleArgRecu(id){ setSt(s=>({...s,articles:s.articles.map(a=>a.id===id?{...a,argRecu:!a.argRecu,dateArgRecu:!a.argRecu?new Date().toISOString().slice(0,10):''}:a)})); toast_('✓ Encaissement mis à jour'); }
  function toggleStatut(id){ setSt(s=>{ let nf=s.nextFactNum||12; const articles=s.articles.map(a=>{ if(a.id!==id) return a; const ns=a.statut==='En stock'?'Vendu':'En stock'; let facture=a.facture; if(a.type==='loriedressing'&&ns==='Vendu'&&!facture){ facture=factRef(nf); nf++; } return{...a,statut:ns,facture}; }); return{...s,articles,nextFactNum:nf}; }); }
  function assignFacture(id, val){ setSt(s=>({...s,articles:s.articles.map(a=>a.id===id?{...a,facture:val}:a)})); setEditArtId(null); toast_('✓ Numéro de facture mis à jour'); }
  function assignPrixVente(id, val){ setSt(s=>({...s,articles:s.articles.map(a=>a.id===id?{...a,prixVente:val,statut:'Vendu'}:a)})); setEditPrixId(null); toast_('✓ Prix de vente mis à jour'); }
  function updateArticleField(id, field, val){ setSt(s=>({...s,articles:s.articles.map(a=>a.id===id?{...a,[field]:val}:a)})); toast_('✓ Article mis à jour'); }
  function addCliente(){ if(!newClienteForm.name.trim()){ toast_('Renseigne un nom d\'onglet',false); return; } const c={...newClienteForm, id:Date.now(), closed:false}; setSt(s=>({...s,clientes:[...s.clientes,c]})); setNewClienteForm({name:'',nom:'',prenom:'',adresse:'',email:''}); setAddClienteModal(false); setConciIdx(st.clientes.length); toast_('✓ Conciergerie créée !'); }
  function updateCliente(id, data){ setSt(s=>({...s,clientes:s.clientes.map(c=>c.id===id?{...c,...data}:c)})); toast_('✓ Informations mises à jour'); }
  function toggleClosedCliente(id){ const cli=st.clientes.find(c=>c.id===id); if(!cli) return; if(!cli.closed){ const arts=st.articles.filter(a=>a.type==='conciergerie'&&a.statut==='Vendu'&&a.cliente===cli.name); const virs=st.virements.filter(v=>v.cliente===cli.name); generateCloturePDF(cli, arts, virs); setSt(s=>({...s,clientes:s.clientes.map(c=>c.id===id?{...c,closed:true,closedDate:new Date().toISOString().slice(0,10)}:c)})); toast_('✓ Conciergerie clôturée + PDF généré'); } else { setSt(s=>({...s,clientes:s.clientes.map(c=>c.id===id?{...c,closed:false,closedDate:''}:c)})); toast_('Conciergerie réouverte'); } }
  function renameCliente(id, newName){ if(!newName.trim()) return; const old = st.clientes.find(c=>c.id===id)?.name; setSt(s=>({...s, clientes:s.clientes.map(c=>c.id===id?{...c,name:newName}:c), articles:s.articles.map(a=>a.cliente===old?{...a,cliente:newName}:a), virements:s.virements.map(v=>v.cliente===old?{...v,cliente:newName}:v)})); toast_('✓ Nom mis à jour partout !'); }
  function addVirement(){ if(!virForm.cliente||!virForm.montant){ toast_('Renseigne cliente et montant',false); return; } const v={...virForm,id:st.nextVirId,date:virForm.date||new Date().toISOString().slice(0,10)}; setSt(s=>({...s,virements:[...s.virements,v],nextVirId:s.nextVirId+1})); setVirForm({cliente:'',facture:'',montant:'',date:'',note:''}); toast_('✓ Virement enregistré'); }
  function delVirement(id){ setSt(s=>({...s,virements:s.virements.filter(v=>v.id!==id)})); }
  function addDepense(){ if(!depForm.intitule.trim()||!depForm.montant){ toast_('Renseigne intitulé et montant',false); return; } const d={...depForm,id:st.nextDepId,date:depForm.date||new Date().toISOString().slice(0,10)}; setSt(s=>({...s,depenses:[...s.depenses,d],nextDepId:s.nextDepId+1})); setDepForm({intitule:'',montant:'',date:'',categorie:'achat stock',note:''}); toast_('✓ Dépense enregistrée'); }
  function delDepense(id){ setSt(s=>({...s,depenses:s.depenses.filter(d=>d.id!==id)})); }
  const lorie = st.articles.filter(a=>a.type==='loriedressing'&&a.statut==='Vendu');
  const daff = st.articles.filter(a=>a.type==='daffaire'&&a.statut==='Vendu');
  const conciAll = st.articles.filter(a=>a.type==='conciergerie'&&a.statut==='Vendu');
  const caLorie=lorie.reduce((s,a)=>s+(+a.prixVente||0),0), uLorie=caLorie*URSSAF_LORIE, nLorie=caLorie-uLorie;
  const caDaff=daff.reduce((s,a)=>s+(+a.prixVente||0),0), bDaff=daff.reduce((s,a)=>s+((+a.prixVente||0)-(+a.prixAchat||0)),0);
  function getCD(name){ const arts=conciAll.filter(a=>a.cliente===name); const tv=arts.reduce((s,a)=>s+(+a.prixVente||0),0); const part=tv*PART_CONCI, urssaf=part*URSSAF_CONCI, net=part-urssaf; const virs=st.virements.filter(v=>v.cliente===name); const tVerse=virs.reduce((s,v)=>s+(+v.montant||0),0); return{arts,tv,part,urssaf,net,virs,tVerse,restedu:part-tVerse}; }
  const tCaC=st.clientes.reduce((s,c)=>s+getCD(c.name).tv,0), tNetC=st.clientes.reduce((s,c)=>s+getCD(c.name).net,0), tUC=st.clientes.reduce((s,c)=>s+getCD(c.name).urssaf,0);
  const vRecues=st.articles.filter(a=>a.statut==='Vendu'&&a.argRecu).reduce((s,a)=>s+(+a.prixVente||0),0), vAttente=st.articles.filter(a=>a.statut==='Vendu'&&!a.argRecu).reduce((s,a)=>s+(+a.prixVente||0),0);
  const tDep=(st.depenses||[]).reduce((s,d)=>s+(+d.montant||0),0), tVir=st.virements.reduce((s,v)=>s+(+v.montant||0),0), solde=(+st.soldeInitial||0)+vRecues-tDep-tVir;
  const urssafRows = buildUrssafRows(st.articles, st.depenses||[]);
  const currentUrssaf = urssafRows.find(r=>r.mois===monthKey()) || {mois:monthKey(), caLorie:0, caConci:0, urssafLorie:0, urssafConci:0, total:0, paye:0, reste:0};
  const MAIN_TABS = ['🏠 Saisie','📊 Récap','👗 Loriedressing','🛍️ D\'affaire','💼 Conciergerie','🏦 Compte','🧾 URSSAF','🧾 Dépenses'];
  const tabC = [C.accent,C.lorie,C.lorie,C.daffaire,C.conci,C.banque,C.danger,C.danger];
  const sortedClientes = [...st.clientes].sort((a,b)=>(a.closed===b.closed?0:(a.closed?1:-1))); const curCliente = sortedClientes[conciIdx] || sortedClientes[0] || null; const curCD = curCliente ? getCD(curCliente.name) : null;
  return(
    <div style={{minHeight:'100vh'}}><style>{CSS}</style>
      {toast&&<div style={{position:'fixed',top:16,right:16,zIndex:9999,background:toast.ok?C.lorie:C.danger,color:'#000',padding:'10px 18px',borderRadius:10,fontWeight:700,fontSize:14,boxShadow:'0 4px 20px rgba(0,0,0,.5)'}}>{toast.msg}</div>}
      {addClienteModal&&<div style={{position:'fixed',inset:0,background:'rgba(0,0,0,.7)',zIndex:9000,display:'flex',alignItems:'center',justifyContent:'center',padding:20}}><div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:16,padding:28,width:'100%',maxWidth:480}}><h3 style={{fontFamily:"'DM Serif Display',serif",fontSize:20,marginBottom:20,color:C.conci}}>Fiche cliente conciergerie</h3><div style={{display:'flex',flexDirection:'column',gap:14}}><F label="Nom de l'onglet (affiché partout) *"><input value={newClienteForm.name} onChange={e=>setNewClienteForm(f=>({...f,name:e.target.value}))} placeholder="ex: Lucie M." /></F><div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:12}}><F label="Prénom"><input value={newClienteForm.prenom} onChange={e=>setNewClienteForm(f=>({...f,prenom:e.target.value}))} placeholder="Prénom" /></F><F label="Nom"><input value={newClienteForm.nom} onChange={e=>setNewClienteForm(f=>({...f,nom:e.target.value}))} placeholder="Nom" /></F></div><F label="Adresse"><textarea rows={2} value={newClienteForm.adresse} onChange={e=>setNewClienteForm(f=>({...f,adresse:e.target.value}))} placeholder="Adresse postale..." /></F><F label="Email"><input type="email" value={newClienteForm.email} onChange={e=>setNewClienteForm(f=>({...f,email:e.target.value}))} placeholder="email@..." /></F></div><div style={{display:'flex',gap:10,marginTop:20}}><Btn full onClick={addCliente} col={C.conci}>✓ Créer la conciergerie</Btn><Btn onClick={()=>setAddClienteModal(false)} outline>Annuler</Btn></div></div></div>}
      <div style={{background:C.surface,borderBottom:`1px solid ${C.border}`,padding:'0 18px'}}><div style={{maxWidth:1160,margin:'0 auto'}}><div style={{padding:'16px 0 0',display:'flex',alignItems:'baseline',gap:12}}><h1 style={{fontFamily:"'DM Serif Display',serif",fontSize:24,color:C.accent}}>Loriedressing</h1><span style={{color:C.muted,fontSize:12}}>SIREN {SIREN}</span><div style={{marginLeft:'auto',display:'flex',gap:8,flexWrap:'wrap'}}><button onClick={sauvegarderGoogleSheets} style={{background:C.lorie,border:'none',color:'#000',padding:'7px 11px',borderRadius:8,fontWeight:700,fontSize:12}}>☁️ Sauvegarder</button><button onClick={restaurerGoogleSheets} style={{background:'transparent',border:`1px solid ${C.border}`,color:C.muted,padding:'7px 11px',borderRadius:8,fontWeight:700,fontSize:12}}>↩ Restaurer</button><button onClick={()=>creerSnapshotQuotidien(true)} style={{background:'transparent',border:`1px solid ${C.border}`,color:C.accent,padding:'7px 11px',borderRadius:8,fontWeight:700,fontSize:12}}>📅 Backup jour</button><button onClick={restaurerDernierSnapshot} style={{background:'transparent',border:`1px solid ${C.border}`,color:C.muted,padding:'7px 11px',borderRadius:8,fontWeight:700,fontSize:12}}>↶ Backup</button>{syncStatus&&<span style={{color:C.muted,fontSize:11,alignSelf:'center'}}>{syncStatus} · {(st.dailySnapshots||[]).length} backups</span>}</div></div><div style={{display:'flex',gap:1,marginTop:12,overflowX:'auto'}}>{MAIN_TABS.map((t,i)=><button key={i} onClick={()=>setTab(i)} style={{background:tab===i?C.card:'transparent',border:'none',borderBottom:`2px solid ${tab===i?tabC[i]:'transparent'}`,color:tab===i?tabC[i]:C.muted,padding:'8px 13px',fontSize:13,fontWeight:600,whiteSpace:'nowrap',borderRadius:'8px 8px 0 0',transition:'all .15s'}}>{t}</button>)}</div></div></div>
      <div style={{maxWidth:1160,margin:'0 auto',padding:20}}>
        {tab===0&&<div style={{display:'flex',flexDirection:'column',gap:16}}><div style={{display:'flex',gap:8,flexWrap:'wrap'}}>{[{k:'art',label:'➕ Nouvel article',show:showArt,set:setShowArt,col:C.accent},{k:'vir',label:'💸 Virement cliente',show:showVir,set:setShowVir,col:C.daffaire},{k:'dep',label:'🛒 Dépense / Achat',show:showDep,set:setShowDep,col:C.danger}].map(b=><button key={b.k} onClick={()=>b.set(!b.show)} style={{padding:'8px 16px',borderRadius:9,fontSize:13,fontWeight:600,border:`1.5px solid ${b.show?b.col:C.border}`,background:b.show?`${b.col}18`:'transparent',color:b.show?b.col:C.muted}}>{b.label}</button>)}</div>
          {showArt&&<div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:14,padding:20}}><div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:16,flexWrap:'wrap',gap:10}}><h3 style={{fontFamily:"'DM Serif Display',serif",fontSize:17}}>Nouvel article</h3><div style={{display:'flex',gap:10,color:C.muted,fontSize:12}}><span>Réf. auto : <strong style={{color:C.lorie}}>{nextArt()}</strong></span><span>Facture auto : <strong style={{color:C.accent}}>{nextFact()}</strong></span></div></div><div style={{display:'flex',gap:8,marginBottom:16}}>{[{val:'loriedressing',label:'👗 Loriedressing',col:C.lorie},{val:'daffaire',label:"🛍️ D'affaire",col:C.daffaire},{val:'conciergerie',label:'💼 Conciergerie',col:C.conci}].map(o=><button key={o.val} onClick={()=>setArtForm(f=>({...f,type:o.val}))} style={{flex:1,padding:'8px 4px',borderRadius:9,fontWeight:700,fontSize:13,border:`2px solid ${artForm.type===o.val?o.col:C.border}`,background:artForm.type===o.val?`${o.col}18`:'transparent',color:artForm.type===o.val?o.col:C.muted}}>{o.label}</button>)}</div><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(180px,1fr))',gap:12}}><F label="Statut"><select value={artForm.statut} onChange={e=>setArtForm(f=>({...f,statut:e.target.value}))}><option>En stock</option><option>Vendu</option></select></F><F label="Désignation de l'article *" span={2}><input value={artForm.article} onChange={e=>setArtForm(f=>({...f,article:e.target.value}))} placeholder="ex: pantalon kaki antik batik" onKeyDown={e=>e.key==='Enter'&&addArticle()} /></F>{artForm.type==='conciergerie'&&<F label="Cliente conciergerie"><select value={artForm.cliente} onChange={e=>setArtForm(f=>({...f,cliente:e.target.value}))}><option value="">-- Choisir --</option>{st.clientes.filter(c=>!c.closed).map(c=><option key={c.id}>{c.name}</option>)}</select></F>}<F label="N° Facture (laisser vide = auto)"><input value={artForm.factureManuelle} onChange={e=>setArtForm(f=>({...f,factureManuelle:e.target.value}))} placeholder={artForm.type==='loriedressing'?nextFact():'optionnel — peut être saisi plus tard'} /></F><F label="Prix d'achat (€)"><input type="number" step="0.01" value={artForm.prixAchat} onChange={e=>setArtForm(f=>({...f,prixAchat:e.target.value}))} placeholder="0.00" /></F>{artForm.type==='loriedressing'&&<F label="Prix sans remise (€)"><input type="number" step="0.01" value={artForm.prixSansRemise} onChange={e=>setArtForm(f=>({...f,prixSansRemise:e.target.value}))} placeholder="0.00" /></F>}<F label="Prix de vente (€)"><input type="number" step="0.01" value={artForm.prixVente} onChange={e=>setArtForm(f=>({...f,prixVente:e.target.value}))} placeholder="0.00" /></F>{artForm.statut==='Vendu'&&<><F label="Date réception argent"><input type="date" value={artForm.dateReception} onChange={e=>setArtForm(f=>({...f,dateReception:e.target.value}))} /></F><F label="Date de virement"><input type="date" value={artForm.dateVirement} onChange={e=>setArtForm(f=>({...f,dateVirement:e.target.value}))} /></F><F label=" "><div style={{display:'flex',alignItems:'center',gap:10,paddingTop:6}}><input type="checkbox" id="ar" checked={artForm.argRecu} onChange={e=>setArtForm(f=>({...f,argRecu:e.target.checked}))} /><label htmlFor="ar" style={{fontSize:13,cursor:'pointer'}}>💳 Argent reçu</label></div></F>{artForm.argRecu&&<F label="Date de réception"><input type="date" value={artForm.dateArgRecu} onChange={e=>setArtForm(f=>({...f,dateArgRecu:e.target.value}))} /></F>}</>}<F label="Note" span={2}><input value={artForm.note} onChange={e=>setArtForm(f=>({...f,note:e.target.value}))} placeholder="remarque..." /></F></div>{artForm.prixVente&&<div style={{marginTop:14,padding:'10px 14px',background:C.surface,borderRadius:9,display:'flex',gap:18,flexWrap:'wrap'}}>{artForm.type==='loriedressing'&&(()=>{const pv=+artForm.prixVente||0,pa=+artForm.prixAchat||0,u=pv*URSSAF_LORIE;return<><span style={{color:C.muted,fontSize:13}}>URSSAF : <strong style={{color:C.danger}}>{u.toFixed(2)} €</strong></span><span style={{color:C.muted,fontSize:13}}>Bénéfice net : <strong style={{color:C.lorie}}>{(pv-pa-u).toFixed(2)} €</strong></span></>;})()}{artForm.type==='daffaire'&&(()=>{const pv=+artForm.prixVente||0,pa=+artForm.prixAchat||0;return<span style={{color:C.muted,fontSize:13}}>Bénéfice : <strong style={{color:C.daffaire}}>{(pv-pa).toFixed(2)} €</strong></span>;})()}{artForm.type==='conciergerie'&&(()=>{const pv=+artForm.prixVente||0,part=pv*PART_CONCI,u=part*URSSAF_CONCI;return<><span style={{color:C.muted,fontSize:13}}>Ta part : <strong style={{color:C.conci}}>{part.toFixed(2)} €</strong></span><span style={{color:C.muted,fontSize:13}}>URSSAF : <strong style={{color:C.danger}}>{u.toFixed(2)} €</strong></span><span style={{color:C.muted,fontSize:13}}>Bénéfice net toi : <strong style={{color:C.lorie}}>{(part-u).toFixed(2)} €</strong></span><span style={{color:C.muted,fontSize:13}}>Part cliente : <strong style={{color:C.accent}}>{part.toFixed(2)} €</strong></span></>;})()}</div>}<button onClick={addArticle} style={{marginTop:16,width:'100%',padding:13,borderRadius:10,background:C.accent,border:'none',color:'#000',fontWeight:700,fontSize:15}}>✓ Valider — tous les onglets se mettent à jour</button></div>}
          {showVir&&<div style={{background:C.card,border:`1px solid ${C.daffaire}50`,borderRadius:14,padding:20}}><h3 style={{fontFamily:"'DM Serif Display',serif",fontSize:17,marginBottom:16,color:C.daffaire}}>💸 Virement vers une cliente</h3><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(180px,1fr))',gap:12}}><F label="Cliente *"><select value={virForm.cliente} onChange={e=>setVirForm(f=>({...f,cliente:e.target.value,facture:''}))}><option value="">-- Choisir --</option>{st.clientes.map(c=><option key={c.id}>{c.name}</option>)}</select></F><F label="Facture payée"><select value={virForm.facture} onChange={e=>{const fact=e.target.value; const total=st.articles.filter(a=>a.type==='conciergerie'&&a.cliente===virForm.cliente&&a.facture===fact).reduce((sum,a)=>sum+(+a.prixVente||0)*PART_CONCI,0); setVirForm(f=>({...f,facture:fact,montant:fact?total.toFixed(2):f.montant}));}}><option value="">-- Choisir une facture --</option>{[...new Set(st.articles.filter(a=>a.type==='conciergerie'&&a.cliente===virForm.cliente&&a.facture).map(a=>a.facture))].map(f=><option key={f}>{f}</option>)}</select></F><F label="Montant (€) *"><input type="number" step="0.01" value={virForm.montant} onChange={e=>setVirForm(f=>({...f,montant:e.target.value}))} placeholder="0.00" /></F><F label="Date du virement"><input type="date" value={virForm.date} onChange={e=>setVirForm(f=>({...f,date:e.target.value}))} /></F><F label="Note" span={2}><input value={virForm.note} onChange={e=>setVirForm(f=>({...f,note:e.target.value}))} placeholder="ex: part avril..." /></F></div><button onClick={addVirement} style={{marginTop:14,width:'100%',padding:12,borderRadius:10,background:C.daffaire,border:'none',color:'#000',fontWeight:700}}>✓ Enregistrer le virement</button></div>}
          {showDep&&<div style={{background:C.card,border:`1px solid ${C.danger}50`,borderRadius:14,padding:20}}><h3 style={{fontFamily:"'DM Serif Display',serif",fontSize:17,marginBottom:16,color:C.danger}}>🛒 Dépense / Achat</h3><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(180px,1fr))',gap:12}}><F label="Intitulé *" span={2}><input value={depForm.intitule} onChange={e=>setDepForm(f=>({...f,intitule:e.target.value}))} placeholder="ex: lot antik batik Vinted" /></F><F label="Montant (€) *"><input type="number" step="0.01" value={depForm.montant} onChange={e=>setDepForm(f=>({...f,montant:e.target.value}))} placeholder="0.00" /></F><F label="Date"><input type="date" value={depForm.date} onChange={e=>setDepForm(f=>({...f,date:e.target.value}))} /></F><F label="Catégorie"><select value={depForm.categorie} onChange={e=>setDepForm(f=>({...f,categorie:e.target.value}))}><option value="achat stock">Achat stock</option><option value="frais plateforme">Frais plateforme</option><option value="transport">Transport / Livraison</option><option value="materiel">Matériel</option><option value="urssaf">URSSAF</option><option value="autre">Autre</option></select></F><F label="Note"><input value={depForm.note} onChange={e=>setDepForm(f=>({...f,note:e.target.value}))} placeholder="optionnel..." /></F></div><button onClick={addDepense} style={{marginTop:14,width:'100%',padding:12,borderRadius:10,background:C.danger,border:'none',color:'#fff',fontWeight:700}}>✓ Enregistrer la dépense</button></div>}
          <div><div style={{color:C.muted,fontSize:12,textTransform:'uppercase',letterSpacing:'.07em',marginBottom:8}}>Tous les articles ({st.articles.length})</div><div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,overflow:'auto'}}><table><thead><tr><th>Réf.</th><th>Type</th><th>Désignation</th><th>Statut</th><th>Prix vente</th><th>N° Facture</th><th>💳 Argent reçu</th><th>Suppr.</th></tr></thead><tbody>{st.articles.length===0&&<tr><td colSpan={8} style={{textAlign:'center',color:C.muted,padding:32}}>Aucun article — commence par en ajouter un !</td></tr>}{[...st.articles].filter(a=>a.statut!=='Vendu').reverse().map(a=><tr key={a.id}><td style={{color:C.muted,fontSize:11,fontFamily:'monospace'}}>{a.ref||'—'}</td><td><span style={{color:a.type==='loriedressing'?C.lorie:a.type==='daffaire'?C.daffaire:C.conci,fontWeight:600,fontSize:12}}>{a.type==='conciergerie'?`💼 ${a.cliente}`:a.type==='daffaire'?"🛍️ D'affaire":'👗 Lorie'}</span></td><td style={{color:C.text,maxWidth:200}}>{a.article}</td><td><button onClick={()=>toggleStatut(a.id)} className={a.statut==='Vendu'?'chip chip-v':'chip chip-s'} style={{border:'none',cursor:'pointer'}}>{a.statut}</button></td><td style={{fontWeight:600}}>{editPrixId===a.id?<div style={{display:'flex',gap:6}}><input autoFocus type="number" step="0.01" value={editPrixVal} onChange={e=>setEditPrixVal(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')assignPrixVente(a.id,editPrixVal);if(e.key==='Escape')setEditPrixId(null);}} style={{fontSize:12,padding:'4px 8px',width:100}} placeholder="Prix"/><button onClick={()=>assignPrixVente(a.id,editPrixVal)} style={{background:C.lorie,border:'none',color:'#000',padding:'4px 8px',borderRadius:6,fontSize:12,fontWeight:700}}>✓</button></div>:<button onClick={()=>{setEditPrixId(a.id);setEditPrixVal(a.prixVente||'');}} style={{background:'transparent',border:`1px dashed ${a.prixVente?C.lorie:C.border}`,color:a.prixVente?C.lorie:C.muted,padding:'3px 9px',borderRadius:6,fontSize:12,cursor:'pointer'}}>{a.prixVente?a.prixVente+' €':'+ Prix'}</button>}</td><td>{editArtId===a.id?<div style={{display:'flex',gap:6}}><input autoFocus value={editFactVal} onChange={e=>setEditFactVal(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')assignFacture(a.id,editFactVal);if(e.key==='Escape')setEditArtId(null);}} style={{fontSize:12,padding:'4px 8px',width:140}} placeholder="ex: FACT-2026-015" /><button onClick={()=>assignFacture(a.id,editFactVal)} style={{background:C.lorie,border:'none',color:'#000',padding:'4px 8px',borderRadius:6,fontSize:12,fontWeight:700}}>✓</button><button onClick={()=>setEditArtId(null)} style={{background:'transparent',border:`1px solid ${C.border}`,color:C.muted,padding:'4px 8px',borderRadius:6,fontSize:12}}>✕</button></div>:<button onClick={()=>{setEditArtId(a.id);setEditFactVal(a.facture||'');}} style={{background:'transparent',border:`1px dashed ${a.facture?C.accent:C.border}`,color:a.facture?C.accent:C.muted,padding:'3px 9px',borderRadius:6,fontSize:12,cursor:'pointer'}}>{a.facture||'+ Ajouter'}</button>}</td><td>{a.statut==='Vendu'?<button onClick={()=>toggleArgRecu(a.id)} className={a.argRecu?'chip chip-r':'chip chip-a'} style={{border:'none',cursor:'pointer'}}>{a.argRecu?'✓ Reçu':'⏳ Attente'}</button>:<span style={{color:C.muted}}>—</span>}</td><td><button onClick={()=>{if(window.confirm('Supprimer cet article ?'))delArticle(a.id);}} style={{background:'none',border:'none',color:C.danger,fontSize:16,cursor:'pointer'}}>🗑</button></td></tr>)}</tbody></table></div></div>
        </div>}
        {tab===1&&<div><h2 style={{fontFamily:"'DM Serif Display',serif",fontSize:21,marginBottom:20}}>Tableau de bord</h2><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(150px,1fr))',gap:12,marginBottom:22}}><Stat label="CA Loriedressing" value={eur(caLorie)} color={C.lorie} sub={`${lorie.length} vendus`}/><Stat label="URSSAF Lorie 13.3%" value={eur(uLorie)} color={C.danger}/><Stat label="Bénéfice net Lorie" value={eur(nLorie)} color={C.lorie}/><Stat label="CA D'affaire" value={eur(caDaff)} color={C.daffaire} sub={`${daff.length} vendus`}/><Stat label="Bénéf. D'affaire" value={eur(bDaff)} color={C.daffaire}/><Stat label="CA Conciergerie" value={eur(tCaC)} color={C.conci}/><Stat label="Bénéfice net Conciergerie" value={eur(tNetC)} color={C.conci} sub="après URSSAF 22,9%"/><Stat label="Solde estimé" value={eur(solde)} color={C.banque} sub={`+${eur(vAttente)} à venir`}/><Stat label="URSSAF mois en cours" value={eur(currentUrssaf.total)} color={C.danger} sub={`${monthLabel(currentUrssaf.mois)} — encaissé uniquement`}/><Stat label="Total dépenses" value={eur(tDep)} color={C.danger}/><Stat label="Virements clientes" value={eur(tVir)} color={C.daffaire}/></div><div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,overflow:'hidden',marginBottom:16}}><table><thead><tr><th>Onglet</th><th>Articles</th><th>CA</th><th>Ta part</th><th>URSSAF</th><th>Bénéfice net</th></tr></thead><tbody><tr><td style={{color:C.lorie,fontWeight:700}}>👗 Loriedressing</td><td>{lorie.length}</td><td>{eur(caLorie)}</td><td>{eur(caLorie)}</td><td style={{color:C.danger}}>{eur(uLorie)}</td><td style={{color:C.lorie}}>{eur(nLorie)}</td></tr><tr><td style={{color:C.daffaire,fontWeight:700}}>🛍️ D'affaire</td><td>{daff.length}</td><td>{eur(caDaff)}</td><td>{eur(bDaff)}</td><td style={{color:C.muted}}>—</td><td style={{color:C.daffaire}}>{eur(bDaff)}</td></tr>{st.clientes.map(c=>{const cv=getCD(c.name);if(!cv.arts.length)return null;return <tr key={c.id}><td style={{color:c.closed?C.closed:C.conci,fontWeight:700}}>💼 {c.name}{c.closed&&' 🔒'}</td><td>{cv.arts.length}</td><td>{eur(cv.tv)}</td><td>{eur(cv.part)}</td><td style={{color:C.danger}}>{eur(cv.urssaf)}</td><td style={{color:C.lorie}}>{eur(cv.net)}</td></tr>;})}</tbody></table></div><div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,padding:14,display:'flex',alignItems:'center',gap:12}}><label style={{color:C.muted,fontSize:13,whiteSpace:'nowrap'}}>Solde initial du compte (€)</label><input type="number" step="0.01" value={st.soldeInitial} onChange={e=>setSt(s=>({...s,soldeInitial:e.target.value}))} style={{maxWidth:150}} /></div></div>}
        {tab===2&&<ListBusiness title="Loriedressing" color={C.lorie} articles={st.articles.filter(a=>a.type==='loriedressing')} editArtId={editArtId} setEditArtId={setEditArtId} editFactVal={editFactVal} setEditFactVal={setEditFactVal} assignFacture={assignFacture} toggleStatut={toggleStatut} toggleArgRecu={toggleArgRecu} delArticle={delArticle} updateArticleField={updateArticleField} withFacture />}
        {tab===3&&<ListBusiness title="D'affaire" color={C.daffaire} articles={st.articles.filter(a=>a.type==='daffaire')} toggleStatut={toggleStatut} toggleArgRecu={toggleArgRecu} delArticle={delArticle} updateArticleField={updateArticleField} />}
        {tab===4&&<div><div style={{display:'flex',gap:12,marginBottom:16,flexWrap:'wrap'}}><Stat label="CA total" value={eur(tCaC)} color={C.conci}/><Stat label="Bénéfice net pour toi" value={eur(tNetC)} color={C.conci}/><Stat label="URSSAF" value={eur(tUC)} color={C.danger}/></div><div style={{display:'flex',gap:6,marginBottom:16,flexWrap:'wrap',alignItems:'center'}}>{sortedClientes.map((c,i)=>{const cv=getCD(c.name);return <button key={c.id} onClick={()=>{setConciIdx(i);setSelectedFacture('');}} style={{padding:'6px 11px',borderRadius:8,fontSize:12,fontWeight:600,border:`1.5px solid ${conciIdx===i?C.conci:C.border}`,background:conciIdx===i?`${C.conci}15`:'transparent',color:c.closed?(conciIdx===i?C.muted:C.closed):(conciIdx===i?C.conci:C.muted),opacity:c.closed?0.7:1}}>{c.closed?'🔒 ':''}{c.name}{cv.arts.length>0&&<span style={{background:c.closed?C.closed:C.conci,color:'#000',borderRadius:'999px',padding:'0 5px',fontSize:10,marginLeft:4}}>{cv.arts.length}</span>}</button>;})}<button onClick={()=>setAddClienteModal(true)} style={{padding:'6px 12px',borderRadius:8,fontSize:12,fontWeight:700,border:`1.5px dashed ${C.conci}`,background:'transparent',color:C.conci}}>+ Nouvelle cliente</button></div>{!st.clientes.length&&<div style={{textAlign:'center',color:C.muted,padding:48}}><div style={{fontSize:32,marginBottom:12}}>💼</div><div>Aucune cliente conciergerie pour l'instant.</div><button onClick={()=>setAddClienteModal(true)} style={{marginTop:14,padding:'9px 20px',borderRadius:9,background:C.conci,border:'none',color:'#000',fontWeight:700}}>+ Créer la première</button></div>}{curCliente&&curCD&&(()=>{const c=curCliente, cv=curCD, isEditing=editClienteIdx===c.id; const facturesClient=[...new Set(cv.arts.filter(a=>a.facture).map(a=>a.facture))]; const factureArts=selectedFacture?cv.arts.filter(a=>a.facture===selectedFacture):[]; const paidFactures=new Set(cv.virs.map(v=>v.facture).filter(Boolean)); return <div><div style={{background:C.card,border:`1px solid ${c.closed?C.closed:C.border}`,borderRadius:12,padding:16,marginBottom:16}}>{isEditing?<div><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(180px,1fr))',gap:12,marginBottom:12}}><F label="Nom de l'onglet *"><input value={editClienteForm.name} onChange={e=>setEditClienteForm(f=>({...f,name:e.target.value}))} /></F><F label="Prénom"><input value={editClienteForm.prenom||''} onChange={e=>setEditClienteForm(f=>({...f,prenom:e.target.value}))} /></F><F label="Nom"><input value={editClienteForm.nom||''} onChange={e=>setEditClienteForm(f=>({...f,nom:e.target.value}))} /></F><F label="Adresse" span={2}><textarea rows={2} value={editClienteForm.adresse||''} onChange={e=>setEditClienteForm(f=>({...f,adresse:e.target.value}))} /></F><F label="Email"><input type="email" value={editClienteForm.email||''} onChange={e=>setEditClienteForm(f=>({...f,email:e.target.value}))} /></F></div><div style={{display:'flex',gap:10}}><Btn col={C.conci} onClick={()=>{if(editClienteForm.name!==c.name) renameCliente(c.id,editClienteForm.name); updateCliente(c.id,editClienteForm); setEditClienteIdx(null);}}>✓ Sauvegarder</Btn><Btn outline onClick={()=>setEditClienteIdx(null)}>Annuler</Btn></div></div>:<div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',flexWrap:'wrap',gap:12}}><div><div style={{display:'flex',alignItems:'center',gap:10,marginBottom:6}}><span style={{fontFamily:"'DM Serif Display',serif",fontSize:20,color:c.closed?C.muted:C.conci}}>{c.name}</span>{c.closed&&<span className="chip chip-c">Clôturée{c.closedDate?' le '+fmtD(c.closedDate):''}</span>}</div>{(c.prenom||c.nom)&&<div style={{color:C.text,fontSize:13}}>{c.prenom} {c.nom}</div>}{c.adresse&&<div style={{color:C.muted,fontSize:12}}>{c.adresse}</div>}{c.email&&<div style={{color:C.muted,fontSize:12}}>{c.email}</div>}</div><div style={{display:'flex',gap:8,flexWrap:'wrap'}}><Btn sm col={C.conci} outline onClick={()=>{setEditClienteIdx(c.id);setEditClienteForm({...c});}}>✏️ Modifier</Btn><Btn sm col={c.closed?C.lorie:C.muted} outline onClick={()=>toggleClosedCliente(c.id)}>{c.closed?'🔓 Réouvrir':'🔒 Clôturer'}</Btn></div></div>}</div><div style={{display:'flex',gap:12,marginBottom:14,flexWrap:'wrap'}}><Stat label="Articles vendus" value={cv.arts.length} color={C.conci}/><Stat label="Total ventes" value={eur(cv.tv)} color={C.conci}/><Stat label="Ta part 50%" value={eur(cv.part)} color={C.conci}/><Stat label="URSSAF 22,9%" value={eur(cv.urssaf)} color={C.danger}/><Stat label="Bénéfice net pour toi" value={eur(cv.net)} color={C.lorie}/><Stat label="Déjà versé" value={eur(cv.tVerse)} color={C.daffaire}/><Stat label="Reste dû cliente" value={eur(cv.restedu)} color={cv.restedu>0.01?C.accent:C.lorie}/></div><div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,overflow:'auto',marginBottom:16}}><table><thead><tr><th>Réf.</th><th>Désignation</th><th>N° Facture</th><th>Payé cliente</th><th>Prix vente</th><th>Ta part 50%</th><th>URSSAF</th><th>Bénéfice net toi</th><th>Part cliente</th><th>Date encaissement</th><th>💳 Reçu</th><th></th></tr></thead><tbody>{cv.arts.map(a=>{const pv=+a.prixVente||0,part=pv*PART_CONCI,u=part*URSSAF_CONCI;return <tr key={a.id}><td style={{color:C.muted,fontSize:11,fontFamily:'monospace'}}>{a.ref||'—'}</td><td style={{color:C.text}}>{a.article}</td><td>{editArtId===a.id?<div style={{display:'flex',gap:5}}><input autoFocus value={editFactVal} onChange={e=>setEditFactVal(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')assignFacture(a.id,editFactVal);if(e.key==='Escape')setEditArtId(null);}} style={{fontSize:12,padding:'3px 7px',width:120}}/><button onClick={()=>assignFacture(a.id,editFactVal)} style={{background:C.lorie,border:'none',color:'#000',padding:'3px 7px',borderRadius:5,fontSize:11,fontWeight:700}}>✓</button></div>:<button onClick={()=>{setEditArtId(a.id);setEditFactVal(a.facture||'');}} style={{background:'transparent',border:`1px dashed ${a.facture?C.accent:C.border}`,color:a.facture?C.accent:C.muted,padding:'2px 8px',borderRadius:5,fontSize:11,cursor:'pointer'}}>{a.facture||'+ Facture'}</button>}</td><td>{a.facture&&paidFactures.has(a.facture)?<span className="chip chip-r">✓ Payé</span>:<span className="chip chip-a">À payer</span>}</td><td style={{fontWeight:600}}>{pv.toFixed(2)} €</td><td style={{color:C.conci}}>{part.toFixed(2)} €</td><td style={{color:C.danger}}>{u.toFixed(2)} €</td><td style={{color:C.lorie,fontWeight:600}}>{(part-u).toFixed(2)} €</td><td style={{color:C.accent}}>{part.toFixed(2)} €</td><td><input type="date" value={a.dateArgRecu||a.dateReception||''} onChange={e=>updateArticleField&&updateArticleField(a.id,'dateArgRecu',e.target.value)} style={{fontSize:12,padding:'3px 7px',minWidth:130}} /></td><td><button onClick={()=>toggleArgRecu(a.id)} className={a.argRecu?'chip chip-r':'chip chip-a'} style={{border:'none',cursor:'pointer'}}>{a.argRecu?`✓ ${a.dateArgRecu?fmtD(a.dateArgRecu):'Reçu'}`:'⏳ Attente'}</button></td><td><button onClick={()=>{if(window.confirm('Supprimer ?'))delArticle(a.id);}} style={{background:'none',border:'none',color:C.danger,cursor:'pointer'}}>🗑</button></td></tr>;})}{!cv.arts.length&&<tr><td colSpan={12} style={{textAlign:'center',color:C.muted,padding:24}}>Aucune vente pour {c.name}</td></tr>}</tbody></table></div><div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:8,flexWrap:'wrap',gap:8}}><h4 style={{color:C.muted,fontSize:12,textTransform:'uppercase',letterSpacing:'.07em'}}>Virements vers {c.name}</h4><div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'center'}}>{facturesClient.length>0&&<select value={selectedFacture} onChange={e=>setSelectedFacture(e.target.value)} style={{width:190}}><option value="">Choisir facture</option>{facturesClient.map(f=><option key={f}>{f}</option>)}</select>}{selectedFacture&&<span className={paidFactures.has(selectedFacture)?'chip chip-r':'chip chip-a'}>{paidFactures.has(selectedFacture)?'✓ Facture payée':'Facture non payée'}</span>}{selectedFacture&&factureArts.length>0&&<><button onClick={()=>generateBonPDF(c.name,factureArts,{date:new Date().toISOString().slice(0,10),montant:factureArts.reduce((s,a)=>s+(+a.prixVente||0)*PART_CONCI,0),note:`Versement facture ${selectedFacture} — ${c.name}`},st.clientes)} style={{background:C.daffaire,border:'none',color:'#000',padding:'6px 14px',borderRadius:8,fontWeight:700,fontSize:12}}>📄 Bon facture choisie</button><button onClick={()=>generateFacturePrestationPDF(c.name,factureArts,st.clientes)} style={{background:C.conci,border:'none',color:'#000',padding:'6px 14px',borderRadius:8,fontWeight:700,fontSize:12}}>🧾 Facture prestation choisie</button></>}</div></div><div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,overflow:'auto'}}><table><thead><tr><th>Date</th><th>Facture réglée</th><th>Montant versé</th><th>Note</th><th></th></tr></thead><tbody>{cv.virs.map(v=><tr key={v.id}><td style={{color:C.muted}}>{fmtD(v.date)}</td><td style={{color:C.accent,fontWeight:700}}>{v.facture||'—'}</td><td style={{color:C.daffaire,fontWeight:700}}>{(+v.montant).toFixed(2)} €</td><td style={{color:C.muted}}>{v.note||'—'}</td><td><button onClick={()=>delVirement(v.id)} style={{background:'none',border:'none',color:C.danger,cursor:'pointer'}}>🗑</button></td></tr>)}{!cv.virs.length&&<tr><td colSpan={5} style={{textAlign:'center',color:C.muted,padding:20}}>Aucun virement pour {c.name}</td></tr>}</tbody></table></div></div>;})()}</div>}
        {tab===5&&<Compte st={st} solde={solde} vRecues={vRecues} vAttente={vAttente} tDep={tDep} tVir={tVir} setSt={setSt} toggleArgRecu={toggleArgRecu} delDepense={delDepense} delVirement={delVirement} updateArticleField={updateArticleField}/>} 
        {tab===6&&<Urssaf rows={urssafRows} current={currentUrssaf}/>} 
        {tab===7&&<Depenses st={st} tDep={tDep} delDepense={delDepense}/>} 
      </div>
    </div>
  );
}

function ListBusiness({articles, toggleStatut, toggleArgRecu, delArticle, updateArticleField, withFacture=false, editArtId, setEditArtId, editFactVal, setEditFactVal, assignFacture}){
  return <div><div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,overflow:'auto'}}><table><thead><tr><th>Réf.</th><th>Statut</th><th>Désignation</th>{withFacture&&<th>N° Facture</th>}<th>Prix achat</th><th>Prix vente</th><th>Bénéfice</th><th>Date encaissement</th><th>Date vir.</th><th>💳 Reçu</th><th></th></tr></thead><tbody>{articles.map(a=>{const pv=+a.prixVente||0,pa=+a.prixAchat||0;return <tr key={a.id}><td style={{color:C.muted,fontSize:11,fontFamily:'monospace'}}>{a.ref||'—'}</td><td><button onClick={()=>toggleStatut(a.id)} className={a.statut==='Vendu'?'chip chip-v':'chip chip-s'} style={{border:'none',cursor:'pointer'}}>{a.statut}</button></td><td style={{color:C.text}}>{a.article}</td>{withFacture&&<td>{editArtId===a.id?<div style={{display:'flex',gap:5}}><input autoFocus value={editFactVal} onChange={e=>setEditFactVal(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')assignFacture(a.id,editFactVal);if(e.key==='Escape')setEditArtId(null);}} style={{fontSize:12,padding:'3px 7px',width:130}}/><button onClick={()=>assignFacture(a.id,editFactVal)} style={{background:C.lorie,border:'none',color:'#000',padding:'3px 7px',borderRadius:5,fontSize:11,fontWeight:700}}>✓</button></div>:<button onClick={()=>{setEditArtId(a.id);setEditFactVal(a.facture||'');}} style={{background:'transparent',border:`1px dashed ${a.facture?C.accent:C.border}`,color:a.facture?C.accent:C.muted,padding:'2px 8px',borderRadius:5,fontSize:11,cursor:'pointer'}}>{a.facture||'+ Ajouter'}</button>}</td>}<td>{pa?pa.toFixed(2)+' €':'—'}</td><td style={{fontWeight:600}}>{pv?pv.toFixed(2)+' €':'—'}</td><td style={{color:C.accent}}>{(pv-pa).toFixed(2)} €</td><td><input type="date" value={a.dateArgRecu||a.dateReception||''} onChange={e=>updateArticleField&&updateArticleField(a.id,'dateArgRecu',e.target.value)} style={{fontSize:12,padding:'3px 7px',minWidth:130}} /></td><td><input type="date" value={a.dateVirement||''} onChange={e=>updateArticleField&&updateArticleField(a.id,'dateVirement',e.target.value)} style={{fontSize:12,padding:'3px 7px',minWidth:130}} /></td><td>{a.statut==='Vendu'?<button onClick={()=>toggleArgRecu(a.id)} className={a.argRecu?'chip chip-r':'chip chip-a'} style={{border:'none',cursor:'pointer'}}>{a.argRecu?`✓ ${a.dateArgRecu?fmtD(a.dateArgRecu):'Reçu'}`:'⏳ Attente'}</button>:'—'}</td><td><button onClick={()=>{if(window.confirm('Supprimer ?'))delArticle(a.id);}} style={{background:'none',border:'none',color:C.danger,cursor:'pointer'}}>🗑</button></td></tr>;})}{!articles.length&&<tr><td colSpan={10} style={{textAlign:'center',color:C.muted,padding:32}}>Aucun article</td></tr>}</tbody></table></div></div>;
}
function Compte({st,solde,vRecues,vAttente,tDep,tVir,setSt,toggleArgRecu,delDepense,delVirement,updateArticleField}){return <div><div style={{display:'flex',gap:12,marginBottom:16,flexWrap:'wrap'}}><Stat label="Solde estimé" value={eur(solde)} color={C.banque}/><Stat label="Argent reçu" value={eur(vRecues)} color={C.lorie}/><Stat label="En attente" value={eur(vAttente)} color={C.accent}/><Stat label="Dépenses" value={eur(tDep)} color={C.danger}/><Stat label="Virements clientes" value={eur(tVir)} color={C.daffaire}/></div><div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,padding:14,marginBottom:16,display:'flex',alignItems:'center',gap:12}}><label style={{color:C.muted,fontSize:13,whiteSpace:'nowrap'}}>Solde initial (€)</label><input type="number" step="0.01" value={st.soldeInitial} onChange={e=>setSt(s=>({...s,soldeInitial:e.target.value}))} style={{maxWidth:150}} /></div><h4 style={{color:C.muted,fontSize:11,textTransform:'uppercase',letterSpacing:'.07em',marginBottom:8}}>Encaissements ventes</h4><div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,overflow:'auto',marginBottom:16}}><table><thead><tr><th>Réf.</th><th>Source</th><th>Désignation</th><th>Montant</th><th>Date encaissement</th><th>💳 Argent reçu</th></tr></thead><tbody>{st.articles.filter(a=>a.statut==='Vendu').map(a=><tr key={a.id}><td style={{color:C.muted,fontSize:11,fontFamily:'monospace'}}>{a.ref||'—'}</td><td style={{color:a.type==='loriedressing'?C.lorie:a.type==='daffaire'?C.daffaire:C.conci,fontWeight:600}}>{a.type==='loriedressing'?'Loriedressing':a.type==='daffaire'?"D'affaire":`Conciergerie (${a.cliente})`}</td><td style={{color:C.text}}>{a.article}</td><td style={{fontWeight:700}}>{(+a.prixVente||0).toFixed(2)} €</td><td><input type="date" value={a.dateArgRecu||a.dateReception||''} onChange={e=>updateArticleField&&updateArticleField(a.id,'dateArgRecu',e.target.value)} style={{fontSize:12,padding:'3px 7px',minWidth:130}} /></td><td><button onClick={()=>toggleArgRecu(a.id)} style={{background:a.argRecu?`${C.lorie}20`:C.surface,border:`1.5px solid ${a.argRecu?C.lorie:C.border}`,color:a.argRecu?C.lorie:C.muted,padding:'4px 12px',borderRadius:7,fontSize:12,fontWeight:600,cursor:'pointer'}}>{a.argRecu?`✓ Reçu${a.dateArgRecu?' '+fmtD(a.dateArgRecu):''}`:'Marquer reçu'}</button></td></tr>)}{!st.articles.filter(a=>a.statut==='Vendu').length&&<tr><td colSpan={6} style={{textAlign:'center',color:C.muted,padding:28}}>Aucun encaissement</td></tr>}</tbody></table></div><MiniTable title="Dépenses & Achats" rows={(st.depenses||[])} type="dep" del={delDepense}/><MiniTable title="Virements vers clientes" rows={st.virements} type="vir" del={delVirement}/></div>}
function MiniTable({title,rows,type,del}){return <><h4 style={{color:C.muted,fontSize:11,textTransform:'uppercase',letterSpacing:'.07em',marginBottom:8}}>{title}</h4><div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,overflow:'auto',marginBottom:16}}><table><thead><tr><th>Date</th><th>{type==='dep'?'Intitulé':'Cliente'}</th>{type==='dep'&&<th>Catégorie</th>}<th>Montant</th><th>Note</th><th></th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td style={{color:C.muted}}>{fmtD(r.date)}</td><td style={{color:type==='dep'?C.text:C.conci,fontWeight:type==='dep'?400:600}}>{type==='dep'?r.intitule:r.cliente}</td>{type==='dep'&&<td><span className="chip chip-s">{r.categorie}</span></td>}<td style={{color:type==='dep'?C.danger:C.daffaire,fontWeight:700}}>-{(+r.montant).toFixed(2)} €</td><td style={{color:C.muted}}>{r.note||'—'}</td><td><button onClick={()=>del(r.id)} style={{background:'none',border:'none',color:C.danger,cursor:'pointer'}}>🗑</button></td></tr>)}{!rows.length&&<tr><td colSpan={type==='dep'?6:5} style={{textAlign:'center',color:C.muted,padding:28}}>Aucune opération</td></tr>}</tbody></table></div></>}
function Urssaf({rows,current}){
  const totalHistorique = rows.reduce((s,r)=>s+r.total,0);
  const totalPaye = rows.reduce((s,r)=>s+r.paye,0);
  const totalReste = rows.reduce((s,r)=>s+r.reste,0);
  return <div>
    <h2 style={{fontFamily:"'DM Serif Display',serif",fontSize:21,marginBottom:16}}>Déclaration URSSAF mensuelle</h2>
    <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,padding:14,marginBottom:16,color:C.muted,fontSize:13,lineHeight:1.5}}>
      Le compteur du mois se remet automatiquement à zéro le 1er du mois : les encaissements du nouveau mois repartent à 0, et les anciens mois restent archivés ici. L'historique reste dans le tableau ci-dessous. Calcul basé uniquement sur les articles marqués <strong style={{color:C.lorie}}>argent reçu</strong>.
    </div>
    <div style={{display:'flex',gap:12,marginBottom:16,flexWrap:'wrap'}}>
      <Stat label={`Mois en cours — ${monthLabel(current.mois)}`} value={eur(current.total)} color={C.danger} sub="URSSAF à payer"/>
      <Stat label="CA encaissé Lorie" value={eur(current.caLorie)} color={C.lorie} sub="taux 13,3%"/>
      <Stat label="URSSAF Lorie" value={eur(current.urssafLorie)} color={C.danger}/>
      <Stat label="CA encaissé conciergerie" value={eur(current.caConci)} color={C.conci} sub="ta prestation 50%"/>
      <Stat label="URSSAF conciergerie" value={eur(current.urssafConci)} color={C.danger} sub="taux 22,9%"/>
      <Stat label="Déjà payé ce mois" value={eur(current.paye)} color={C.lorie} sub="dépenses catégorie URSSAF"/>
      <Stat label="Reste à payer" value={eur(current.reste)} color={current.reste>0?C.accent:C.lorie}/>
    </div>
    <div style={{display:'flex',gap:12,marginBottom:16,flexWrap:'wrap'}}>
      <Stat label="URSSAF historique" value={eur(totalHistorique)} color={C.danger}/>
      <Stat label="Total payé URSSAF" value={eur(totalPaye)} color={C.lorie}/>
      <Stat label="Reste global" value={eur(totalReste)} color={totalReste>0?C.accent:C.lorie}/>
    </div>
    <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,overflow:'auto'}}>
      <table>
        <thead><tr><th>Mois</th><th>CA encaissé Lorie</th><th>URSSAF Lorie</th><th>CA encaissé Conciergerie</th><th>URSSAF Conciergerie</th><th>Total à payer</th><th>Payé</th><th>Reste</th></tr></thead>
        <tbody>
          {rows.map(r=><tr key={r.mois}>
            <td style={{fontWeight:700,color:r.mois===monthKey()?C.accent:C.text}}>{monthLabel(r.mois)}</td>
            <td>{eur(r.caLorie)}</td>
            <td style={{color:C.danger}}>{eur(r.urssafLorie)}</td>
            <td>{eur(r.caConci)}</td>
            <td style={{color:C.danger}}>{eur(r.urssafConci)}</td>
            <td style={{fontWeight:700,color:C.danger}}>{eur(r.total)}</td>
            <td style={{color:C.lorie}}>{eur(r.paye)}</td>
            <td style={{fontWeight:700,color:r.reste>0?C.accent:C.lorie}}>{eur(r.reste)}</td>
          </tr>)}
          {!rows.length&&<tr><td colSpan={8} style={{textAlign:'center',color:C.muted,padding:32}}>Aucun encaissement URSSAF pour le moment</td></tr>}
        </tbody>
      </table>
    </div>
  </div>;
}
function Depenses({st,tDep,delDepense}){return <div><div style={{display:'flex',gap:12,marginBottom:16,flexWrap:'wrap'}}><Stat label="Total dépenses" value={eur(tDep)} color={C.danger} sub={`${(st.depenses||[]).length} opérations`}/>{['achat stock','frais plateforme','transport','materiel','urssaf','autre'].map(cat=>{const tot=(st.depenses||[]).filter(d=>d.categorie===cat).reduce((s,d)=>s+(+d.montant||0),0);if(!tot)return null;return<Stat key={cat} label={cat} value={eur(tot)} color={C.muted}/>;})}</div><div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,overflow:'auto'}}><table><thead><tr><th>Date</th><th>Intitulé</th><th>Catégorie</th><th>Montant</th><th>Note</th><th></th></tr></thead><tbody>{[...(st.depenses||[])].reverse().map(d=><tr key={d.id}><td style={{color:C.muted}}>{fmtD(d.date)}</td><td style={{color:C.text}}>{d.intitule}</td><td><span className="chip chip-s">{d.categorie}</span></td><td style={{color:C.danger,fontWeight:700}}>-{(+d.montant).toFixed(2)} €</td><td style={{color:C.muted}}>{d.note||'—'}</td><td><button onClick={()=>delDepense(d.id)} style={{background:'none',border:'none',color:C.danger,cursor:'pointer'}}>🗑</button></td></tr>)}{!(st.depenses||[]).length&&<tr><td colSpan={6} style={{textAlign:'center',color:C.muted,padding:32}}>Aucune dépense enregistrée</td></tr>}</tbody></table></div></div>}