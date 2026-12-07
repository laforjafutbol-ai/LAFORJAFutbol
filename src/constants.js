import { useState, useEffect } from "react";
import { db } from "./firebase";
import { loadStripe } from "@stripe/stripe-js";

// ── STRIPE ────────────────────────────────────────────────
export const stripePromise = loadStripe("pk_test_51TW0MzFU9deEKlhCmhj0SXJS0kQ4ZFyDnWwdz1AtKmMVhArsCsekwTIcSDpsmp7maruxwIOSSI4Kxk9acRCALAid00FfQtNtmp");

// ── CONFIG ────────────────────────────────────────────────
export const BRAND = { name:"La Forja", coach:"Carlos Cepeda", venmo:"carlos-cepeda-41", tagline:"Where Champions Are Forged", coachPw:"LAForja37" };
export const STRIPE_ENABLED = true;
export const SITE_READY = true;
export const MAX_PLAYERS = 5;
export const PRICE_GROUP = 45;
export const PRICE_1ON1 = 65;

export const POSITIONS = [
  { id:"CB",label:"CB",full:"Center Back" },{ id:"RB",label:"RB",full:"Right Back" },
  { id:"LB",label:"LB",full:"Left Back" },{ id:"CDM",label:"CDM",full:"Defensive Mid" },
  { id:"CM",label:"CM",full:"Central Mid" },{ id:"CAM",label:"CAM",full:"Attacking Mid" },
  { id:"LW",label:"LW",full:"Left Wing" },{ id:"RW",label:"RW",full:"Right Wing" },
  { id:"ST",label:"ST",full:"Striker" },
];

export const C = {
  black:"#09090b", card:"#111116", cardBorder:"#25242a",
  silver:"#b4aea0", silverDim:"#6e6859", silverDark:"#332f3a",
  silverBright:"#e6dfd2", silverGlow:"#b4aea022",
  gold:"#c8c0b8", goldBright:"#e6dfd2", goldDim:"#7a7470", goldDark:"#1e1c22",
  red:"#ff4d2e", redDim:"#a8341e", redDark:"#1f0a05",
  white:"#f0eee8", textDim:"#7a7468", textMid:"#a8a194",
  green:"#3ddc84", greenDark:"#0a1f12",
};
export const D = { display:"'Cormorant Garamond',Georgia,serif", body:"'Montserrat',sans-serif" };

// ── SCHEDULE ──────────────────────────────────────────────
export const COACH_DAYS = [1, 3, 5];     // Mon, Wed, Fri
export const PRIVATE_DAYS = [6];          // Saturday
export const DAY_ABBR = { 1:"MON", 3:"WED", 5:"FRI" };

export const DAY_SCHEDULE = {
  1:{ skill:"The Furnace", skillDesc:"Ball mastery · 1v1 dominance · Decision making under pressure", skillIcon:"🔥", dayLabel:"Monday",
    sessions:[
      { id:"s1", label:"The Furnace", time:"4:15 PM – 5:30 PM", ageGroup:"U9+", ageTag:"u9+", minAge:6, maxAge:99, maxPlayers:5, ageDesc:"Ages 6 & up" },
    ],
  },
  3:{ skill:"The Furnace", skillDesc:"Ball mastery · 1v1 dominance · Decision making under pressure", skillIcon:"🔥", dayLabel:"Wednesday",
    sessions:[
      { id:"s1", label:"The Furnace", time:"4:15 PM – 5:30 PM", ageGroup:"U9+", ageTag:"u9+", minAge:6, maxAge:99, maxPlayers:5, ageDesc:"Ages 6 & up" },
    ],
  },
  5:{ skill:"The Furnace", skillDesc:"Ball mastery · 1v1 dominance · Decision making under pressure", skillIcon:"🔥", dayLabel:"Friday",
    sessions:[
      { id:"s1", label:"The Furnace", time:"4:15 PM – 5:30 PM", ageGroup:"U9+", ageTag:"u9+", minAge:6, maxAge:99, maxPlayers:5, ageDesc:"Ages 6 & up" },
    ],
  },
};

// ── SATURDAY 1-ON-1 SCHEDULE ──────────────────────────────
// Two private slots, max 1 player each
export const PRIVATE_SCHEDULE = {
  6: { skill:"The Tempering", skillDesc:"Private 1-on-1 · Built entirely around your game", skillIcon:"⚒️", dayLabel:"Saturday",
    sessions:[
      { id:"p1", label:"The Tempering", time:"9:30 AM – 10:45 AM", ageGroup:"All Ages", ageTag:"private", minAge:6, maxAge:99, maxPlayers:1, ageDesc:"Private · 1-on-1" },
      { id:"p2", label:"The Tempering", time:"11:00 AM – 12:15 PM", ageGroup:"All Ages", ageTag:"private", minAge:6, maxAge:99, maxPlayers:1, ageDesc:"Private · 1-on-1" },
    ],
  },
};

// ── PACKAGES ──────────────────────────────────────────────
export const PACKAGES = [
  {id:"single", name:"Single Session", sessions:1, price:45,  rate:"$45/session", save:null,     highlight:false, desc:"Try it out. No commitment."},
  {id:"month1", name:"4 Sessions",     sessions:4, price:160, rate:"$40/session", save:"Save $20", highlight:false, desc:"One session per week for a month."},
  {id:"month2", name:"8 Sessions",     sessions:8, price:300, rate:"$37.50/session",save:"Save $60",highlight:true,  desc:"Two months of sessions. Commit to the process."},
];

export const PRIVATE_PACKAGES = [
  {id:"1on1-single", name:"Single 1-on-1", sessions:1, price:65, rate:"$65/session", save:null, highlight:false, desc:"One private session. Full focus, no group."},
  {id:"1on1-4",      name:"4 Private Sessions", sessions:4, price:240, rate:"$60/session", save:"Save $20", highlight:true, desc:"Four weeks of dedicated 1-on-1 work."},
];

export const AGE_COLORS = {
  "u9+":{bg:"#1c160c",border:C.red,text:C.red,badge:"#1f0a05"},
  "u12+":{bg:"#1c160c",border:C.red,text:C.red,badge:"#1f0a05"},
  "u9-u11":{bg:"#0d1520",border:"#4a9eff",text:"#4a9eff",badge:"#0d1520"},
  "u11+":{bg:"#1c160c",border:C.silver,text:C.silver,badge:"#1a181c"},
  "9-11":{bg:"#1c160c",border:C.silver,text:C.silver,badge:"#1a181c"},
};

// Helper: get max players for a session — works for both group and private
export function sessMax(dayNum, sessId){
  const sched = DAY_SCHEDULE[dayNum] || PRIVATE_SCHEDULE[dayNum];
  const s = sched?.sessions?.find(s=>s.id===sessId);
  return s?.maxPlayers ?? MAX_PLAYERS;
}

export const SKILL_COLORS = {
  "The Furnace":  {color:C.red,bg:"#1f0a05"},
  "The Tempering":{color:C.silver,bg:"#1a181c"},
};

// Group session dates (Mon/Wed/Fri)
export function getDates(weeks=8){
  const dates=[],today=new Date();
  today.setHours(0,0,0,0);
  for(let i=0;i<weeks*7;i++){
    const d=new Date(today);
    d.setDate(today.getDate()+i+1);
    if(COACH_DAYS.includes(d.getDay())) dates.push(d);
  }
  return dates;
}

// Saturday 1-on-1 dates
export function getPrivateDates(weeks=8){
  const dates=[],today=new Date();
  today.setHours(0,0,0,0);
  for(let i=0;i<weeks*7;i++){
    const d=new Date(today);
    d.setDate(today.getDate()+i+1);
    if(d.getDay()===6) dates.push(d);
  }
  return dates;
}

export function fmtDate(d){ return d.toLocaleDateString("en-US",{weekday:"long",month:"short",day:"numeric"}); }
export function dKey(d){ return d.toISOString().split("T")[0]; }

// Resolve the CURRENT correct session time from the schedule by sessId.
// Falls back to storedTime (the value saved in Firestore) if the sessId is not
// found — handles bookings made before a schedule change gracefully.
// Old s2 bookings (second group slot that no longer exists) fall back to the
// current s1 time so they still show a sensible time.
export function resolveTime(sessId, storedTime){
  // Search group schedule
  for(const day of Object.values(DAY_SCHEDULE)){
    const s = day.sessions.find(s=>s.id===sessId);
    if(s) return s.time;
  }
  // Search private schedule
  for(const day of Object.values(PRIVATE_SCHEDULE)){
    const s = day.sessions.find(s=>s.id===sessId);
    if(s) return s.time;
  }
  // Legacy: s2 no longer exists — map to s1 group time
  if(sessId==="s2"){
    const s1 = DAY_SCHEDULE[1]?.sessions?.find(s=>s.id==="s1");
    if(s1) return s1.time;
  }
  // Last resort: return whatever was stored
  return storedTime||"4:15 PM – 5:30 PM";
}

export async function callEmailAPI(booking,type){
  try{
    const res=await fetch("/api/send-email",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({booking,type})});
    const data=await res.json();
    if(!res.ok) console.error("Email error:",res.status,data);
    else console.log("Email sent:",type,booking?.email);
    return data;
  }catch(e){ console.error("Email fetch error:",e); }
}
export async function sendReminderEmail(booking,type){
  try{
    const res=await fetch("/api/send-email",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({booking,type:"reminder_group"})});
    const data=await res.json();
    if(!res.ok) console.error("Reminder error:",res.status,data);
    return data;
  }catch(e){ console.error("Reminder fetch error:",e); }
}

export const TX = `url("data:image/svg+xml,%3Csvg width='60' height='60' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M0 60L60 0M-5 5L5-5M55 65L65 55' stroke='%23ff4d2e05' stroke-width='1'/%3E%3C/svg%3E")`;
export const EMBER_GLOW = `radial-gradient(ellipse 80% 50% at 50% -10%, rgba(255,77,46,0.10), transparent 60%)`;

export function Crest({size=48}){
  return <div style={{width:size,height:size,margin:"0 auto",display:"flex",alignItems:"center",justifyContent:"center"}}><img src="/Logo.png" alt="La Forja" width={size} height={size} style={{objectFit:"contain",display:"block"}}/></div>;
}
export function SH({eyebrow,title}){
  return(
    <div style={{marginBottom:28}}>
      <div style={{display:"flex",gap:4,marginBottom:12}}><div style={{width:30,height:2,background:C.silver,borderRadius:1}}/><div style={{width:8,height:2,background:C.red,borderRadius:1}}/></div>
      {eyebrow&&<div style={{fontSize:9,letterSpacing:4,color:C.silverDim,textTransform:"uppercase",marginBottom:6,fontFamily:D.body}}>{eyebrow}</div>}
      <h1 style={{margin:0,fontSize:30,fontWeight:600,color:C.white,fontFamily:D.display,letterSpacing:1}}>{title}</h1>
    </div>
  );
}
export function FL({children}){ return <div style={{fontSize:9,letterSpacing:3,color:C.silver,textTransform:"uppercase",marginBottom:12,fontFamily:D.body}}>{children}</div>; }
export function SC({title,rows}){
  return(
    <div style={{background:C.card,border:`1px solid ${C.cardBorder}`,borderRadius:14,overflow:"hidden"}}>
      {title&&<div style={{padding:"10px 18px",borderBottom:`1px solid ${C.cardBorder}`,fontSize:9,letterSpacing:3,color:C.silver,textTransform:"uppercase",fontFamily:D.body}}>{title}</div>}
      {rows.map((r,i)=>(
        <div key={i} style={{display:"flex",justifyContent:"space-between",padding:"10px 18px",borderBottom:i<rows.length-1?`1px solid ${C.cardBorder}`:"none"}}>
          <span style={{fontSize:11,color:C.textDim,fontFamily:D.body}}>{r.label}</span>
          <span style={{fontSize:12,color:r.accent?C.silver:r.color||C.white,fontFamily:r.accent?D.display:D.body,fontWeight:r.accent?700:400}}>{r.value}</span>
        </div>
      ))}
    </div>
  );
}
export function AB({children,onClick,disabled}){ return <button onClick={onClick} disabled={disabled} style={{flex:1,background:disabled?C.card:`linear-gradient(135deg,${C.red},${C.redDim})`,color:disabled?C.silverDark:C.white,border:disabled?`1px solid ${C.cardBorder}`:`1px solid ${C.red}`,borderRadius:10,padding:"13px 22px",fontSize:11,cursor:disabled?"not-allowed":"pointer",letterSpacing:3,textTransform:"uppercase",boxShadow:disabled?"none":`0 4px 20px ${C.red}33`,fontFamily:D.body,fontWeight:500}}>{children}</button>; }
export function GB({children,onClick}){ return <button onClick={onClick} style={{background:"transparent",border:`1px solid ${C.cardBorder}`,color:C.textDim,borderRadius:10,padding:"12px 18px",fontSize:11,cursor:"pointer",letterSpacing:2,textTransform:"uppercase",fontFamily:D.body}}>{children}</button>; }
export function NB({children,onClick,disabled}){ return <button onClick={onClick} disabled={disabled} style={{background:"transparent",border:"none",color:disabled?C.silverDark:C.silver,cursor:disabled?"not-allowed":"pointer",fontSize:11,letterSpacing:1,padding:"4px 8px",fontFamily:D.body}}>{children}</button>; }
export const IS = {width:"100%",background:"#161310",border:`1px solid ${C.cardBorder}`,borderRadius:10,padding:"11px 13px",color:C.white,fontSize:14,fontFamily:D.body,outline:"none"};

export function GStyles(){ return <style>{`
@keyframes fadeUp{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
@keyframes pulse{0%,100%{opacity:.4}50%{opacity:1}}
@keyframes fadeIn{from{opacity:0}to{opacity:1}}
@keyframes slideUp{from{opacity:0;transform:translateY(30px)}to{opacity:1;transform:none}}
*{box-sizing:border-box}textarea{resize:vertical}input::placeholder,textarea::placeholder{color:#333}
`}</style>; }
