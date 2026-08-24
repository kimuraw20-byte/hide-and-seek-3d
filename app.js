/* ================================================================
   لعبة اختباء وبحث ثلاثية الأبعاد
   يعتمد على three.js r128 — كل المنطق في هذا الملف
   ================================================================ */

/* ====================== حالة الإعدادات ====================== */
const Settings = {
  state:{
    players:4, role:'mixed', hideTime:60, seekTime:300,
    map:'room', difficulty:'medium', name:'لاعب1'
  },
  init(){
    // مزامنة الواجهة مع الحالة
    this.set('role',this.state.role);
    this.set('map',this.state.map);
    this.set('difficulty',this.state.difficulty);
    this.change('players',0);
    this.refreshTimes();
    this.validateName(this.state.name);
    document.getElementById('set-name').value=this.state.name;
  },
  change(key,delta){
    if(key==='players'){
      this.state.players=Math.max(1,Math.min(8,this.state.players+delta));
      document.getElementById('set-players').textContent=this.state.players;
    }
    if(key==='hideTime'){
      this.state.hideTime=Math.max(25,Math.min(180,this.state.hideTime+delta));
      this.refreshTimes(); this.syncRange('hideTime');
    }
    if(key==='seekTime'){
      this.state.seekTime=Math.max(60,Math.min(600,this.state.seekTime+delta));
      this.refreshTimes(); this.syncRange('seekTime');
    }
  },
  range(key,val){
    this.state[key]=parseInt(val);
    this.refreshTimes();
  },
  syncRange(key){ document.getElementById('rng-'+key).value=this.state[key]; },
  set(key,val){
    this.state[key]=val;
    const seg=document.getElementById('seg-'+key);
    if(seg) seg.querySelectorAll('button').forEach(b=>b.classList.toggle('active',b.dataset.val===val));
  },
  refreshTimes(){
    document.getElementById('set-hideTime').textContent=fmtTime(this.state.hideTime);
    document.getElementById('set-seekTime').textContent=fmtTime(this.state.seekTime);
  },
  validateName(v){
    // عربي + إنجليزي + أرقام فقط، 3-8 حروف
    const ok=/^[\u0600-\u06FFa-zA-Z0-9 ]{3,8}$/.test(v.trim());
    const h=document.getElementById('name-hint');
    if(ok){h.textContent='✓ صحيح';h.className='name-hint ok';this.state.name=v.trim();return true;}
    h.textContent='3 إلى 8 حروف عربية/إنجليزية أو أرقام';h.className='name-hint bad';
    return false;
  },
  confirm(){
    if(!this.validateName(document.getElementById('set-name').value)){
      UI.go('settings'); return;
    }
    Game.start();
  }
};
function fmtTime(s){
  if(s<60) return s+' ثانية';
  const m=Math.floor(s/60), r=s%60;
  return r? (m+' د '+r+' ث') : (m+' دقيقة');
}

/* ====================== واجهة الشاشات ====================== */
const UI={
  go(id){
    ['loadingScreen','mainMenu','settings','game','result'].forEach(s=>{
      document.getElementById(s).classList.toggle('hidden', s!==id);
    });
  },
  openSettings(){ this.go('settings'); },
  closePaint(){ document.getElementById('paintPanel').classList.add('hidden'); },
  closePose(){ document.getElementById('posePanel').classList.add('hidden'); },
  msg(text,cls,duration){
    const el=document.getElementById('centerMsg');
    el.textContent=text; el.className='center-msg '+(cls||''); el.classList.remove('hidden');
    if(this._msgT) clearTimeout(this._msgT);
    if(duration) this._msgT=setTimeout(()=>el.classList.add('hidden'),duration);
  },
  result(title,text,win){
    document.getElementById('resultTitle').textContent=title;
    document.getElementById('resultTitle').style.color=win?'#00e676':'#ff5252';
    document.getElementById('resultText').textContent=text;
    this.go('result');
  }
};

/* ====================== المحرك ثلاثي الأبعاد ====================== */
let scene,camera,renderer,clock;
const world={ colliders:[], pickables:[], floor:null, bounds:0, skyColor:0x223344, bounded:true };

function initEngine(){
  scene=new THREE.Scene();
  scene.fog=new THREE.Fog(world.skyColor,30,120);
  camera=new THREE.PerspectiveCamera(62,innerWidth/innerHeight,0.1,500);
  camera.position.set(0,8,14);
  renderer=new THREE.WebGLRenderer({canvas:document.getElementById('canvas'),antialias:true});
  renderer.setSize(innerWidth,innerHeight);
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  renderer.shadowMap.enabled=true; renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  clock=new THREE.Clock();
  raycaster=new THREE.Raycaster();

  // إضاءة
  const hemi=new THREE.HemisphereLight(0xffffff,0x444466,0.7); scene.add(hemi);
  const sun=new THREE.DirectionalLight(0xffffff,1.0);
  sun.position.set(30,50,20); sun.castShadow=true;
  sun.shadow.mapSize.set(2048,2048);
  sun.shadow.camera.left=-60; sun.shadow.camera.right=60;
  sun.shadow.camera.top=60; sun.shadow.camera.bottom=-60;
  sun.shadow.camera.far=160; sun.shadow.bias=-0.0005;
  scene.add(sun);

  addEventListener('resize',()=>{
    camera.aspect=innerWidth/innerHeight; camera.updateProjectionMatrix();
    renderer.setSize(innerWidth,innerHeight);
  });
}

/* ====================== بناء الخرائط ====================== */
function clearWorld(){
  for(let i=scene.children.length-1;i>=0;i--){
    const o=scene.children[i];
    if(o.userData.world){ scene.remove(o); }
  }
  world.colliders=[]; world.pickables=[];
}
function addCollider(mesh){ world.colliders.push(new THREE.Box3().setFromObject(mesh)); }
function regWorld(o,pick=true){ o.userData.world=true; o.traverse(c=>{c.userData.world=true; if(pick&&c.isMesh) world.pickables.push(c);}); scene.add(o); return o;}

function buildMap(type){
  clearWorld();
  if(type==='room') buildRoom();
  else if(type==='park') buildPark();
  else if(type==='farm') buildFarm();
  else if(type==='pool') buildPool();
  // أرضية رئيسية قابلة للالتقاط لون
  world.floor.traverse(c=>{if(c.isMesh&&!world.pickables.includes(c))world.pickables.push(c);});
}

/* ---- غرفة كبيرة ---- */
function buildRoom(){
  world.skyColor=0x2a3550; scene.background=new THREE.Color(world.skyColor);
  scene.fog.color.set(world.skyColor);
  const SIZE=42; world.bounds=SIZE/2-1;
  // أرضية مفروشة
  const floorMat=new THREE.MeshStandardMaterial({color:0xb08d57,roughness:0.9});
  const floor=new THREE.Mesh(new THREE.PlaneGeometry(SIZE,SIZE),floorMat);
  floor.rotation.x=-Math.PI/2; floor.receiveShadow=true; floor.userData.world=true;
  scene.add(floor); world.floor=floor;
  // سجادة ملونة
  addDecor(floor,new THREE.Vector3(0,0.02,0), new THREE.CircleGeometry(8,40),0x5c6bc0, false);
  // جدران
  const wallMat=new THREE.MeshStandardMaterial({color:0xdedede,roughness:1,side:THREE.DoubleSide});
  for(let i=0;i<4;i++){
    const w=new THREE.Mesh(new THREE.BoxGeometry(SIZE,8,0.6),wallMat.clone());
    w.material.color.setHSL(i*0.18,0.3,0.8);
    w.position.set([0,SIZE/2,0,-SIZE/2][i],4,[SIZE/2,0,-SIZE/2,0][i]);
    w.rotation.y=Math.PI/2*(i%2); w.receiveShadow=true; w.castShadow=true;
    regWorld(w); addCollider(w);
  }
  // أثاث وأشياء للاختباء
  const colors=[0xe57373,0x81c784,0x64b5f6,0xfff176,0xba68c8,0x4db6ac,0xff8a65,0xa1887f];
  // صناديق متناثرة
  for(let i=0;i<22;i++){
    const s=1+Math.random()*2.5;
    const box=boxMesh(s,s*0.8+0.6,s,colors[i%colors.length], rnd(-16,16), (s*0.8+0.6)/2, rnd(-16,16));
    box.rotation.y=Math.random()*Math.PI; regWorld(box); addCollider(box);
  }
  // طاولات
  for(let i=0;i<6;i++){
    const t=table(rnd(-14,14),rnd(-14,14),colors[(i+3)%colors.length]); regWorld(t); addCollider(t);
  }
  // أرائك
  for(let i=0;i<4;i++){ const s=sofa(rnd(-14,14),rnd(-14,14)); regWorld(s); addCollider(s); }
  // خزائن طويلة
  for(let i=0;i<5;i++){ const c=cabinet(rnd(-15,15),rnd(-15,15)); regWorld(c); addCollider(c); }
  // كرات ملونة زخرفية
  for(let i=0;i<10;i++){
    const r=0.6+Math.random()*0.5;
    const ball=new THREE.Mesh(new THREE.SphereGeometry(r,16,16),new THREE.MeshStandardMaterial({color:colors[i%colors.length],roughness:0.4}));
    ball.position.set(rnd(-16,16),r,rnd(-16,16)); ball.castShadow=true;
    regWorld(ball); addCollider(ball);
  }
}
/* ---- الملاهي ---- */
function buildPark(){
  world.skyColor=0x4a90d9; scene.background=new THREE.Color(world.skyColor);
  scene.fog.color.set(world.skyColor);
  const SIZE=48; world.bounds=SIZE/2-1;
  const floor=new THREE.Mesh(new THREE.PlaneGeometry(SIZE,SIZE),new THREE.MeshStandardMaterial({color:0x66bb6a,roughness:1}));
  floor.rotation.x=-Math.PI/2; floor.receiveShadow=true; floor.userData.world=true;
  scene.add(floor); world.floor=floor;
  // مسارات ملوّنة
  addDecor(floor,new THREE.Vector3(0,0.02,0), new THREE.RingGeometry(6,9,40),0xfff176,false);
  // أسوار خارجية
  for(let i=0;i<4;i++){
    const w=new THREE.Mesh(new THREE.BoxGeometry(SIZE,3,0.5),new THREE.MeshStandardMaterial({color:0xff8a65}));
    w.position.set([0,SIZE/2,0,-SIZE/2][i],1.5,[SIZE/2,0,-SIZE/2,0][i]);
    w.rotation.y=Math.PI/2*(i%2); regWorld(w); addCollider(w);
  }
  const colors=[0xff5252,0x40c4ff,0xffeb3b,0x69f0ae,0xe040fb,0xff6e40,0xb388ff,0xffd54f];
  // زحاليق (منحدرات)
  for(let i=0;i<5;i++){ const s=slide(rnd(-17,17),rnd(-17,17),colors[i%colors.length]); regWorld(s); addCollider(s); }
  // خيام
  for(let i=0;i<6;i++){ const t=tent(rnd(-17,17),rnd(-17,17),colors[(i+2)%colors.length]); regWorld(t); addCollider(t); }
  // براميل
  for(let i=0;i<14;i++){ const b=barrel(rnd(-17,17),rnd(-17,17),colors[i%colors.length]); regWorld(b); addCollider(b); }
  // عجلة فيريس زخرفية كبيرة
  const fw=ferrisWheel(); regWorld(fw);
  // صناديق هدايا
  for(let i=0;i<12;i++){ const s=1+Math.random()*1.5; const box=boxMesh(s,s,s,colors[i%colors.length],rnd(-17,17),s/2,rnd(-17,17)); regWorld(box); addCollider(box);}
}
/* ---- المزرعة ---- */
function buildFarm(){
  world.skyColor=0x8bbf5a; scene.background=new THREE.Color(world.skyColor);
  scene.fog.color.set(world.skyColor);
  const SIZE=46; world.bounds=SIZE/2-1;
  const floor=new THREE.Mesh(new THREE.PlaneGeometry(SIZE,SIZE),new THREE.MeshStandardMaterial({color:0x7cb342,roughness:1}));
  floor.rotation.x=-Math.PI/2; floor.receiveShadow=true; floor.userData.world=true;
  scene.add(floor); world.floor=floor;
  addDecor(floor,new THREE.Vector3(0,0.02,0),new THREE.PlaneGeometry(14,14),0x9ccc65,false);
  // سور خشبي
  for(let i=0;i<4;i++){
    const w=new THREE.Mesh(new THREE.BoxGeometry(SIZE,2.2,0.4),new THREE.MeshStandardMaterial({color:0x8d6e63}));
    w.position.set([0,SIZE/2,0,-SIZE/2][i],1.1,[SIZE/2,0,-SIZE/2,0][i]);
    w.rotation.y=Math.PI/2*(i%2); regWorld(w); addCollider(w);
  }
  const colors=[0xd32f2f,0xf9a825,0x558b2f,0x6d4c41,0xc0ca33,0xff7043,0xfdd835,0x8d6e63];
  // حظائر
  for(let i=0;i<3;i++){ const b=barn(rnd(-16,16),rnd(-16,16),colors[0]); regWorld(b); addCollider(b); }
  // باقات قش
  for(let i=0;i<16;i++){ const h=haybale(rnd(-17,17),rnd(-17,17)); regWorld(h); addCollider(h); }
  // أشجار
  for(let i=0;i<12;i++){ const t=tree(rnd(-17,17),rnd(-17,17)); regWorld(t); addCollider(t); }
  // صناديق خضار
  for(let i=0;i<12;i++){ const s=1+Math.random(); const box=boxMesh(s,s,s,colors[i%colors.length],rnd(-17,17),s/2,rnd(-17,17)); regWorld(box); addCollider(box); }
  // جرار
  const tr=tractor(rnd(-12,12),rnd(-12,12)); regWorld(tr); addCollider(tr);
}

/* ---- منطقة المسبح ---- */
function buildPool(){
  world.skyColor=0x7ec8e3; scene.background=new THREE.Color(world.skyColor);
  scene.fog.color.set(world.skyColor);
  const SIZE=50; world.bounds=SIZE/2-1;
  // أرضية بلاط فاتحة حول المسابح
  const floor=new THREE.Mesh(new THREE.PlaneGeometry(SIZE,SIZE),new THREE.MeshStandardMaterial({color:0xeae0c8,roughness:1}));
  floor.rotation.x=-Math.PI/2; floor.receiveShadow=true; floor.userData.world=true;
  scene.add(floor); world.floor=floor;
  // مسارات زخرفية
  addDecor(floor,new THREE.Vector3(0,0.02,0),new THREE.RingGeometry(5,7,40),0xd7c9a8,false);
  // المسابح (ماء أزرق غائر + حواف مانعة)
  addPool(-11,-8,16,12);
  addPool(12,10,14,14);
  addPool(9,-12,9,8);
  // سور محيطي
  for(let i=0;i<4;i++){
    const w=new THREE.Mesh(new THREE.BoxGeometry(SIZE,2,0.4),new THREE.MeshStandardMaterial({color:0xbfe3f0}));
    w.position.set([0,SIZE/2,0,-SIZE/2][i],1,[SIZE/2,0,-SIZE/2,0][i]);
    w.rotation.y=Math.PI/2*(i%2); regWorld(w); addCollider(w);
  }
  const colors=[0xff5252,0xffeb3b,0x69f0ae,0x40c4ff,0xff6e40,0xe040fb,0xfff176,0x00e5ff];
  // كراسي استلقاء
  for(let i=0;i<10;i++){ const l=lounger(rnd(-18,18),rnd(-18,18),colors[i%colors.length]); regWorld(l); addCollider(l); }
  // مظلات (شمسيات)
  for(let i=0;i<8;i++){ const u=parasol(rnd(-18,18),rnd(-18,18),colors[(i+2)%colors.length]); regWorld(u); addCollider(u); }
  // طاولات جانب المسبح
  for(let i=0;i<5;i++){ const t=table(rnd(-18,18),rnd(-18,18),0xbfe3f0); regWorld(t); addCollider(t); }
  // كرات شاطئية
  for(let i=0;i<10;i++){ const b=beachball(rnd(-18,18),rnd(-18,18),colors[i%colors.length]); regWorld(b); addCollider(b); }
  // كابانات (أكواخ)
  for(let i=0;i<4;i++){ const c=cabana(rnd(-18,18),rnd(-18,18),colors[(i+3)%colors.length]); regWorld(c); addCollider(c); }
  // أشجار نخيل
  for(let i=0;i<8;i++){ const t=palm(rnd(-20,20),rnd(-20,20)); regWorld(t); addCollider(t); }
  // صناديق عائمة للزينة والإخفاء
  for(let i=0;i<8;i++){ const s=1+Math.random(); const box=boxMesh(s,s,s,colors[i%colors.length],rnd(-18,18),s/2,rnd(-18,18)); regWorld(box); addCollider(box); }
}
// مسبح واحد: جسم مائي صلب (لا طفو/لا سقوط عبره) + حواف بلاط مانعة (تصادم)
function addPool(cx,cz,w,d){
  const g=new THREE.Group();
  // الجسم المائي الصلب — سطحه محاذٍ للأرضية فيمكن المشي/القفز فوقه بأمان
  const body=new THREE.Mesh(new THREE.BoxGeometry(w,0.7,d),new THREE.MeshStandardMaterial({color:0x2f9fd0,transparent:true,opacity:0.85,roughness:0.15,metalness:0.3}));
  body.position.set(cx,-0.35,cz); body.receiveShadow=true; g.add(body); addCollider(body);
  // حواف بلاط مرتفعة قليلاً (تُجبر اللاعب على الدوران حول المسبح أو القفز داخله)
  const rimH=0.4, rimT=0.4, rimMat=new THREE.MeshStandardMaterial({color:0xf2ead6});
  const rims=[[cx,cz+d/2,w+rimT,rimT],[cx,cz-d/2,w+rimT,rimT],[cx+w/2,cz,rimT,d+rimT],[cx-w/2,cz,rimT,d+rimT]];
  rims.forEach(r=>{
    const rb=new THREE.Mesh(new THREE.BoxGeometry(r[2],rimH,r[3]),rimMat);
    rb.position.set(r[0],rimH/2,r[1]); rb.castShadow=true; rb.receiveShadow=true; g.add(rb); addCollider(rb);
  });
  regWorld(g,true); // الماء قابل للالتقاط لونه للتلوين
}
function lounger(x,z,color){
  const g=new THREE.Group();
  g.add(boxMesh(1.9,0.28,0.75,color,0,0.42,0));
  g.add(boxMesh(0.6,0.5,0.75,color,0.75,0.55,0));
  [[-0.8,0.28],[0.8,0.28],[-0.8,-0.28],[0.8,-0.28]].forEach(p=>g.add(boxMesh(0.14,0.4,0.14,0x9e9e9e,p[0],0.2,p[1])));
  g.position.set(x,0,z); g.rotation.y=Math.random()*Math.PI; return g;
}
function parasol(x,z,color){
  const g=new THREE.Group();
  g.add(boxMesh(0.18,2.4,0.18,0x8d6e63,0,1.2,0));
  const top=new THREE.Mesh(new THREE.ConeGeometry(2,0.7,12),new THREE.MeshStandardMaterial({color}));
  top.position.y=2.5; top.castShadow=true; g.add(top);
  g.position.set(x,0,z); return g;
}
function beachball(x,z,color){
  const b=new THREE.Mesh(new THREE.SphereGeometry(0.6,16,16),new THREE.MeshStandardMaterial({color,roughness:0.4}));
  b.position.y=0.6; b.castShadow=true; return positionObj(b,x,z);
}
function cabana(x,z,color){
  const g=new THREE.Group();
  g.add(boxMesh(3,2.4,3,0xf2ead6,0,1.2,0));
  const roof=new THREE.Mesh(new THREE.ConeGeometry(2.6,1.4,4),new THREE.MeshStandardMaterial({color}));
  roof.position.y=3; roof.rotation.y=Math.PI/4; roof.castShadow=true; g.add(roof);
  g.position.set(x,0,z); g.rotation.y=Math.random()*Math.PI; return g;
}
function palm(x,z){
  const g=new THREE.Group();
  const trunk=new THREE.Mesh(new THREE.CylinderGeometry(0.25,0.35,4,8),new THREE.MeshStandardMaterial({color:0x8d6e63}));
  trunk.position.y=2; trunk.castShadow=true; g.add(trunk);
  for(let i=0;i<6;i++){
    const leaf=new THREE.Mesh(new THREE.SphereGeometry(1.1,8,8),new THREE.MeshStandardMaterial({color:0x43a047}));
    const a=i/6*Math.PI*2; leaf.position.set(Math.cos(a)*0.95,4+Math.sin(a)*0.2,Math.sin(a)*0.95);
    leaf.scale.set(1.3,0.5,0.7); leaf.castShadow=true; g.add(leaf);
  }
  g.position.set(x,0,z); return g;
}

/* ---- مساعدات بناء الكائنات ---- */
function boxMesh(w,h,d,color,x,y,z){
  const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),new THREE.MeshStandardMaterial({color,roughness:0.8}));
  m.position.set(x,y,z); m.castShadow=true; m.receiveShadow=true; return m;
}
function table(x,y,color){
  const g=new THREE.Group();
  const top=boxMesh(3,0.3,2,color,0,1.1,0); g.add(top);
  [[-1.3,-0.8],[1.3,-0.8],[-1.3,0.8],[1.3,0.8]].forEach(p=>{
    g.add(boxMesh(0.25,1.1,0.25,0x6d4c41,p[0],0.55,p[1]));
  });
  g.position.set(x,0,y); return g;
}
function sofa(x,z){
  const g=new THREE.Group();
  const c=[0x5e35b1,0x3949ab,0xd81b60,0x00897b][Math.floor(Math.random()*4)];
  g.add(boxMesh(3,0.8,1.2,c,0,0.5,0));
  g.add(boxMesh(3,1,0.3,c,0,1.1,-0.5));
  g.add(boxMesh(0.3,1,1.2,c,-1.4,0.9,0));
  g.add(boxMesh(0.3,1,1.2,c,1.4,0.9,0));
  g.position.set(x,0,z); g.rotation.y=Math.random()*Math.PI; return g;
}
function cabinet(x,z){
  const c=[0x6d4c41,0x5d4037,0x4e342e][Math.floor(Math.random()*3)];
  const g=boxMesh(1.6,3,0.8,c,0,1.5,0);
  g.position.set(x,0,z); return g;
}
function slide(x,z,color){
  const g=new THREE.Group();
  const ladder=boxMesh(0.3,5,1.5,0xb0bec5,-1.5,2.5,0); g.add(ladder);
  const slope=new THREE.Mesh(new THREE.BoxGeometry(2.5,0.25,6),new THREE.MeshStandardMaterial({color,roughness:0.4}));
  slope.position.set(0.5,2.2,1.5); slope.rotation.x=0.6; slope.castShadow=true; g.add(slope);
  g.position.set(x,0,z); g.rotation.y=Math.random()*Math.PI; return g;
}
function tent(x,z,color){
  const g=new THREE.Group();
  const cone=new THREE.Mesh(new THREE.ConeGeometry(2.2,3,6),new THREE.MeshStandardMaterial({color}));
  cone.position.y=1.8; cone.castShadow=true; g.add(cone);
  g.add(boxMesh(0.2,3.6,0.2,0x6d4c41,0,1.8,0));
  g.position.set(x,0,z); return g;
}
function barrel(x,z,color){
  const c=new THREE.Mesh(new THREE.CylinderGeometry(0.9,0.9,2,16),new THREE.MeshStandardMaterial({color,roughness:0.6}));
  c.position.y=1; c.castShadow=true; return positionObj(c,x,z);
}
function haybale(x,z){
  const c=new THREE.Mesh(new THREE.CylinderGeometry(1.1,1.1,1.8,14),new THREE.MeshStandardMaterial({color:0xdce775,roughness:1}));
  c.rotation.z=Math.PI/2; c.position.y=1.1; c.castShadow=true; return positionObj(c,x,z);
}
function tree(x,z){
  const g=new THREE.Group();
  const trunk=boxMesh(0.6,3,0.6,0x6d4c41,0,1.5,0); g.add(trunk);
  for(let i=0;i<3;i++){
    const leaf=new THREE.Mesh(new THREE.SphereGeometry(1.4+i*0.1,10,10),new THREE.MeshStandardMaterial({color:0x43a047}));
    leaf.position.set(rnd(-0.5,0.5),3+i*0.8,rnd(-0.5,0.5)); leaf.castShadow=true; g.add(leaf);
  }
  g.position.set(x,0,z); return g;
}
function barn(x,z,color){
  const g=new THREE.Group();
  g.add(boxMesh(6,4,6,color,0,2,0));
  const roof=new THREE.Mesh(new THREE.ConeGeometry(4.8,2.5,4),new THREE.MeshStandardMaterial({color:0x3e2723}));
  roof.position.y=5.2; roof.rotation.y=Math.PI/4; roof.castShadow=true; g.add(roof);
  g.position.set(x,0,z); return g;
}
function tractor(x,z){
  const g=new THREE.Group();
  g.add(boxMesh(3,1.5,1.6,0xd32f2f,0,1.4,0));
  g.add(boxMesh(1.4,1.2,1.4,0x1565c0,-0.8,2.6,-0.1));
  const w1=new THREE.Mesh(new THREE.CylinderGeometry(0.9,0.9,0.5,16),new THREE.MeshStandardMaterial({color:0x212121}));
  w1.rotation.x=Math.PI/2; w1.position.set(-1.2,0.9,1); g.add(w1.clone());
  const w2=w1.clone(); w2.scale.set(1.4,1,1); w2.position.set(1.1,1.1,1); g.add(w2);
  g.position.set(x,0,z); g.rotation.y=Math.random()*Math.PI; return g;
}
function ferrisWheel(){
  const g=new THREE.Group();
  const ring=new THREE.Mesh(new THREE.TorusGeometry(6,0.4,8,36),new THREE.MeshStandardMaterial({color:0xffffff}));
  ring.rotation.y=Math.PI/2; ring.position.y=8; g.add(ring);
  for(let i=0;i<8;i++){
    const a=i/8*Math.PI*2;
    const cab=boxMesh(1,1,1,0x40c4ff,Math.cos(a)*6,8+Math.sin(a)*6,0); g.add(cab);
  }
  g.add(boxMesh(0.6,8,0.6,0x9e9e9e,0,4,0));
  g.position.set(15,0,15); return g;
}
function addDecor(floor,pos,geo,color,pick){
  const m=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({color}));
  m.rotation.x=-Math.PI/2; m.position.copy(pos); m.receiveShadow=true; m.userData.world=true;
  if(pick) m.userData.pickable=true;
  scene.add(m); world.pickables.push(m);
}
function positionObj(mesh,x,z){ mesh.position.x=x; mesh.position.z=z; return mesh; }
function rnd(a,b){ return a+Math.random()*(b-a); }

/* ---- غرفة الانتظار المغلقة للباحث ---- */
const ROOM_POS={x:0,y:0,z:-220};
let waitingRoom=null;
function buildWaitingRoom(){
  const g=new THREE.Group();
  const sz=16;
  const floorMat=new THREE.MeshStandardMaterial({color:0x3a3f4b,roughness:1});
  const f=new THREE.Mesh(new THREE.PlaneGeometry(sz,sz),floorMat);
  f.rotation.x=-Math.PI/2; f.receiveShadow=true; g.add(f);
  const wallMat=new THREE.MeshStandardMaterial({color:0x4a5060,roughness:1,side:THREE.DoubleSide});
  for(let i=0;i<4;i++){
    const w=new THREE.Mesh(new THREE.BoxGeometry(sz,7,0.5),wallMat.clone());
    w.material.color.setHSL(i*0.08,0.1,0.28);
    w.position.set([0,sz/2,0,-sz/2][i],3.5,[sz/2,0,-sz/2,0][i]);
    w.rotation.y=Math.PI/2*(i%2); w.castShadow=true; w.receiveShadow=true; g.add(w); addCollider(w);
  }
  const ceil=new THREE.Mesh(new THREE.PlaneGeometry(sz,sz),new THREE.MeshStandardMaterial({color:0x2a2e38}));
  ceil.rotation.x=Math.PI/2; ceil.position.y=7; g.add(ceil);
  g.position.copy(ROOM_POS); regWorld(g,false); waitingRoom=g;
  return g;
}
function removeWaitingRoom(){
  if(waitingRoom){ scene.remove(waitingRoom); waitingRoom=null; }
  // أزل صناديق التصادم الخاصة بالغرفة (خارج حدود الخريطة)
  world.colliders=world.colliders.filter(b=>b.min.z>-100);
}

/* ====================== شخصية الستيك مان ====================== */
const POSES={
  stand:{bodyY:0,bodyRot:0,head:[0,0,0],lArm:[0,0,0.2],rArm:[0,0,-0.2],lLeg:[0,0,0.05],rLeg:[0,0,-0.05],name:'وقوف'},
  crouch:{bodyY:-0.5,bodyRot:0.25,head:[0.2,0,0],lArm:[0.7,0,0.3],rArm:[0.7,0,-0.3],lLeg:[1.35,0,0.1],rLeg:[1.35,0,-0.1],name:'قرفصاء'},
  sit:{bodyY:-0.95,bodyRot:0,head:[-0.1,0,0],lArm:[0.1,0,0.4],rArm:[0.1,0,-0.4],lLeg:[-1.45,0,0.2],rLeg:[-1.45,0,-0.2],name:'جلوس'},
  fig8:{bodyY:0.1,bodyRot:0,head:[0,0,0],lArm:[-2.7,0,0.4],rArm:[-2.5,0,-0.4],lLeg:[0.4,0,0.5],rLeg:[0.4,0,-0.5],name:'رقم 8'},
  fig7:{bodyY:-0.1,bodyRot:-0.45,head:[-0.4,0,0],lArm:[-2.9,0,0.2],rArm:[0.4,0,-0.3],lLeg:[0.2,0,0.25],rLeg:[0.2,0,-0.25],name:'رقم 7'},
  fig6:{bodyY:-0.35,bodyRot:0.95,head:[0.6,0,0],lArm:[1.7,0,0.4],rArm:[1.7,0,-0.4],lLeg:[1.45,0,0.3],rLeg:[1.45,0,-0.3],name:'رقم 6'},
  circle:{bodyY:-0.75,bodyRot:1.25,head:[0.9,0,0],lArm:[2.1,0,0.5],rArm:[2.1,0,-0.5],lLeg:[2.1,0,0.5],rLeg:[2.1,0,-0.5],name:'كرة'},
  prone:{bodyY:-0.98,bodyRot:1.48,head:[0.35,0,0],lArm:[1.5,0,0.45],rArm:[1.5,0,-0.45],lLeg:[1.25,0,0.1],rLeg:[1.25,0,-0.1],name:'تمدد'}
};
const POSE_LIST=['crouch','sit','fig8','fig7','fig6','circle','prone'];

class Stickman{
  constructor(color){
    this.group=new THREE.Group();
    this.bodyGroup=new THREE.Group(); this.bodyGroup.position.y=0; this.group.add(this.bodyGroup);
    const mat=new THREE.MeshStandardMaterial({color:color||0xffffff,roughness:0.5,metalness:0.05});
    this.mat=mat;
    // رأس
    this.head=new THREE.Mesh(new THREE.SphereGeometry(0.32,16,16),mat);
    this.head.position.y=2.0; this.head.castShadow=true; this.bodyGroup.add(this.head);
    // جذع
    const torso=new THREE.Mesh(new THREE.CylinderGeometry(0.17,0.2,1.05,10),mat);
    torso.position.y=1.35; torso.castShadow=true; this.bodyGroup.add(torso);
    // أذرع (مفاصل)
    this.lArm=this.makeLimb(mat); this.lArm.position.set(0,1.75,0.2); this.bodyGroup.add(this.lArm);
    this.rArm=this.makeLimb(mat); this.rArm.position.set(0,1.75,-0.2); this.bodyGroup.add(this.rArm);
    // أرجل
    this.lLeg=this.makeLimb(mat,true); this.lLeg.position.set(0,0.9,0.13); this.bodyGroup.add(this.lLeg);
    this.rLeg=this.makeLimb(mat,true); this.rLeg.position.set(0,0.9,-0.13); this.bodyGroup.add(this.rLeg);
    // اسم فوق الرأس
    this.label=null;
    this.cur={bodyY:0,bodyRot:0,head:[0,0,0],lArm:[0,0,0.2],rArm:[0,0,-0.2],lLeg:[0,0,0.05],rLeg:[0,0,-0.05]};
    this.pose='stand'; this.walkPhase=0; this.scale=1; this.frozen=false; this.alive=true;
  }
  makeLimb(mat,isLeg){
    const pivot=new THREE.Group();
    const mesh=new THREE.Mesh(new THREE.CylinderGeometry(0.11,0.11,isLeg?0.95:0.8,8),mat);
    mesh.position.y=-(isLeg?0.47:0.4); mesh.castShadow=true; pivot.add(mesh);
    if(!isLeg){ const hand=new THREE.Mesh(new THREE.SphereGeometry(0.13,8,8),mat); hand.position.y=-0.8; pivot.add(hand); }
    else{ const foot=new THREE.Mesh(new THREE.BoxGeometry(0.2,0.12,0.32),mat); foot.position.set(0,-0.93,0.05); pivot.add(foot); }
    return pivot;
  }
  setColor(hex){ this.mat.color.setHex(hex); }
  setPose(name){ this.pose=name; }
  freeze(){ this.frozen=true; this.setColor(0xff3030); }
  update(dt,moving,speed){
    const t=POSES[this.pose]||POSES.stand;
    const k=1-Math.pow(0.001,dt); // smoothing
    // مشية
    let lArmR=t.lArm.slice(),rArmR=t.rArm.slice(),lLegR=t.lLeg.slice(),rLegR=t.rLeg.slice();
    if(moving&&!this.frozen){
      this.walkPhase+=dt*speed*2.4;
      const s=Math.sin(this.walkPhase)*0.6;
      const s2=Math.sin(this.walkPhase)*0.5;
      lLegR=[s,0,lLegR[2]]; rLegR=[-s,0,rLegR[2]];
      lArmR=[-s,0,lArmR[2]]; rArmR=[s,0,rArmR[2]];
    }
    // lerp
    this.cur.bodyY+=(t.bodyY-this.cur.bodyY)*k;
    this.cur.bodyRot+=(t.bodyRot-this.cur.bodyRot)*k;
    this.bodyGroup.position.y=this.cur.bodyY;
    this.bodyGroup.rotation.x=this.cur.bodyRot;
    this.lerpRot(this.head,t.head,k);
    this.lerpRot(this.lArm,lArmR,k); this.lerpRot(this.rArm,rArmR,k);
    this.lerpRot(this.lLeg,lLegR,k); this.lerpRot(this.rLeg,rLegR,k);
  }
  lerpRot(obj,target,k){
    obj.rotation.x+=(target[0]-obj.rotation.x)*k;
    obj.rotation.y+=(target[1]-obj.rotation.y)*k;
    obj.rotation.z+=(target[2]-obj.rotation.z)*k;
  }
  setLabel(text,color){
    if(this.label){ this.group.remove(this.label); }
    const c=document.createElement('canvas'); c.width=256;c.height=64;
    const ctx=c.getContext('2d'); ctx.font='bold 34px Tahoma,sans-serif'; ctx.textAlign='center';
    ctx.fillStyle=color||'rgba(255,255,255,0.95)'; ctx.strokeStyle='rgba(0,0,0,0.8)'; ctx.lineWidth=5;
    ctx.strokeText(text,128,44); ctx.fillText(text,128,44);
    const tex=new THREE.CanvasTexture(c);
    const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:tex,depthTest:false,transparent:true}));
    sp.position.y=2.7; sp.scale.set(2.4,0.6,1); sp.renderOrder=999;
    this.label=sp; this.group.add(sp);
  }
}

/* ====================== اللاعب والفيزياء ====================== */
const player={
  char:null, pos:new THREE.Vector3(), vel:new THREE.Vector3(),
  onGround:true, scale:1, running:false, aimMode:false, isSeeker:false,
  sizeIdx:5, SIZES:[50,60,70,80,90,100],
  reset(x,z,seeker){ this.pos.set(x,0,z); this.vel.set(0,0,0); this.scale=1; this.sizeIdx=5; this.running=false; this.aimMode=false; this.onGround=true; this.isSeeker=seeker; this.facingYaw=0; }
};

let characters=[]; // كل الشخصيات (لاعب + بوتات)
let raycaster=null; // يُنشأ في initEngine (بعد تحميل THREE)

// حل تصادم محور بمحور (AABB) — يمنع اختراق الجدران والأرضيات والأسقف
// يحرّك الكيان وفق vel ويُرجِع true إذا كان واقفاً على سطح
function moveAndCollide(pos, vel, radius, height, dt){
  // حدود الأرضية (تُعطّل داخل غرفة الانتظار)
  if(world.bounded){
    const b=world.bounds;
    if(pos.x<-b){pos.x=-b; if(vel.x<0)vel.x=0;}
    if(pos.x> b){pos.x= b; if(vel.x>0)vel.x=0;}
    if(pos.z<-b){pos.z=-b; if(vel.z<0)vel.z=0;}
    if(pos.z> b){pos.z= b; if(vel.z>0)vel.z=0;}
  }
  // --- المحور X ---
  pos.x+=vel.x*dt;
  for(const c of world.colliders){
    if(pos.y+height<=c.min.y||pos.y>=c.max.y) continue;        // لا تداخل بالارتفاع
    if(pos.z+radius<=c.min.z||pos.z-radius>=c.max.z) continue;  // لا تداخل بالعمق
    if(pos.x+radius<=c.min.x||pos.x-radius>=c.max.x) continue;  // لا تداخل بالعرض
    if(vel.x>0) pos.x=c.min.x-radius;
    else if(vel.x<0) pos.x=c.max.x+radius;
    else { const cen=(c.min.x+c.max.x)/2; pos.x = pos.x<cen? c.min.x-radius : c.max.x+radius; }
    vel.x=0;
  }
  // --- المحور Z ---
  pos.z+=vel.z*dt;
  for(const c of world.colliders){
    if(pos.y+height<=c.min.y||pos.y>=c.max.y) continue;
    if(pos.x+radius<=c.min.x||pos.x-radius>=c.max.x) continue;
    if(pos.z+radius<=c.min.z||pos.z-radius>=c.max.z) continue;
    if(vel.z>0) pos.z=c.min.z-radius;
    else if(vel.z<0) pos.z=c.max.z+radius;
    else { const cen=(c.min.z+c.max.z)/2; pos.z = pos.z<cen? c.min.z-radius : c.max.z+radius; }
    vel.z=0;
  }
  // --- المحور Y (هبوط فوق الأسطح / اصطدام بالسقف) ---
  let onGround=false;
  pos.y+=vel.y*dt;
  for(const c of world.colliders){
    if(pos.x+radius<=c.min.x||pos.x-radius>=c.max.x) continue;
    if(pos.z+radius<=c.min.z||pos.z-radius>=c.max.z) continue;
    if(pos.y+height<=c.min.y||pos.y>=c.max.y) continue;
    if(vel.y<=0){ pos.y=c.max.y; vel.y=0; onGround=true; }   // هبوط فوق السطح
    else { pos.y=c.min.y-height; vel.y=0; }                  // اصطدام الرأس بالسقف
  }
  if(pos.y<=0){ pos.y=0; if(vel.y<0)vel.y=0; onGround=true; }  // الأرضية الرئيسية
  return onGround;
}

/* ====================== الكاميرا (مدارية مستقرة) ====================== */
// yaw/pitch ثابتان ما لم يدور المستخدم بإصبعه على الشاشة — يمنع الارتباك في الحركة
const camCtrl={ yaw:0, pitch:0.45, dist:9 };
function updateCamera(dt){
  const ch=player.char;
  if(!ch) return;
  const tp=ch.group.position;
  const aiming=player.isSeeker&&player.aimMode;
  const dist=aiming?5.0:camCtrl.dist;
  const pitch=aiming?0.18:camCtrl.pitch;
  const yaw=camCtrl.yaw;
  const horiz=dist*Math.cos(pitch), vert=dist*Math.sin(pitch);
  const tx=tp.x+Math.sin(yaw)*horiz;
  const tz=tp.z+Math.cos(yaw)*horiz;
  const ty=tp.y+1.5+vert;
  const k=1-Math.pow(0.0001,dt);
  camera.position.x+=(tx-camera.position.x)*k;
  camera.position.y+=(ty-camera.position.y)*k;
  camera.position.z+=(tz-camera.position.z)*k;
  camera.lookAt(tp.x,tp.y+1.5,tp.z);
}
// تحكّم بالكاميرا: اسحب بأي مكان فارغ على الشاشة لتدوير النظر (للمختبئ والباحث)
let lookDrag=null;
function initLook(){
  const c=document.getElementById('canvas');
  c.addEventListener('pointerdown',e=>{
    lookDrag={x:e.clientX,y:e.clientY,yaw:camCtrl.yaw,pitch:camCtrl.pitch,id:e.pointerId};
  });
  addEventListener('pointermove',e=>{
    if(!lookDrag||e.pointerId!==lookDrag.id) return;
    camCtrl.yaw=lookDrag.yaw-(e.clientX-lookDrag.x)*0.008;
    camCtrl.pitch=Math.max(0.08,Math.min(1.25, lookDrag.pitch+(e.clientY-lookDrag.y)*0.008));
  });
  const end=e=>{ if(lookDrag&&(!e||e.pointerId===lookDrag.id)) lookDrag=null; };
  addEventListener('pointerup',end);
  addEventListener('pointercancel',end);
}

/* ====================== الإدخال: عصا التحكم ====================== */
const joy={ x:0, y:0, active:false, id:null };
function initJoystick(){
  const base=document.getElementById('joyBase'), knob=document.getElementById('joyKnob');
  const R=52;
  function start(e){
    joy.active=true; joy.id=e.pointerId; move(e); base.setPointerCapture&&base.setPointerCapture(e.pointerId);
  }
  function move(e){
    if(!joy.active||e.pointerId!==joy.id) return;
    const rect=base.getBoundingClientRect();
    const cx=rect.left+rect.width/2, cy=rect.top+rect.height/2;
    let dx=e.clientX-cx, dy=e.clientY-cy; const d=Math.hypot(dx,dy);
    if(d>R){ dx=dx/d*R; dy=dy/d*R; }
    knob.style.transform=`translate(calc(-50% + ${dx}px),calc(-50% + ${dy}px))`;
    joy.x=dx/R; joy.y=dy/R;
  }
  function end(e){
    if(e.pointerId!==joy.id) return;
    joy.active=false; joy.id=null; joy.x=0; joy.y=0;
    knob.style.transform='translate(-50%,-50%)';
  }
  base.addEventListener('pointerdown',start);
  base.addEventListener('pointermove',move);
  base.addEventListener('pointerup',end);
  base.addEventListener('pointercancel',end);
}

/* ====================== أزرار الأفعال ====================== */
function initButtons(){
  document.querySelectorAll('.controls .act-btn').forEach(btn=>{
    const act=btn.dataset.act;
    // قفز / إطلاق: نقرة ; ركض / تصويب: ضغط مستمر
    if(act==='run'){
      btn.addEventListener('pointerdown',()=>{
        player.running=true;
        btn.classList.add('active');
        document.querySelector('#hiderControls .b-walk').classList.remove('active');
      });
    } else if(act==='walk'){
      btn.addEventListener('pointerdown',()=>{
        player.running=false;
        btn.classList.add('active');
        document.querySelector('#hiderControls .b-run').classList.remove('active');
      });
    } else if(act==='aim'){
      const toggle=()=>{player.aimMode=!player.aimMode; btn.classList.toggle('active',player.aimMode); document.getElementById('crosshair')&&document.getElementById('crosshair').classList.toggle('hidden',!player.aimMode);};
      btn.addEventListener('pointerdown',toggle);
    } else {
      btn.addEventListener('pointerdown',()=>handleAction(act));
    }
  });
}
function handleAction(act){
  if(act==='jump') doJump();
  else if(act==='size') cycleSize();
  else if(act==='paint') openPaint();
  else if(act==='pose') openPose();
  else if(act==='cling') doCling();
  else if(act==='shoot') seekerShoot();
}

function doJump(){
  if(!player.onGround) return;
  // قفز مرتفع جداً
  player.vel.y= player.isSeeker? 14 : 18;
  player.onGround=false;
}
function cycleSize(){
  // 50->60->...->100->50
  player.sizeIdx=(player.sizeIdx+1)%player.SIZES.length;
  player.scale=player.SIZES[player.sizeIdx]/100;
  document.getElementById('sizeVal').textContent=player.SIZES[player.sizeIdx];
}

/* ====================== التلوين ====================== */
const paintSwatch=[];
function openPaint(){
  const panel=document.getElementById('paintPanel');
  const cont=document.getElementById('paintSwatches'); cont.innerHTML='';
  // عيّن لونـات من حول الشخصية
  const colors=new Set();
  const samples=[
    [0,0],[1.5,0],[-1.5,0],[0,1.5],[0,-1.5],[2.5,2.5],[-2.5,-2.5]
  ];
  samples.forEach(([ox,oz])=>{
    raycaster.set(new THREE.Vector3(player.pos.x+ox,5,player.pos.z+oz),new THREE.Vector3(0,-1,0));
    const hits=raycaster.intersectObjects(world.pickables,false);
    if(hits.length&&hits[0].object.material&&hits[0].object.material.color){
      colors.add(hits[0].object.material.color.getHex());
    }
  });
  paintSwatch.length=0;
  colors.forEach(c=>{
    paintSwatch.push(c);
    const sw=document.createElement('div'); sw.className='swatch';
    sw.style.background='#'+c.toString(16).padStart(6,'0');
    sw.addEventListener('pointerdown',()=>{ player.char.setColor(c); UI.msg('تم التلوين ✦','win',900); });
    cont.appendChild(sw);
  });
  panel.classList.remove('hidden');
}

/* ====================== الوضعيات ====================== */
function openPose(){
  const panel=document.getElementById('posePanel');
  const grid=document.getElementById('poseGrid'); grid.innerHTML='';
  POSE_LIST.forEach(p=>{
    const b=document.createElement('div'); b.className='pose-btn';
    b.innerHTML='<svg class="pose-ico" viewBox="0 0 40 40">'+poseSVG(p)+'</svg><span>'+POSES[p].name+'</span>';
    if(player.char.pose===p) b.classList.add('active');
    b.addEventListener('pointerdown',()=>{ player.char.setPose(p); grid.querySelectorAll('.pose-btn').forEach(x=>x.classList.remove('active')); b.classList.add('active'); setTimeout(UI.closePose,250); });
    grid.appendChild(b);
  });
  panel.classList.remove('hidden');
}
function poseSVG(p){
  const ink='stroke="#eaf2ff" stroke-width="2.4" fill="none" stroke-linecap="round"';
  const map={
    crouch:'<circle cx="20" cy="11" r="4"/><path d="M20 15 L20 24 M20 20 L13 26 M20 20 L27 26 M20 24 L14 34 M20 24 L26 34" '+ink+'/></g>',
    sit:'<circle cx="20" cy="11" r="4"/><path d="M20 15 L20 26 M20 18 L13 24 M20 18 L27 24 M20 26 L30 26 M30 26 L30 34" '+ink+'/></g>',
    fig8:'<circle cx="20" cy="9" r="3.5"/><path d="M20 12 L20 24 M20 14 L10 6 M20 14 L30 6 M20 24 L14 34 M20 24 L26 34" '+ink+'/></g>',
    fig7:'<circle cx="24" cy="11" r="4"/><path d="M24 15 L18 28 M24 15 L33 6 M18 28 L12 36 M18 28 L24 36" '+ink+'/></g>',
    fig6:'<circle cx="22" cy="14" r="4"/><path d="M22 18 C12 22 12 30 22 32 M22 18 L14 30 M22 24 L30 34" '+ink+'/></g>',
    circle:'<circle cx="20" cy="20" r="9"/><circle cx="20" cy="14" r="3" '+ink.replace('fill="none"','fill="#eaf2ff"')+'/></g>',
    prone:'<circle cx="9" cy="20" r="4"/><path d="M12 20 L34 20 M16 20 L11 28 M24 20 L19 28 M30 20 L26 30" '+ink+'/></g>'
  };
  return '<g>'+(map[p]||map.crouch);
}

/* ====================== الالتصاق بالأشياء ====================== */
function doCling(){
  // اقرب كائن ضمن نطاق: قرّب اللاعب إليه قليلاً وصغّر الحجم
  let best=null,bd=4;
  for(const box of world.colliders){
    const cx=(box.min.x+box.max.x)/2, cz=(box.min.z+box.max.z)/2;
    const d=Math.hypot(cx-player.pos.x,cz-player.pos.z);
    if(d<bd){bd=d;best={x:cx,z:cz,box};}
  }
  if(best){
    const dirx=player.pos.x-best.x, dirz=player.pos.z-best.z; const d=Math.hypot(dirx,dirz)||1;
    player.pos.x=best.x+dirx/d*( (best.box.max.x-best.box.min.x)/2 + 0.5);
    player.pos.z=best.z+dirz/d*( (best.box.max.z-best.box.min.z)/2 + 0.5);
    UI.msg('التصقت بالجسم','hide',800);
  } else UI.msg('لا يوجد جسم قريب','go',800);
}

/* ====================== إطلاق الباحث ====================== */
let ammo=0, maxAmmo=0;
const bullets=[];
function seekerShoot(){
  if(!player.isSeeker||Game.phase!=='seek') return;
  if(ammo<=0){ UI.msg('لا توجد طلقات!','go',1000); return; }
  ammo--; updateHUD();
  // طلقة كبيرة من أمام الكاميرا باتجاه النظر
  const origin=new THREE.Vector3(); camera.getWorldPosition(origin);
  const dir=new THREE.Vector3(); camera.getWorldDirection(dir);
  const start=origin.clone().add(dir.clone().multiplyScalar(1.2));
  const bullet=new THREE.Mesh(new THREE.SphereGeometry(0.5,12,12),new THREE.MeshStandardMaterial({color:0xffb300,emissive:0xff8800,emissiveIntensity:0.7}));
  bullet.position.copy(start);
  const light=new THREE.PointLight(0xffaa00,1.2,8); bullet.add(light);
  scene.add(bullet); bullet.userData.world=true;
  bullets.push({mesh:bullet,dir:dir.clone().multiplyScalar(60),life:2});
  // تحقق الإصابة فورياً (تصويب) من شعاع
  raycaster.set(origin,dir);
  const hiders=characters.filter(c=>c!==player.char&&!c.frozen);
  let hit=null,hd=999;
  hiders.forEach(h=>{
    const hp=h.group.position.clone(); hp.y+=1;
    // إسقاط على الشعاع + مسافة
    const toH=hp.clone().sub(origin); const proj=toH.dot(dir);
    if(proj<0||proj>40) return;
    const closest=origin.clone().add(dir.clone().multiplyScalar(proj));
    const dist=closest.distanceTo(hp);
    if(dist<0.9&&proj<hd){hd=proj;hit=h;}
  });
  if(hit){
    setTimeout(()=>{ if(hit&&!hit.frozen){ hit.freeze(); Game.onHiderFrozen(); } },180);
  }
}
function updateBullets(dt){
  for(let i=bullets.length-1;i>=0;i--){
    const b=bullets[i];
    b.mesh.position.addScaledVector(b.dir,dt);
    b.life-=dt;
    if(b.life<=0){ scene.remove(b.mesh); bullets.splice(i,1); }
  }
}

/* ====================== منطق اللعبة ====================== */
const Game={
  phase:'hide', // hide / seek / over
  hideLeft:0, seekLeft:0,
  bots:[], isPlayerSeeker:false,
  start(){
    UI.go('game');
    document.getElementById('hud').classList.remove('hidden');
    document.getElementById('hiderControls').classList.add('hidden');
    document.getElementById('seekerControls').classList.add('hidden');
    document.getElementById('hud-shots-wrap').classList.add('hidden');
    document.getElementById('hud-remain-wrap').classList.add('hidden');
    // إنشاء خريطتين: غرفة الانتظار تُبنى عند الحاجة
    buildMap(Settings.state.map);
    // تحديد الدور
    let seeker = Settings.state.role==='seeker'? true : Settings.state.role==='hidden'? false : Math.random()<0.5;
    this.isPlayerSeeker=seeker;
    // إنشاء الشخصيات
    characters.forEach(c=>scene.remove(c.group));
    characters=[];
    // اللاعب
    player.char=new Stickman(0xffffff);
    player.char.setLabel(Settings.state.name,'#7de4ff');
    scene.add(player.char.group); player.char.group.userData.world=true;
    characters.push(player.char);
    // الباحث يدخل غرفة انتظار مغلقة أثناء الاختباء
    seekerBot=null; removeWaitingRoom();
    if(seeker){ buildWaitingRoom(); world.bounded=false; player.reset(ROOM_POS.x,ROOM_POS.z,true); }
    else { world.bounded=true; player.reset(0,0,false); }
    // إعادة ضبط الكاميرا لزوايا ثابتة في بداية كل لعبة
    camCtrl.yaw=0; camCtrl.pitch=0.45;
    // بوتات
    const botColors=[0xffb74d,0x4dd0e1,0xba68c8,0xaed581,0xff8a65,0x9575cd,0x4db6ac];
    const n=Settings.state.players-1;
    for(let i=0;i<n;i++){
      const b=new Stickman(0xf0f0f0);
      b.setLabel('بوت'+(i+1),'#fff');
      b.group.position.set(rnd(-8,8),0,rnd(-8,8));
      scene.add(b.group); b.group.userData.world=true;
      characters.push(b);
    }
    // الذخيرة للباحث
    const hidersCount = seeker? n : 1; // عدد من سيختبئ من وجهة نظر الباحث
    const mult={easy:2.6,medium:2.0,hard:1.5,expert:1.2}[Settings.state.difficulty];
    maxAmmo=Math.max(2,Math.round(n*mult));
    ammo=maxAmmo;

    // إعداد الواجهة حسب الدور
    if(seeker){
      document.getElementById('seekerControls').classList.remove('hidden');
      player.char.setPose('stand');
      const aimBtn=document.querySelector('#seekerControls .b-aim'); if(aimBtn)aimBtn.classList.remove('active');
      player.aimMode=false;
    } else {
      document.getElementById('hiderControls').classList.remove('hidden');
      // إعادة ضبط أزرار المشي/الركض والحجم
      player.running=false;
      const wBtn=document.querySelector('#hiderControls .b-walk'), rBtn=document.querySelector('#hiderControls .b-run');
      if(wBtn)wBtn.classList.add('active'); if(rBtn)rBtn.classList.remove('active');
      document.getElementById('sizeVal').textContent='100';
      player.char.setPose('stand');
    }

    this.hideLeft=Settings.state.hideTime;
    this.seekLeft=Settings.state.seekTime;
    this.phase='hide';
    this.bots=characters.filter(c=>c!==player.char);

    updateHUD();
    UI.msg(seeker?'استعد! غادر بعد انتهاء وقت الاختباء':'اختبئ الآن!','hide',2500);
    // تلميح التحكم بالكاميرا
    const hint=document.getElementById('lookHint');
    if(hint){ hint.classList.remove('hidden'); hint.style.opacity='1'; clearTimeout(this._hintT); this._hintT=setTimeout(()=>hint.style.opacity='0',4500); }
    // إظهار HUD مناسب
    if(seeker){ document.getElementById('hud-remain-wrap').classList.remove('hidden'); document.getElementById('hud-shots-wrap').classList.remove('hidden'); }
    else { document.getElementById('hud-remain-wrap').classList.remove('hidden'); }
    if(!this._looping){ this._looping=true; requestAnimationFrame(this.loop.bind(this)); }
  },
  onHiderFrozen(){
    updateHUD();
    if(this.isPlayerSeeker){
      // الباحث لاعب: المختبئون هم البوتات
      if(this.bots.every(b=>b.frozen)){ this.end(true,'أصبت الجميع! فوز رائع 🎯'); }
      else if(ammo<=0){ this.end(false,'نفدت الذخيرة وبقي مختبئون'); }
    } else {
      // اللاعب مختبئ: إن جُمد هو يخسر
      if(player.char.frozen){ this.end(false,'أصابتك طلقة الباحث! 💥'); }
      else {
        // إن جُمد جميع المختبئين يفوز الباحث (اللاعب يخسر)
        const hiders=[player.char].concat(this.bots.filter(b=>b!==seekerBot));
        if(hiders.every(c=>c.frozen)) this.end(false,'تم القضاء على كل المختبئين');
      }
    }
  },
  end(win,text){
    this.phase='over';
    const winText = win? 'فوز! 🏆' : 'خسارة 💀';
    const detail = (player.isPlayerSeeker?
        (win?'أحسنت الإصابة يا '+Settings.state.name+'!':text)
      : (win? 'نجوت من الباحث حتى النهاية! 👏':text));
    UI.result(winText, detail, win);
  },
  quit(){
    this.phase='over';
    const hint=document.getElementById('lookHint'); if(hint) hint.classList.add('hidden');
    document.getElementById('hud').classList.add('hidden');
    document.getElementById('hiderControls').classList.add('hidden');
    document.getElementById('seekerControls').classList.add('hidden');
    UI.go('mainMenu');
  },
  loop(){
    if(this.phase==='over'){ this._looping=false; return; }
    const dt=Math.min(0.05,clock.getDelta());
    this.update(dt);
    renderer.render(scene,camera);
    requestAnimationFrame(this.loop.bind(this));
  },
  update(dt){
    // المؤقتات
    if(this.phase==='hide'){
      this.hideLeft-=dt;
      // الباحث في غرفة مغلقة أثناء الاختباء؟ نجعل الباحث ينتظر ثم يُدخل
      if(this.hideLeft<=0){
        this.hideLeft=0; this.phase='seek';
        if(this.isPlayerSeeker){
          // الخروج من غرفة الانتظار إلى الخريطة
          removeWaitingRoom(); world.bounded=true;
          player.pos.set(0,0,0); player.vel.set(0,0,0);
          camera.position.set(0,8,12); camera.lookAt(0,1.4,0); camCtrl.yaw=0;
          UI.msg('ابدأ البحث!','go',2200);
        } else {
          UI.msg('الباحث قادم! استمر في الاختباء','go',2200);
          spawnSeekerBot();
        }
      }
    } else if(this.phase==='seek'){
      this.seekLeft-=dt;
      if(this.seekLeft<=0){
        this.seekLeft=0;
        // انتهى وقت البحث
        if(this.isPlayerSeeker){
          const left=this.bots.filter(b=>!b.frozen).length;
          this.end(left===0, left===0? 'انتهى الوقت وأصبت الجميع':'انتهى الوقت وبقي مختبئون');
        } else {
          // المختبئ نجى
          if(!player.char.frozen) this.end(true,'نجوت حتى انتهاء الوقت!');
          else this.end(false,'تم تجميدك');
        }
        return;
      }
      // منطق الباحث البوت (إن وُجد)
      updateSeekerBot(dt);
    }

    // حركة اللاعب
    updatePlayer(dt);
    // حركة البوتات المختبئة
    updateBots(dt);
    // الطلقات
    updateBullets(dt);
    // الكاميرا
    updateCamera(dt);
    // المؤشرات
    updateHUD();
  }
};

/* ====================== تحديث اللاعب ====================== */
function updatePlayer(dt){
  if(!player.char) return;
  // إذا كان مجمداً (مختبئ أُصيب) لا يتحرك
  const frozen = player.char.frozen;
  // اتجاه من العصا (نسبة للكاميرا) — للأعلى = تقدّم
  let mx=joy.x, mz=-joy.y;
  let moving=false, speed=0;
  if(!frozen){
    const len=Math.hypot(mx,mz);
    if(len>0.12){
      moving=true;
      const base = player.isSeeker? 6 : (player.running?9:4.5);
      speed=base*Math.min(1,len);
      // اتجاه نسبي للكاميرا (yaw) — للأمام = -عنوان الكاميرا
      const cy=camCtrl.yaw;
      const forwardX=-Math.sin(cy), forwardZ=-Math.cos(cy);
      const rightX=-Math.cos(cy),  rightZ=Math.sin(cy);
      const dirX=forwardX*mz + rightX*mx;
      const dirZ=forwardZ*mz + rightZ*mx;
      const dl=Math.hypot(dirX,dirZ)||1;
      player.vel.x=(dirX/dl)*speed;
      player.vel.z=(dirZ/dl)*speed;
      player.facingYaw=Math.atan2(dirX,dirZ);
      player.char.group.rotation.y=player.facingYaw;
    } else { player.vel.x=0; player.vel.z=0; }
  } else { player.vel.x=0; player.vel.z=0; }

  // الجاذبية والقفز
  player.vel.y-=40*dt;
  // حركة وتصادم محور بمحور
  const radius=0.5*player.scale, height=2*player.scale;
  player.onGround = moveAndCollide(player.pos, player.vel, radius, height, dt);
  // تطبيق
  player.char.group.position.copy(player.pos);
  player.char.group.scale.setScalar(player.scale);
  // أنيميشن
  player.char.update(dt,moving&&!frozen,speed);
  // الوضعية الافتراضية للمختبئ واقف
  if(!moving&&!frozen&&player.char.pose!=='stand'&&!player.char._userPose){
    // يحافظ على وضعيته المختارة
  }
}

/* ====================== بوتات المختبئين ====================== */
function updateBots(dt){
  Game.bots.forEach((b,i)=>{
    if(b.isSeeker) return; // الباحث البوت يُدار من updateSeekerBot
    if(b.frozen){ b.update(dt,false,0); return; }
    // أثناء الاختباء: يتحرك قليلاً ثم يختار وضعية ويجمد نفسه (يستقر)
    if(Game.phase==='hide'){
      if(!b._hideT){ b._hideT=rnd(2,5); b._moving=true; b._tx=rnd(-world.bounds*0.8,world.bounds*0.8); b._tz=rnd(-world.bounds*0.8,world.bounds*0.8); }
      b._hideT-=dt;
      if(b._hideT>0&&b._moving){
        const dx=b._tx-b.group.position.x, dz=b._tz-b.group.position.z; const d=Math.hypot(dx,dz);
        if(d>0.6){
          const sp=4.5; const vel=new THREE.Vector3(dx/d*sp,0,dz/d*sp);
          moveAndCollide(b.group.position, vel, 0.5, 2, dt);
          b.group.rotation.y=Math.atan2(dx,dz); b.update(dt,true,sp);
        } else { b._moving=false; b.setPose(POSE_LIST[Math.floor(Math.random()*POSE_LIST.length)]); }
      } else { b.update(dt,false,0); }
    } else {
      // أثناء البحث: يبقى ساكناً في وضعيته (مختبئ). أحياناً يتحرك حسب الصعوبة
      const chance={easy:0,easy:0,medium:0.15,hard:0.3,expert:0.45}[Settings.state.difficulty]||0;
      if(!b._seekT){ b._seekT=rnd(3,7); }
      b._seekT-=dt;
      if(b._seekT<=0&&Math.random()<chance){
        b._seekT=rnd(4,9); b._tx=rnd(-world.bounds*0.7,world.bounds*0.7); b._tz=rnd(-world.bounds*0.7,world.bounds*0.7); b._moving=true; b.setPose('stand');
      }
      if(b._moving){
        const dx=b._tx-b.group.position.x, dz=b._tz-b.group.position.z; const d=Math.hypot(dx,dz);
        if(d>0.6){ const sp=4; const vel=new THREE.Vector3(dx/d*sp,0,dz/d*sp); moveAndCollide(b.group.position, vel, 0.5, 2, dt); b.group.rotation.y=Math.atan2(dx,dz); b.update(dt,true,sp); }
        else { b._moving=false; b.setPose(POSE_LIST[Math.floor(Math.random()*POSE_LIST.length)]); b.update(dt,false,0); }
      } else b.update(dt,false,0);
    }
  });
}

/* ====================== بوت الباحث (عندما اللاعب مختبئ) ====================== */
let seekerBot=null;
function spawnSeekerBot(){
  if(seekerBot) return;
  seekerBot=new Stickman(0xffffff);
  seekerBot.setLabel('الباحث','#ff5252');
  seekerBot.isSeeker=true;
  seekerBot.group.position.set(rnd(-world.bounds*0.6,world.bounds*0.6),0,rnd(-world.bounds*0.6,world.bounds*0.6));
  scene.add(seekerBot.group); seekerBot.group.userData.world=true;
  Game.bots.push(seekerBot);
  characters.push(seekerBot);
  seekerBot._seekAmmo=Math.round((Settings.state.players-1)*{easy:2.6,medium:2.0,hard:1.5,expert:1.2}[Settings.state.difficulty]);
  seekerBot._shotCD=2;
}
function updateSeekerBot(dt){
  if(!seekerBot) return;
  seekerBot._shotCD-=dt;
  // أقرب مختبئ حي = اللاعب + بقية البوتات غير المجمدة
  const targets=[player.char].concat(Game.bots.filter(c=>c!==seekerBot&&!c.frozen));
  let tgt=null,bd=1e9;
  targets.forEach(t=>{ const d=t.group.position.distanceTo(seekerBot.group.position); if(d<bd){bd=d;tgt=t;} });
  if(!tgt){ seekerBot.update(dt,false,0); return; }
  const dx=tgt.group.position.x-seekerBot.group.position.x, dz=tgt.group.position.z-seekerBot.group.position.z;
  const d=Math.hypot(dx,dz);
  // خط رؤية: شعاع بسيط (نتحقق عدم وجود عائق ضخم عبر تقدير المسافة فقط)
  const seeRange={easy:10,medium:14,hard:18,expert:24}[Settings.state.difficulty];
  const canSee = d<seeRange && lineOfSight(seekerBot.group.position,tgt.group.position);
  if(canSee && seekerBot._shotCD<=0 && seekerBot._seekAmmo>0){
    // إطلاق
    seekerBot._seekAmmo--; seekerBot._shotCD={easy:2.2,medium:1.6,hard:1.1,expert:0.7}[Settings.state.difficulty];
    fireBotBullet(seekerBot.group.position,tgt.group.position);
    // دقة
    const acc={easy:0.3,medium:0.5,hard:0.7,expert:0.9}[Settings.state.difficulty];
    // إصابة أخف على بُعد
    const distAcc=acc*(1-Math.min(0.5,d/seeRange*0.5));
    if(Math.random()<distAcc){
      setTimeout(()=>{ if(tgt&&!tgt.frozen){ tgt.freeze(); Game.onHiderFrozen(); } },250);
    }
  }
  // تحرك نحو الهدف (تطارد)
  if(d>1.2){
    const sp={easy:3.5,medium:4.5,hard:5.5,expert:6.5}[Settings.state.difficulty];
    const vel=new THREE.Vector3(dx/d*sp,0,dz/d*sp);
    moveAndCollide(seekerBot.group.position, vel, 0.5, 2, dt);
    seekerBot.group.rotation.y=Math.atan2(dx,dz);
    seekerBot.update(dt,true,sp);
  } else seekerBot.update(dt,false,0);
}
function lineOfSight(a,b){
  raycaster.set(a.clone().setY(1.2), b.clone().setY(1.2).sub(a.clone().setY(1.2)).normalize());
  const hits=raycaster.intersectObjects(world.collidersMeshes||[],true);
  return true; // مبسّط: نسمح بالرؤية لتجنب الجمود
}
function fireBotBullet(from,to){
  const bullet=new THREE.Mesh(new THREE.SphereGeometry(0.4,10,10),new THREE.MeshStandardMaterial({color:0xff5252,emissive:0xff0000,emissiveIntensity:0.6}));
  bullet.position.copy(from).add(new THREE.Vector3(0,1.4,0));
  const dir=to.clone().sub(bullet.position).normalize();
  scene.add(bullet); bullet.userData.world=true;
  bullets.push({mesh:bullet,dir:dir.multiplyScalar(40),life:1.5});
}

/* ====================== شريط الحالة ====================== */
function updateHUD(){
  document.getElementById('hud-name').textContent=Settings.state.name;
  document.getElementById('hud-role').textContent=player.isSeeker?'باحث':'مختبئ';
  let stage;
  if(Game.phase==='hide') stage='اختباء';
  else if(Game.phase==='seek') stage='بحث';
  else stage='انتهت';
  document.getElementById('hud-stage').textContent=stage;
  const t = Game.phase==='hide'? Game.hideLeft : Game.seekLeft;
  const m=Math.floor(t/60), s=Math.floor(t%60);
  document.getElementById('hud-time').textContent=(Game.phase==='over'?'--':(m+':'+String(s).padStart(2,'0')));
  const hiders = player.isSeeker ? Game.bots : [player.char].concat(Game.bots.filter(b=>b!==seekerBot));
  const remain = hiders.filter(h=>!h.frozen).length;
  if(player.isSeeker){
    document.getElementById('hud-shots').textContent=ammo;
    document.getElementById('hud-remain').textContent=remain;
  } else {
    document.getElementById('hud-remain').textContent=remain;
  }
}

/* ====================== الإقلاع (تحميل مرن للمكتبة + لا تعلّق أبداً) ====================== */
function setLoadStatus(msg){ const el=document.getElementById('loadStatus'); if(el) el.textContent=msg; }
function showFatal(msg){
  document.querySelector('#loadingScreen .loader p').textContent='⚠ تعذّر التشغيل';
  setLoadStatus(msg);
  document.getElementById('retryBtn').classList.remove('hidden');
}
function boot(){
  setLoadStatus('جاري التهيئة...');
  try{
    initEngine(); initJoystick(); initButtons(); initLook(); Settings.init();
    const ch=document.createElement('div'); ch.id='crosshair'; ch.className='hidden';
    document.getElementById('game').appendChild(ch);
    setTimeout(()=>UI.go('mainMenu'),500);
  }catch(e){
    console.error('init error',e);
    showFatal('خطأ في التهيئة: '+(e.message||e)+' — اضغط إعادة المحاولة.');
  }
}
function ensureThree(cb){
  if(typeof THREE!=='undefined'){ cb(true); return; }
  setLoadStatus('تحميل مكتبة الرسوميات...');
  let done=false;
  const finish=ok=>{ if(!done){ done=true; cb(ok); } };
  const inject=src=>{ const s=document.createElement('script'); s.src=src;
    s.onload=()=>finish(typeof THREE!=='undefined'); s.onerror=()=>{}; document.head.appendChild(s); };
  inject('https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js');
  inject('three.min.js');
  setTimeout(()=>{ if(!done) finish(typeof THREE!=='undefined'); }, 6000);
}
window.addEventListener('load',()=>{
  ensureThree(ok=>{
    if(ok) boot();
    else showFatal('تعذّر تحميل مكتبة الرسوميات. تحقق من اتصالك بالإنترنت ثم اضغط إعادة المحاولة.');
  });
});
