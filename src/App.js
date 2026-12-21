import { useState, useEffect } from "react";
import { db, auth, googleProvider } from "./firebase";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { collection, onSnapshot, addDoc, updateDoc, deleteDoc, doc, query, where, orderBy } from "firebase/firestore";
import { C, D, BRAND, MAX_PLAYERS, PRICE_GROUP, PRICE_1ON1, PACKAGES, PRIVATE_PACKAGES, POSITIONS, DAY_SCHEDULE, PRIVATE_SCHEDULE, AGE_COLORS, SKILL_COLORS, DAY_ABBR, COACH_DAYS, PRIVATE_DAYS, STRIPE_ENABLED, SITE_READY, dKey, fmtDate, getDates, getPrivateDates, callEmailAPI, sendReminderEmail, Crest, SH, SC, FL, AB, GB, NB, IS, GStyles, sessMax } from "./constants";

function resolveTime(sessId, storedTime){
  for(const day of Object.values(DAY_SCHEDULE)){ const s=day.sessions.find(s=>s.id===sessId); if(s) return s.time; }
  for(const day of Object.values(PRIVATE_SCHEDULE)){ const s=day.sessions.find(s=>s.id===sessId); if(s) return s.time; }
  if(sessId==="s2"){ const s1=DAY_SCHEDULE[1]?.sessions?.find(s=>s.id==="s1"); if(s1) return s1.time; }
  return storedTime||"4:15 PM – 5:30 PM";
}
import { Dashboard } from "./Pages1";
import { AuthPage, AccountPage, SessionsPage, AboutPage, ContactPage, PackagesPage } from "./Pages2";
import { PrivacyPage } from "./Pages3";

// ── BOOKING CUTOFF ─────────────────────────────────────────
function isCutoffHour(date, sessTime){
  const now = new Date();
  // Build session datetime in local time
  const match = (sessTime||"").match(/(\d+):(\d+)\s*(AM|PM)/i);
  if(!match) return false;
  let h=parseInt(match[1]); const m=parseInt(match[2]); const ampm=match[3].toUpperCase();
  if(ampm==="PM"&&h!==12) h+=12; if(ampm==="AM"&&h===12) h=0;
  const sessionDate = new Date(date);
  sessionDate.setHours(h,m,0,0);
  // Only cut off if it's the same day AND within 2 hours of session
  const sameDay = now.toDateString()===sessionDate.toDateString();
  if(!sameDay) return false;
  return now >= new Date(sessionDate.getTime()-2*60*60*1000);
}

function CookiesBanner({setPage}){
  const [visible,setVisible] = useState(false);
  useEffect(()=>{
    if(!localStorage.getItem("lf_cookie_ok")) setVisible(true);
  },[]);
  if(!visible) return null;
  function accept(){ localStorage.setItem("lf_cookie_ok","1"); setVisible(false); }
  return(
    <div style={{position:"fixed",bottom:0,left:0,right:0,zIndex:9000,background:"#111116",borderTop:`1px solid ${C.cardBorder}`,padding:"14px 20px",display:"flex",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap",gap:12}}>
      <div style={{fontSize:11,color:C.textMid,fontFamily:D.body,flex:1,lineHeight:1.7}}>
        We use essential cookies to keep your session and booking preferences. No tracking or advertising cookies.{" "}
        <button onClick={()=>setPage("privacy")} style={{background:"none",border:"none",color:C.silver,cursor:"pointer",fontFamily:D.body,fontSize:11,textDecoration:"underline",padding:0}}>Privacy Policy</button>
      </div>
      <div style={{display:"flex",gap:8,flexShrink:0}}>
        <button onClick={accept} style={{background:`linear-gradient(135deg,${C.red},${C.redDim})`,border:"none",color:C.white,borderRadius:8,padding:"8px 20px",fontSize:10,letterSpacing:2,textTransform:"uppercase",cursor:"pointer",fontFamily:D.body,fontWeight:600}}>Accept</button>
        <button onClick={accept} style={{background:"transparent",border:`1px solid ${C.cardBorder}`,color:C.textDim,borderRadius:8,padding:"8px 14px",fontSize:10,cursor:"pointer",fontFamily:D.body}}>Dismiss</button>
      </div>
    </div>
  );
}

export default function App(){
  const [page,setPage]       = useState(()=>{ try{ return /[?&](forge|winter)\b/i.test(window.location.search)?"book":"home"; }catch(e){ return "home"; } });
  const [user,setUser]       = useState(null);
  const [authChecked,setAuthChecked] = useState(false);
  const [bookings,setBookings] = useState([]);
  const [inquiries,setInquiries] = useState([]);
  const [blocked,setBlocked]   = useState([]);
  const [menuOpen,setMenuOpen] = useState(false);

  useEffect(()=>{
    const unsub = onAuthStateChanged(auth, u=>{ setUser(u); setAuthChecked(true); });
    return unsub;
  },[]);

  useEffect(()=>{
    if(!user && page!=="dashboard") return;
    const u1=onSnapshot(collection(db,"bookings"),s=>setBookings(s.docs.map(d=>({id:d.id,...d.data()}))));
    const u2=onSnapshot(collection(db,"inquiries"),s=>setInquiries(s.docs.map(d=>({id:d.id,...d.data()}))));
    const u3=onSnapshot(collection(db,"blocked"),s=>setBlocked(s.docs.map(d=>({id:d.id,...d.data()}))));
    return ()=>{u1();u2();u3();};
  },[user,page]);

  function spotsLeft(dateKey,sessId){
    // Check both group and private schedules for the right max
    const dayNum =
      Object.keys(DAY_SCHEDULE).find(d=>DAY_SCHEDULE[d].sessions.some(s=>s.id===sessId)) ||
      Object.keys(PRIVATE_SCHEDULE).find(d=>PRIVATE_SCHEDULE[d].sessions.some(s=>s.id===sessId));
    const max = sessId==="w1" ? 25 : sessMax(dayNum ? parseInt(dayNum) : 5, sessId);
    // Private 1-on-1 slots track against inquiries, not bookings
    const isPrivate = PRIVATE_SCHEDULE[dayNum]?.sessions?.some(s=>s.id===sessId);
    if(isPrivate){
      return max - inquiries.filter(i=>i.dateKey===dateKey&&i.sessId===sessId&&i.status!=="cancelled"&&i.status!=="removed").length;
    }
    if(sessId==="w1") return max - bookings.filter(b=>b.dateKey===dateKey&&b.sessId===sessId&&b.status!=="cancelled"&&b.status!=="removed").reduce((n,b)=>n+(b.count||1),0);
    return max - bookings.filter(b=>b.dateKey===dateKey&&b.sessId===sessId&&b.status!=="cancelled"&&b.status!=="removed").length;
  }
  function isBlocked(dateKey,sessId){
    return blocked.some(b=>b.dateKey===dateKey&&b.sessId===sessId);
  }
  async function blockSession(dateKey,sessId,label){
    try{
      const existing=blocked.find(b=>b.dateKey===dateKey&&b.sessId===sessId);
      if(existing) await deleteDoc(doc(db,"blocked",existing.id));
      else await addDoc(collection(db,"blocked"),{dateKey,sessId,label});
    }catch(e){
      console.error("blockSession error:",e);
      alert("Could not update block: "+e.message);
    }
  }
  async function addBooking(booking){
    return await addDoc(collection(db,"bookings"),booking);
  }
  async function confirmBooking(id,coll="bookings"){
    const list = coll==="bookings"?bookings:inquiries;
    const b = list.find(x=>x.id===id);
    await updateDoc(doc(db,coll,id),{status:"confirmed"});
    if(b?.email) callEmailAPI({...b,sessTime:resolveTime(b.sessId,b.sessTime||b.slotTime)},"group");
  }
  async function removeBooking(id,coll="bookings"){
    await updateDoc(doc(db,coll,id),{status:"cancelled"});
  }
  async function addInquiry(inq){
    return await addDoc(collection(db,"inquiries"),inq);
  }
  async function scheduleInquiry(id,dateKey,slotTime){
    await updateDoc(doc(db,"inquiries",id),{dateKey,slotTime,status:"confirmed"});
  }
  async function removeInquiry(id){
    await updateDoc(doc(db,"inquiries",id),{status:"cancelled"});
  }

  const navItems = user
    ? [["home","Home"],["about","About"],["book","Book"],["account","My Account"]]
    : [["home","Home"],["about","About"],["book","Book"],["sessions","My Sessions"]];

  return(
    <div style={{background:C.black,minHeight:"100vh",color:C.white}}>
      <GStyles/>
      <style>{`
        @media (max-width: 640px) {
          .lf-desktop-nav { display: none !important; }
          .lf-mobile-nav  { display: flex !important; }
        }
      `}</style>
      <CookiesBanner setPage={setPage}/>
      <nav style={{position:"fixed",top:0,left:0,right:0,zIndex:100,background:"rgba(9,9,11,0.95)",backdropFilter:"blur(12px)",borderBottom:`1px solid ${C.cardBorder}`,padding:"0 16px",height:56,display:"flex",alignItems:"center",justifyContent:"space-between"}}>
        <button onClick={()=>{ setPage("home"); setMenuOpen(false); }} style={{background:"none",border:"none",cursor:"pointer",display:"flex",alignItems:"center",gap:10}}>
          <Crest size={32}/>
          <span style={{fontSize:14,letterSpacing:3,color:C.white,fontFamily:D.display,fontWeight:600}}>La Forja</span>
        </button>
        {/* Desktop nav — hidden on mobile */}
        <div className="lf-desktop-nav" style={{display:"flex",gap:4,alignItems:"center"}}>
          {navItems.map(([key,lbl])=>(
            <button key={key} onClick={()=>setPage(key)} style={{background:page===key?"rgba(255,77,46,0.12)":"transparent",border:page===key?`1px solid ${C.red}33`:"1px solid transparent",color:page===key?C.red:C.textMid,borderRadius:8,padding:"5px 10px",fontSize:9,letterSpacing:1,textTransform:"uppercase",cursor:"pointer",fontFamily:D.body,fontWeight:500}}>
              {lbl}
            </button>
          ))}
          {!user&&<button onClick={()=>setPage("login")} style={{background:`linear-gradient(135deg,${C.red},${C.redDim})`,border:"none",color:C.white,borderRadius:8,padding:"6px 14px",fontSize:10,letterSpacing:2,textTransform:"uppercase",cursor:"pointer",fontFamily:D.body,fontWeight:600,marginLeft:4}}>Sign In</button>}
          <button onClick={()=>setPage("dashboard")} style={{background:"transparent",border:"none",color:C.silverDim,fontSize:16,cursor:"pointer",marginLeft:4,padding:"4px 8px"}}>⚙</button>
        </div>
        {/* Mobile hamburger — shown only on small screens */}
        <div className="lf-mobile-nav" style={{display:"none",alignItems:"center",gap:8}}>
          <button onClick={()=>setPage("dashboard")} style={{background:"transparent",border:"none",color:C.silverDim,fontSize:16,cursor:"pointer",padding:"4px 8px"}}>⚙</button>
          <button onClick={()=>setMenuOpen(o=>!o)} style={{background:"transparent",border:`1px solid ${C.cardBorder}`,color:C.white,borderRadius:8,padding:"6px 12px",fontSize:18,cursor:"pointer",lineHeight:1}}>
            {menuOpen?"✕":"☰"}
          </button>
        </div>
      </nav>
      {/* Mobile menu overlay */}
      {menuOpen&&(
        <div style={{position:"fixed",top:56,left:0,right:0,bottom:0,zIndex:99,background:"rgba(9,9,11,0.98)",backdropFilter:"blur(16px)",display:"flex",flexDirection:"column",padding:"32px 24px",gap:8}}>
          {navItems.map(([key,lbl])=>(
            <button key={key} onClick={()=>{ setPage(key); setMenuOpen(false); }}
              style={{background:page===key?`${C.red}12`:"transparent",border:`1px solid ${page===key?C.red:C.cardBorder}`,color:page===key?C.red:C.white,borderRadius:10,padding:"16px 20px",fontSize:14,letterSpacing:2,textTransform:"uppercase",cursor:"pointer",fontFamily:D.body,fontWeight:500,textAlign:"left"}}>
              {lbl}
            </button>
          ))}
          <div style={{height:1,background:C.cardBorder,margin:"8px 0"}}/>
          {!user?(
            <button onClick={()=>{ setPage("login"); setMenuOpen(false); }}
              style={{background:`linear-gradient(135deg,${C.red},${C.redDim})`,border:"none",color:C.white,borderRadius:10,padding:"16px 20px",fontSize:14,letterSpacing:2,textTransform:"uppercase",cursor:"pointer",fontFamily:D.body,fontWeight:600,textAlign:"left"}}>
              Sign In
            </button>
          ):(
            <button onClick={()=>{ setPage("account"); setMenuOpen(false); }}
              style={{background:`${C.silver}10`,border:`1px solid ${C.silver}22`,color:C.silver,borderRadius:10,padding:"16px 20px",fontSize:14,letterSpacing:2,textTransform:"uppercase",cursor:"pointer",fontFamily:D.body,textAlign:"left"}}>
              My Account
            </button>
          )}
        </div>
      )}

      <div style={{paddingTop:60}}>
        {page==="home"      && <HomePage setPage={setPage} user={user} spotsLeft={spotsLeft}/>}
        {page==="about"     && <AboutPage setPage={setPage}/>}
        {page==="book"      && <BookPage spotsLeft={spotsLeft} addBooking={addBooking} addInquiry={addInquiry} bookings={bookings} inquiries={inquiries} isBlocked={isBlocked} user={user} setPage={setPage}/>}
        {page==="packages"  && <PackagesPage setPage={setPage}/>}
        {page==="contact"   && <ContactPage setPage={setPage} user={user}/>}
        {page==="sessions"  && <SessionsPage setPage={setPage} user={user}/>}
        {page==="login"     && <AuthPage setPage={setPage} authChecked={authChecked} user={user}/>}
        {page==="account"   && <AccountPage setPage={setPage} user={user} authChecked={authChecked} bookings={bookings} inquiries={inquiries} getDates={getDates} getPrivateDates={getPrivateDates}/>}
        {page==="dashboard" && <Dashboard bookings={bookings} inquiries={inquiries} confirmBooking={confirmBooking} removeBooking={removeBooking} scheduleInquiry={scheduleInquiry} removeInquiry={removeInquiry} sendReminderEmail={sendReminderEmail} blocked={blocked} blockSession={blockSession} spotsLeft={spotsLeft} getDates={getDates} getPrivateDates={getPrivateDates}/>}
        {page==="privacy"   && <PrivacyPage setPage={setPage}/>}
      </div>

      <Footer setPage={setPage}/>
    </div>
  );
}

// ── EMBER CANVAS ──────────────────────────────────────────
function EmberCanvas(){
  const ref = useEffect(()=>{},[]);
  return(
    <canvas
      ref={el=>{
        if(!el) return;
        const ctx = el.getContext("2d");
        let W = el.width = el.offsetWidth;
        let H = el.height = el.offsetHeight;
        const resize=()=>{ W=el.width=el.offsetWidth; H=el.height=el.offsetHeight; };
        window.addEventListener("resize",resize);
        const embers=[];
        const N=90; // more particles for denser forge atmosphere
        function rand(a,b){return a+Math.random()*(b-a);}
        for(let i=0;i<N;i++){
          const isCoal = i < 8; // first 8 are large slow "coal" embers
          embers.push({
            x:rand(0,W), y:rand(0,H),
            r: isCoal ? rand(3,7) : rand(0.6,2.8),
            vx:rand(-0.25,0.25), vy: isCoal ? rand(-0.2,-0.6) : rand(-0.5,-1.8),
            life:rand(0,1), speed: isCoal ? rand(0.0015,0.004) : rand(0.003,0.009),
            hue: isCoal ? rand(8,22) : rand(8,42), // red→orange, coals stay redder
            coal: isCoal,
          });
        }
        let raf;
        function draw(){
          ctx.clearRect(0,0,W,H);
          for(const e of embers){
            e.life+=e.speed;
            if(e.life>1){ e.life=0; e.x=rand(0,W); e.y=H+rand(5,20); }
            const t=e.life;
            // fade in then out — coals stay lit longer
            const alpha = e.coal
              ? (t<0.1 ? t/0.1 : t>0.85 ? (1-t)/0.15 : 1) * 0.6
              : (t<0.12 ? t/0.12 : t>0.72 ? (1-t)/0.28 : 1) * 0.9;
            e.x+=e.vx; e.y+=e.vy*(0.5+t*0.7);
            ctx.save();
            ctx.globalAlpha = alpha;
            const spread = e.coal ? e.r*5 : e.r*3.8;
            const grd=ctx.createRadialGradient(e.x,e.y,0,e.x,e.y,spread);
            grd.addColorStop(0,`hsla(${e.hue},100%,${e.coal?80:72}%,1)`);
            grd.addColorStop(0.4,`hsla(${e.hue},100%,60%,0.6)`);
            grd.addColorStop(1,`hsla(${e.hue},100%,40%,0)`);
            ctx.beginPath();
            ctx.arc(e.x,e.y,spread,0,Math.PI*2);
            ctx.fillStyle=grd;
            ctx.fill();
            ctx.restore();
          }
          raf=requestAnimationFrame(draw);
        }
        draw();
        return()=>{ cancelAnimationFrame(raf); window.removeEventListener("resize",resize); };
      }}
      style={{position:"absolute",top:0,left:0,width:"100%",height:"100%",zIndex:3,pointerEvents:"none"}}
    />
  );
}

// ── HOME PAGE ─────────────────────────────────────────────
function HomePage({setPage,user,spotsLeft}){
  const winterOpen = false && new Date() < new Date(2026,11,21,15,0);
  const wLeft = Math.min(...[21,22,23].map(n=>spotsLeft(dKey(new Date(2026,11,n)),"w1")));
  const wFilled = Math.max(0,Math.min(25,25-wLeft)), wHot = wLeft>0&&wLeft<=5, wFull = wLeft<=0;
  function goWinter(){ try{ window.history.replaceState(null,"","/?forge"); }catch(e){} setPage("book"); }
  return(
    <div>
      {/* Hero */}
      <div style={{minHeight:"92vh",position:"relative",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",padding:"clamp(40px,8vw,60px) 20px",textAlign:"center",overflow:"hidden",background:C.black}}>
        {/* Video background */}
        <video
          autoPlay muted loop playsInline
          style={{position:"absolute",top:0,left:0,width:"100%",height:"100%",objectFit:"cover",zIndex:0,filter:"grayscale(30%) brightness(0.55)"}}
        >
          <source src="/field-action.mp4" type="video/mp4"/>
          <source src="/field-action.mov" type="video/quicktime"/>
          <source src="/field-action.webm" type="video/webm"/>
        </video>
        {/* Dark gradient overlay */}
        <div style={{position:"absolute",top:0,left:0,width:"100%",height:"100%",zIndex:1,background:`linear-gradient(to bottom,rgba(9,9,11,0.55) 0%,rgba(9,9,11,0.25) 40%,rgba(9,9,11,0.85) 100%)`}}/>
        {/* Red ember glow at bottom — deeper and wider */}
        <div style={{position:"absolute",bottom:0,left:0,width:"100%",height:"55%",zIndex:2,background:`linear-gradient(to top,rgba(31,10,5,0.98) 0%,rgba(80,15,5,0.55) 40%,transparent 100%)`}}/>
        {/* Heat bloom behind hero content */}
        <div style={{position:"absolute",top:"50%",left:"50%",transform:"translate(-50%,-55%)",width:"60%",height:"60%",zIndex:2,background:`radial-gradient(ellipse at center,rgba(255,77,46,0.08) 0%,transparent 70%)`,pointerEvents:"none"}}/>
        {/* Floating ember particles */}
        <EmberCanvas/>
        {/* Content */}
        <div style={{position:"relative",zIndex:4}}>
          <Crest size={80}/>
          <div style={{fontSize:9,letterSpacing:8,color:"#8a7060",textTransform:"uppercase",marginTop:20,marginBottom:8,fontFamily:D.body}}>James Island · Charleston SC</div>
          <h1 style={{margin:"0 0 10px",fontFamily:D.display,fontWeight:700,fontSize:"clamp(48px,9vw,80px)",letterSpacing:8,textTransform:"uppercase",color:C.white,lineHeight:1,textShadow:`0 0 60px rgba(255,77,46,0.35),0 2px 4px rgba(0,0,0,0.8)`}}>La Forja</h1>
          <p style={{fontSize:11,letterSpacing:6,color:"#a08878",marginBottom:14,textTransform:"uppercase",fontFamily:D.body}}>{BRAND.tagline}</p>
          <p style={{fontSize:15,color:C.textMid,marginBottom:48,maxWidth:480,lineHeight:2,fontFamily:D.display,fontStyle:"italic"}}>Pure technique. Zero filler. Every session is built around perfecting the details that make the difference on game day — first touch, decision making, 1v1 dominance, and composure under pressure.</p>
          {winterOpen&&(
            <div style={{maxWidth:460,margin:"0 auto 32px",background:"rgba(31,10,5,0.85)",border:`1px solid ${C.red}`,borderRadius:14,padding:"16px 20px",textAlign:"left"}}>
              <div style={{fontSize:9,letterSpacing:3,color:C.red,textTransform:"uppercase",fontFamily:D.body,fontWeight:700,marginBottom:6}}>3-Day Training · Ages U13–U16</div>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}>
                <div>
                  <div style={{fontSize:18,fontWeight:600,color:C.white,fontFamily:D.display}}>Mon · Tue · Wed — Dec 21–23</div>
                  <div style={{fontSize:11,color:C.textMid,fontFamily:D.body,marginTop:2}}>3:00 – 5:30 PM · $100 for all 3 days · Bayview Complex, James Island</div>
                </div>
                <button disabled={wFull} onClick={goWinter} style={{background:wFull?"#2a2a35":`linear-gradient(135deg,${C.red},${C.redDim})`,border:"none",color:C.white,borderRadius:9,padding:"10px 18px",fontSize:10,letterSpacing:2,textTransform:"uppercase",cursor:wFull?"not-allowed":"pointer",fontFamily:D.body,fontWeight:700,whiteSpace:"nowrap"}}>{wFull?"Sold Out":"Sign Up →"}</button>
              </div>
<div style={{margin:"12px 0 0",border:`2px solid ${C.red}`,borderRadius:10,padding:"10px 12px",textAlign:"center",background:"rgba(255,77,46,0.06)"}}>
                <div style={{fontSize:22,fontWeight:700,color:C.white,fontFamily:D.display,letterSpacing:1,textTransform:"uppercase",lineHeight:1.1}}>All 3 coaches. Every day.</div>
                <div style={{display:"flex",justifyContent:"center",gap:"10px 16px",flexWrap:"wrap",marginTop:8,fontSize:10,letterSpacing:2,fontWeight:700,color:C.red,textTransform:"uppercase",fontFamily:D.body}}>
                  <span>Coach Carlos</span><span>Coach Waldo Jr.</span><span>Coach Waldo Sr.</span>
                </div>
              </div>
              <div style={{marginTop:12}}>
                {wHot&&<div style={{fontSize:11,letterSpacing:3,fontWeight:700,color:C.red,textTransform:"uppercase",fontFamily:D.body,marginBottom:6}}>🔥 Book now — only {wLeft} spot{wLeft>1?"s":""} left!</div>}
                <div style={{height:7,borderRadius:6,background:"#2a2a35",overflow:"hidden"}} role="progressbar" aria-valuemin={0} aria-valuemax={25} aria-valuenow={wFilled} aria-label="Spots filled">
                  <div style={{width:`${Math.round(wFilled/25*100)}%`,height:"100%",borderRadius:6,background:wHot||wFull?C.red:`linear-gradient(90deg,${C.silver},${C.red})`}}/>
                </div>
                <div style={{fontSize:10,color:C.textMid,fontFamily:D.body,marginTop:5}}>{wFilled} of 25 spots filled</div>
              </div>
            </div>
          )}
          <div style={{display:"flex",gap:12,flexWrap:"wrap",justifyContent:"center"}}>
            <button onClick={()=>setPage("book")} style={{background:`linear-gradient(135deg,#e83820,#c02810)`,border:`1px solid rgba(255,100,60,0.5)`,color:C.white,borderRadius:10,padding:"14px 40px",fontSize:11,letterSpacing:4,textTransform:"uppercase",cursor:"pointer",boxShadow:`0 8px 40px rgba(255,77,46,0.6),0 0 0 1px rgba(255,77,46,0.15)`,fontFamily:D.body,fontWeight:600}}>Book a Session</button>
            <button onClick={()=>setPage("about")} style={{background:"rgba(255,255,255,0.03)",border:`1px solid rgba(160,130,100,0.25)`,color:"#a08878",borderRadius:10,padding:"14px 40px",fontSize:11,letterSpacing:4,textTransform:"uppercase",cursor:"pointer",fontFamily:D.body}}>About the Program</button>
          </div>
          <p style={{margin:"16px 0 0",fontSize:12,color:C.silver,opacity:0.6,letterSpacing:"0.03em",fontFamily:D.body}}>🔒 Secure payment · Cancel anytime · Reschedule from your account</p>
        </div>
      </div>

      {/* Section spark divider */}
      <div style={{display:"flex",alignItems:"center",gap:0,overflow:"hidden",height:1,background:`linear-gradient(to right,transparent,rgba(255,77,46,0.6) 40%,rgba(255,120,60,0.8) 50%,rgba(255,77,46,0.6) 60%,transparent)`}}/>

      <div style={{maxWidth:960,margin:"0 auto",padding:"clamp(40px,6vw,80px) clamp(16px,4vw,24px) 60px"}}>
        <div style={{textAlign:"center",marginBottom:48}}>
          <div style={{display:"flex",alignItems:"center",justifyContent:"center",gap:10,marginBottom:10}}>
            <div style={{width:28,height:1,background:`linear-gradient(to right,transparent,rgba(255,77,46,0.5))`}}/>
            <div style={{fontSize:8,letterSpacing:6,color:"#a07055",textTransform:"uppercase",fontFamily:D.body}}>The Programs</div>
            <div style={{width:28,height:1,background:`linear-gradient(to left,transparent,rgba(255,77,46,0.5))`}}/>
          </div>
          <h2 style={{fontSize:"clamp(26px,4vw,40px)",color:C.white,fontFamily:D.display,fontWeight:600,margin:0,letterSpacing:2}}>Built Around One Thing</h2>
          <p style={{fontSize:13,color:C.textMid,fontFamily:D.body,marginTop:12,maxWidth:480,margin:"12px auto 0",lineHeight:1.8}}>Pure technical development. Game-ready players. No fitness work — just ball mastery, decision making, and the details that show up on game day.</p>
        </div>

        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(280px,1fr))",gap:16,marginBottom:60}}>
          <div style={{background:"linear-gradient(160deg,#140e08 0%,#0e0a06 100%)",border:"1px solid #2e1e0e",borderTop:`4px solid ${C.red}`,borderRadius:16,padding:"28px 24px",boxShadow:`0 -4px 20px rgba(255,77,46,0.12),inset 0 1px 0 rgba(255,77,46,0.06)`}}>
            <div style={{display:"flex",alignItems:"center",gap:12,marginBottom:16}}>
              <div style={{width:46,height:46,borderRadius:12,background:C.redDark,border:`1px solid ${C.red}33`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:22,flexShrink:0}}>🔥</div>
              <div>
                <div style={{fontSize:18,color:C.white,fontFamily:D.display,fontWeight:600,marginBottom:2}}>The Furnace</div>
                <div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:2}}>
                  <span style={{fontSize:8,letterSpacing:1,color:C.red,textTransform:"uppercase",fontFamily:D.body,background:C.redDark,border:`1px solid ${C.red}33`,borderRadius:4,padding:"2px 7px"}}>The Furnace · U9+ · 4:15–5:30 PM</span>
                </div>
              </div>
            </div>
            <p style={{fontSize:12,color:C.textMid,fontFamily:D.body,lineHeight:1.9,marginBottom:20}}>No fitness drills. No running laps. The Furnace is 100% focused on the technical details that make you dangerous on game day. Small group, full attention, every rep with a purpose.</p>
            {[
              {icon:"🎯",text:"First touch and ball control — receive any pass cleanly and be in control immediately"},
              {icon:"⚔️",text:"1v1 technique — beat defenders with skill, not speed"},
              {icon:"⚡",text:"Decision making — reading the game and picking the right move before the ball arrives"},
              {icon:"🥅",text:"Finishing — clinical in front of goal regardless of pressure or angle"},
            ].map((item,i)=>(
              <div key={i} style={{display:"flex",alignItems:"flex-start",gap:10,marginBottom:10}}>
                <span style={{fontSize:14,flexShrink:0,marginTop:1}}>{item.icon}</span>
                <span style={{fontSize:11,color:"#a89888",fontFamily:D.body,lineHeight:1.8}}>{item.text}</span>
              </div>
            ))}
            <div style={{marginTop:20,paddingTop:16,borderTop:"1px solid #241a10"}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14}}>
                <span style={{fontSize:10,color:C.textDim,fontFamily:D.body}}>Up to {MAX_PLAYERS} players · Mon · Wed · Fri</span>
                <span style={{fontSize:16,fontWeight:700,color:C.white,fontFamily:D.display}}>${PRICE_GROUP}<span style={{fontSize:10,color:C.textDim,fontWeight:400}}>/session</span></span>
              </div>
              <button onClick={()=>setPage("book")} style={{display:"block",width:"100%",background:`linear-gradient(135deg,${C.red},${C.redDim})`,border:"none",color:C.white,borderRadius:9,padding:"12px",fontSize:10,letterSpacing:3,textTransform:"uppercase",cursor:"pointer",fontFamily:D.body,fontWeight:700}}>Book The Furnace →</button>
            </div>
          </div>

          <div style={{background:"linear-gradient(160deg,#110f08 0%,#0c0b06 100%)",border:"1px solid #2a2410",borderTop:`4px solid ${C.silver}`,borderRadius:16,padding:"28px 24px",position:"relative",boxShadow:`0 -4px 20px rgba(200,164,74,0.08),inset 0 1px 0 rgba(200,164,74,0.04)`}}>
            <div style={{position:"absolute",top:16,right:16,background:`${C.silver}18`,border:`1px solid ${C.silver}33`,borderRadius:20,padding:"3px 12px",fontSize:8,letterSpacing:2,color:C.silver,textTransform:"uppercase",fontFamily:D.body}}>Saturdays</div>
            <div style={{display:"flex",alignItems:"center",gap:12,marginBottom:16}}>
              <div style={{width:46,height:46,borderRadius:12,background:C.goldDark,border:`1px solid ${C.silver}33`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:22,flexShrink:0}}>⚒️</div>
              <div>
                <div style={{fontSize:18,color:C.white,fontFamily:D.display,fontWeight:600,marginBottom:2}}>The Tempering</div>
                <div style={{fontSize:8,letterSpacing:2,color:C.silver,textTransform:"uppercase",fontFamily:D.body}}>Private · 1-on-1</div>
              </div>
            </div>
            <p style={{fontSize:12,color:C.textMid,fontFamily:D.body,lineHeight:1.9,marginBottom:20}}>Everything in The Furnace is designed for the group. The Tempering is designed entirely for you. One coach, one player, zero distractions — every minute spent on exactly what your game needs.</p>
            {[
              {icon:"🎯",text:"Built around your position, your style, your specific weaknesses"},
              {icon:"📋",text:"Session-by-session plan tailored to you and adjusted as you improve"},
              {icon:"🔍",text:"Rep-by-rep feedback — what went wrong, why, and exactly how to fix it"},
              {icon:"📈",text:"Progress tracked every session so you always know how far you've come"},
              {icon:"🤝",text:"Direct access to Coach Carlos between sessions"},
            ].map((item,i)=>(
              <div key={i} style={{display:"flex",alignItems:"flex-start",gap:10,marginBottom:10}}>
                <span style={{fontSize:14,flexShrink:0,marginTop:1}}>{item.icon}</span>
                <span style={{fontSize:11,color:"#a89888",fontFamily:D.body,lineHeight:1.8}}>{item.text}</span>
              </div>
            ))}
            <div style={{marginTop:20,paddingTop:16,borderTop:"1px solid #201c10"}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14}}>
                <span style={{fontSize:10,color:C.textDim,fontFamily:D.body}}>Private · 75-min · Saturdays</span>
                <span style={{fontSize:16,fontWeight:700,color:C.white,fontFamily:D.display}}>${PRICE_1ON1}<span style={{fontSize:10,color:C.textDim,fontWeight:400}}>/session</span></span>
              </div>
              <button onClick={()=>setPage("book")} style={{display:"block",width:"100%",background:`linear-gradient(135deg,${C.silver},${C.silverDim})`,border:"none",color:"#0a0a0a",borderRadius:9,padding:"12px",fontSize:10,letterSpacing:3,textTransform:"uppercase",cursor:"pointer",fontFamily:D.body,fontWeight:700}}>Book The Tempering →</button>
            </div>
          </div>
        </div>

        {/* ── TESTIMONIALS ── */}
        <TestimonialsSection/>

        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(120px,1fr))",gap:10,marginBottom:60}}>
          {[
            {val:5,label:"Max Players",sub:"small group, real reps"},
            {val:`$${PRICE_GROUP}`,label:"Per Session",sub:"no contracts"},
            {val:"U9+",label:"Age Requirement",sub:"U9+ · Mon · Wed · Fri"},
          ].map(s=>(
            <div key={s.label} style={{background:`linear-gradient(160deg,#130f0a,#0d0a06)`,border:`1px solid #271a0c`,borderRadius:14,padding:"24px 18px",textAlign:"center",boxShadow:`inset 0 1px 0 rgba(255,160,80,0.04)`}}>
              <div style={{fontSize:"clamp(24px,6vw,36px)",fontWeight:700,color:C.white,marginBottom:4,fontFamily:D.display}}>{s.val}</div>
              <div style={{fontSize:10,color:C.silver,letterSpacing:2,textTransform:"uppercase",fontFamily:D.body,fontWeight:500,marginBottom:4}}>{s.label}</div>
              <div style={{fontSize:10,color:C.textDim,fontFamily:D.body}}>{s.sub}</div>
            </div>
          ))}
        </div>

        <div style={{background:"linear-gradient(135deg,#141416,#0f0f12)",border:`1px solid ${C.cardBorder}`,borderRadius:16,padding:"28px 28px",marginBottom:60,display:"flex",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap",gap:20}}>
          <div>
            <div style={{fontSize:8,letterSpacing:4,color:C.silver,textTransform:"uppercase",fontFamily:D.body,marginBottom:8}}>Training Packages</div>
            <h3 style={{fontSize:20,color:C.white,fontFamily:D.display,fontWeight:600,margin:"0 0 6px"}}>Lock In Your Spot & Save</h3>
            <p style={{fontSize:12,color:C.textDim,fontFamily:D.body,lineHeight:1.8,margin:0}}>Single · 4 Sessions · 8 Sessions — pick what works for you.</p>
          </div>
          <button onClick={()=>setPage("packages")} style={{background:`linear-gradient(135deg,${C.silver},${C.silverDim})`,border:"none",color:"#0a0a0a",borderRadius:10,padding:"13px 28px",fontSize:10,letterSpacing:3,textTransform:"uppercase",fontFamily:D.body,fontWeight:700,flexShrink:0,cursor:"pointer"}}>View Packages →</button>
        </div>

        <div style={{marginBottom:60}}>
          <div style={{textAlign:"center",marginBottom:32}}>
            <div style={{display:"flex",alignItems:"center",justifyContent:"center",gap:10,marginBottom:10}}>
              <div style={{width:20,height:1,background:`linear-gradient(to right,transparent,rgba(255,77,46,0.4))`}}/>
              <div style={{fontSize:8,letterSpacing:6,color:"#a07055",textTransform:"uppercase",fontFamily:D.body}}>First Session</div>
              <div style={{width:20,height:1,background:`linear-gradient(to left,transparent,rgba(255,77,46,0.4))`}}/>
            </div>
            <h2 style={{fontSize:"clamp(24px,4vw,36px)",color:C.white,fontFamily:D.display,fontWeight:600,margin:0,letterSpacing:1}}>What to Expect</h2>
          </div>
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(200px,1fr))",gap:12}}>
            {[
              {icon:"👟",title:"Gear Up",desc:"Cleats or turf shoes. Water bottle. Elastic band. Arrive 15 minutes early. No extra gear needed — this is technical work, not a workout."},
              {icon:"🎯",title:"Technical Focus",desc:"Every minute is spent on the ball. Touches, decisions, movement patterns — the details that separate good players from great ones."},
              {icon:"🗣️",title:"Real Feedback",desc:"Coach Carlos is on you every rep. Direct, specific, actionable feedback."},
              {icon:"📋",title:"Debrief",desc:"Sessions end with one win and one focus area. You leave knowing what to work on."},
            ].map((item,i)=>(
              <div key={i} style={{background:"linear-gradient(160deg,#130f0a,#0d0a06)",border:"1px solid #231508",borderRadius:12,padding:"20px 18px"}}>
                <div style={{fontSize:24,marginBottom:10}}>{item.icon}</div>
                <div style={{fontSize:13,fontWeight:600,color:C.white,fontFamily:D.display,marginBottom:6}}>{item.title}</div>
                <div style={{fontSize:11,color:C.textMid,fontFamily:D.body,lineHeight:1.8}}>{item.desc}</div>
              </div>
            ))}
          </div>
        </div>

        <div style={{marginBottom:60}}>
          <div style={{textAlign:"center",marginBottom:32}}>
            <div style={{display:"flex",alignItems:"center",justifyContent:"center",gap:10,marginBottom:10}}>
              <div style={{width:20,height:1,background:`linear-gradient(to right,transparent,rgba(255,77,46,0.4))`}}/>
              <div style={{fontSize:8,letterSpacing:6,color:"#a07055",textTransform:"uppercase",fontFamily:D.body}}>Questions</div>
              <div style={{width:20,height:1,background:`linear-gradient(to left,transparent,rgba(255,77,46,0.4))`}}/>
            </div>
            <h2 style={{fontSize:"clamp(24px,4vw,36px)",color:C.white,fontFamily:D.display,fontWeight:600,margin:0,letterSpacing:1}}>Quick Answers</h2>
          </div>
          <div style={{display:"grid",gap:8,maxWidth:680,margin:"0 auto",padding:"0 4px"}}>
            {[
              {q:"What age can my player train?",a:"U9 and up. Group sessions (The Furnace) run Monday, Wednesday, and Friday at two times — 3:00–4:15 PM and 4:30–5:45 PM at Bayview Complex. Private 1-on-1 sessions (The Tempering) are on Saturdays. Groups are capped at 5 players so every player gets individual attention."},
              {q:"What if it rains?",a:"Light rain we train. Lightning or severe weather we reschedule at no charge."},
              {q:"Is this a fitness or conditioning program?",a:"No. La Forja is purely technical training — ball work, decision making, and game situations. If your player needs fitness training this is not the right program. If they need to be better on the ball, this is exactly where they should be."},
              {q:"Can I reschedule?",a:"Yes — log into your account and reschedule directly to any open slot that matches your age group. No approval needed."},
              {q:"How many players per session?",a:"Maximum 5 players per session. Small on purpose — every player gets real reps and real feedback."},
              {q:"What should my player bring?",a:"Cleats or turf shoes, water bottle, and an elastic band. Arrive 15 minutes early."},
            ].map((item,i)=>(
              <div key={i} style={{background:"linear-gradient(160deg,#130f0a,#0d0a06)",border:"1px solid #231508",borderRadius:10,padding:"16px 20px"}}>
                <div style={{fontSize:13,fontWeight:600,color:C.white,fontFamily:D.display,marginBottom:6}}>{item.q}</div>
                <div style={{fontSize:11,color:C.textMid,fontFamily:D.body,lineHeight:1.8}}>{item.a}</div>
              </div>
            ))}
          </div>
        </div>

        <div style={{background:"linear-gradient(135deg,#130f0a,#0d0a06)",border:"1px solid #271a0c",borderRadius:14,padding:"22px 26px",marginBottom:50,display:"flex",alignItems:"center",gap:20,flexWrap:"wrap"}}>
          <div style={{fontSize:28}}>📍</div>
          <div style={{flex:1}}>
            <div style={{fontSize:8,letterSpacing:4,color:C.textDim,textTransform:"uppercase",marginBottom:4,fontFamily:D.body}}>Location</div>
            <div style={{fontSize:17,color:C.white,fontFamily:D.display,fontWeight:600,marginBottom:4}}>Bayview Complex · James Island, SC</div>
            <div style={{fontSize:11,color:C.textDim,fontFamily:D.body}}>Mon · Wed · Fri (Group) · Saturday (Private 1-on-1) · 3:00–4:15 PM & 4:30–5:45 PM · Bayview Complex, James Island.</div>
          </div>
          <a href="https://maps.google.com/?q=Bayview+Park+James+Island+SC" target="_blank" rel="noopener noreferrer" style={{background:"transparent",border:`1px solid ${C.silver}33`,color:C.silver,borderRadius:8,padding:"10px 18px",fontSize:9,letterSpacing:2,textTransform:"uppercase",cursor:"pointer",fontFamily:D.body,textDecoration:"none"}}>Directions →</a>
        </div>

        {/* Account CTA */}
        {!user&&(
          <div style={{background:`linear-gradient(135deg,#111116,#18141a)`,border:`1px solid ${C.silver}22`,borderRadius:16,padding:"28px 28px",marginBottom:40,display:"flex",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap",gap:20}}>
            <div>
              <div style={{fontSize:8,letterSpacing:4,color:C.silverDim,textTransform:"uppercase",fontFamily:D.body,marginBottom:8}}>Free Account</div>
              <h3 style={{fontSize:20,color:C.white,fontFamily:D.display,fontWeight:600,margin:"0 0 6px"}}>Manage Everything in One Place</h3>
              <p style={{fontSize:11,color:C.textDim,fontFamily:D.body,lineHeight:1.8,margin:0}}>Track your sessions, reschedule any booking, and get reminders — all from your account.</p>
              <div style={{display:"flex",gap:16,marginTop:12,flexWrap:"wrap"}}>
                {["📅 View all your bookings","🔄 Reschedule anytime","📧 Confirmation emails","🏃 Add multiple players"].map((f,i)=>(
                  <div key={i} style={{fontSize:10,color:C.textMid,fontFamily:D.body}}>{f}</div>
                ))}
              </div>
            </div>
            <div style={{display:"flex",flexDirection:"column",gap:8,flexShrink:0}}>
              <button onClick={()=>setPage("login")} style={{background:`linear-gradient(135deg,${C.silver},${C.silverDim})`,border:"none",color:"#0a0a0a",borderRadius:10,padding:"13px 28px",fontSize:10,letterSpacing:3,textTransform:"uppercase",fontFamily:D.body,fontWeight:700,cursor:"pointer",whiteSpace:"nowrap"}}>Create Free Account →</button>
              <button onClick={()=>setPage("book")} style={{background:`linear-gradient(135deg,${C.red},${C.redDim})`,border:"none",color:C.white,borderRadius:10,padding:"13px 28px",fontSize:10,letterSpacing:3,textTransform:"uppercase",cursor:"pointer",fontFamily:D.body,fontWeight:600,whiteSpace:"nowrap"}}>Book a Session →</button>
            </div>
          </div>
        )}
        {user&&(
          <div style={{textAlign:"center",marginBottom:40}}>
            <button onClick={()=>setPage("book")} style={{background:`linear-gradient(135deg,${C.red},${C.redDim})`,border:`1px solid ${C.red}`,color:C.white,borderRadius:10,padding:"15px 48px",fontSize:11,letterSpacing:4,textTransform:"uppercase",cursor:"pointer",boxShadow:`0 8px 32px ${C.red}44`,fontFamily:D.body,fontWeight:600}}>Book The Furnace →</button>
            <div style={{marginTop:12}}>
              <button onClick={()=>setPage("account")} style={{background:"transparent",border:`1px solid ${C.cardBorder}`,color:C.textMid,borderRadius:8,padding:"10px 28px",fontSize:10,letterSpacing:3,textTransform:"uppercase",cursor:"pointer",fontFamily:D.body}}>My Account →</button>
            </div>
          </div>
        )}


      </div>
    </div>
  );
}

// ── TESTIMONIALS SECTION ──────────────────────────────────
function TestimonialsSection(){
  const [testimonials, setTestimonials] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({name:"", role:"", quote:"", rating:5});
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(()=>{
    const q = query(collection(db,"testimonials"), where("status","==","approved"));
    const unsub = onSnapshot(q, s=>setTestimonials(s.docs.map(d=>({id:d.id,...d.data()}))));
    return unsub;
  },[]);

  async function submitTestimonial(){
    if(!form.name.trim()||!form.quote.trim()) return;
    setSubmitting(true);
    await addDoc(collection(db,"testimonials"),{
      ...form,
      status:"pending",
      submittedAt: new Date().toISOString(),
    });
    setSubmitting(false);
    setSubmitted(true);
    setShowForm(false);
    setForm({name:"", role:"", quote:"", rating:5});
  }

  return(
    <div style={{marginBottom:60}}>
      <div style={{textAlign:"center",marginBottom:32}}>
        <div style={{display:"flex",alignItems:"center",justifyContent:"center",gap:10,marginBottom:10}}>
          <div style={{width:20,height:1,background:`linear-gradient(to right,transparent,rgba(255,77,46,0.4))`}}/>
          <div style={{fontSize:8,letterSpacing:6,color:"#a07055",textTransform:"uppercase",fontFamily:D.body}}>From the Field</div>
          <div style={{width:20,height:1,background:`linear-gradient(to left,transparent,rgba(255,77,46,0.4))`}}/>
        </div>
        <h2 style={{fontSize:"clamp(24px,4vw,36px)",color:C.white,fontFamily:D.display,fontWeight:600,margin:0,letterSpacing:1}}>What Families Are Saying</h2>
      </div>

      {testimonials.length===0&&!submitted&&(
        <div style={{textAlign:"center",padding:"20px 0 28px",color:C.textDim,fontFamily:D.body,fontSize:12,fontStyle:"italic"}}>
          Been through the forge? Be the first to share your experience.
        </div>
      )}

      {testimonials.length>0&&(
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(260px,1fr))",gap:14,marginBottom:28}}>
          {testimonials.map((t,i)=>(
            <div key={i} style={{background:"linear-gradient(160deg,#140e08,#0e0a06)",border:"1px solid #2e1e0e",borderRadius:14,padding:"22px 20px",position:"relative"}}>
              <div style={{fontSize:18,color:C.red,marginBottom:10,letterSpacing:2}}>
                {"★".repeat(t.rating||5)}
              </div>
              <p style={{fontSize:12,color:C.textMid,fontFamily:D.body,lineHeight:1.9,margin:"0 0 16px",fontStyle:"italic"}}>"{t.quote}"</p>
              <div>
                <div style={{fontSize:13,fontWeight:600,color:C.white,fontFamily:D.display}}>{t.name}</div>
                {t.role&&<div style={{fontSize:10,color:C.silver,fontFamily:D.body,marginTop:2}}>{t.role}</div>}
              </div>
            </div>
          ))}
        </div>
      )}

      {submitted&&(
        <div style={{background:`${C.green}10`,border:`1px solid ${C.green}33`,borderRadius:12,padding:"16px 20px",textAlign:"center",marginBottom:20}}>
          <div style={{fontSize:18,marginBottom:6}}>🔥</div>
          <div style={{fontSize:13,color:C.green,fontFamily:D.display,fontWeight:600,marginBottom:4}}>Thanks for sharing!</div>
          <div style={{fontSize:11,color:C.textDim,fontFamily:D.body}}>Your review will show up once it's approved.</div>
        </div>
      )}

      {!submitted&&!showForm&&(
        <div style={{textAlign:"center"}}>
          <button onClick={()=>setShowForm(true)}
            style={{background:"transparent",border:`1px solid ${C.silver}44`,color:C.silver,borderRadius:10,padding:"12px 28px",fontSize:10,letterSpacing:3,textTransform:"uppercase",cursor:"pointer",fontFamily:D.body,fontWeight:600}}>
            Share Your Experience →
          </button>
        </div>
      )}

      {showForm&&(
        <div style={{background:"#100c08",border:"1px solid #241a10",borderRadius:14,padding:"24px 22px",maxWidth:520,margin:"0 auto"}}>
          <div style={{fontSize:9,letterSpacing:4,color:C.silver,textTransform:"uppercase",fontFamily:D.body,marginBottom:18}}>Leave a Review</div>

          <div style={{marginBottom:12}}>
            <div style={{fontSize:9,letterSpacing:2,color:C.textDim,textTransform:"uppercase",fontFamily:D.body,marginBottom:6}}>Your Name *</div>
            <input value={form.name} onChange={e=>setForm(f=>({...f,name:e.target.value}))} placeholder="e.g. Maria G." style={{...IS}}/>
          </div>

          <div style={{marginBottom:12}}>
            <div style={{fontSize:9,letterSpacing:2,color:C.textDim,textTransform:"uppercase",fontFamily:D.body,marginBottom:6}}>Role (optional)</div>
            <input value={form.role} onChange={e=>setForm(f=>({...f,role:e.target.value}))} placeholder="e.g. Parent of U12 player" style={{...IS}}/>
          </div>

          <div style={{marginBottom:12}}>
            <div style={{fontSize:9,letterSpacing:2,color:C.textDim,textTransform:"uppercase",fontFamily:D.body,marginBottom:6}}>Rating</div>
            <div style={{display:"flex",gap:6}}>
              {[1,2,3,4,5].map(n=>(
                <button key={n} onClick={()=>setForm(f=>({...f,rating:n}))}
                  style={{background:"transparent",border:"none",fontSize:22,cursor:"pointer",color:n<=form.rating?C.red:"#333",padding:"2px 4px"}}>★</button>
              ))}
            </div>
          </div>

          <div style={{marginBottom:18}}>
            <div style={{fontSize:9,letterSpacing:2,color:C.textDim,textTransform:"uppercase",fontFamily:D.body,marginBottom:6}}>Your Experience *</div>
            <textarea value={form.quote} onChange={e=>setForm(f=>({...f,quote:e.target.value}))} placeholder="What was your experience like? What did your player improve on?" rows={4} style={{...IS,resize:"vertical"}}/>
          </div>

          <div style={{display:"flex",gap:10}}>
            <button onClick={()=>setShowForm(false)}
              style={{background:"transparent",border:`1px solid ${C.cardBorder}`,color:C.textDim,borderRadius:9,padding:"11px 18px",fontSize:10,cursor:"pointer",fontFamily:D.body}}>Cancel</button>
            <button disabled={!form.name.trim()||!form.quote.trim()||submitting} onClick={submitTestimonial}
              style={{flex:1,background:form.name&&form.quote?`linear-gradient(135deg,${C.red},${C.redDim})`:"#1a1a1a",border:"none",color:form.name&&form.quote?C.white:C.textDim,borderRadius:9,padding:"11px",fontSize:10,letterSpacing:2,textTransform:"uppercase",cursor:form.name&&form.quote?"pointer":"not-allowed",fontFamily:D.body,fontWeight:600}}>
              {submitting?"Submitting…":"Submit Review →"}
            </button>
          </div>
          <div style={{fontSize:10,color:C.textDim,fontFamily:D.body,textAlign:"center",marginTop:10}}>Reviews are approved before going live.</div>
        </div>
      )}
    </div>
  );
}

// ── BOOK PAGE ─────────────────────────────────────────────
function BookPage({spotsLeft,addBooking,addInquiry,bookings,inquiries,isBlocked,user,setPage}){
  const [bookingType,setBookingType] = useState("group"); // "group" | "private"
  const [step,setStep]         = useState(0);
  const [selPkg,setSelPkg]     = useState(null);
  const [selDates,setSelDates] = useState([]);
  const [selDate,setSelDate]   = useState(null);
  const [selSess,setSelSess]   = useState(null);
  const [form,setForm]         = useState({name:"",email:"",phone:"",notes:""});
  const [intake,setIntake]     = useState({position:"",age:"",team:"",foot:"",improve:"",goals:"",injuries:"",focus:[],firstTouch:5,shooting:5,weakFoot:5});
  const [waiverAgreed,setWaiverAgreed] = useState(false);
  const [bookingLoading,setBookingLoading] = useState(false);
  const [myBookings,setMyBookings] = useState([]);
  const [players,setPlayers]   = useState([]);
  const [selPlayerIds,setSelPlayerIds] = useState([]);
  const [count,setCount]       = useState(1);

  useEffect(()=>{
    if(!user) return;
    const unsub=onSnapshot(collection(db,"users",user.uid,"players"),s=>setPlayers(s.docs.map(d=>({id:d.id,...d.data()}))));
    return unsub;
  },[user]);

  const isPrivateMode = bookingType === "private";
  // 3-Day Training (U13-U16): Mon-Wed Dec 21-23 2026, 3-5 PM, $100 for all 3 days, max 20
  const WINTER_SESS = {id:"w1",label:"3-Day Training",time:"3:00 PM – 5:30 PM",ageGroup:"U13 – U16",maxPlayers:25};
  const WINTER_PKG = {id:"winter",name:"3-Day Training · Dec 21–23",sessions:3,price:100,rate:"$100 for all 3 days",save:null,highlight:true,camp:true,desc:"U13–U16 · 2 hours a day"};
  const winterOpen = false && !isPrivateMode && new Date() < new Date(2026,11,21,15,0);
  function selectWinter(){
    const ds=[21,22,23].map(n=>new Date(2026,11,n));
    setSelPkg(WINTER_PKG);
    setSelDate(null);setSelSess(null);
    setSelDates(ds.map(d=>({dk:dKey(d),date:d,sess:WINTER_SESS,dateLabel:fmtDate(d)})));
    setStep(2);
  }
  // Direct link: laforjafutbol.com/?forge jumps straight to the 3-Day Training signup
  useEffect(()=>{
    try{ if(/[?&](forge|winter)\b/i.test(window.location.search) && winterOpen && step===0) selectWinter(); }catch(e){}
    // eslint-disable-next-line
  },[]);
  const allDates   = isPrivateMode ? getPrivateDates(16) : getDates(16); // 16 weeks of dates
  const activePackages = isPrivateMode ? PRIVATE_PACKAGES : PACKAGES;
  const isPackage  = selPkg && selPkg.sessions > 1;
  const needed     = selPkg?.sessions || 1;
  const effectiveCount = user&&selPlayerIds.length>0 ? selPlayerIds.length : count;
  const basePrice  = isPrivateMode ? PRICE_1ON1 : PRICE_GROUP;
  const total      = isPackage ? selPkg.price * effectiveCount : effectiveCount * basePrice;

  const canNext1Single = selDate && selSess && !isBlocked(dKey(selDate),selSess.id) && spotsLeft(dKey(selDate),selSess.id)>=effectiveCount;
  const canNext1Pkg = selDates.length === needed;
  const canNext1 = isPackage ? canNext1Pkg : canNext1Single;
  const canNext2 = (form.name||selPlayerIds.length>0) && form.email && waiverAgreed;

  useEffect(()=>{
    const params = new URLSearchParams(window.location.search);
    if(params.get("checkout")==="success"){
      setStep(3);
      window.history.replaceState({},"","/");
    }
  },[]);

  useEffect(()=>{
    if(step===2&&user&&!form.email){
      setForm(f=>({...f,email:user.email||"",name:user.displayName||f.name}));
    }
  },[step,user]);

  function togglePackDate(date, sess){
    const dk = dKey(date);
    const existing = selDates.findIndex(s=>s.dk===dk&&s.sess.id===sess.id);
    if(existing>=0){ setSelDates(selDates.filter((_,i)=>i!==existing)); }
    else if(selDates.length < needed){ setSelDates([...selDates, {dk, date, sess, dateLabel:fmtDate(date)}]); }
  }

  async function redirectToCheckout(savedBookingRef, pkgGroupId){
    setBookingLoading(true);
    try{
      const pricePerSession = isPackage ? selPkg.price / selPkg.sessions : PRICE_GROUP;
      const res = await fetch("/api/create-checkout-session",{
        method:"POST",
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({
          packageName: selPkg?.name || "Single Session",
          sessions: isPackage ? selPkg.sessions : 1,
          players: effectiveCount,
          pricePerSession,
          total,
          bookingRef: savedBookingRef || "",
          packageGroupId: pkgGroupId || "",
          email: form.email || user?.email || "",
        }),
      });
      const data = await res.json();
      if(data.url){ window.location.href = data.url; }
      else{ console.error("Checkout error:", data.error); setBookingLoading(false); }
    }catch(e){ console.error("Checkout fetch error:",e); setBookingLoading(false); }
  }

  function reset(){ setStep(0);setSelPkg(null);setSelDate(null);setSelSess(null);setSelDates([]);setForm({name:"",email:"",phone:"",notes:""});setIntake({position:"",age:"",team:"",foot:"",improve:"",goals:"",injuries:"",focus:[],firstTouch:5,shooting:5,weakFoot:5});setMyBookings([]);setWaiverAgreed(false);setSelPlayerIds([]);setCount(1);setBookingType("group"); }

  async function doBook(paymentMethod="card"){
    setBookingLoading(true);
    const selectedPlayers = players.filter(p=>selPlayerIds.includes(p.id));
    const bookingName = selectedPlayers.length>0 ? selectedPlayers.map(p=>p.name).join(", ") : form.name;
    const bookingEmail = form.email || (user?.email||"");
    const isCash = paymentMethod==="cash";
    // Shared group ID ties all package bookings together so the webhook can confirm all of them
    const packageGroupId = isPackage ? `pkg_${Date.now()}_${Math.random().toString(36).slice(2,7)}` : "";
    // Pull player profile fields so Coach sees them on every booking
    const firstPlayer = selectedPlayers[0] || null;
    const playerPosition = firstPlayer?.position || "";
    const playerLeague   = selectedPlayers.length>1
      ? selectedPlayers.map(p=>p.league||"").filter(Boolean).join(", ")
      : (firstPlayer?.league || "");
    const playerAgeGroup = firstPlayer?.ageGroup || "";
    const base = {
      skill: isPrivateMode ? "The Tempering" : "The Furnace",
      skillIcon: isPrivateMode ? "⚒️" : "🔥",
      count:effectiveCount,
      name:bookingName, email:bookingEmail, phone:form.phone, notes:form.notes,
      parentName:user?user.displayName||form.name:null,
      status: isCash ? "confirmed" : "awaiting_payment",
      paymentMethod: isCash ? "cash" : "card",
      packageName:selPkg?.name||"Single Session",
      packageGroupId,
      packageTotal:total,
      waiverAgreed:true, waiverSignedAt:new Date().toISOString(),
      createdAt:new Date().toISOString(),
      ...(user?{uid:user.uid,userId:user.uid}:{}),
      ...(selPlayerIds.length>0?{playerIds:selPlayerIds}:{}),
      ...(playerPosition?{position:playerPosition}:{}),
      ...(playerLeague?{league:playerLeague}:{}),
      ...(playerAgeGroup?{ageGroup:playerAgeGroup}:{}),
      ...(isPrivateMode?{intake}:{}),
    };
    const saveFn = isPrivateMode ? addInquiry : addBooking;
    let refs = [];
    if(isPackage){
      for(const s of selDates){
        const booking = {...base, dateKey:s.dk, dateLabel:s.dateLabel, sessId:s.sess.id, sessTime:s.sess.time, slotTime:s.sess.time, total:selPkg.price/needed*effectiveCount};
        const ref = await saveFn(booking);
        if(ref?.id) refs.push({...booking,id:ref.id});
      }
      if(refs.length>0&&bookingEmail&&isCash) await callEmailAPI({...refs[0], packageBooking:true, packageDates:selDates.map(s=>s.dateLabel).join(", "), packageName:selPkg.name, total},"group");
    } else {
      const booking = {...base, dateKey:dKey(selDate), dateLabel:fmtDate(selDate), sessId:selSess.id, sessTime:selSess.time, slotTime:selSess.time, total};
      const ref = await saveFn(booking);
      if(ref?.id){ refs.push({...booking,id:ref.id}); if(bookingEmail&&isCash) await callEmailAPI(booking,"group"); }
    }
    setMyBookings(refs);

    if(paymentMethod==="cash"){
      setBookingLoading(false);
      setStep(3);
    } else {
      // Card — redirect to Stripe; pass both the first booking ID and the packageGroupId
      await redirectToCheckout(refs[0]?.id || "", packageGroupId);
    }
  }

  return(
    <div style={{maxWidth:680,margin:"0 auto",padding:"clamp(20px,4vw,40px) clamp(14px,4vw,20px) 100px"}}>
      <SH eyebrow="Reserve" title="Book a Session"/>

      {/* Session type toggle — only shown at step 0 */}
      {step===0&&(
        <div style={{display:"flex",gap:4,background:"#0d0a06",border:`1px solid ${C.cardBorder}`,borderRadius:10,padding:4,marginBottom:24}}>
          {[
            {id:"group",   label:"🔥 Group · Mon / Wed / Fri", sublabel:"Up to 5 players · $45/session"},
            {id:"private", label:"⚒️ Private 1-on-1 · Saturday",   sublabel:"One coach · One player · $65/session"},
          ].map(t=>(
            <button key={t.id} onClick={()=>{setBookingType(t.id);setSelPkg(null);setSelDate(null);setSelSess(null);setSelDates([]);}}
              style={{flex:1,background:bookingType===t.id?bookingType==="private"?`linear-gradient(135deg,${C.silver},${C.silverDim})`:`linear-gradient(135deg,${C.red},${C.redDim})`:"transparent",
                border:"none",color:bookingType===t.id?bookingType==="private"?"#0a0a0a":C.white:"#a07055",borderRadius:7,padding:"10px 8px",
                fontSize:9,letterSpacing:1,textTransform:"uppercase",cursor:"pointer",fontFamily:D.body,fontWeight:bookingType===t.id?700:400,
                transition:"all 0.15s",lineHeight:1.5}}>
              <div>{t.label}</div>
              <div style={{fontSize:8,opacity:0.7,marginTop:2,fontWeight:400}}>{t.sublabel}</div>
            </button>
          ))}
        </div>
      )}

      {step>0&&step<3&&(
        <div style={{display:"grid",gridTemplateColumns:isPrivateMode?"repeat(4,1fr)":"repeat(3,1fr)",gap:8,marginBottom:28}}>
          {(isPrivateMode
            ? ["Pick a Date","About You","Your Details","Confirmed"]
            : ["Pick a Date","Your Details","Confirmed"]
          ).map((s,i)=>{
            const stepNums = isPrivateMode ? [1,1.5,2,3] : [1,2,3];
            const active = step===stepNums[i];
            const done = step>stepNums[i]||(step===1.5&&stepNums[i]===1)||(step===2&&stepNums[i]<=1.5)||(step===3&&stepNums[i]<=2);
            return(
              <div key={i}>
                <div style={{height:2,borderRadius:2,marginBottom:5,background:done?C.silver:active?C.silverBright:C.cardBorder}}/>
                <div style={{fontSize:"clamp(7px,2vw,9px)",letterSpacing:1,color:active?C.silver:C.textDim,fontFamily:D.body,textTransform:"uppercase"}}>{s}</div>
              </div>
            );
          })}
        </div>
      )}

      {step===0&&(
        <div>
          <p style={{fontSize:13,color:C.textMid,fontFamily:D.body,lineHeight:1.9,marginBottom:28}}>{isPrivateMode?"Private 1-on-1 sessions on Saturdays. One coach, one player — built entirely around your game.":"Choose how you want to train. Single session to try it out, or lock in a package for a better rate."}</p>
          {winterOpen&&(()=>{
            const left=Math.min(...[21,22,23].map(n=>spotsLeft(dKey(new Date(2026,11,n)),"w1")));
            const full=left<=0;
            const cap=25, filled=Math.max(0,Math.min(cap,cap-left)), pct=Math.round(filled/cap*100), hot=left>0&&left<=5;
            return(
              <div style={{background:"linear-gradient(135deg,#1f0a05,#141416)",border:`1px solid ${C.red}`,borderRadius:14,padding:"18px 20px",marginBottom:18}}>
                <div style={{fontSize:9,letterSpacing:3,color:C.red,textTransform:"uppercase",fontFamily:D.body,marginBottom:8,fontWeight:700}}>New · 3-Day Training · Ages U13–U16</div>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:14,flexWrap:"wrap"}}>
                  <div style={{flex:1,minWidth:200}}>
                    <div style={{fontSize:20,fontWeight:600,color:C.white,fontFamily:D.display,marginBottom:4}}>Mon · Tue · Wed — Dec 21–23</div>
                    <div style={{fontSize:11,color:C.textMid,fontFamily:D.body,lineHeight:1.7}}>3:00 – 5:30 PM (arrive by 2:30) · Bayview Complex, James Island · 3 coaches · Max 25 players</div>
                  </div>
                  <div style={{display:"flex",alignItems:"center",gap:14}}>
                    <div style={{fontSize:30,fontWeight:700,color:C.white,fontFamily:D.display}}>$100</div>
                    <button disabled={full} onClick={selectWinter} style={{background:full?"#2a2a35":`linear-gradient(135deg,${C.red},${C.redDim})`,border:"none",color:C.white,borderRadius:9,padding:"11px 20px",fontSize:10,letterSpacing:2,textTransform:"uppercase",cursor:full?"not-allowed":"pointer",fontFamily:D.body,fontWeight:700,whiteSpace:"nowrap"}}>{full?"Sold Out":"Sign Up →"}</button>
                  </div>
                </div>
<div style={{margin:"14px 0 0",border:`2px solid ${C.red}`,borderRadius:10,padding:"14px 14px",textAlign:"center",background:"rgba(255,77,46,0.06)"}}>
                <div style={{fontSize:26,fontWeight:700,color:C.white,fontFamily:D.display,letterSpacing:1,textTransform:"uppercase",lineHeight:1.1}}>All 3 coaches. Every day.</div>
                <div style={{display:"flex",justifyContent:"center",gap:"6px 18px",flexWrap:"wrap",marginTop:8,fontSize:11,letterSpacing:2,fontWeight:700,color:C.red,textTransform:"uppercase",fontFamily:D.body}}>
                  <span>Coach Carlos</span><span>Coach Waldo Jr.</span><span>Coach Waldo Sr.</span>
                </div>
              </div>
                <div style={{marginTop:14,fontFamily:D.body}}>
                  <div style={{fontSize:15,fontWeight:700,color:C.white,fontFamily:D.display,marginBottom:8}}>Three coaches. Three days. No wasted reps.</div>
                  <p style={{margin:"0 0 8px",fontSize:12,color:C.textMid,lineHeight:1.8}}>This isn't a camp where kids stand in lines. It's three days of real work with three coaches on the field: Coach Carlos, Coach Waldo Jr. and Coach Waldo Sr.</p>
                  <p style={{margin:"0 0 8px",fontSize:12,color:C.textMid,lineHeight:1.8}}>We start with individual technique, so every player works on their own touch and details. Then we sharpen their skills and finishing, rep after rep, until it feels natural. We finish every day with open play, where players take everything they just learned and use it freely, the way it happens in a real game.</p>
                  <p style={{margin:0,fontSize:12,color:C.white,lineHeight:1.8,fontWeight:600}}>Come ready to work. Leave a better player.</p>
                </div>
                <div style={{marginTop:16}}>
                  {hot&&<div style={{fontSize:12,letterSpacing:3,fontWeight:700,color:C.red,textTransform:"uppercase",fontFamily:D.body,marginBottom:8}}>🔥 Book now — only {left} spot{left>1?"s":""} left!</div>}
                  {full&&<div style={{fontSize:12,letterSpacing:3,fontWeight:700,color:C.textMid,textTransform:"uppercase",fontFamily:D.body,marginBottom:8}}>Session full</div>}
                  <div style={{height:8,borderRadius:6,background:"#2a2a35",overflow:"hidden"}} role="progressbar" aria-valuemin={0} aria-valuemax={cap} aria-valuenow={filled} aria-label="Spots filled">
                    <div style={{width:`${pct}%`,height:"100%",borderRadius:6,background:hot||full?C.red:`linear-gradient(90deg,${C.silver},${C.red})`,transition:"width .4s"}}/>
                  </div>
                  <div style={{display:"flex",justifyContent:"space-between",marginTop:6,fontSize:10,color:C.textMid,fontFamily:D.body}}>
                    <span>{filled} of {cap} spots filled</span><span>{full?"0":left} left</span>
                  </div>
                </div>
              </div>
            );
          })()}
          <div style={{display:"grid",gap:12,marginBottom:24}}>
            {activePackages.map((p,i)=>(
              <div key={i} style={{background:p.highlight?"linear-gradient(135deg,#1a1618,#141416)":C.card,border:p.highlight?`1px solid ${C.silver}44`:`1px solid ${C.cardBorder}`,borderRadius:14,padding:"16px 18px",position:"relative",display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}>
                {p.highlight&&<div style={{position:"absolute",top:-9,left:20,background:`linear-gradient(135deg,${C.silver},${C.silverDim})`,color:"#0a0a0a",fontSize:7,letterSpacing:2,fontWeight:700,textTransform:"uppercase",fontFamily:D.body,padding:"2px 10px",borderRadius:8}}>Best Value</div>}
                <div style={{flex:1}}>
                  <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap",marginBottom:4}}>
                    <span style={{fontSize:16,fontWeight:600,color:p.highlight?C.silver:C.white,fontFamily:D.display}}>{p.name}</span>
                    <span style={{fontSize:10,color:C.textDim,fontFamily:D.body}}>{p.sessions} session{p.sessions>1?"s":""}</span>
                    <span style={{fontSize:10,color:p.highlight?C.silver:C.textMid,fontFamily:D.body}}>{p.rate}</span>
                    {p.save&&<span style={{fontSize:9,padding:"2px 8px",borderRadius:6,background:p.highlight?`${C.silver}18`:"rgba(255,255,255,0.05)",color:p.highlight?C.silver:C.textDim,fontFamily:D.body}}>{p.save}</span>}
                  </div>
                  <div style={{fontSize:11,color:C.textDim,fontFamily:D.body}}>{p.desc}</div>
                </div>
                <div style={{display:"flex",alignItems:"center",gap:16,flexShrink:0}}>
                  <div style={{fontSize:26,fontWeight:700,color:C.white,fontFamily:D.display}}>${p.price}</div>
                  <button onClick={()=>{setSelPkg(p);setSelDates([]);setSelDate(null);setSelSess(null);setStep(1);}} style={{background:p.highlight?`linear-gradient(135deg,${C.silver},${C.silverDim})`:`linear-gradient(135deg,${C.red},${C.redDim})`,border:"none",color:p.highlight?"#0a0a0a":C.white,borderRadius:9,padding:"10px 20px",fontSize:10,letterSpacing:2,textTransform:"uppercase",cursor:"pointer",fontFamily:D.body,fontWeight:700,whiteSpace:"nowrap"}}>Select →</button>
                </div>
              </div>
            ))}
          </div>
          <div style={{background:C.card,border:`1px solid ${C.cardBorder}`,borderRadius:10,padding:"14px 18px"}}>
            <div style={{fontSize:9,letterSpacing:3,color:C.silver,textTransform:"uppercase",fontFamily:D.body,marginBottom:8}}>How Packages Work</div>
            <div style={{fontSize:11,color:C.textDim,fontFamily:D.body,lineHeight:1.8}}>Pick your package, then select your Friday sessions. You can reschedule any session from your account — no approval needed. Session credit never expires within the purchased period.</div>
          </div>
        </div>
      )}

      {step===1&&(
        <div>
          {isPackage&&(
            <div style={{background:C.card,border:`1px solid ${C.cardBorder}`,borderRadius:12,padding:"16px 18px",marginBottom:20}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:12}}>
                <div style={{fontSize:13,fontWeight:600,color:C.white,fontFamily:D.display}}>{selPkg.name}</div>
                <div style={{fontSize:11,color:selDates.length===needed?C.green:C.silver,fontFamily:D.body,fontWeight:600}}>{selDates.length} of {needed} selected</div>
              </div>
              <div style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:10}}>
                {Array.from({length:needed}).map((_,i)=>{
                  const filled = selDates[i];
                  return(
                    <div key={i} style={{flex:"1 1 auto",minWidth:60,background:filled?`${C.green}18`:"#0a0908",border:`1px solid ${filled?C.green:C.cardBorder}`,borderRadius:8,padding:"6px 8px",textAlign:"center"}}>
                      {filled?(<><div style={{fontSize:9,color:C.green,fontFamily:D.body,fontWeight:600,marginBottom:1}}>✓</div><div style={{fontSize:8,color:C.green,fontFamily:D.body,lineHeight:1.3}}>{filled.dateLabel.split(",")[0]}</div></>):(<div style={{fontSize:18,color:C.cardBorder}}>·</div>)}
                    </div>
                  );
                })}
              </div>
              {selDates.length===needed
                ?<div style={{fontSize:10,color:C.green,fontFamily:D.body,fontWeight:600}}>✓ All sessions selected — continue below</div>
                :selDates.length>0&&<div style={{fontSize:10,color:C.silver,fontFamily:D.body}}>{needed-selDates.length} more to pick</div>
              }
            </div>
          )}

          {user&&players.length>0&&(
            <div style={{background:C.card,border:`1px solid ${C.cardBorder}`,borderRadius:14,padding:"18px",marginBottom:20}}>
              <FL>Select Players</FL>
              <div style={{display:"grid",gap:8}}>
                {players.map(p=>{
                  const sel=selPlayerIds.includes(p.id);
                  return(
                    <button key={p.id} onClick={()=>setSelPlayerIds(sel?selPlayerIds.filter(id=>id!==p.id):[...selPlayerIds,p.id])} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"10px 14px",background:sel?`${C.red}12`:C.black,border:`1px solid ${sel?C.red:C.cardBorder}`,borderRadius:9,cursor:"pointer"}}>
                      <div style={{textAlign:"left"}}>
                        <div style={{fontSize:13,fontWeight:600,color:C.white,fontFamily:D.display}}>{p.name}</div>
                        <div style={{fontSize:10,color:C.textDim,fontFamily:D.body}}>{[p.age?"Age "+p.age:"",p.ageGroup||"",p.position||""].filter(Boolean).join(" · ")}</div>
                      </div>
                      {sel&&<div style={{width:18,height:18,borderRadius:"50%",background:C.red,display:"flex",alignItems:"center",justifyContent:"center",fontSize:10,color:C.white}}>✓</div>}
                    </button>
                  );
                })}
              </div>
              {selPlayerIds.length>0&&<div style={{fontSize:11,color:C.silver,fontFamily:D.body,marginTop:10,textAlign:"center"}}>{selPlayerIds.length} player{selPlayerIds.length>1?"s":""} · ${selPlayerIds.length*(isPackage?selPkg.price:basePrice)} total</div>}
            </div>
          )}

          {!user&&!isPrivateMode&&(
            <div style={{background:C.card,border:`1px solid ${C.cardBorder}`,borderRadius:10,padding:"12px 16px",marginBottom:20,display:"flex",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap",gap:8}}>
              <div style={{fontSize:11,color:C.textDim,fontFamily:D.body,display:"flex",alignItems:"center",gap:6}}>
                <span>Players:</span>
                {[1,2,3,4,5,6].map(n=>(<button key={n} onClick={()=>setCount(n)} style={{background:count===n?`${C.red}22`:"transparent",border:`1px solid ${count===n?C.red:C.cardBorder}`,borderRadius:6,padding:"3px 10px",color:count===n?C.red:C.textDim,fontSize:11,cursor:"pointer",fontFamily:D.body}}>{n}</button>))}
              </div>
              <div style={{fontSize:11,color:C.silver,fontFamily:D.body,fontWeight:600}}>${count*(isPackage?selPkg.price:basePrice)} total</div>
            </div>
          )}

          <FL>{isPackage?`Pick Your ${needed} Sessions — tap a time slot on each date`:`Available ${isPrivateMode?"Saturday":"Sessions"} — tap a time slot`}</FL>
          <div style={{display:"grid",gap:8}}>
            {allDates.map((d,i)=>{
              const dk=dKey(d);
              const sched=isPrivateMode ? PRIVATE_SCHEDULE[d.getDay()] : DAY_SCHEDULE[d.getDay()];
              const isSelDate = !isPackage && selDate && dKey(selDate)===dk;
              return(
                <div key={i} style={{background:isSelDate?`${C.red}08`:C.card,border:`1px solid ${isSelDate?C.red:C.cardBorder}`,borderRadius:12,padding:"14px 16px"}}>
                  <div style={{fontSize:14,fontWeight:600,color:C.white,fontFamily:D.display,marginBottom:10}}>{fmtDate(d)}</div>
                  <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(200px,1fr))",gap:8}}>
                    {sched.sessions.map(sess=>{
                      const spots=spotsLeft(dk,sess.id);
                      const blk=isBlocked(dk,sess.id);
                      const cutoff=isCutoffHour(d,sess.time);
                      const disabled=blk||spots<effectiveCount||cutoff;
                      const pkgSel = isPackage && selDates.some(s=>s.dk===dk&&s.sess.id===sess.id);
                      const isSel = isPackage ? pkgSel : (isSelDate&&selSess?.id===sess.id);
                      const pkgFull = isPackage && selDates.length>=needed && !pkgSel;
                      return(
                        <button key={sess.id} onClick={()=>{ if(disabled) return; if(isPackage){ togglePackDate(d,sess); } else{ setSelDate(d);setSelSess(sess); } }}
                          style={{background:isSel?`${C.green}15`:disabled||pkgFull?"#0a0908":"#0d0b08",border:`1px solid ${isSel?C.green:disabled||pkgFull?"#1a1a1a":C.cardBorder}`,borderRadius:9,padding:"10px 14px",cursor:disabled||pkgFull?"not-allowed":"pointer",textAlign:"left",opacity:disabled||pkgFull?0.4:1,position:"relative"}}>
                          {isSel&&<div style={{position:"absolute",top:8,right:10,width:18,height:18,borderRadius:"50%",background:C.green,display:"flex",alignItems:"center",justifyContent:"center",fontSize:11,color:"#0a0a0a",fontWeight:700}}>✓</div>}
                          <div style={{fontSize:12,fontWeight:600,color:isSel?C.green:C.white,fontFamily:D.display,marginBottom:4}}>{sess.time}</div>
                          <div style={{display:"flex",gap:6,alignItems:"center",marginBottom:4,flexWrap:"wrap"}}>
                            <span style={{fontSize:8,letterSpacing:1,color:sess.ageTag==="u9-u11"?"#4a9eff":C.red,textTransform:"uppercase",fontFamily:D.body,background:sess.ageTag==="u9-u11"?"#0d1520":C.redDark,border:`1px solid ${sess.ageTag==="u9-u11"?"#4a9eff33":`${C.red}33`}`,borderRadius:4,padding:"2px 7px"}}>{sess.ageDesc}</span>
                            <span style={{fontSize:9,color:C.silverDim,fontFamily:D.body}}>{sess.label}</span>
                          </div>
                          <div style={{fontSize:10,color:blk?"#666":spots===0?"#666":spots<=2?C.red:C.green,fontFamily:D.body}}>{blk?"Unavailable":spots===0?"Full":`${spots} spot${spots!==1?"s":""} left`}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
          <div style={{marginTop:16,display:"flex",gap:10}}>
            <GB onClick={()=>setStep(0)}>← Back</GB>
            <AB onClick={()=>isPrivateMode?setStep(1.5):setStep(2)} disabled={!canNext1}>{isPackage ? selDates.length===needed ? "Continue →" : `Select ${needed-selDates.length} more…` : "Continue →"}</AB>
          </div>
        </div>
      )}

      {step===1.5&&(
        <div>
          <div style={{marginBottom:24}}>
            <div style={{fontSize:9,letterSpacing:4,color:C.silver,textTransform:"uppercase",fontFamily:D.body,marginBottom:6}}>The Tempering · Player Profile</div>
            <div style={{fontSize:13,color:C.textMid,fontFamily:D.body,lineHeight:1.8}}>Help Carlos prepare a session built around you. The more you share, the better it gets.</div>
          </div>

          <div style={{display:"grid",gap:16}}>
            {/* Row 1: Position + Age */}
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12}}>
              <div>
                <div style={{fontSize:9,letterSpacing:2,color:C.silver,textTransform:"uppercase",fontFamily:D.body,marginBottom:7}}>Position</div>
                <select value={intake.position} onChange={e=>setIntake(f=>({...f,position:e.target.value}))} style={{...IS,fontSize:13}}>
                  <option value="">Select…</option>
                  {["GK","CB","RB","LB","CDM","CM","CAM","LW","RW","ST"].map(p=><option key={p} value={p}>{p}</option>)}
                </select>
              </div>
              <div>
                <div style={{fontSize:9,letterSpacing:2,color:C.silver,textTransform:"uppercase",fontFamily:D.body,marginBottom:7}}>Age</div>
                <input value={intake.age} onChange={e=>setIntake(f=>({...f,age:e.target.value}))} placeholder="e.g. 14" style={{...IS,fontSize:13}}/>
              </div>
            </div>

            {/* Row 2: Team + Dominant Foot */}
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12}}>
              <div>
                <div style={{fontSize:9,letterSpacing:2,color:C.silver,textTransform:"uppercase",fontFamily:D.body,marginBottom:7}}>Current Team</div>
                <input value={intake.team} onChange={e=>setIntake(f=>({...f,team:e.target.value}))} placeholder="e.g. JIYSC U15" style={{...IS,fontSize:13}}/>
              </div>
              <div>
                <div style={{fontSize:9,letterSpacing:2,color:C.silver,textTransform:"uppercase",fontFamily:D.body,marginBottom:7}}>Dominant Foot</div>
                <select value={intake.foot} onChange={e=>setIntake(f=>({...f,foot:e.target.value}))} style={{...IS,fontSize:13}}>
                  <option value="">Select…</option>
                  {["Right","Left","Both"].map(f=><option key={f} value={f}>{f}</option>)}
                </select>
              </div>
            </div>

            {/* Sliders */}
            {[
              {key:"firstTouch",label:"First Touch / Ball Control"},
              {key:"shooting",label:"Finishing / Shooting"},
              {key:"weakFoot",label:"Weak Foot"},
            ].map(({key,label})=>(
              <div key={key}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline",marginBottom:5}}>
                  <div style={{fontSize:9,letterSpacing:2,color:C.silver,textTransform:"uppercase",fontFamily:D.body}}>{label}</div>
                  <div style={{fontFamily:D.display,fontSize:22,color:C.red,lineHeight:1}}>{intake[key]}</div>
                </div>
                <div style={{display:"flex",justifyContent:"space-between",marginBottom:5}}>
                  <span style={{fontSize:9,color:C.textDim,fontFamily:D.body}}>1 — Needs Work</span>
                  <span style={{fontSize:9,color:C.textDim,fontFamily:D.body}}>10 — Elite</span>
                </div>
                <input type="range" min={1} max={10} value={intake[key]}
                  onChange={e=>setIntake(f=>({...f,[key]:Number(e.target.value)}))}
                  style={{width:"100%",accentColor:C.red,cursor:"pointer"}}/>
              </div>
            ))}

            {/* Focus areas */}
            <div>
              <div style={{fontSize:9,letterSpacing:2,color:C.silver,textTransform:"uppercase",fontFamily:D.body,marginBottom:10}}>Focus Areas <span style={{color:C.textDim,textTransform:"none",letterSpacing:0}}>(pick all that apply)</span></div>
              <div style={{display:"flex",flexWrap:"wrap",gap:8}}>
                {["First touch","Dribbling / 1v1","Finishing","Weak foot","Short passing","Long passing","Defending","Off-ball movement","Transitions","Set pieces"].map(area=>{
                  const on=intake.focus.includes(area);
                  return(
                    <button key={area} type="button"
                      onClick={()=>setIntake(prev=>({...prev,focus:on?prev.focus.filter(x=>x!==area):[...prev.focus,area]}))}
                      style={{padding:"6px 12px",background:on?"#1f0a05":C.card,border:`1px solid ${on?C.red:"#2a2a35"}`,borderRadius:20,color:on?C.red:C.textMid,fontSize:10,fontFamily:D.body,cursor:"pointer",letterSpacing:.5,transition:"all .15s"}}>
                      {area}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* #1 Improve */}
            <div>
              <div style={{fontSize:9,letterSpacing:2,color:C.silver,textTransform:"uppercase",fontFamily:D.body,marginBottom:7}}>#1 Thing to Improve</div>
              <input value={intake.improve} onChange={e=>setIntake(f=>({...f,improve:e.target.value}))} placeholder="e.g. Finishing with my weak foot under pressure" style={{...IS,fontSize:13}}/>
            </div>

            {/* Goals */}
            <div>
              <div style={{fontSize:9,letterSpacing:2,color:C.silver,textTransform:"uppercase",fontFamily:D.body,marginBottom:7}}>Your Goals</div>
              <textarea value={intake.goals} onChange={e=>setIntake(f=>({...f,goals:e.target.value}))} placeholder="Short and long term — what are you working toward?" rows={3} style={{...IS,fontSize:13,resize:"none"}}/>
            </div>

            {/* Injuries */}
            <div>
              <div style={{fontSize:9,letterSpacing:2,color:C.silver,textTransform:"uppercase",fontFamily:D.body,marginBottom:7}}>Injuries / Limitations <span style={{color:C.textDim,textTransform:"none",letterSpacing:0,fontSize:9}}>(optional)</span></div>
              <input value={intake.injuries} onChange={e=>setIntake(f=>({...f,injuries:e.target.value}))} placeholder="None, or describe anything we should know" style={{...IS,fontSize:13}}/>
            </div>
          </div>

          <div style={{marginTop:22,display:"flex",gap:10}}>
            <GB onClick={()=>setStep(selPkg?.camp?0:1)}>← Back</GB>
            <AB onClick={()=>setStep(2)} disabled={!intake.improve||!intake.goals}>Continue →</AB>
          </div>
        </div>
      )}

      {step===2&&(
        <div>
          {selPkg?.camp&&(
            <div style={{background:"linear-gradient(135deg,#1f0a05,#141416)",border:`1px solid ${C.red}`,borderRadius:14,padding:"18px 20px",marginBottom:20,fontFamily:D.body}}>
              <div style={{fontSize:9,letterSpacing:3,color:C.red,textTransform:"uppercase",marginBottom:8,fontWeight:700}}>3-Day Training · Ages U13–U16</div>
<div style={{margin:"0 0 12px",border:`2px solid ${C.red}`,borderRadius:10,padding:"14px 14px",textAlign:"center",background:"rgba(255,77,46,0.06)"}}>
                <div style={{fontSize:26,fontWeight:700,color:C.white,fontFamily:D.display,letterSpacing:1,textTransform:"uppercase",lineHeight:1.1}}>All 3 coaches. Every day.</div>
                <div style={{display:"flex",justifyContent:"center",gap:"6px 18px",flexWrap:"wrap",marginTop:8,fontSize:11,letterSpacing:2,fontWeight:700,color:C.red,textTransform:"uppercase",fontFamily:D.body}}>
                  <span>Coach Carlos</span><span>Coach Waldo Jr.</span><span>Coach Waldo Sr.</span>
                </div>
              </div>
              <div style={{fontSize:18,fontWeight:600,color:C.white,fontFamily:D.display,marginBottom:4}}>Three coaches. Three days. No wasted reps.</div>
              <div style={{fontSize:11,color:C.textMid,marginBottom:10}}>Mon–Wed, Dec 21–23 · 3:00–5:30 PM (arrive by 2:30) · $100 for all 3 days · Bayview Complex, James Island</div>
              <p style={{margin:"0 0 8px",fontSize:12,color:C.textMid,lineHeight:1.8}}>This isn't a camp where kids stand in lines. It's three days of real work with three coaches on the field: Coach Carlos, Coach Waldo Jr. and Coach Waldo Sr.</p>
              <p style={{margin:"0 0 8px",fontSize:12,color:C.textMid,lineHeight:1.8}}>We start with individual technique, so every player works on their own touch and details. Then we sharpen their skills and finishing, rep after rep, until it feels natural. We finish every day with open play, where players take everything they just learned and use it freely, the way it happens in a real game.</p>
              <p style={{margin:0,fontSize:12,color:C.white,lineHeight:1.8,fontWeight:600}}>Come ready to work. Leave a better player.</p>
            </div>
          )}
          {isPackage?(
            <div style={{background:C.card,border:`1px solid ${C.cardBorder}`,borderRadius:14,overflow:"hidden",marginBottom:20}}>
              <div style={{padding:"10px 18px",borderBottom:`1px solid ${C.cardBorder}`,fontSize:9,letterSpacing:3,color:C.silver,textTransform:"uppercase",fontFamily:D.body}}>{selPkg.name} Summary</div>
              {selDates.map((s,i)=>(
                <div key={i} style={{display:"flex",justifyContent:"space-between",padding:"10px 18px",borderBottom:i<selDates.length-1?`1px solid ${C.cardBorder}`:"none"}}>
                  <span style={{fontSize:11,color:C.textDim,fontFamily:D.body}}>Session {i+1}</span>
                  <span style={{fontSize:12,color:C.white,fontFamily:D.body}}>{s.dateLabel} · {s.sess.time}</span>
                </div>
              ))}
              <div style={{display:"flex",justifyContent:"space-between",padding:"12px 18px",background:"#0a0908"}}>
                <span style={{fontSize:11,color:C.textDim,fontFamily:D.body}}>Total Due</span>
                <span style={{fontSize:14,fontWeight:700,color:C.silver,fontFamily:D.display}}>${selPkg.price * effectiveCount}{effectiveCount>1?` (${effectiveCount} players)`:""}</span>
              </div>
            </div>
          ):(
            <SC title="Session Summary" rows={[
              {label:"Date",value:fmtDate(selDate)},
              {label:"Time",value:selSess?.time},
              {label:"Session",value:isPrivateMode?"⚒️ The Tempering":"🔥 The Furnace"},
              {label:"Players",value:`${effectiveCount} player${effectiveCount>1?"s":""}`},
              {label:"Total Due",value:`$${total}`,accent:true},
            ]}/>
          )}

          {!user&&(
            <div style={{display:"grid",gap:10,margin:"20px 0"}}>
              {[{label:"Name *",key:"name",type:"text"},{label:"Email *",key:"email",type:"email"},{label:"Phone",key:"phone",type:"tel"}].map(f=>(
                <div key={f.key}>
                  <div style={{fontSize:9,letterSpacing:2,color:C.textDim,textTransform:"uppercase",fontFamily:D.body,marginBottom:6}}>{f.label}</div>
                  <input type={f.type} value={form[f.key]} onChange={e=>setForm(p=>({...p,[f.key]:e.target.value}))} style={{...IS}}/>
                </div>
              ))}
            </div>
          )}
          {user&&(
            <div style={{margin:"16px 0"}}>
              <div style={{fontSize:9,letterSpacing:2,color:C.textDim,textTransform:"uppercase",fontFamily:D.body,marginBottom:6}}>Confirm Email</div>
              <input type="email" value={form.email} onChange={e=>setForm(p=>({...p,email:e.target.value}))} placeholder={user.email||"your@email.com"} style={{...IS}}/>
              {!form.email&&user.email&&(
                <button onClick={()=>setForm(p=>({...p,email:user.email,name:user.displayName||p.name}))} style={{marginTop:8,background:"transparent",border:`1px solid ${C.cardBorder}`,borderRadius:7,padding:"6px 14px",color:C.silver,fontSize:10,cursor:"pointer",fontFamily:D.body}}>Use {user.email}</button>
              )}
            </div>
          )}

          <div style={{background:"#0d0b08",border:`1px solid ${C.cardBorder}`,borderRadius:10,padding:"16px",marginTop:16,marginBottom:16}}>
            <div style={{fontSize:9,letterSpacing:3,color:C.silver,textTransform:"uppercase",fontFamily:D.body,marginBottom:10}}>Waiver & Session Policy</div>
            <div style={{fontSize:11,color:C.textDim,fontFamily:D.body,lineHeight:1.8,marginBottom:12}}>
              Soccer training involves physical risk. I voluntarily allow my player to participate in La Forja Futbol training and release La Forja Futbol and its coaches from liability for injuries from normal training activities. I consent to photos/videos being used for coaching and promotional purposes.
              <br/><br/>
              <strong style={{color:C.textMid}}>Sessions:</strong> Reschedule directly from your account at any time. Same-day no-shows are forfeited. No cash refunds — value stays as session credit. Emergencies handled case-by-case with Coach Carlos.
            </div>
            <label style={{display:"flex",alignItems:"flex-start",gap:10,cursor:"pointer"}}>
              <input type="checkbox" checked={waiverAgreed} onChange={e=>setWaiverAgreed(e.target.checked)} style={{marginTop:3,accentColor:C.red,width:14,height:14,flexShrink:0}}/>
              <span style={{fontSize:11,color:C.textMid,fontFamily:D.body,lineHeight:1.6}}>I agree to the waiver and session policy.</span>
            </label>
          </div>

          {/* Price Breakdown */}
          <div style={{background:"#0a0908",border:`1px solid ${C.cardBorder}`,borderRadius:12,padding:"16px 20px",marginBottom:16}}>
            <div style={{fontSize:9,letterSpacing:3,color:C.silver,textTransform:"uppercase",fontFamily:D.body,marginBottom:12}}>Payment Summary</div>
            <div style={{display:"flex",justifyContent:"space-between",marginBottom:6}}>
              <span style={{fontSize:12,color:C.textDim,fontFamily:D.body}}>{selPkg?.name || "Single Session"}</span>
              <span style={{fontSize:12,color:C.textMid,fontFamily:D.body}}>${isPackage ? selPkg.price : basePrice}/session</span>
            </div>
            {effectiveCount>1&&(
              <div style={{display:"flex",justifyContent:"space-between",marginBottom:6}}>
                <span style={{fontSize:12,color:C.textDim,fontFamily:D.body}}>Players</span>
                <span style={{fontSize:12,color:C.textMid,fontFamily:D.body}}>× {effectiveCount}</span>
              </div>
            )}
            {isPackage&&(
              <div style={{display:"flex",justifyContent:"space-between",marginBottom:6}}>
                <span style={{fontSize:12,color:C.textDim,fontFamily:D.body}}>Sessions</span>
                <span style={{fontSize:12,color:C.textMid,fontFamily:D.body}}>{selPkg.sessions} sessions</span>
              </div>
            )}
            <div style={{borderTop:`1px solid ${C.cardBorder}`,marginTop:10,paddingTop:10,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <span style={{fontSize:13,fontWeight:600,color:C.white,fontFamily:D.display}}>Total</span>
              <span style={{fontSize:22,fontWeight:700,color:C.white,fontFamily:D.display}}>${total}</span>
            </div>
          </div>

          {/* Pay by Card — Stripe Checkout */}
          <button disabled={!canNext2||bookingLoading} onClick={()=>doBook("card")}
            style={{display:"block",width:"100%",background:canNext2?`linear-gradient(135deg,${C.red},${C.redDim})`:"#1a1a1a",border:"none",borderRadius:10,padding:"14px",color:canNext2?C.white:C.textDim,fontSize:11,letterSpacing:3,textTransform:"uppercase",cursor:canNext2?"pointer":"not-allowed",fontFamily:D.body,fontWeight:600,marginBottom:8}}>
            {bookingLoading?"Please wait…":"Pay Securely with Card →"}
          </button>
          <div style={{fontSize:10,color:C.textDim,fontFamily:D.body,textAlign:"center",marginBottom:12}}>
            🔒 You'll be redirected to Stripe's secure checkout — card, Apple Pay, or Google Pay
          </div>

          {/* Divider */}
          <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:12}}>
            <div style={{flex:1,height:1,background:C.cardBorder}}/>
            <span style={{fontSize:11,color:C.textDim,fontFamily:D.body}}>or</span>
            <div style={{flex:1,height:1,background:C.cardBorder}}/>
          </div>

          {/* Pay with Cash */}
          <button disabled={!canNext2||bookingLoading} onClick={()=>doBook("cash")}
            style={{display:"block",width:"100%",background:"transparent",border:`1px solid ${C.silver}33`,borderRadius:10,padding:"13px",color:canNext2?C.silver:C.silverDark,fontSize:11,letterSpacing:2,textTransform:"uppercase",cursor:canNext2?"pointer":"not-allowed",fontFamily:D.body,marginBottom:8}}>
            {bookingLoading?"Reserving…":"Pay with Cash at Session →"}
          </button>
          <div style={{fontSize:10,color:C.textDim,fontFamily:D.body,textAlign:"center",marginBottom:16}}>
            Bring exact cash — ${total}. Coach does not carry change.
          </div>

          <div style={{display:"flex",gap:10}}>
            <GB onClick={()=>setStep(selPkg?.camp?0:1)}>← Back</GB>
            {!STRIPE_ENABLED&&<AB disabled={!canNext2||bookingLoading} onClick={doBook}>{bookingLoading?"Reserving…":"Reserve My Spot →"}</AB>}
          </div>
        </div>
      )}

      {step===3&&(
        <div style={{textAlign:"center"}}>
          <div style={{width:80,height:80,borderRadius:"50%",margin:"0 auto 20px",background:`linear-gradient(135deg,${C.green},#0e7a47)`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:34,color:C.white,boxShadow:`0 0 60px ${C.green}44`}}>⚒️</div>
          <h2 style={{margin:"0 0 8px",fontSize:28,fontWeight:700,color:C.white,fontFamily:D.display,letterSpacing:2}}>You're In The Forge</h2>
          <p style={{margin:"0 0 28px",fontSize:13,color:C.textDim,fontFamily:D.body,lineHeight:1.8}}>{STRIPE_ENABLED?"Payment confirmed. A confirmation email is on its way. If you chose cash, bring exact payment to the session.":"A confirmation email is on its way. Complete payment via Venmo or bring cash to the session."}</p>

          {isPackage&&myBookings.length>0?(
            <div style={{background:C.card,border:`1px solid ${C.cardBorder}`,borderRadius:14,overflow:"hidden",marginBottom:20,textAlign:"left"}}>
              <div style={{padding:"10px 18px",borderBottom:`1px solid ${C.cardBorder}`,fontSize:9,letterSpacing:3,color:C.silver,textTransform:"uppercase",fontFamily:D.body}}>{selPkg.name} · {myBookings.length} Sessions Booked</div>
              {myBookings.map((b,i)=>(
                <div key={i} style={{display:"flex",justifyContent:"space-between",padding:"10px 18px",borderBottom:i<myBookings.length-1?`1px solid ${C.cardBorder}`:"none",alignItems:"center"}}>
                  <div style={{display:"flex",alignItems:"center",gap:8}}>
                    <div style={{width:20,height:20,borderRadius:"50%",background:`${C.green}18`,border:`1px solid ${C.green}33`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:10,color:C.green}}>✓</div>
                    <span style={{fontSize:12,color:C.white,fontFamily:D.body}}>{b.dateLabel}</span>
                  </div>
                  <span style={{fontSize:11,color:C.textDim,fontFamily:D.body}}>{b.sessTime}</span>
                </div>
              ))}
            </div>
          ):myBookings.length>0&&(
            <SC title="Session Details" rows={[
              {label:"Date",value:myBookings[0].dateLabel},
              {label:"Time",value:myBookings[0].sessTime},
              {label:"Session",value:isPrivateMode?"⚒️ The Tempering":"🔥 The Furnace"},
              {label:"Players",value:`${effectiveCount} player${effectiveCount>1?"s":""}`},
            ]}/>
          )}

          <div style={{background:C.card,border:`1px solid ${C.cardBorder}`,borderRadius:12,padding:"14px 18px",marginBottom:16,textAlign:"left",fontFamily:D.body}}>
            <div style={{fontSize:9,letterSpacing:3,color:C.silver,textTransform:"uppercase",marginBottom:6}}>Location</div>
            <div style={{fontSize:15,color:C.white,fontFamily:D.display,fontWeight:600}}>Bayview Complex · James Island, SC</div>
            {selPkg?.camp&&<div style={{fontSize:11,color:C.textMid,marginTop:4,lineHeight:1.7}}>Arrive by 2:30 PM · Training runs 3:00 – 5:30 PM · All 3 coaches on the field</div>}
          </div>

          {isPrivateMode&&intake.improve&&(
            <div style={{background:"#0a0a10",border:`1px solid ${C.silver}22`,borderRadius:12,padding:"16px 20px",marginBottom:16}}>
              <div style={{fontSize:9,letterSpacing:3,color:C.silver,textTransform:"uppercase",fontFamily:D.body,marginBottom:12}}>Your Player Profile · Sent to Coach</div>
              {[
                intake.position&&{label:"Position",value:`${intake.position}${intake.foot?" · "+intake.foot+" foot":""}`},
                intake.age&&{label:"Age",value:intake.age},
                intake.team&&{label:"Team",value:intake.team},
                (intake.focus&&intake.focus.length>0)&&{label:"Focus",value:intake.focus.join(", ")},
                {label:"#1 Goal",value:intake.improve},
                {label:"Goals",value:intake.goals},
                intake.injuries&&{label:"Physical Notes",value:intake.injuries},
              ].filter(Boolean).map((r,i)=>(
                <div key={i} style={{display:"flex",gap:12,marginBottom:6,flexWrap:"wrap"}}>
                  <span style={{fontSize:9,color:C.textDim,fontFamily:D.body,minWidth:80,letterSpacing:1,textTransform:"uppercase"}}>{r.label}</span>
                  <span style={{fontSize:11,color:C.textMid,fontFamily:D.body,flex:1}}>{r.value}</span>
                </div>
              ))}
            </div>
          )}

          {!STRIPE_ENABLED&&(
            <div style={{background:"#0a0805",border:`1px solid ${C.silver}22`,borderRadius:12,padding:"16px 20px",margin:"20px 0",textAlign:"center"}}>
              <div style={{fontSize:9,letterSpacing:3,color:C.silver,textTransform:"uppercase",fontFamily:D.body,marginBottom:10}}>Pay via Venmo</div>
              <div style={{fontSize:16,color:C.textMid,fontFamily:D.body,marginBottom:8}}>Send <strong style={{color:C.white,fontSize:24}}>${total}</strong></div>
              <a href="https://venmo.com/u/carlos-cepeda-41" target="_blank" rel="noopener noreferrer" style={{display:"inline-block",background:`linear-gradient(135deg,${C.silver},${C.silverDim})`,color:"#0a0a0a",borderRadius:9,padding:"11px 28px",fontSize:10,letterSpacing:3,textTransform:"uppercase",fontFamily:D.body,fontWeight:700,textDecoration:"none"}}>Pay on Venmo →</a>
              <div style={{fontSize:10,color:C.textDim,fontFamily:D.body,marginTop:8}}>@carlos-cepeda-41 · Include your name in the note</div>
            </div>
          )}

          <div style={{background:"#0e0b08",border:"1px solid #1e1810",borderRadius:12,padding:"16px 20px",textAlign:"left",marginBottom:24}}>
            <div style={{fontSize:9,letterSpacing:3,color:C.silver,textTransform:"uppercase",fontFamily:D.body,marginBottom:12}}>What to Bring</div>
            {["👟 Cleats or turf shoes","💧 Water bottle","🎽 Elastic band","⏰ Arrive 15 minutes early"].map((item,i)=>(
              <div key={i} style={{fontSize:12,color:C.textMid,fontFamily:D.body,marginBottom:6}}>{item}</div>
            ))}
          </div>

          <button onClick={reset} style={{background:"transparent",border:`1px solid ${C.cardBorder}`,color:C.textDim,borderRadius:10,padding:"12px 28px",fontSize:10,letterSpacing:2,textTransform:"uppercase",cursor:"pointer",fontFamily:D.body}}>Book Another Spot</button>
        </div>
      )}
    </div>
  );
}

// ── FOOTER ────────────────────────────────────────────────
function Footer({setPage}){
  return(
    <footer style={{borderTop:`1px solid ${C.cardBorder}`,padding:"32px 16px 24px",marginTop:40}}>
      <div style={{maxWidth:960,margin:"0 auto"}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",flexWrap:"wrap",gap:24,marginBottom:24}}>
          <div>
            <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:8}}>
              <Crest size={28}/>
              <div style={{fontSize:13,letterSpacing:2,color:C.white,fontFamily:D.display,fontWeight:600}}>La Forja Futbol</div>
            </div>
            <div style={{fontSize:9,color:C.textDim,fontFamily:D.body,lineHeight:1.7}}>James Island · Charleston SC<br/>Mon · Wed · Fri (Group) · Sat (1-on-1) · U9+</div>
          </div>
          <div style={{display:"flex",gap:24,flexWrap:"wrap"}}>
            <div>
              <div style={{fontSize:8,letterSpacing:3,color:C.silverDim,textTransform:"uppercase",fontFamily:D.body,marginBottom:10}}>Navigate</div>
              <div style={{display:"flex",flexDirection:"column",gap:7}}>
                {[["home","Home"],["about","About"],["book","Book a Session"],["packages","Packages"],["contact","Contact"]].map(([k,l])=>(
                  <button key={k} onClick={()=>setPage(k)} style={{background:"none",border:"none",color:C.textDim,fontSize:10,letterSpacing:1,cursor:"pointer",fontFamily:D.body,textAlign:"left",padding:0}}>{l}</button>
                ))}
              </div>
            </div>
            <div>
              <div style={{fontSize:8,letterSpacing:3,color:C.silverDim,textTransform:"uppercase",fontFamily:D.body,marginBottom:10}}>Account</div>
              <div style={{display:"flex",flexDirection:"column",gap:7}}>
                {[["login","Sign In / Sign Up"],["account","My Account"],["privacy","Privacy Policy"]].map(([k,l])=>(
                  <button key={k} onClick={()=>setPage(k)} style={{background:"none",border:"none",color:C.textDim,fontSize:10,letterSpacing:1,cursor:"pointer",fontFamily:D.body,textAlign:"left",padding:0}}>{l}</button>
                ))}
              </div>
            </div>
          </div>
        </div>
        <div style={{borderTop:`1px solid ${C.cardBorder}`,paddingTop:16,display:"flex",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap",gap:8}}>
          <div style={{fontSize:9,color:C.textDim,fontFamily:D.body}}>© {new Date().getFullYear()} La Forja Futbol LLC · All rights reserved</div>
          <div style={{display:"flex",gap:12}}>
            <button onClick={()=>setPage("privacy")} style={{background:"none",border:"none",color:C.textDim,fontSize:9,cursor:"pointer",fontFamily:D.body,letterSpacing:1}}>Privacy Policy</button>
            <button onClick={()=>setPage("privacy")} style={{background:"none",border:"none",color:C.textDim,fontSize:9,cursor:"pointer",fontFamily:D.body,letterSpacing:1}}>Terms</button>
          </div>
        </div>
      </div>
    </footer>
  );
}
