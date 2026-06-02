import { useState, useEffect, useRef, useCallback } from "react";

// ── CONFIG ────────────────────────────────────────────────────────────────────
const SHEET_ID   = "1GAsnezt6h6KN2qRkT-2jRDSSfzcNpQ8K2-RxbvHKxPs";
const SHEET_TAB  = "BASE LPI";
const RANGE      = `'${SHEET_TAB}'!A2:U2000`;

// Column indices (0-based) matching: CUADRILLA|FECHA|GPS|FOTOS ANTES|FOTOS DESPUES|DEPARTAMENTO|ESTADO|REPORTE|CANT|REALIZADOS|TOTAL|PENDIENTES|MES|ESTADO DE CLIMA|CLIMA ACTUAL|ID|INICIO_LLUVIA|FIN_LLUVIA|HORAS_LLUVIA||TECNICO
const C = { CUADRILLA:0,FECHA:1,GPS:2,FOTOS_ANTES:3,FOTOS_DESPUES:4,DEPARTAMENTO:5,ESTADO:6,REPORTE:7,CANT:8,REALIZADOS:9,TOTAL:10,PENDIENTES:11,MES:12,CLIMA_EST:13,CLIMA_ACT:14,ID:15,INI_LLUVIA:16,FIN_LLUVIA:17,HS_LLUVIA:18,TECNICO:20 };

const STATUS_COLOR = { Realizado:"#10b981", Pendiente:"#f59e0b", "En Proceso":"#3b82f6" };
const STATUS_ICON  = { Realizado:"✅", Pendiente:"⏳", "En Proceso":"⚡" };
const MESES = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];

function parseGPS(gps) {
  if (!gps) return null;
  const parts = gps.toString().split(",").map(s=>parseFloat(s.trim()));
  if (parts.length===2 && !isNaN(parts[0]) && !isNaN(parts[1])) return { lat:parts[0], lng:parts[1] };
  return null;
}

function rowToPoint(row) {
  return {
    id:          row[C.ID]          || "",
    cuadrilla:   row[C.CUADRILLA]   || "",
    fecha:       row[C.FECHA]       || "",
    gps:         row[C.GPS]         || "",
    fotosAntes:  row[C.FOTOS_ANTES] || "",
    fotosDespues:row[C.FOTOS_DESPUES]|| "",
    departamento:row[C.DEPARTAMENTO]|| "",
    estado:      row[C.ESTADO]      || "Pendiente",
    reporte:     row[C.REPORTE]     || "",
    cant:        row[C.CANT]        || "",
    realizados:  row[C.REALIZADOS]  || "",
    total:       row[C.TOTAL]       || "",
    pendientes:  row[C.PENDIENTES]  || "",
    mes:         row[C.MES]         || "",
    climaEst:    row[C.CLIMA_EST]   || "",
    climaAct:    row[C.CLIMA_ACT]   || "",
    iniLluvia:   row[C.INI_LLUVIA]  || "",
    finLluvia:   row[C.FIN_LLUVIA]  || "",
    hsLluvia:    row[C.HS_LLUVIA]   || "",
    tecnico:     row[C.TECNICO]     || "",
    coords:      parseGPS(row[C.GPS]),
  };
}

// ── GOOGLE SHEETS API ─────────────────────────────────────────────────────────
async function fetchSheet(apiKey) {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}/values/${encodeURIComponent(RANGE)}?key=${apiKey}`;
  const r = await fetch(url);
  if (!r.ok) {
    const e = await r.json();
    throw new Error(e.error?.message || "Error leyendo Sheets");
  }
  const data = await r.json();
  return (data.values||[]).filter(row=>row[C.ID]).map(rowToPoint);
}

async function appendRow(apiKey, point) {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}/values/${encodeURIComponent(`'${SHEET_TAB}'!A:U`)}:append?valueInputOption=RAW&key=${apiKey}`;
  const mes = MESES[new Date().getMonth()];
  const row = [
    point.cuadrilla, point.fecha, point.gps, point.fotosAntes, point.fotosDespues,
    point.departamento, point.estado, point.reporte, 1, point.estado==="Realizado"?1:0,
    1, point.estado==="Realizado"?0:1, mes, "NORMAL", "", point.id,
    "","","","", point.tecnico||""
  ];
  const r = await fetch(url,{ method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify({values:[row]}) });
  if (!r.ok) throw new Error((await r.json()).error?.message || "Error escribiendo");
}

async function updateRow(apiKey, rowIndex, point) {
  const row = rowIndex + 2;
  const mes = MESES[new Date().getMonth()];
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}/values/${encodeURIComponent(`'${SHEET_TAB}'!A${row}:U${row}`)}?valueInputOption=RAW&key=${apiKey}`;
  const values = [[
    point.cuadrilla, point.fecha, point.gps, point.fotosAntes, point.fotosDespues,
    point.departamento, point.estado, point.reporte, 1, point.estado==="Realizado"?1:0,
    1, point.estado==="Realizado"?0:1, mes, point.climaEst||"NORMAL", point.climaAct||"",
    point.id, point.iniLluvia||"", point.finLluvia||"", point.hsLluvia||"", "", point.tecnico||""
  ]];
  const r = await fetch(url,{ method:"PUT", headers:{"Content-Type":"application/json"}, body: JSON.stringify({values}) });
  if (!r.ok) throw new Error((await r.json()).error?.message || "Error actualizando");
}

// ── LEAFLET LOADER ────────────────────────────────────────────────────────────
function useLeaflet() {
  const [L, setL] = useState(null);
  useEffect(()=>{
    if (window.L) { setL(window.L); return; }
    const link = document.createElement("link");
    link.rel="stylesheet"; link.href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
    document.head.appendChild(link);
    const s = document.createElement("script");
    s.src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
    s.onload=()=>setL(window.L);
    document.head.appendChild(s);
  },[]);
  return L;
}

// ── SETUP SCREEN ──────────────────────────────────────────────────────────────
function SetupScreen({ onSave }) {
  const [key,setKey]=useState(""); const [testing,setTesting]=useState(false); const [err,setErr]=useState("");
  async function test(){
    setTesting(true);setErr("");
    try{ await fetchSheet(key); onSave(key); }
    catch(e){ setErr(e.message); }
    setTesting(false);
  }
  return(
    <div style={{minHeight:"100vh",background:"#0a0f1e",display:"flex",alignItems:"center",justifyContent:"center",padding:"1rem",fontFamily:"'Sora',sans-serif"}}>
      <link href="https://fonts.googleapis.com/css2?family=Sora:wght@400;600;700&family=JetBrains+Mono:wght@400;600&display=swap" rel="stylesheet"/>
      <div style={{background:"#111827",border:"1px solid #1f2937",borderRadius:"20px",padding:"2.5rem",maxWidth:"520px",width:"100%"}}>
        <div style={{textAlign:"center",marginBottom:"2rem"}}>
          <div style={{fontSize:"3rem",marginBottom:"8px"}}>🗺️</div>
          <div style={{color:"#f9fafb",fontWeight:700,fontSize:"1.6rem",letterSpacing:"-0.5px"}}>LPI RedMap</div>
          <div style={{color:"#6b7280",fontSize:"0.8rem",marginTop:"4px"}}>Sistema de gestión de red · Itapuá</div>
        </div>
        <div style={{background:"#0a0f1e",borderRadius:"12px",padding:"1.2rem",marginBottom:"1.5rem",borderLeft:"3px solid #f59e0b"}}>
          <div style={{color:"#fbbf24",fontWeight:600,fontSize:"0.75rem",marginBottom:"8px",fontFamily:"'JetBrains Mono',monospace"}}>⚙️ CONFIGURACIÓN RÁPIDA</div>
          <div style={{color:"#9ca3af",fontSize:"0.78rem",lineHeight:1.8}}>
            <b style={{color:"#e5e7eb"}}>1.</b> Tu Sheet ya está vinculado (BASE LPI)<br/>
            <b style={{color:"#e5e7eb"}}>2.</b> Ve a <a href="https://console.cloud.google.com" target="_blank" rel="noreferrer" style={{color:"#60a5fa"}}>Google Cloud Console</a><br/>
            <b style={{color:"#e5e7eb"}}>3.</b> Habilitá <b style={{color:"#e5e7eb"}}>Google Sheets API</b><br/>
            <b style={{color:"#e5e7eb"}}>4.</b> Creá una <b style={{color:"#e5e7eb"}}>API Key</b> y pegala abajo
          </div>
        </div>
        <label style={{color:"#9ca3af",fontSize:"0.72rem",display:"block",marginBottom:"6px",fontFamily:"'JetBrains Mono',monospace"}}>API KEY DE GOOGLE SHEETS</label>
        <input value={key} onChange={e=>setKey(e.target.value)} placeholder="AIzaSy..." style={{width:"100%",background:"#0a0f1e",border:"1px solid #374151",borderRadius:"10px",padding:"12px 14px",color:"#f9fafb",fontFamily:"'JetBrains Mono',monospace",fontSize:"0.85rem",boxSizing:"border-box",marginBottom:"1rem"}}/>
        {err && <div style={{background:"#7f1d1d",border:"1px solid #ef4444",borderRadius:"8px",padding:"10px",color:"#fca5a5",fontSize:"0.78rem",marginBottom:"1rem"}}>❌ {err}</div>}
        <button onClick={test} disabled={!key||testing} style={{width:"100%",background:key?"linear-gradient(135deg,#f59e0b,#ef4444)":"#374151",border:"none",borderRadius:"10px",padding:"13px",color:"#fff",fontFamily:"'Sora',sans-serif",fontWeight:700,fontSize:"0.9rem",cursor:key?"pointer":"not-allowed"}}>
          {testing?"⏳ Conectando con tu Sheet...":"🔌 Conectar y entrar"}
        </button>
      </div>
    </div>
  );
}

// ── MAP COMPONENT ─────────────────────────────────────────────────────────────
function MapPanel({ L, puntos, lineas, rol, clickMode, drawMode, onMapClick, onPuntoClick, onLineClick }) {
  const containerRef = useRef(null);
  const mapRef       = useRef(null);
  const markersRef   = useRef([]);
  const polylinesRef = useRef([]);
  const tempMarkerRef= useRef(null);

  // Init map once
  useEffect(()=>{
    if (!L || !containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current,{ center:[-27.31,-55.87], zoom:14 });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{attribution:"© OSM"}).addTo(map);
    mapRef.current = map;
    return ()=>{ map.remove(); mapRef.current=null; };
  },[L]);

  // Click handler
  useEffect(()=>{
    if (!mapRef.current) return;
    const handler = (e)=>{ if(clickMode||drawMode) onMapClick(e.latlng.lat, e.latlng.lng); };
    mapRef.current.on("click",handler);
    return ()=>{ mapRef.current?.off("click",handler); };
  },[clickMode,drawMode,onMapClick]);

  // Draw markers
  useEffect(()=>{
    if (!L||!mapRef.current) return;
    markersRef.current.forEach(m=>m.remove());
    markersRef.current=[];
    puntos.forEach(p=>{
      if (!p.coords) return;
      const color = STATUS_COLOR[p.estado]||"#6b7280";
      const icon = L.divIcon({
        className:"",
        html:`<div style="width:26px;height:26px;background:${color};border:2.5px solid white;border-radius:50%;box-shadow:0 2px 8px rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;font-size:11px;cursor:pointer">${STATUS_ICON[p.estado]||"📍"}</div>`,
        iconSize:[26,26],iconAnchor:[13,13]
      });
      const m = L.marker([p.coords.lat,p.coords.lng],{icon}).addTo(mapRef.current);
      m.on("click",()=>onPuntoClick(p));
      markersRef.current.push(m);
    });
  },[L,puntos]);

  // Draw polylines (lineas de red)
  useEffect(()=>{
    if (!L||!mapRef.current) return;
    polylinesRef.current.forEach(pl=>pl.remove());
    polylinesRef.current=[];
    lineas.forEach(ln=>{
      if (!ln.coords||ln.coords.length<2) return;
      const color = ln.color||"#3b82f6";
      const pl = L.polyline(ln.coords,{color,weight:4,opacity:0.8,dashArray:ln.pendiente?"8,6":null}).addTo(mapRef.current);
      pl.on("click",()=>onLineClick&&onLineClick(ln));
      polylinesRef.current.push(pl);
    });
  },[L,lineas]);

  return(
    <div ref={containerRef} style={{flex:1,width:"100%",minHeight:"300px"}}/>
  );
}

// ── MAIN APP ──────────────────────────────────────────────────────────────────
export default function App() {
  const L = useLeaflet();

  // Config
  const [apiKey,setApiKey] = useState(()=>{ try{ return localStorage.getItem("lpi_apikey")||""; }catch{return "";} });
  const [configured,setConfigured] = useState(!!localStorage.getItem("lpi_apikey"));

  // Auth
  const [rol,setRol]       = useState("supervisor");
  const [usuario,setUsuario]= useState("");
  const [loggedIn,setLoggedIn]=useState(false);

  // Data
  const [puntos,setPuntos] = useState([]);
  const [lineas,setLineas] = useState(()=>{ try{ return JSON.parse(localStorage.getItem("lpi_lineas")||"[]"); }catch{return [];} });
  const [loading,setLoading]=useState(false);

  // UI
  const [view,setView]           = useState("dashboard");
  const [filtroEstado,setFiltroEstado]=useState("todos");
  const [filtroCuadrilla,setFiltroCuadrilla]=useState("todas");
  const [filtroMes,setFiltroMes] = useState("todos");
  const [clickMode,setClickMode] = useState(false);
  const [drawMode,setDrawMode]   = useState(false);
  const [drawPoints,setDrawPoints]= useState([]);
  const [selectedPunto,setSelectedPunto]=useState(null);
  const [selectedLinea,setSelectedLinea]=useState(null);
  const [modal,setModal]         = useState(null);
  const [toast,setToast]         = useState("");
  const [pendingCoords,setPendingCoords]=useState(null);

  // Forms
  const [formNuevo,setFormNuevo] = useState({ cuadrilla:"",departamento:"ITAPUA",reporte:"",gps:"",fotosAntes:"",fotosDespues:"",tecnico:"" });
  const [formUpdate,setFormUpdate]= useState({ reporte:"",fotosDespues:"",climaEst:"NORMAL",climaAct:"" });
  const [formLinea,setFormLinea]  = useState({ nombre:"",color:"#3b82f6",pendiente:false });

  function showToast(m){ setToast(m); setTimeout(()=>setToast(""),3500); }

  function saveConfig(key){ localStorage.setItem("lpi_apikey",key); setApiKey(key); setConfigured(true); }

  async function loadPuntos(){
    setLoading(true);
    try{ const data=await fetchSheet(apiKey); setPuntos(data); }
    catch(e){ showToast("❌ "+e.message); }
    setLoading(false);
  }

  useEffect(()=>{ if(configured&&loggedIn) loadPuntos(); },[configured,loggedIn]);

  function saveLineas(ls){ localStorage.setItem("lpi_lineas",JSON.stringify(ls)); setLineas(ls); }

  // ── Filtered data ──
  const cuadrillas  = [...new Set(puntos.map(p=>p.cuadrilla).filter(Boolean))].sort();
  const meses       = [...new Set(puntos.map(p=>p.mes).filter(Boolean))];
  const puntosFiltr = puntos.filter(p=>{
    if(filtroEstado!=="todos" && p.estado!==filtroEstado) return false;
    if(filtroCuadrilla!=="todas" && p.cuadrilla!==filtroCuadrilla) return false;
    if(filtroMes!=="todos" && p.mes!==filtroMes) return false;
    return true;
  });

  const total      = puntosFiltr.length;
  const realizados = puntosFiltr.filter(p=>p.estado==="Realizado").length;
  const pendiente  = puntosFiltr.filter(p=>p.estado==="Pendiente").length;
  const enProceso  = puntosFiltr.filter(p=>p.estado==="En Proceso").length;
  const pct        = total ? Math.round((realizados/total)*100) : 0;

  // ── Map handlers ──
  const handleMapClick = useCallback((lat,lng)=>{
    if(drawMode){
      setDrawPoints(prev=>[...prev,[lat,lng]]);
    } else if(clickMode){
      setPendingCoords({lat,lng});
      setFormNuevo(f=>({...f,gps:`${lat.toFixed(6)}, ${lng.toFixed(6)}`}));
      setClickMode(false);
      setModal("nuevo");
    }
  },[drawMode,clickMode]);

  // ── Agregar punto supervisor ──
  async function agregarPunto(){
    if(!formNuevo.cuadrilla.trim()) return showToast("❌ Ingresá la cuadrilla");
    const now = new Date();
    const p = {
      id: "P"+Date.now().toString(36).toUpperCase(),
      cuadrilla: formNuevo.cuadrilla, fecha: now.toLocaleString("es-PY"),
      gps: pendingCoords ? `${pendingCoords.lat.toFixed(6)}, ${pendingCoords.lng.toFixed(6)}` : formNuevo.gps,
      fotosAntes: formNuevo.fotosAntes, fotosDespues:"",
      departamento: formNuevo.departamento, estado:"Pendiente",
      reporte: formNuevo.reporte, tecnico: formNuevo.tecnico||usuario,
      climaEst:"NORMAL",climaAct:"",iniLluvia:"",finLluvia:"",hsLluvia:"",
      coords: pendingCoords||parseGPS(formNuevo.gps),
      mes: MESES[now.getMonth()], cant:1,realizados:0,total:1,pendientes:1,
    };
    setLoading(true);
    try{
      await appendRow(apiKey,p);
      showToast("✅ Punto agregado al Sheet");
      setModal(null); setPendingCoords(null);
      setFormNuevo({cuadrilla:"",departamento:"ITAPUA",reporte:"",gps:"",fotosAntes:"",fotosDespues:"",tecnico:""});
      await loadPuntos();
    }catch(e){ showToast("❌ "+e.message); }
    setLoading(false);
  }

  // ── Marcar realizado ──
  async function marcarRealizado(){
    const idx = puntos.findIndex(p=>p.id===selectedPunto.id);
    if(idx<0) return showToast("❌ No se encontró el punto");
    const updated = {
      ...selectedPunto, estado:"Realizado",
      fotosDespues: formUpdate.fotosDespues||selectedPunto.fotosDespues,
      reporte: formUpdate.reporte||selectedPunto.reporte,
      climaEst: formUpdate.climaEst, climaAct: formUpdate.climaAct,
      fecha: new Date().toLocaleString("es-PY"),
      cuadrilla: selectedPunto.cuadrilla||usuario,
    };
    setLoading(true);
    try{
      await updateRow(apiKey,idx,updated);
      showToast("✅ Marcado como Realizado");
      setModal(null); setSelectedPunto(null); setFormUpdate({reporte:"",fotosDespues:"",climaEst:"NORMAL",climaAct:""});
      await loadPuntos();
    }catch(e){ showToast("❌ "+e.message); }
    setLoading(false);
  }

  async function tomarPunto(){
    const idx = puntos.findIndex(p=>p.id===selectedPunto.id);
    if(idx<0) return;
    const updated = { ...selectedPunto, estado:"En Proceso", cuadrilla:usuario };
    setLoading(true);
    try{
      await updateRow(apiKey,idx,updated);
      showToast("⚡ Punto tomado");
      setModal(null); setSelectedPunto(null);
      await loadPuntos();
    }catch(e){ showToast("❌ "+e.message); }
    setLoading(false);
  }

  // ── Guardar linea ──
  function guardarLinea(){
    if(drawPoints.length<2) return showToast("❌ Necesitás al menos 2 puntos");
    const ln = { id:"L"+Date.now(), nombre:formLinea.nombre||"Línea de red", color:formLinea.color, pendiente:formLinea.pendiente, coords:drawPoints, fecha:new Date().toLocaleString("es-PY") };
    saveLineas([...lineas,ln]);
    setDrawPoints([]); setDrawMode(false); setModal(null);
    showToast("✅ Línea guardada");
  }

  function eliminarLinea(id){ saveLineas(lineas.filter(l=>l.id!==id)); setModal(null); setSelectedLinea(null); }

  // ── GUARDS ──
  if(!configured) return <SetupScreen onSave={saveConfig}/>;

  if(!loggedIn) return(
    <div style={{minHeight:"100vh",background:"#0a0f1e",display:"flex",alignItems:"center",justifyContent:"center",padding:"1rem",fontFamily:"'Sora',sans-serif"}}>
      <link href="https://fonts.googleapis.com/css2?family=Sora:wght@400;600;700&family=JetBrains+Mono:wght@400;600&display=swap" rel="stylesheet"/>
      <div style={{background:"#111827",border:"1px solid #1f2937",borderRadius:"20px",padding:"2.5rem",maxWidth:"380px",width:"100%"}}>
        <div style={{textAlign:"center",marginBottom:"2rem"}}>
          <div style={{fontSize:"2.5rem",marginBottom:"6px"}}>🗺️</div>
          <div style={{color:"#f9fafb",fontWeight:700,fontSize:"1.5rem"}}>LPI RedMap</div>
          <div style={{color:"#6b7280",fontSize:"0.78rem"}}>Itapuá · Sistema de Red</div>
        </div>
        <div style={{display:"flex",gap:"8px",marginBottom:"1rem"}}>
          {["supervisor","cuadrilla"].map(r=>(
            <button key={r} onClick={()=>setRol(r)} style={{flex:1,padding:"10px",borderRadius:"10px",border:"none",background:rol===r?"linear-gradient(135deg,#f59e0b,#ef4444)":"#1f2937",color:rol===r?"#fff":"#9ca3af",fontFamily:"'Sora',sans-serif",fontWeight:600,fontSize:"0.8rem",cursor:"pointer"}}>
              {r==="supervisor"?"👷 Supervisor":"🔧 Cuadrilla"}
            </button>
          ))}
        </div>
        <input value={usuario} onChange={e=>setUsuario(e.target.value)} placeholder="Tu nombre" style={{width:"100%",background:"#0a0f1e",border:"1px solid #374151",borderRadius:"10px",padding:"12px",color:"#f9fafb",fontFamily:"inherit",fontSize:"0.9rem",boxSizing:"border-box",marginBottom:"1rem"}}/>
        <button onClick={()=>{if(usuario.trim())setLoggedIn(true);}} disabled={!usuario.trim()} style={{width:"100%",background:"linear-gradient(135deg,#f59e0b,#ef4444)",border:"none",borderRadius:"10px",padding:"13px",color:"#fff",fontFamily:"inherit",fontWeight:700,fontSize:"0.95rem",cursor:"pointer"}}>
          Ingresar
        </button>
        <button onClick={()=>{localStorage.removeItem("lpi_apikey");setConfigured(false);}} style={{width:"100%",marginTop:"8px",background:"transparent",border:"1px solid #374151",borderRadius:"10px",padding:"9px",color:"#6b7280",fontFamily:"inherit",fontSize:"0.75rem",cursor:"pointer"}}>
          ⚙️ Cambiar API Key
        </button>
      </div>
    </div>
  );

  const NAV=[{id:"dashboard",icon:"📊",label:"Dashboard"},{id:"mapa",icon:"🗺️",label:"Mapa"},{id:"lista",icon:"📋",label:"Lista"}];

  return(
    <div style={{minHeight:"100vh",background:"#0a0f1e",fontFamily:"'Sora',sans-serif",display:"flex",flexDirection:"column",color:"#f9fafb"}}>
      <link href="https://fonts.googleapis.com/css2?family=Sora:wght@400;600;700&family=JetBrains+Mono:wght@400;600&display=swap" rel="stylesheet"/>

      {/* HEADER */}
      <div style={{background:"#111827",borderBottom:"1px solid #1f2937",padding:"0.75rem 1rem",display:"flex",alignItems:"center",justifyContent:"space-between"}}>
        <div style={{display:"flex",alignItems:"center",gap:"10px"}}>
          <div style={{width:"34px",height:"34px",background:"linear-gradient(135deg,#f59e0b,#ef4444)",borderRadius:"8px",display:"flex",alignItems:"center",justifyContent:"center",fontSize:"17px"}}>🗺️</div>
          <div>
            <div style={{fontWeight:700,fontSize:"0.95rem",letterSpacing:"-0.3px"}}>LPI RedMap</div>
            <div style={{color:"#6b7280",fontSize:"0.67rem",fontFamily:"'JetBrains Mono',monospace"}}>{rol==="supervisor"?"👷":"🔧"} {usuario} · Itapuá</div>
          </div>
        </div>
        <div style={{display:"flex",gap:"6px"}}>
          <button onClick={loadPuntos} style={{background:"#1f2937",border:"1px solid #374151",borderRadius:"8px",padding:"6px 10px",color:"#9ca3af",fontFamily:"inherit",fontSize:"0.7rem",cursor:"pointer"}}>
            {loading?"⏳":"🔄"}
          </button>
          <button onClick={()=>{setLoggedIn(false);setUsuario("");}} style={{background:"#1f2937",border:"1px solid #374151",borderRadius:"8px",padding:"6px 10px",color:"#9ca3af",fontFamily:"inherit",fontSize:"0.7rem",cursor:"pointer"}}>Salir</button>
        </div>
      </div>

      {/* NAV */}
      <div style={{background:"#111827",borderBottom:"1px solid #1f2937",display:"flex"}}>
        {NAV.map(n=>(
          <button key={n.id} onClick={()=>setView(n.id)} style={{flex:1,padding:"9px 4px",border:"none",background:"transparent",color:view===n.id?"#f59e0b":"#6b7280",fontFamily:"inherit",fontSize:"0.72rem",fontWeight:view===n.id?700:400,cursor:"pointer",borderBottom:view===n.id?"2px solid #f59e0b":"2px solid transparent",transition:"all .15s"}}>
            {n.icon} {n.label}
          </button>
        ))}
      </div>

      {/* TOAST */}
      {toast&&<div style={{position:"fixed",top:"65px",left:"50%",transform:"translateX(-50%)",background:"#111827",border:"1px solid #374151",borderRadius:"10px",padding:"9px 18px",color:"#f9fafb",fontSize:"0.82rem",zIndex:9999,boxShadow:"0 4px 24px rgba(0,0,0,.6)",whiteSpace:"nowrap"}}>{toast}</div>}

      {/* ── DASHBOARD ── */}
      {view==="dashboard"&&(
        <div style={{flex:1,padding:"1rem",overflowY:"auto"}}>
          {/* Filtros */}
          <div style={{display:"flex",gap:"6px",marginBottom:"1rem",flexWrap:"wrap"}}>
            <select value={filtroCuadrilla} onChange={e=>setFiltroCuadrilla(e.target.value)} style={{background:"#1f2937",border:"1px solid #374151",borderRadius:"8px",padding:"5px 8px",color:"#f9fafb",fontFamily:"inherit",fontSize:"0.72rem",cursor:"pointer"}}>
              <option value="todas">Todas las cuadrillas</option>
              {cuadrillas.map(c=><option key={c} value={c}>{c}</option>)}
            </select>
            <select value={filtroMes} onChange={e=>setFiltroMes(e.target.value)} style={{background:"#1f2937",border:"1px solid #374151",borderRadius:"8px",padding:"5px 8px",color:"#f9fafb",fontFamily:"inherit",fontSize:"0.72rem",cursor:"pointer"}}>
              <option value="todos">Todos los meses</option>
              {meses.map(m=><option key={m} value={m}>{m}</option>)}
            </select>
          </div>

          {/* Progress */}
          <div style={{background:"#111827",borderRadius:"16px",padding:"1.2rem",marginBottom:"0.8rem",border:"1px solid #1f2937"}}>
            <div style={{color:"#9ca3af",fontSize:"0.7rem",fontFamily:"'JetBrains Mono',monospace",marginBottom:"6px"}}>AVANCE GENERAL</div>
            <div style={{display:"flex",alignItems:"baseline",gap:"8px",marginBottom:"10px"}}>
              <span style={{fontSize:"2.8rem",fontWeight:700,color:pct===100?"#10b981":pct>60?"#f59e0b":"#f9fafb",letterSpacing:"-2px"}}>{pct}%</span>
              <span style={{color:"#6b7280",fontSize:"0.82rem"}}>completado</span>
            </div>
            <div style={{background:"#0a0f1e",borderRadius:"100px",height:"8px",overflow:"hidden"}}>
              <div style={{width:`${pct}%`,height:"100%",background:`linear-gradient(90deg,#f59e0b,${pct===100?"#10b981":"#ef4444"})`,borderRadius:"100px",transition:"width .6s ease"}}/>
            </div>
          </div>

          {/* Cards */}
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:"0.6rem",marginBottom:"1rem"}}>
            {[
              {label:"Total",val:total,color:"#6b7280",icon:"📍"},
              {label:"Pendientes",val:pendiente,color:"#f59e0b",icon:"⏳"},
              {label:"En proceso",val:enProceso,color:"#3b82f6",icon:"⚡"},
              {label:"Realizados",val:realizados,color:"#10b981",icon:"✅"},
            ].map(s=>(
              <div key={s.label} onClick={()=>setFiltroEstado(filtroEstado===s.label?'todos':s.label)} style={{background:"#111827",border:`1px solid ${s.color}33`,borderRadius:"12px",padding:"0.9rem",textAlign:"center",cursor:"pointer",transition:"border .2s"}}>
                <div style={{fontSize:"1.3rem",marginBottom:"2px"}}>{s.icon}</div>
                <div style={{fontSize:"1.8rem",fontWeight:700,color:s.color,letterSpacing:"-1px"}}>{s.val}</div>
                <div style={{color:"#6b7280",fontSize:"0.7rem"}}>{s.label}</div>
              </div>
            ))}
          </div>

          {/* Por cuadrilla */}
          {cuadrillas.length>0&&(
            <>
              <div style={{color:"#9ca3af",fontSize:"0.7rem",fontFamily:"'JetBrains Mono',monospace",marginBottom:"0.6rem"}}>POR CUADRILLA</div>
              {cuadrillas.map(c=>{
                const cp = puntos.filter(p=>p.cuadrilla===c);
                const cr = cp.filter(p=>p.estado==="Realizado").length;
                const cpct = cp.length ? Math.round((cr/cp.length)*100) : 0;
                return(
                  <div key={c} style={{background:"#111827",border:"1px solid #1f2937",borderRadius:"10px",padding:"0.8rem 1rem",marginBottom:"0.5rem",display:"flex",alignItems:"center",gap:"10px"}}>
                    <div style={{flex:1}}>
                      <div style={{fontWeight:600,fontSize:"0.85rem"}}>{c}</div>
                      <div style={{background:"#0a0f1e",borderRadius:"100px",height:"5px",marginTop:"6px",overflow:"hidden"}}>
                        <div style={{width:`${cpct}%`,height:"100%",background:"linear-gradient(90deg,#f59e0b,#10b981)",borderRadius:"100px"}}/>
                      </div>
                    </div>
                    <div style={{textAlign:"right",minWidth:"60px"}}>
                      <div style={{fontWeight:700,color:"#10b981",fontSize:"1rem"}}>{cr}/{cp.length}</div>
                      <div style={{color:"#6b7280",fontSize:"0.7rem"}}>{cpct}%</div>
                    </div>
                  </div>
                );
              })}
            </>
          )}

          {/* Líneas de red */}
          {lineas.length>0&&(
            <>
              <div style={{color:"#9ca3af",fontSize:"0.7rem",fontFamily:"'JetBrains Mono',monospace",margin:"1rem 0 0.6rem"}}>LÍNEAS DE RED ({lineas.length})</div>
              {lineas.map(l=>(
                <div key={l.id} onClick={()=>{setSelectedLinea(l);setModal("linea");}} style={{background:"#111827",border:`1px solid ${l.color}44`,borderRadius:"10px",padding:"0.7rem 1rem",marginBottom:"0.4rem",display:"flex",alignItems:"center",gap:"10px",cursor:"pointer"}}>
                  <div style={{width:"12px",height:"4px",background:l.color,borderRadius:"2px",flexShrink:0}}/>
                  <div style={{flex:1}}>
                    <div style={{fontSize:"0.85rem",fontWeight:600}}>{l.nombre}</div>
                    <div style={{color:"#6b7280",fontSize:"0.7rem"}}>{l.coords.length} puntos · {l.fecha}</div>
                  </div>
                  <div style={{color:"#374151",fontSize:"1rem"}}>›</div>
                </div>
              ))}
            </>
          )}
        </div>
      )}

      {/* ── MAPA ── */}
      {view==="mapa"&&(
        <div style={{flex:1,display:"flex",flexDirection:"column",position:"relative"}}>
          {/* Toolbar supervisor */}
          {rol==="supervisor"&&(
            <div style={{padding:"0.6rem 0.8rem",background:"#111827",borderBottom:"1px solid #1f2937",display:"flex",gap:"6px",flexWrap:"wrap"}}>
              <button onClick={()=>{setClickMode(!clickMode);setDrawMode(false);setDrawPoints([]);}} style={{flex:1,minWidth:"90px",padding:"7px",borderRadius:"8px",border:"none",background:clickMode?"#f59e0b":"#1f2937",color:clickMode?"#0a0f1e":"#f9fafb",fontFamily:"inherit",fontWeight:600,fontSize:"0.72rem",cursor:"pointer"}}>
                {clickMode?"🎯 Tocá el mapa":"➕ Nuevo punto"}
              </button>
              <button onClick={()=>{setDrawMode(!drawMode);setClickMode(false);if(!drawMode)setDrawPoints([]);}} style={{flex:1,minWidth:"90px",padding:"7px",borderRadius:"8px",border:"none",background:drawMode?"#3b82f6":"#1f2937",color:drawMode?"#fff":"#f9fafb",fontFamily:"inherit",fontWeight:600,fontSize:"0.72rem",cursor:"pointer"}}>
                {drawMode?`✏️ ${drawPoints.length}pts`:"📏 Trazar línea"}
              </button>
              {drawMode&&drawPoints.length>=2&&(
                <button onClick={()=>setModal("nuevaLinea")} style={{padding:"7px 12px",borderRadius:"8px",border:"none",background:"#10b981",color:"#fff",fontFamily:"inherit",fontWeight:600,fontSize:"0.72rem",cursor:"pointer"}}>
                  💾 Guardar
                </button>
              )}
              {drawMode&&(
                <button onClick={()=>{setDrawPoints([]);setDrawMode(false);}} style={{padding:"7px 10px",borderRadius:"8px",border:"none",background:"#7f1d1d",color:"#fff",fontFamily:"inherit",fontSize:"0.72rem",cursor:"pointer"}}>✕</button>
              )}
            </div>
          )}

          {/* Filtro estado en mapa */}
          <div style={{padding:"0.4rem 0.8rem",background:"#111827",borderBottom:"1px solid #1f2937",display:"flex",gap:"6px",overflowX:"auto"}}>
            {["todos","Pendiente","En Proceso","Realizado"].map(f=>(
              <button key={f} onClick={()=>setFiltroEstado(f)} style={{padding:"4px 10px",borderRadius:"20px",border:"none",background:filtroEstado===f?(STATUS_COLOR[f]||"#374151"):"#1f2937",color:"#f9fafb",fontFamily:"inherit",fontSize:"0.68rem",fontWeight:filtroEstado===f?700:400,cursor:"pointer",whiteSpace:"nowrap"}}>
                {f==="todos"?"Todos":f}
              </button>
            ))}
          </div>

          {drawMode&&<div style={{position:"absolute",top:rol==="supervisor"?82:8,left:"50%",transform:"translateX(-50%)",background:"#3b82f6",color:"#fff",padding:"5px 14px",borderRadius:"20px",fontSize:"0.72rem",fontWeight:700,zIndex:1000,pointerEvents:"none"}}>Tocá el mapa para agregar puntos a la línea ({drawPoints.length})</div>}

          {L ? (
            <MapPanel
              L={L}
              puntos={puntosFiltr}
              lineas={lineas}
              rol={rol}
              clickMode={clickMode}
              drawMode={drawMode}
              onMapClick={handleMapClick}
              onPuntoClick={p=>{setSelectedPunto(p);setModal("detalle");}}
              onLineClick={l=>{setSelectedLinea(l);setModal("linea");}}
            />
          ) : (
            <div style={{flex:1,display:"flex",alignItems:"center",justifyContent:"center",color:"#6b7280",fontSize:"0.85rem"}}>⏳ Cargando mapa...</div>
          )}
        </div>
      )}

      {/* ── LISTA ── */}
      {view==="lista"&&(
        <div style={{flex:1,padding:"1rem",overflowY:"auto"}}>
          <div style={{display:"flex",gap:"6px",marginBottom:"0.8rem",flexWrap:"wrap"}}>
            <select value={filtroCuadrilla} onChange={e=>setFiltroCuadrilla(e.target.value)} style={{background:"#1f2937",border:"1px solid #374151",borderRadius:"8px",padding:"5px 8px",color:"#f9fafb",fontFamily:"inherit",fontSize:"0.7rem"}}>
              <option value="todas">Todas las cuadrillas</option>
              {cuadrillas.map(c=><option key={c} value={c}>{c}</option>)}
            </select>
            <select value={filtroEstado} onChange={e=>setFiltroEstado(e.target.value)} style={{background:"#1f2937",border:"1px solid #374151",borderRadius:"8px",padding:"5px 8px",color:"#f9fafb",fontFamily:"inherit",fontSize:"0.7rem"}}>
              <option value="todos">Todos</option>
              <option value="Pendiente">Pendiente</option>
              <option value="En Proceso">En Proceso</option>
              <option value="Realizado">Realizado</option>
            </select>
            <select value={filtroMes} onChange={e=>setFiltroMes(e.target.value)} style={{background:"#1f2937",border:"1px solid #374151",borderRadius:"8px",padding:"5px 8px",color:"#f9fafb",fontFamily:"inherit",fontSize:"0.7rem"}}>
              <option value="todos">Todos los meses</option>
              {meses.map(m=><option key={m} value={m}>{m}</option>)}
            </select>
          </div>
          <div style={{color:"#6b7280",fontSize:"0.7rem",marginBottom:"0.6rem",fontFamily:"'JetBrains Mono',monospace"}}>{puntosFiltr.length} registros</div>
          {puntosFiltr.slice().reverse().map(p=>(
            <div key={p.id||p.fecha} onClick={()=>{setSelectedPunto(p);setModal("detalle");}} style={{background:"#111827",border:"1px solid #1f2937",borderRadius:"12px",padding:"0.9rem",marginBottom:"0.6rem",cursor:"pointer",position:"relative"}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:"4px"}}>
                <div style={{fontWeight:600,fontSize:"0.88rem"}}>{p.cuadrilla}</div>
                <span style={{background:(STATUS_COLOR[p.estado]||"#6b7280")+"22",color:STATUS_COLOR[p.estado]||"#6b7280",padding:"2px 8px",borderRadius:"20px",fontSize:"0.65rem",fontWeight:700}}>{p.estado}</span>
              </div>
              {p.reporte&&<div style={{color:"#9ca3af",fontSize:"0.78rem",marginBottom:"4px"}}>{p.reporte}</div>}
              <div style={{color:"#4b5563",fontSize:"0.68rem",fontFamily:"'JetBrains Mono',monospace",display:"flex",gap:"10px",flexWrap:"wrap"}}>
                <span>📍 {p.gps||"Sin GPS"}</span>
                {p.departamento&&<span>🏛️ {p.departamento}</span>}
                {p.mes&&<span>📅 {p.mes}</span>}
              </div>
              {p.climaEst==="LLUVIA"&&<div style={{color:"#60a5fa",fontSize:"0.68rem",marginTop:"2px"}}>🌧️ Lluvia · {p.hsLluvia}hs</div>}
            </div>
          ))}
          {puntosFiltr.length===0&&<div style={{color:"#4b5563",textAlign:"center",padding:"3rem",fontSize:"0.85rem"}}>Sin registros para los filtros seleccionados.</div>}
        </div>
      )}

      {/* FAB lista supervisor */}
      {view==="lista"&&rol==="supervisor"&&(
        <button onClick={()=>setModal("nuevo")} style={{position:"fixed",bottom:"1rem",right:"1rem",width:"50px",height:"50px",borderRadius:"50%",background:"linear-gradient(135deg,#f59e0b,#ef4444)",border:"none",fontSize:"1.4rem",cursor:"pointer",boxShadow:"0 4px 20px rgba(245,158,11,.5)",zIndex:100}}>+</button>
      )}

      {/* ── MODAL NUEVO PUNTO ── */}
      {modal==="nuevo"&&rol==="supervisor"&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.75)",zIndex:2000,display:"flex",alignItems:"flex-end"}} onClick={e=>{if(e.target===e.currentTarget)setModal(null);}}>
          <div style={{background:"#111827",borderRadius:"20px 20px 0 0",padding:"1.5rem",width:"100%",maxHeight:"88vh",overflowY:"auto"}}>
            <div style={{fontWeight:700,fontSize:"1.05rem",marginBottom:"1.2rem"}}>➕ Nuevo punto de trabajo</div>
            {pendingCoords&&<div style={{background:"#064e3b",borderRadius:"8px",padding:"8px 12px",color:"#6ee7b7",fontSize:"0.78rem",marginBottom:"1rem"}}>📍 Coordenadas del mapa: {pendingCoords.lat.toFixed(5)}, {pendingCoords.lng.toFixed(5)}</div>}
            {[
              {label:"CUADRILLA *",key:"cuadrilla",ph:"Ej: HANSA ENC"},
              {label:"DEPARTAMENTO",key:"departamento",ph:"ITAPUA"},
              {label:"REPORTE / DESCRIPCIÓN",key:"reporte",ph:"Detalle del trabajo a realizar..."},
              {label:"GPS (si no usaste el mapa)",key:"gps",ph:"-27.312, -55.872"},
              {label:"LINK FOTOS ANTES",key:"fotosAntes",ph:"https://drive.google.com/..."},
              {label:"TÉCNICO",key:"tecnico",ph:usuario},
            ].map(f=>(
              <div key={f.key} style={{marginBottom:"0.8rem"}}>
                <label style={{color:"#9ca3af",fontSize:"0.67rem",display:"block",marginBottom:"4px",fontFamily:"'JetBrains Mono',monospace"}}>{f.label}</label>
                <input value={formNuevo[f.key]} onChange={e=>setFormNuevo(p=>({...p,[f.key]:e.target.value}))} placeholder={f.ph} style={{width:"100%",background:"#0a0f1e",border:"1px solid #374151",borderRadius:"8px",padding:"9px 12px",color:"#f9fafb",fontFamily:"inherit",fontSize:"0.85rem",boxSizing:"border-box"}}/>
              </div>
            ))}
            <div style={{display:"flex",gap:"8px",marginTop:"0.5rem"}}>
              <button onClick={()=>{setModal(null);setPendingCoords(null);}} style={{flex:1,padding:"11px",borderRadius:"9px",border:"1px solid #374151",background:"transparent",color:"#9ca3af",fontFamily:"inherit",cursor:"pointer"}}>Cancelar</button>
              <button onClick={agregarPunto} disabled={loading} style={{flex:2,padding:"11px",borderRadius:"9px",border:"none",background:"linear-gradient(135deg,#f59e0b,#ef4444)",color:"#fff",fontFamily:"inherit",fontWeight:700,cursor:"pointer"}}>
                {loading?"Guardando...":"Guardar en Sheet"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL DETALLE ── */}
      {modal==="detalle"&&selectedPunto&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.75)",zIndex:2000,display:"flex",alignItems:"flex-end"}} onClick={e=>{if(e.target===e.currentTarget){setModal(null);setSelectedPunto(null);}}}>
          <div style={{background:"#111827",borderRadius:"20px 20px 0 0",padding:"1.5rem",width:"100%",maxHeight:"90vh",overflowY:"auto"}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:"1rem"}}>
              <div style={{flex:1}}>
                <span style={{background:(STATUS_COLOR[selectedPunto.estado]||"#6b7280")+"22",color:STATUS_COLOR[selectedPunto.estado]||"#6b7280",padding:"2px 10px",borderRadius:"20px",fontSize:"0.68rem",fontWeight:700}}>{selectedPunto.estado}</span>
                <div style={{fontWeight:700,fontSize:"1.1rem",marginTop:"6px"}}>{selectedPunto.cuadrilla}</div>
              </div>
              <button onClick={()=>{setModal(null);setSelectedPunto(null);}} style={{background:"#1f2937",border:"none",borderRadius:"8px",padding:"6px 10px",color:"#9ca3af",fontSize:"1.1rem",cursor:"pointer"}}>✕</button>
            </div>

            <div style={{background:"#0a0f1e",borderRadius:"10px",padding:"1rem",marginBottom:"1rem",fontFamily:"'JetBrains Mono',monospace",fontSize:"0.72rem",color:"#6b7280",lineHeight:2}}>
              {selectedPunto.reporte&&<div style={{color:"#e5e7eb",fontFamily:"'Sora',sans-serif",fontSize:"0.85rem",marginBottom:"8px"}}>{selectedPunto.reporte}</div>}
              <div>📍 {selectedPunto.gps}</div>
              <div>📅 {selectedPunto.fecha} · {selectedPunto.mes}</div>
              <div>🏛️ {selectedPunto.departamento}</div>
              {selectedPunto.tecnico&&<div>👤 Técnico: {selectedPunto.tecnico}</div>}
              {selectedPunto.climaEst&&<div>🌤️ Clima: {selectedPunto.climaEst} {selectedPunto.climaAct}</div>}
              {selectedPunto.hsLluvia&&parseFloat(selectedPunto.hsLluvia)>0&&<div style={{color:"#60a5fa"}}>🌧️ Lluvia: {selectedPunto.hsLluvia}hs</div>}
              {selectedPunto.id&&<div style={{color:"#374151"}}>ID: {selectedPunto.id}</div>}
            </div>

            {/* Fotos */}
            {(selectedPunto.fotosAntes||selectedPunto.fotosDespues)&&(
              <div style={{marginBottom:"1rem"}}>
                <div style={{color:"#9ca3af",fontSize:"0.68rem",marginBottom:"6px",fontFamily:"'JetBrains Mono',monospace"}}>FOTOS</div>
                <div style={{display:"flex",gap:"8px"}}>
                  {selectedPunto.fotosAntes&&<a href={`https://drive.google.com/uc?id=${selectedPunto.fotosAntes.split("/")[5]||selectedPunto.fotosAntes}`} target="_blank" rel="noreferrer" style={{flex:1,padding:"8px",background:"#1f2937",borderRadius:"8px",color:"#60a5fa",fontSize:"0.75rem",textAlign:"center",textDecoration:"none"}}>📷 Antes</a>}
                  {selectedPunto.fotosDespues&&<a href={`https://drive.google.com/uc?id=${selectedPunto.fotosDespues.split("/")[5]||selectedPunto.fotosDespues}`} target="_blank" rel="noreferrer" style={{flex:1,padding:"8px",background:"#1f2937",borderRadius:"8px",color:"#10b981",fontSize:"0.75rem",textAlign:"center",textDecoration:"none"}}>📷 Después</a>}
                </div>
              </div>
            )}

            {/* Acciones cuadrilla */}
            {rol==="cuadrilla"&&selectedPunto.estado!=="Realizado"&&(
              <div style={{borderTop:"1px solid #1f2937",paddingTop:"1rem"}}>
                <div style={{color:"#9ca3af",fontSize:"0.68rem",marginBottom:"0.8rem",fontFamily:"'JetBrains Mono',monospace"}}>REGISTRAR TRABAJO</div>
                {[
                  {label:"REPORTE DE TRABAJO",key:"reporte",ph:"Describí el trabajo realizado...",multi:true},
                  {label:"LINK FOTOS DESPUÉS",key:"fotosDespues",ph:"https://drive.google.com/..."},
                  {label:"ESTADO DE CLIMA",key:"climaEst",ph:"NORMAL / LLUVIA"},
                  {label:"CLIMA ACTUAL",key:"climaAct",ph:"Descripción del clima..."},
                ].map(f=>(
                  <div key={f.key} style={{marginBottom:"0.7rem"}}>
                    <label style={{color:"#9ca3af",fontSize:"0.67rem",display:"block",marginBottom:"4px",fontFamily:"'JetBrains Mono',monospace"}}>{f.label}</label>
                    {f.multi
                      ? <textarea value={formUpdate[f.key]} onChange={e=>setFormUpdate(p=>({...p,[f.key]:e.target.value}))} placeholder={f.ph} rows={3} style={{width:"100%",background:"#0a0f1e",border:"1px solid #374151",borderRadius:"8px",padding:"9px",color:"#f9fafb",fontFamily:"inherit",fontSize:"0.82rem",resize:"vertical",boxSizing:"border-box"}}/>
                      : <input value={formUpdate[f.key]} onChange={e=>setFormUpdate(p=>({...p,[f.key]:e.target.value}))} placeholder={f.ph} style={{width:"100%",background:"#0a0f1e",border:"1px solid #374151",borderRadius:"8px",padding:"9px",color:"#f9fafb",fontFamily:"inherit",fontSize:"0.82rem",boxSizing:"border-box"}}/>
                    }
                  </div>
                ))}
                <div style={{display:"flex",gap:"8px"}}>
                  {selectedPunto.estado==="Pendiente"&&(
                    <button onClick={tomarPunto} disabled={loading} style={{flex:1,padding:"11px",borderRadius:"9px",border:"none",background:"#1d4ed8",color:"#fff",fontFamily:"inherit",fontWeight:600,cursor:"pointer",fontSize:"0.82rem"}}>
                      ⚡ Tomar punto
                    </button>
                  )}
                  <button onClick={marcarRealizado} disabled={loading} style={{flex:2,padding:"11px",borderRadius:"9px",border:"none",background:"linear-gradient(135deg,#059669,#10b981)",color:"#fff",fontFamily:"inherit",fontWeight:700,cursor:"pointer",fontSize:"0.82rem"}}>
                    {loading?"Guardando...":"✅ Marcar Realizado"}
                  </button>
                </div>
              </div>
            )}
            {selectedPunto.estado==="Realizado"&&<div style={{textAlign:"center",color:"#10b981",fontWeight:600,padding:"0.5rem",fontSize:"0.88rem"}}>✅ Trabajo completado</div>}
          </div>
        </div>
      )}

      {/* ── MODAL NUEVA LÍNEA ── */}
      {modal==="nuevaLinea"&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.75)",zIndex:2000,display:"flex",alignItems:"flex-end"}} onClick={e=>{if(e.target===e.currentTarget)setModal(null);}}>
          <div style={{background:"#111827",borderRadius:"20px 20px 0 0",padding:"1.5rem",width:"100%"}}>
            <div style={{fontWeight:700,fontSize:"1.05rem",marginBottom:"1.2rem"}}>📏 Guardar línea de red</div>
            <div style={{color:"#6b7280",fontSize:"0.78rem",marginBottom:"1rem"}}>{drawPoints.length} puntos trazados</div>
            <div style={{marginBottom:"0.8rem"}}>
              <label style={{color:"#9ca3af",fontSize:"0.67rem",display:"block",marginBottom:"4px",fontFamily:"'JetBrains Mono',monospace"}}>NOMBRE DE LA LÍNEA</label>
              <input value={formLinea.nombre} onChange={e=>setFormLinea(f=>({...f,nombre:e.target.value}))} placeholder="Ej: Ramal Norte · Tramo 3" style={{width:"100%",background:"#0a0f1e",border:"1px solid #374151",borderRadius:"8px",padding:"9px",color:"#f9fafb",fontFamily:"inherit",fontSize:"0.85rem",boxSizing:"border-box"}}/>
            </div>
            <div style={{display:"flex",gap:"1rem",alignItems:"center",marginBottom:"1rem"}}>
              <div style={{flex:1}}>
                <label style={{color:"#9ca3af",fontSize:"0.67rem",display:"block",marginBottom:"4px",fontFamily:"'JetBrains Mono',monospace"}}>COLOR</label>
                <input type="color" value={formLinea.color} onChange={e=>setFormLinea(f=>({...f,color:e.target.value}))} style={{width:"100%",height:"38px",background:"#0a0f1e",border:"1px solid #374151",borderRadius:"8px",cursor:"pointer"}}/>
              </div>
              <div style={{flex:1}}>
                <label style={{color:"#9ca3af",fontSize:"0.67rem",display:"block",marginBottom:"4px",fontFamily:"'JetBrains Mono',monospace"}}>ESTADO</label>
                <select value={formLinea.pendiente?"pendiente":"activa"} onChange={e=>setFormLinea(f=>({...f,pendiente:e.target.value==="pendiente"}))} style={{width:"100%",background:"#0a0f1e",border:"1px solid #374151",borderRadius:"8px",padding:"9px",color:"#f9fafb",fontFamily:"inherit",fontSize:"0.82rem"}}>
                  <option value="activa">Activa</option>
                  <option value="pendiente">Pendiente</option>
                </select>
              </div>
            </div>
            <div style={{display:"flex",gap:"8px"}}>
              <button onClick={()=>{setModal(null);setDrawPoints([]);setDrawMode(false);}} style={{flex:1,padding:"11px",borderRadius:"9px",border:"1px solid #374151",background:"transparent",color:"#9ca3af",fontFamily:"inherit",cursor:"pointer"}}>Cancelar</button>
              <button onClick={guardarLinea} style={{flex:2,padding:"11px",borderRadius:"9px",border:"none",background:"linear-gradient(135deg,#3b82f6,#6366f1)",color:"#fff",fontFamily:"inherit",fontWeight:700,cursor:"pointer"}}>
                💾 Guardar línea
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL DETALLE LÍNEA ── */}
      {modal==="linea"&&selectedLinea&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.75)",zIndex:2000,display:"flex",alignItems:"flex-end"}} onClick={e=>{if(e.target===e.currentTarget){setModal(null);setSelectedLinea(null);}}}>
          <div style={{background:"#111827",borderRadius:"20px 20px 0 0",padding:"1.5rem",width:"100%"}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:"1rem"}}>
              <div style={{display:"flex",alignItems:"center",gap:"10px"}}>
                <div style={{width:"16px",height:"5px",background:selectedLinea.color,borderRadius:"3px"}}/>
                <div style={{fontWeight:700,fontSize:"1.05rem"}}>{selectedLinea.nombre}</div>
              </div>
              <button onClick={()=>{setModal(null);setSelectedLinea(null);}} style={{background:"#1f2937",border:"none",borderRadius:"8px",padding:"6px 10px",color:"#9ca3af",cursor:"pointer"}}>✕</button>
            </div>
            <div style={{background:"#0a0f1e",borderRadius:"10px",padding:"1rem",marginBottom:"1rem",fontFamily:"'JetBrains Mono',monospace",fontSize:"0.72rem",color:"#6b7280",lineHeight:2}}>
              <div>📍 {selectedLinea.coords.length} puntos</div>
              <div>📅 {selectedLinea.fecha}</div>
              <div>Estado: {selectedLinea.pendiente?"⏳ Pendiente":"✅ Activa"}</div>
            </div>
            {rol==="supervisor"&&(
              <button onClick={()=>eliminarLinea(selectedLinea.id)} style={{width:"100%",padding:"11px",borderRadius:"9px",border:"1px solid #7f1d1d",background:"transparent",color:"#ef4444",fontFamily:"inherit",fontWeight:600,cursor:"pointer",fontSize:"0.82rem"}}>
                🗑️ Eliminar línea
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
