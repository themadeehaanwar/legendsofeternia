import * as T from 'three';
import {Water} from 'three/addons/objects/Water.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {RGBELoader} from 'three/addons/loaders/RGBELoader.js';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {ShaderPass} from 'three/addons/postprocessing/ShaderPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
const $=id=>document.getElementById(id);
let seed=23;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),lerp=(a,b,t)=>a+(b-a)*t,sm=(a,b,v)=>{const t=clamp((v-a)/(b-a),0,1);return t*t*(3-2*t)};
const V=(x,y,z)=>new T.Vector3(x,y,z);
let HI=false;try{HI=localStorage.getItem('eternia-q')==='beautiful'}catch(e){}
const R=new T.WebGLRenderer({antialias:HI,powerPreference:'high-performance'});
R.setPixelRatio(Math.min(devicePixelRatio,HI?2:1.35));R.toneMapping=T.ACESFilmicToneMapping;R.toneMappingExposure=1.1;R.shadowMap.enabled=HI;R.shadowMap.type=T.PCFSoftShadowMap;R.shadowMap.autoUpdate=false;
document.body.prepend(R.domElement);
const cam=new T.PerspectiveCamera(70,1,.1,5000);

// ---------- loading: textures, models, skies ----------
const manager=new T.LoadingManager();
manager.onProgress=(u,a,b)=>{$('load').textContent=`Conjuring… ${a} of ${b}`};
const texL=new T.TextureLoader(manager),gltfL=new GLTFLoader(manager),hdrL=new RGBELoader(manager);
const texCache={},modelCache={};const pending=[];
function ptex(id,kind,rep=1){const key=id+kind+rep;if(texCache[key])return texCache[key];
  let t;pending.push(new Promise(res=>{t=texL.load(`assets/t/${id}_${kind}.jpg`,res,undefined,res)}));
  t.wrapS=t.wrapT=T.RepeatWrapping;t.repeat.set(rep,rep);t.anisotropy=HI?8:2;if(kind==='diff')t.colorSpace=T.SRGBColorSpace;return texCache[key]=t}
const pbr=(id,o={},rep=1)=>new T.MeshStandardMaterial({map:ptex(id,'diff',rep),normalMap:ptex(id,'nor_gl',rep),roughness:.9,...o});
function model(name){return modelCache[name]??=new Promise(res=>gltfL.load(`assets/m/${name}.glb`,g=>{g.scene.updateMatrixWorld(true);res(g.scene)},undefined,()=>res(new T.Group())))}
// place a single copy, scaled so its largest side equals size, standing on y
function place(scene,name,x,y,z,size,ry=0,fn){pending.push(model(name).then(src=>{const m=src.clone(true),b=new T.Box3().setFromObject(m),s=b.getSize(V(0,0,0)),k=size/(Math.max(s.x,s.y,s.z)||1);
  const g=new T.Group();m.position.set(-(b.min.x+b.max.x)/2,-b.min.y,-(b.min.z+b.max.z)/2);g.add(m);g.scale.setScalar(k);g.position.set(x,y,z);g.rotation.y=ry;m.traverse(o=>{if(o.isMesh){o.castShadow=o.receiveShadow=true;o.userData.model=1}});scene.add(g);fn&&fn(g)}))}
// many copies of one model: list = [x,y,z,size,ry]
function scatter(scene,name,list,tint){if(!HI&&/fern|flower|periwinkle|shrub/.test(name))list=list.filter((a,i)=>i%2===0);pending.push(model(name).then(src=>{const b=new T.Box3().setFromObject(src),s=b.getSize(V(0,0,0)),max=Math.max(s.x,s.y,s.z)||1,
  base=new T.Matrix4().makeTranslation(-(b.min.x+b.max.x)/2,-b.min.y,-(b.min.z+b.max.z)/2),O=new T.Object3D(),mx=new T.Matrix4();
  src.traverse(o=>{if(!o.isMesh)return;const mat=o.material.clone();if(tint)mat.color.multiply(new T.Color(tint));if(mat.transparent){mat.transparent=false;mat.alphaTest=.4}
    const im=new T.InstancedMesh(o.geometry,mat,list.length);list.forEach(([x,y,z,size,ry],i)=>{O.position.set(x,y,z);O.rotation.set(0,ry,0);O.scale.setScalar(size/max);O.updateMatrix();
      mx.copy(O.matrix).multiply(base).multiply(o.matrixWorld);im.setMatrixAt(i,mx)});im.receiveShadow=true;im.userData.model=1;if(/fern|shrub|flower|periwinkle|shell/.test(name))im.userData.ghost=1;im.computeBoundingSphere();scene.add(im)})}))}
const pm=new T.PMREMGenerator(R);
function skyEnv(scene,id,show,intensity=1){pending.push(new Promise(res=>hdrL.load('assets/sky.hdr',t=>{t.mapping=T.EquirectangularReflectionMapping;scene.environment=pm.fromEquirectangular(t).texture;res()},undefined,res)))}

// ---------- shared little things ----------
function canvasTex(w,h,draw){const c=document.createElement('canvas');c.width=w;c.height=h;draw(c.getContext('2d'),w,h);const x=new T.CanvasTexture(c);x.colorSpace=T.SRGBColorSpace;x.anisotropy=8;return x}
const softT=canvasTex(64,64,g=>{const r=g.createRadialGradient(32,32,0,32,32,32);r.addColorStop(0,'#fff');r.addColorStop(.25,'#fffa');r.addColorStop(1,'#fff0');g.fillStyle=r;g.fillRect(0,0,64,64)});
const PX={value:600},UT={value:0};
// additive glowing points. mode: 0 steady lamp, 1 wandering firefly, 2 rising bubble
function points(scene,pos,col,size,mode=0){const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setAttribute('color',new T.Float32BufferAttribute(col,3));g.setAttribute('s',new T.Float32BufferAttribute(size,1));
  const move=['float f=.9+.1*sin(t*6.+position.x*3.);','q+=vec3(sin(t*.4+position.z),sin(t*.7+position.x*2.)*.7,cos(t*.33+position.x));float f=max(0.,sin(t*1.6+position.x*7.))+.25;','q.y=mod(position.y+t*(.3+fract(position.x)*.5),14.);q.x+=sin(t+position.y)*.2;float f=.8;'][mode];
  const m=new T.ShaderMaterial({uniforms:{t:UT,px:PX},transparent:true,depthWrite:false,blending:T.AdditiveBlending,vertexColors:true,
   vertexShader:`attribute float s;uniform float t,px;varying vec3 c;void main(){vec3 q=position;${move}vec4 m=modelViewMatrix*vec4(q,1.);gl_Position=projectionMatrix*m;gl_PointSize=clamp(s*f*px/-m.z,1.,150.);c=color*f*.6;}`,
   fragmentShader:'varying vec3 c;void main(){float d=length(gl_PointCoord-.5)*2.;gl_FragColor=vec4(c*(pow(max(1.-d,0.),3.)*.9+smoothstep(.2,0.,d)),1.);}'});
  const o=new T.Points(g,m);o.frustumCulled=false;scene.add(o);return o}
function sprite(col,s,op=1){const m=new T.Sprite(new T.SpriteMaterial({map:softT,color:col,transparent:true,opacity:op,depthWrite:false,blending:T.AdditiveBlending}));m.scale.set(s,s,1);return m}
const std=o=>new T.MeshStandardMaterial({roughness:.8,...o});
const mesh=(p,g,m,x=0,y=0,z=0)=>{const o=new T.Mesh(g,m);o.position.set(x,y,z);o.castShadow=true;p.add(o);return o};
function moonLight(scene,col,int,x,y,z,cx,cz,size){const l=new T.DirectionalLight(col,int);l.position.set(cx+x,y,cz+z);l.target.position.set(cx,0,cz);l.castShadow=true;l.shadow.mapSize.set(2048,2048);l.shadow.bias=-.0008;l.shadow.normalBias=.08;
  Object.assign(l.shadow.camera,{left:-size,right:size,top:size,bottom:-size,near:5,far:450});scene.add(l,l.target)}
function water(scene,opt){const wn=texL.load('assets/t/water.jpg');wn.wrapS=wn.wrapT=T.RepeatWrapping;
  if(!HI){const size=opt.w||3000;wn.repeat.set(size/14,size/14);const m=new T.Mesh(new T.PlaneGeometry(size,size),new T.MeshStandardMaterial({color:opt.w?0x1d4c55:0x25366e,metalness:.85,roughness:.22,normalMap:wn,normalScale:new T.Vector2(.5,.5)}));
    m.rotation.x=-Math.PI/2;m.material.uniforms={time:{value:0}};m.onBeforeRender=()=>{wn.offset.x=m.material.uniforms.time.value*.03;wn.offset.y=wn.offset.x*.6};m.userData.ghost=1;scene.add(m);return m}
  const w=new Water(new T.PlaneGeometry(opt.w||3000,opt.w||3000),{textureWidth:512,textureHeight:512,waterNormals:wn,sunDirection:opt.sun,sunColor:opt.sunColor,waterColor:opt.color,distortionScale:opt.dist||1.6,fog:true});
  w.material.fragmentShader=w.material.fragmentShader.replace('vec3( 0.1 )','vec3( 0.002, 0.006, 0.018 )').replace('reflectionSample * 0.9','reflectionSample * 0.8');w.rotation.x=-Math.PI/2;w.material.uniforms.size.value=opt.size||2.2;scene.add(w);return w}

function buildHarbour(){seed=23;const scene=new T.Scene();scene.fog=new T.FogExp2(0x1b2148,.0042);const MOON=V(.12,.36,-1).normalize(),U={t:{value:0},moon:{value:MOON}};
// ---------- sky ----------
const skyM=new T.ShaderMaterial({uniforms:U,side:T.BackSide,depthWrite:false,fog:false,
vertexShader:'varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
fragmentShader:`uniform vec3 moon;uniform float t;varying vec3 p;
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<6;i++){v+=a*n(p);p=mat2(1.6,1.2,-1.2,1.6)*p;a*=.5;}return v;}
float stars(vec2 q,float th){vec2 i=floor(q),f=fract(q)-.5;float r=h(i);vec2 o=vec2(h(i+3.1),h(i+7.7))-.5;return step(th,r)*smoothstep(.17,0.,length(f-o*.6))*(.6+.4*sin(t*2.+r*90.));}
void main(){vec3 d=normalize(p);float y=max(d.y,0.);
 vec3 c=mix(vec3(.052,.060,.15),vec3(.006,.008,.032),pow(y,.45));
 float m=max(dot(d,moon),0.);c+=vec3(.035,.045,.12)*pow(m,9.)+vec3(.10,.12,.27)*pow(m,110.);
 vec2 s=vec2(atan(d.x,-d.z),asin(d.y));float up=smoothstep(.05,.22,d.y);
 c+=up*vec3(.85,.9,1.)*(stars(s*95.,.91)*.7+stars(s*220.,.9)*.3+stars(s*38.,.972)*2.);
 vec2 q=vec2(atan(d.x,-d.z)*2.4,d.y*8.);
 float warp=fbm(q*1.7+t*.004);
 float cn=fbm(q*vec2(.9,1.5)+vec2(t*.006,0.)+warp*1.4);
 float cl=smoothstep(.5,.74,cn+.14*(1.-smoothstep(.02,.22,d.y)))*(1.-smoothstep(.2,.5,d.y))*smoothstep(-.02,.04,d.y);
 float lit=clamp((cn-fbm(q*vec2(.9,1.5)+vec2(t*.006,-.3)+warp*1.4))*3.2+.3,0.,1.);
 c=mix(c,vec3(.022,.022,.058)+vec3(.27,.22,.40)*lit*(.3+1.2*pow(m,7.)),cl*.95);
 vec3 r=normalize(cross(moon,vec3(0,1,0))),u=cross(r,moon);vec2 mp=vec2(dot(d,r),dot(d,u))/.058;float l=length(mp);
 if(l<1.&&dot(d,moon)>0.){float maria=smoothstep(.44,.66,fbm(mp*2.2+3.));float cr=fbm(mp*11.);
  vec3 mc=mix(vec3(1.3,1.28,1.3),vec3(.52,.53,.64),maria)*(.72+.55*cr)*(.6+.4*sqrt(1.-l*l));c=mix(c,mc,smoothstep(1.,.96,l));}
 c+=vec3(.45,.5,.85)*exp(-max(l-1.,0.)*3.)*.16*step(1.,l);
 gl_FragColor=vec4(c,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`});
const sky=new T.Mesh(new T.SphereGeometry(3000,48,32),skyM);scene.add(sky);

const windowT=canvasTex(128,192,g=>{const gr=g.createRadialGradient(64,120,10,64,100,130);gr.addColorStop(0,'#fff0bd');gr.addColorStop(.45,'#ffb545');gr.addColorStop(1,'#a8500f');g.fillStyle=gr;g.fillRect(0,0,128,192);
  g.fillStyle='rgba(60,20,5,.55)';g.fillRect(0,0,22,192);g.fillRect(106,0,22,192);g.strokeStyle='#22120a';g.lineWidth=5;
  for(let i=-6;i<10;i++){g.beginPath();g.moveTo(i*32,0);g.lineTo(i*32+128,192);g.moveTo(i*32+128,0);g.lineTo(i*32,192);g.stroke()}g.lineWidth=12;g.strokeRect(0,0,128,192);g.fillStyle='#22120a';g.fillRect(60,0,8,192);g.fillRect(0,70,128,8)});
windowT.wrapS=windowT.wrapT=T.ClampToEdgeWrapping;
const M={stone:pbr('mossy_cobblestone',{color:0x7c89b4}),cobble:pbr('cobblestone_floor_08',{color:0x646c8c,roughness:.5,metalness:.18}),roof:pbr('roof_slates_02',{color:0x46527e,roughness:.6}),plank:pbr('old_planks_02'),
  plaster:pbr('worn_mossy_plasterwall',{color:0xf0e2c8}),timber:pbr('bark_brown_02',{color:0x8a6a50}),rock:pbr('rock_face_03',{color:0xaab0c4}),iron:std({color:0x0d0d12,metalness:.8,roughness:.4}),
  pine:std({color:0x14281f,roughness:1,flatShading:true}),white:pbr('worn_mossy_plasterwall',{color:0xe6e9ff,emissive:0x2a2c44}),red:std({color:0x6e2420}),
  win:new T.MeshBasicMaterial({map:windowT,color:new T.Color(1.55,1.4,1.25)}),dark:std({color:0x10141f,roughness:.2,metalness:.6}),lamp:new T.MeshBasicMaterial({color:new T.Color(5,3,1.2)})};
const bins={};for(const k in M)bins[k]=[];
const SCALE={stone:3.2,cobble:2.6,roof:3,plank:2.2,plaster:3.5,timber:1.5,rock:9,white:4};
const mtx=new T.Matrix4(),eu=new T.Euler(),qt=new T.Quaternion(),one=V(1,1,1);
// place geometry into a material bin; world-space texture coordinates
function put(mat,geo,x=0,y=0,z=0,ry=0,rx=0,rz=0,parent){
  if(geo.index)geo=geo.toNonIndexed();
  geo.applyMatrix4(mtx.compose(V(x,y,z),qt.setFromEuler(eu.set(rx,ry,rz,'YXZ')),one));
  if(parent)geo.applyMatrix4(parent);
  const s=SCALE[mat];if(s){const p=geo.attributes.position,n=geo.attributes.normal,u=geo.attributes.uv;for(let i=0;i<p.count;i++){const ax=Math.abs(n.getX(i)),ay=Math.abs(n.getY(i)),az=Math.abs(n.getZ(i));
    if(ay>=ax&&ay>=az)u.setXY(i,p.getX(i)/s,p.getZ(i)/s);else if(ax>az)u.setXY(i,p.getZ(i)/s,p.getY(i)/s);else u.setXY(i,p.getX(i)/s,p.getY(i)/s)}}
  bins[mat].push(geo)}
const B=(mat,w,h,d,x,y,z,ry,rx,rz,pm)=>put(mat,new T.BoxGeometry(w,h,d),x,y,z,ry,rx,rz,pm);
const C=(mat,a,b,h,x,y,z,n=12,pm,rx,rz)=>put(mat,new T.CylinderGeometry(a,b,h,n),x,y,z,0,rx,rz,pm);

const glowP=[],glowC=[],glowS=[],lamps=[];
const glow=(x,y,z,s,col=0xffa84a)=>{const c=new T.Color(col);glowP.push(x,y,z);glowC.push(c.r,c.g,c.b);glowS.push(s)};
function lantern(x,y,z){C('iron',.05,.07,y>0?2.6:1,x,y+1.3,z,6);B('iron',.34,.07,.34,x,y+2.62,z);B('lamp',.2,.3,.2,x,y+2.86,z);B('iron',.36,.08,.36,x,y+3.06,z);put('iron',new T.ConeGeometry(.24,.22,4),x,y+3.2,z,Math.PI/4);
  for(const a of [-.13,.13])for(const b of [-.13,.13])B('iron',.025,.4,.025,x+a,y+2.85,z+b);glow(x,y+2.86,z,2.4);lamps.push(V(x,y+2.9,z))}

// ---------- walkable areas ----------
const walk=[];const area=(x0,x1,z0,z1,y0,y1,ax)=>walk.push({x0,x1,z0,z1,y0,y1:y1??y0,ax});
function heightAt(x,z,cur){let best=null;for(const a of walk){if(x<a.x0||x>a.x1||z<a.z0||z>a.z1)continue;
  const k=a.ax==='x'?(x-a.x0)/(a.x1-a.x0):a.ax==='z'?(z-a.z0)/(a.z1-a.z0):0,y=lerp(a.y0,a.y1,k);if(Math.abs(y-cur)<1&&(best===null||y>best))best=y}return best}
// railing along a line
function rail(x0,z0,x1,z1,y){const dx=x1-x0,dz=z1-z0,l=Math.hypot(dx,dz),a=Math.atan2(dx,dz);
  B('iron',.08,.08,l,(x0+x1)/2,y+1.05,(z0+z1)/2,a);B('iron',.05,.05,l,(x0+x1)/2,y+.2,(z0+z1)/2,a);
  for(let d=0;d<=l;d+=.3)C('iron',.022,.022,1.05,x0+dx*d/l,y+.52,z0+dz*d/l,5);
  for(let d=.9;d<l;d+=1.8)put('iron',new T.TorusGeometry(.24,.025,5,16,5),x0+dx*d/l,y+.62,z0+dz*d/l,a+Math.PI/2);
  for(let d=0;d<=l;d+=3.6){C('iron',.06,.07,1.25,x0+dx*d/l,y+.62,z0+dz*d/l,8);put('iron',new T.SphereGeometry(.1,8,6),x0+dx*d/l,y+1.3,z0+dz*d/l)}}

// ---------- start: gatehouse + terrace ----------
const TY=10;
B('cobble',12.4,1,10.4,0,TY-.5,5);B('stone',12.4,12,10.4,0,TY-7,5);area(-5.6,5.6,.6,10,TY);
area(-2.6,2.6,10,17,TY);B('cobble',6,1,8,0,TY-.5,14);B('stone',7,12,8,0,TY-7,14);
for(const s of [-1,1]){B('stone',.8,5,8,s*3.3,TY+2.5,14);B('stone',1.9,4.6,.9,s*2.3,TY+2.3,10);B('stone',.7,1,.7,s*5.9,TY+.5,.5)}
B('stone',7.4,.6,8.4,0,TY+5.1,14);B('stone',6.6,5,.8,0,TY+2.5,18);B('stone',2.7,1.2,.9,0,TY+4,10);
for(let i=0;i<=10;i++){const a=i/10*Math.PI;B('stone',.4,.4,1,-Math.cos(a)*1.5,TY+2.3+Math.sin(a)*1.3,10,0,0,Math.PI/2-a)}
for(const [x,z] of [[-2.8,11],[2.8,11],[-2.8,16],[2.8,16]]){B('iron',.3,.05,.05,x,TY+2.9,z);B('lamp',.14,.24,.14,x*.93,TY+2.7,z);B('iron',.24,.05,.24,x*.93,TY+2.86,z);glow(x*.93,TY+2.7,z,1.2);lamps.push(V(x*.86,TY+2.7,z))}
rail(-1.6,.6,5.8,.6,TY);rail(5.8,.6,5.8,10,TY);rail(-5.8,.6,-5.8,10,TY);lantern(5.2,TY-.1,1.4);lantern(-1.2,TY-.1,1.4);
// stairs down to the quay
{const n=42,len=22;for(let i=0;i<n;i++){const y=TY-(i+1)*(TY-1.6)/n,z=.6-(i+.5)*len/n;B('stone',4.4,y+4,len/n+.04,-3.8,y/2-2,z)}
 area(-5.8,-1.8,-22,1.2,1.6,TY,'z');}

// ---------- quay ----------
B('cobble',14,.5,130,-9,1.35,-86);B('stone',14.6,6,130,-9,-1.9,-86);area(-16,-2.4,-150,-22,1.6);
for(let z=-23;z>-150;z-=1.2)B('stone',.7,.45,1.05,-2.2,1.75,z,rnd()*.08);
for(let z=-30;z>-150;z-=14){lantern(-3.2,1.6,z);if(z<-40)lantern(-15.4,1.6,z-6)}
// ---------- houses (front faces +z in local space) ----------
function house(x,y,z,ry,w,d,floors){
  const pm=new T.Matrix4().compose(V(x,y,z),qt.setFromEuler(eu.set(0,ry,0)),one).clone();
  const P=(m,W,H,D,X,Y,Z,rz=0,rx=0)=>B(m,W,H,D,X,Y,Z,0,rx,rz,pm);
  P('stone',w,5.6,d,0,2.8,0);
  const gw=(X,Y,Z,side,ww,hh,lit)=>{const g=new T.PlaneGeometry(ww,hh);put(lit?'win':'dark',g,X,Y,Z,side,0,0,pm);
    const c=Math.cos(side),s=Math.sin(side),f=(u,v,W,H)=>B('timber',W,H,.16,X+c*u+s*.05,Y+v,Z-s*u+c*.05,side,0,0,pm);
    f(0,hh/2+.06,ww+.3,.13);f(0,-hh/2-.08,ww+.4,.16);f(-ww/2-.06,0,.12,hh);f(ww/2+.06,0,.12,hh)};
  // ground floor door + windows
  P('timber',1.3,2.3,.14,-w*.2,4.15,d/2);P('plank',1,2,.18,-w*.2,4.02,d/2+.02);P('stone',1.7,.25,.7,-w*.2,3.1,d/2+.3);
  gw(w*.22,4.4,d/2+.02,0,1.3,1.3,rnd()<.85);
  let top=5.6;
  for(let f=0;f<floors;f++){const o=.3*(f+1),W=w+o,D=d+o,H=2.7;P('plaster',W,H,D,0,top+H/2,0);
    for(const Y of [top+.08,top+H-.06])P('timber',W+.14,.22,D+.14,0,Y,0);
    for(const sx of [-1,1])for(const sz of [-1,1])P('timber',.24,H,.24,sx*W/2,top+H/2,sz*D/2);
    const n=Math.max(2,Math.round(W/2.2));for(let i=0;i<=n;i++){const X=-W/2+W*i/n;P('timber',.15,H,.1,X,top+H/2,D/2+.03)}
    for(let i=0;i<n;i++){const X=-W/2+W*(i+.5)/n;if((i+f)%2===0&&rnd()<.85)gw(X,top+1.45,D/2+.04,0,Math.min(1.1,W/n-.4),1.35,rnd()<.82);
      else{P('timber',.12,Math.hypot(W/n,H)-.2,.08,X,top+H/2,D/2+.03,(i%2?1:-1)*Math.atan2(W/n,H))}}
    for(const sx of [-1,1]){const side=sx*Math.PI/2;if(rnd()<.8)gw(sx*(W/2+.02),top+1.45,(rnd()-.5)*D*.4,side,1,1.25,rnd()<.7);
      P('timber',.1,H,.15,sx*(W/2+.02),top+H/2,D*.3);P('timber',.1,H,.15,sx*(W/2+.02),top+H/2,-D*.3)}
    top+=H}
  // steep gable roof, ridge front to back
  const W=w+.3*floors,D=d+.3*floors,rh=W*.68+rnd(),half=W/2+.45,sl=Math.hypot(half,rh),an=Math.atan2(rh,half);
  const tri=new T.Shape();tri.moveTo(-W/2,0);tri.lineTo(W/2,0);tri.lineTo(0,rh*(W/2)/half);
  put('plaster',new T.ExtrudeGeometry(tri,{depth:D,bevelEnabled:false}),0,top,-D/2,0,0,0,pm);
  for(const sx of [-1,1]){P('roof',sl,.2,D+.9,sx*half/2,top+rh/2+.05,0,-sx*an);P('timber',sl,.2,.16,sx*half/2,top+rh/2-.1,D/2+.4,-sx*an);P('timber',sl,.14,.12,sx*(W/2)/2,top+rh*.43,D/2+.04,-sx*Math.atan2(rh,half))}
  P('timber',.24,.24,D+1,0,top+rh+.12,0);P('timber',.16,rh*.8,.1,0,top+rh*.4,D/2+.05);P('timber',W*.55,.16,.1,0,top+rh*.34,D/2+.05);
  gw(0,top+rh*.14+.3,D/2+.1,0,.8,.9,rnd()<.75);
  const cx=(rnd()<.5?-1:1)*W*.25;P('stone',.8,rh,.8,cx,top+rh*.75,-D*.2);P('stone',1,.2,1,cx,top+rh*1.27,-D*.2);
  // door lantern
  const lp=V(-w*.2+1,4.7,d/2+.3).applyMatrix4(pm);B('lamp',.18,.28,.18,lp.x,lp.y,lp.z);B('iron',.28,.06,.28,lp.x,lp.y+.18,lp.z);glow(lp.x,lp.y,lp.z,1.8);lamps.push(lp)}
// front row facing the water (+x)
for(let z=-30;z>-148;){const w=6+rnd()*3;if(!(z-w/2<-95&&z+w/2>-109))house(-20-rnd(),-1.4,z,Math.PI/2+(rnd()-.5)*.14,w,7,rnd()<.4?2:1);z-=w+1.6}
// back rows higher on the hill
for(let row=1;row<4;row++)for(let z=-26-row*3;z>-150;z-=9.5+rnd()*3){const x=-20-row*11-rnd()*3;if(z<-90&&z>-115&&row<4)continue;if(row>1&&z<-95)continue;
  const y=-1.4+row*3.4;B('rock',11,y+8,11,x,y/2-3,z,rnd()*.3);house(x,y,z,Math.PI/2+(rnd()-.5)*.5,5.5+rnd()*2.5,6,rnd()<.3?2:1)}
for(const [x,z,r] of [[-12,-160,0],[-23,-158,.3],[-34,-156,-.2]]){B('rock',11,8,11,x,-3,z);house(x,-1.4,z,r,7,6,1)}

// ---------- docks ----------
for(const [z,x1] of [[-40,15],[-72,20],[-124,13]]){area(-3.2,x1-.4,z-1.4,z+1.4,1.45);
  B('plank',x1+2.6,.18,3.2,(x1-2.6)/2,1.36,z);for(let x=-1;x<=x1;x+=.62)B('timber',.04,.02,3.2,x,1.46,z);
  for(let x=0;x<=x1;x+=3.2)for(const s of [-1.6,1.6]){C('timber',.16,.18,4.4,x,.1,z+s,8);C('timber',.2,.2,.12,x,2.35,z+s,8)}
  lantern(x1-.8,.6,z-1.4);lantern(x1*.45,.6,z+1.4)}

// ---------- bridge to the lighthouse ----------
const bridge=(x0,x1,z0,z1)=>{const lx=x1-x0,lz=z1-z0;B('cobble',lx,.5,lz,(x0+x1)/2,1.35,(z0+z1)/2)};
bridge(-12,-6,-176,-150);bridge(-12,60,-182,-176);area(-11.6,-6.4,-181,-149,1.6);area(-11.6,60,-181.5,-176.5,1.6);
for(let x=-4;x<58;x+=8){B('stone',2,5,6,x,-1.4,-179);for(const s of [-181.8,-176.2]){const t=new T.TorusGeometry(3.1,.45,6,16,Math.PI);put('stone',t,x+4,-1.9,s)}}
rail(-5.8,-176.3,58,-176.3,1.6);rail(-12,-181.8,58,-181.8,1.6);for(let x=2;x<58;x+=14)lantern(x,1.6,-181.4);

// ---------- rocks, cliffs, pines ----------
function rockGeo(r,hh,det=4){const g=new T.IcosahedronGeometry(1,det),p=g.attributes.position,a=rnd()*9;
  for(let i=0;i<p.count;i++){const x=p.getX(i),y=p.getY(i),z=p.getZ(i),k=1+.22*Math.sin(x*3.1+a)*Math.sin(y*3.7)*Math.sin(z*2.9+a)+.14*Math.sin(x*7+y*5+a)+.1*Math.sin(z*13-y*11+x*9)+.06*Math.sin(x*23+z*19);p.setXYZ(i,x*k*r,Math.sign(y)*Math.pow(Math.abs(y),.6)*k*hh,z*k*r)}
  g.computeVertexNormals();return g}
const rock=(x,y,z,r,hh,d)=>put('rock',rockGeo(r,hh,d),x,y,z,rnd()*6);
const pines=[];const pine=(x,y,z,s)=>pines.push([x,y,z,s]);
for(let i=0;i<120;i++){const z=-24-rnd()*130;rock(-1.8-rnd()*.6,-.3,z,.5+rnd()*.7,.5+rnd()*.5,2)}
// castle hill
const CY=22,CXc=-62,CZ=-112;
rock(-76,4,-118,19,26);rock(-70,-2,-140,15,28);rock(-78,2,-96,14,19);rock(-60,-6,-138,9,20);rock(-96,6,-125,24,34);
B('stone',26,30,32,CXc,CY-15.5,CZ);B('cobble',26,.6,32,CXc,CY-.3,CZ);area(-58.8,-48,CZ-13,CZ+14,CY);
// ramp up to the gate
{const x0=-49,x1=-15,n=60;for(let i=0;i<n;i++){const x=x1-(i+.5)*(x1-x0)/n,y=1.6+(i+.5)*(CY-1.6)/n;B('stone',(x1-x0)/n+.03,y+3,5,x,y/2-1.5,-102)}
 area(x0,x1,-104.2,-99.8,1.6,CY,'x')&&0;walk[walk.length-1].y0=CY;walk[walk.length-1].y1=1.6;
 for(let i=0;i<=10;i++){const x=x1-i*3.5,y=1.6+i*(CY-1.6)/10;lantern(x,y-.2,i%2?-104.4:-99.6)}
 for(const z of [-104.6,-99.4])for(let i=0;i<30;i++){const x=x1-(i+.5)*35/30,y=1.6+(i+.5)*(CY-1.6)/30;B('stone',.8,.8,.35,x,y+.5,z)}}
// castle
function cren(x0,z0,x1,z1,y){const l=Math.hypot(x1-x0,z1-z0),a=Math.atan2(x1-x0,z1-z0);for(let d=.5;d<l;d+=1.5)B('stone',1,.9,.8,x0+(x1-x0)*d/l,y,z0+(z1-z0)*d/l,a)}
function castleWin(x,y,z,ry){put(rnd()<.6?'win':'dark',new T.PlaneGeometry(.7,1.4),x,y,z,ry);const t=new T.CircleGeometry(.35,10,0,Math.PI);put(bins.win&&rnd()<.6?'win':'dark',t,x,y+.7,z,ry)}
function tower(x,y,z,r,h){C('stone',r,r*1.12,h,x,y+h/2,z,20);C('stone',r*1.2,r*1.02,1,x,y+h+.3,z,20);
  for(let i=0;i<10;i++){const a=i/10*6.283;B('stone',.7,.8,.5,x+Math.sin(a)*r*1.15,y+h+1.1,z+Math.cos(a)*r*1.15,a)}
  put('roof',new T.ConeGeometry(r*1.18,r*3.2,20),x,y+h+1+r*1.6,z);C('iron',.06,.06,2,x,y+h+1+r*3.4,z,5);B('red',1.2,.6,.04,x+.65,y+h+1.6+r*3.4,z);
  for(let k=3;k<h-1;k+=3.4)for(const a of [Math.PI/2,.5,Math.PI*.8])if(rnd()<.5)castleWin(x+Math.sin(a)*(r*1.07),y+k,z+Math.cos(a)*(r*1.07),a)}
for(const [a,b,c,d] of [[-75,-128,-49,-128],[-75,-96,-49,-96],[-75,-128,-75,-96]]){const l=Math.hypot(c-a,d-b);B('stone',l,7,1.6,(a+c)/2,CY+3.5,(b+d)/2,Math.atan2(c-a,d-b)+Math.PI/2);cren(a,b,c,d,CY+7.4)}
B('stone',1.6,7,22,-49.4,CY+3.5,-117);B('stone',1.6,7,2,-49.4,CY+3.5,-97);B('stone',1.6,2.2,8,-49.4,CY+5.9,-102);cren(-49.4,-128,-49.4,-96,CY+7.4);
for(let z=-126;z<-97;z+=4)if(Math.abs(z+102)>6)castleWin(-48.55,CY+4,z,Math.PI/2);
B('stone',14,18,16,-67,CY+9,-116);cren(-60,-124,-60,-108,CY+18.4);for(let y=4;y<17;y+=4)for(let z=-122;z<-109;z+=3)castleWin(-59.95,CY+y,z,Math.PI/2);
B('roof',9,.3,17,-70.3,CY+22,-116,0,0,.85);B('roof',9,.3,17,-63.7,CY+22,-116,0,0,-.85);
tower(-49.4,CY,-128,3,13);tower(-49.4,CY,-95,2.6,11);tower(-75,CY,-128,3.4,18);tower(-75,CY,-96,2.8,14);tower(-61,CY,-124,2.4,28);tower(-70,CY,-106,3,34);
for(const z of [-106.5,-97.8])lantern(-48,CY-.1,z);for(const [x,z] of [[-55,-100],[-55,-124],[-58,-113]])lantern(x,CY,z);
// lighthouse islet
rock(68,-4,-180,15,8);rock(78,-4,-168,10,9);rock(80,-4,-194,12,11);rock(60,-5,-192,7,7);
C('cobble',10,11,5,67,-.9,-179,24);area(58.5,75.5,-187.5,-170.5,1.6);
C('white',2.6,4,22,69,12.6,-181,24);C('red',3.3,3.3,.6,69,23.9,-181,24);for(let i=0;i<14;i++){const a=i/14*6.283;C('iron',.05,.05,1.1,69+Math.sin(a)*3.1,24.7,-181+Math.cos(a)*3.1,5)}
put('iron',new T.TorusGeometry(3.1,.07,5,32),69,25.3,-181,0,Math.PI/2);C('lamp',1.3,1.3,2.4,69,25.4,-181,12);for(let i=0;i<8;i++){const a=i/8*6.283;B('iron',.1,2.6,.1,69+Math.sin(a)*1.45,25.4,-181+Math.cos(a)*1.45)}
put('red',new T.ConeGeometry(2.2,2.4,16),69,27.9,-181);glow(69,25.4,-181,26,0xffc070);
for(const y of [6,12,18])put('win',new T.PlaneGeometry(.7,1.1),69-Math.sin(1.2)*(3.75-y*.06),y,-181+Math.cos(1.2)*(3.75-y*.06),-1.2);
house(73,-1.4,-175,-1.3,5,5,0);
// far headlands
for(const [x,z,r,h] of [[-260,-420,110,60],[-160,-520,120,45],[230,-460,100,55],[330,-300,90,45],[150,-640,130,30],[-60,-900,200,40],[120,-60,30,14],[150,40,60,35],[-120,20,45,28],[-90,-40,26,20]]){rock(x,-6,z,r,h,4);for(let i=0;i<40;i++){const a=rnd()*6.28,k=rnd()*.7;pine(x+Math.cos(a)*r*k,h*Math.pow(1-k*k,.4)-9,z+Math.sin(a)*r*k,2+rnd()*2.5)}}
// pines around hill and town
for(let i=0;i<420;i++){const x=-44-rnd()*75,z=-10-rnd()*175;if(x>-78&&x<-46&&z<-94&&z>-130)continue;if(x>-55&&z>-110&&z<-94)continue;
  let y=4+(-x-44)*.25;if(x<-62&&z<-95)y=16+rnd()*8;pine(x,y,z,.8+rnd()*1.3)}
for(let i=0;i<26;i++)pine(-8-rnd()*9,-1,-8-rnd()*16,.6+rnd()*.7);
for(const [x,y,z] of [[64,1.4,-186],[74,1.4,-186],[72,1.4,-169],[7,-1,4],[9,-1,-6]])pine(x,y,z,1);
{const tiers=[];for(let k=0;k<6;k++){const c=new T.ConeGeometry(1.9-k*.27,1.7,14,3,true),p=c.attributes.position;for(let i=0;i<p.count;i++){if(p.getY(i)<.5){const a=Math.atan2(p.getZ(i),p.getX(i)),j=1+.28*Math.sin(a*7+k*2)+.14*Math.sin(a*13+k);p.setXYZ(i,p.getX(i)*j,p.getY(i)-.2*Math.abs(Math.sin(a*7+k)),p.getZ(i)*j)}}c.translate(0,1.5+k*.75,0);tiers.push(c.toNonIndexed())}
 const g=mergeGeometries(tiers);g.computeVertexNormals();const m=M.pine.clone();m.side=T.DoubleSide;const im=new T.InstancedMesh(g,m,pines.length),O=new T.Object3D();
 pines.forEach(([x,y,z,s],i)=>{O.position.set(x,y,z);O.scale.set(s,s*(.9+rnd()*.5),s);O.rotation.y=rnd()*6;O.updateMatrix();im.setMatrixAt(i,O.matrix)});scene.add(im);im.castShadow=true}

for(const k in bins){if(!bins[k].length)continue;const m=new T.Mesh(mergeGeometries(bins[k]),M[k]);if(!['win','lamp','dark'].includes(k)){m.castShadow=m.receiveShadow=true}scene.add(m);bins[k]=[]}

// ---------- boats ----------
const boats=[];
function boat(x,z,s,ry){const g=new T.Group();g.position.set(x,.35,z);g.rotation.y=ry;g.scale.setScalar(s);scene.add(g);
  const hull=new T.SphereGeometry(1,28,12,0,Math.PI*2,Math.PI/2,Math.PI/2),p=hull.attributes.position;
  for(let i=0;i<p.count;i++){const X=p.getX(i),Y=p.getY(i),Z=p.getZ(i);p.setXYZ(i,X*1.6*(1-.35*Math.pow(Math.abs(Z),3)),Y*1.3+Math.pow(Math.abs(Z),3)*.7,Z*4.6)}hull.computeVertexNormals();
  const wood=std({color:0x5a3620,roughness:.6,side:T.DoubleSide}),dk=std({color:0x1d120c});
  const add=(geo,m,X,Y,Z,rx=0,rz=0)=>{const o=new T.Mesh(geo,m);o.position.set(X,Y,Z);o.rotation.set(rx,0,rz);o.castShadow=true;g.add(o);return o};
  add(hull,wood,0,.55,0);add(new T.BoxGeometry(2.3,.12,6),M.plank,0,.42,0);
  for(const sx of [-1,1]){const rim=new T.CatmullRomCurve3([...Array(9)].map((_,i)=>{const k=i/4-1;return V(sx*1.6*Math.sqrt(1-k*k)*(1-.35*Math.abs(k*k*k)),.55+Math.pow(Math.abs(k),3)*.7,k*4.6)}));add(new T.TubeGeometry(rim,30,.09,6),dk,0,0,0)}
  add(new T.CylinderGeometry(.07,.12,8,8),dk,0,4.3,-.4);add(new T.CylinderGeometry(.05,.05,4.6,6),dk,0,6.4,-.4,0,Math.PI/2);add(new T.CylinderGeometry(.19,.19,4.2,8),std({color:0x8c8370}),0,6.2,-.4,0,Math.PI/2);
  add(new T.PlaneGeometry(.8,.4),std({color:0x8a2a25,side:T.DoubleSide}),.4,8.1,-.4);
  g.add(new T.LineSegments(new T.BufferGeometry().setFromPoints([V(0,8.2,-.4),V(0,1.2,-4.6),V(0,8.2,-.4),V(0,1.2,4.6),V(0,8.2,-.4),V(1.5,.6,0),V(0,8.2,-.4),V(-1.5,.6,0)]),new T.LineBasicMaterial({color:0x15100c})));
  add(new T.SphereGeometry(.17,8,8),M.lamp,0,1.6,3.7);
  const c=Math.cos(ry),sn=Math.sin(ry);glow(x+sn*3.7*s,.35+1.6*s,z+c*3.7*s,2.4*s);boats.push(g)}
[[6,-30,.9,.5],[9,-56,1,-.3],[18,-48,.85,1.2],[7,-95,1.1,.2],[26,-86,1,-1],[22,-112,1.2,2.4],[8,-140,.9,1.5],[40,-135,1.1,.4],[30,-160,1,-.6],[5,-164,.8,.9]].forEach(a=>boat(...a));
for(const [x,z,s,r] of [[36,-62,22,.4],[52,-108,26,2.6],[-18,-215,24,1.4]])place(scene,'dutch_ship_medium',x,-.8,z,s,r);
{const br=[],wb=[],cr=[];for(let z=-27;z>-147;z-=7){const x=rnd()<.5?-3.6:-14.8;br.push([x,1.6,z-rnd()*3,1,rnd()*6]);wb.push([x+(x<-9?.9:-.2),1.6,z-1.2,1,rnd()*6]);if(rnd()<.6)cr.push([x,1.6,z+1.5,.8,rnd()*6])}
 for(const a of br.concat(wb))place(scene,'wine_barrel_01',a[0],a[1],a[2],a[3],a[4],g=>knock(g,.55));for(const a of cr)place(scene,'wooden_crate_01',a[0],a[1],a[2],a[3],a[4],g=>knock(g,.55))}
place(scene,'cannon_01',-57,CY,-114,3.4,1.6);

const sea=water(scene,{w:6000,sun:MOON.clone(),sunColor:0x9aa6ff,color:0x010612});
// ---------- light ----------
scene.add(new T.HemisphereLight(0x7b86d8,0x22160f,1.25));
const ml=new T.DirectionalLight(0x9fb0ff,1.9);ml.position.set(90,150,-20);ml.target.position.set(-30,0,-95);ml.castShadow=true;ml.shadow.mapSize.set(2048,2048);ml.shadow.bias=-.0008;ml.shadow.normalBias=.06;
Object.assign(ml.shadow.camera,{left:-130,right:130,top:130,bottom:-130,near:20,far:420});scene.add(ml,ml.target);
const pool=[...Array(8)].map(()=>{const l=new T.PointLight(0xff9a40,0,16,1.6);scene.add(l);return l});
let lightT=0;
function relight(){const p=cam.position,f=V(0,0,-1).applyQuaternion(cam.quaternion).multiplyScalar(7).add(p);lamps.sort((a,b)=>a.distanceToSquared(f)-b.distanceToSquared(f));pool.forEach((l,i)=>l.position.copy(lamps[i]))}

points(scene,glowP,glowC,glowS);
{const P=[],Cc=[],S=[];for(let i=0;i<600;i++){const a=walk[rnd()*walk.length|0],x=lerp(a.x0-2,a.x1+2,rnd()),z=lerp(a.z0,a.z1,rnd());P.push(x,Math.min(a.y0,a.y1)+.4+rnd()*3.5,z);Cc.push(1,.78,.3);S.push(.14+rnd()*.14)}points(scene,P,Cc,S,1)}
// lighthouse beams
const beam=new T.Group();beam.position.set(69,25.4,-181);scene.add(beam);
{const g=new T.ConeGeometry(11,170,24,1,true);g.translate(0,-85,0);g.rotateZ(Math.PI/2);const m=new T.ShaderMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending,side:T.DoubleSide,
 vertexShader:'varying float x;void main(){x=position.x;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:'varying float x;void main(){gl_FragColor=vec4(vec3(1.,.78,.45)*.09*pow(max(1.-x/170.,0.),1.6),1.);}'});beam.add(new T.Mesh(g,m))}
// mist over the water
const soft=canvasTex(128,128,g=>{for(let i=0;i<26;i++){const x=40+rnd()*48,y=44+rnd()*40,r=16+rnd()*22,gr=g.createRadialGradient(x,y,0,x,y,r);gr.addColorStop(0,'rgba(255,255,255,.28)');gr.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=gr;g.fillRect(0,0,128,128)}});
const mist=[];for(let i=0;i<55;i++){const s=new T.Sprite(new T.SpriteMaterial({map:soft,color:0x767cb8,opacity:.10+rnd()*.1,depthWrite:false}));const far=i<30;s.position.set(far?(rnd()-.5)*600:8+rnd()*90,far?3+rnd()*5:1+rnd()*1.2,far?-220-rnd()*350:-30-rnd()*160);const k=far?60+rnd()*60:14+rnd()*16;s.scale.set(k,k*.22,1);scene.add(s);mist.push(s)}


skyEnv(scene,'rogland_moonlit_night');
relight;
const update=(dt,t)=>{U.t.value=t;sky.position.copy(cam.position);lightT-=dt;if(lightT<0){lightT=.25;relight()}
  pool.forEach((l,i)=>l.intensity=10+Math.sin(t*9+i*5)*1.2+Math.sin(t*23+i)*.7);sea.material.uniforms.time.value=t*.45;beam.rotation.y=t*.4;
  boats.forEach((b,i)=>{b.position.y=.35+Math.sin(t*1.1+i*2)*.1;b.rotation.z=Math.sin(t*.8+i)*.035});mist.forEach((m,i)=>m.position.x+=Math.sin(t*.1+i)*dt*.6)};
return{scene,update,heightAt,spawn:[0,TY,15,0],speed:6,
  stars:[[13,1.45,-40],[-55,CY,-122],[56,1.6,-179]],treasure:[-9,1.6,-96],
  hints:['One star rests at the end of the first dock.','Climb the lantern stairs to the castle.','The lighthouse keeps a star. Cross the bridge.']}}
// ---------- helpers for wild places ----------
function terrain(scene,size,seg,hf,mat,uv){const g=new T.PlaneGeometry(size,size,seg,seg);g.rotateX(-Math.PI/2);const p=g.attributes.position,u=g.attributes.uv;
  for(let i=0;i<p.count;i++){const x=p.getX(i),z=p.getZ(i);p.setY(i,hf(x,z));u.setXY(i,x/uv,z/uv)}g.computeVertexNormals();const m=new T.Mesh(g,mat);m.receiveShadow=true;scene.add(m);return m}
const walkable=(hf,rad,cols)=>(x,z)=>{if(Math.hypot(x,z)>rad)return null;for(const [cx,cz,r] of cols)if((x-cx)**2+(z-cz)**2<r*r)return null;return hf(x,z)};
function lumpy(r,h,det=4){const g=new T.IcosahedronGeometry(1,det),p=g.attributes.position,a=rnd()*9;for(let i=0;i<p.count;i++){const x=p.getX(i),y=p.getY(i),z=p.getZ(i),k=1+.2*Math.sin(x*3.1+a)*Math.sin(y*3.7)*Math.sin(z*2.9+a)+.13*Math.sin(x*7+y*5+a)+.07*Math.sin(z*13-y*11+x*9);p.setXYZ(i,x*k*r,y*k*h,z*k*r)}g.computeVertexNormals();return g}
function inst(scene,g,m,n,set){const im=new T.InstancedMesh(g,m,n),O=new T.Object3D(),c=new T.Color();for(let i=0;i<n;i++){O.position.set(0,0,0);O.rotation.set(0,0,0);O.scale.set(1,1,1);const col=set(O,i);O.updateMatrix();im.setMatrixAt(i,O.matrix);if(col!==undefined)im.setColorAt(i,c.set(col))}scene.add(im);return im}
const spot=(r0,r1)=>{const a=rnd()*6.283,r=Math.sqrt(r0*r0+rnd()*(r1*r1-r0*r0));return[Math.cos(a)*r,Math.sin(a)*r]};
function tube(curve,n,rad,radial,flat=1){const P=[],U=[],I=[],fr=curve.computeFrenetFrames(n,false),len=curve.getLength();
  for(let i=0;i<=n;i++){const t=i/n,c=curve.getPointAt(t),r=rad(t),tan=curve.getTangentAt(t),side=V(0,1,0).cross(tan).normalize(),up=tan.clone().cross(side).normalize();
    for(let j=0;j<=radial;j++){const a=j/radial*6.283;const q=c.clone().addScaledVector(side,Math.cos(a)*r).addScaledVector(up,Math.sin(a)*r*flat);P.push(q.x,q.y,q.z);U.push(t*len/2,j/radial*Math.max(2,Math.round(r*3)))}}
  for(let i=0;i<n;i++)for(let j=0;j<radial;j++){const a=i*(radial+1)+j,b=a+radial+1;I.push(a,b,a+1,b,b+1,a+1)}
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(P,3));g.setAttribute('uv',new T.Float32BufferAttribute(U,2));g.setIndex(I);g.computeVertexNormals();return g}
const curve=pts=>new T.CatmullRomCurve3(pts.map(p=>V(...p)));
function gradientSky(scene,top,bottom,stars){const g=new T.Mesh(new T.SphereGeometry(900,32,20),new T.ShaderMaterial({side:T.BackSide,depthWrite:false,fog:false,uniforms:{a:{value:new T.Color(bottom)},b:{value:new T.Color(top)}},
  vertexShader:'varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:'uniform vec3 a,b;varying vec3 p;void main(){gl_FragColor=vec4(mix(a,b,pow(max(normalize(p).y,0.),.6)),1.);}'}));scene.add(g);
  if(stars){const P=[],C=[],S=[];for(let i=0;i<700;i++){const v=V(rnd()-.5,rnd()*.5+.08,rnd()-.5).normalize().multiplyScalar(850);P.push(v.x,v.y,v.z);C.push(1,1,1.2);S.push(2+rnd()*5)}const o=points(scene,P,C,S);o.material.fog=false}return g}

// ========== FAIRY FOREST ==========
function buildForest(){seed=51;const scene=new T.Scene();scene.fog=new T.FogExp2(0x0d2430,.018);
  gradientSky(scene,0x030818,0x14384a,true);skyEnv(scene,'rogland_moonlit_night');
  const hf=(x,z)=>{const d=Math.hypot(x-14,z+6);return Math.sin(x*.09)*Math.cos(z*.07)*1.6+Math.sin(x*.23+z*.19)*.35-3.2*(1-sm(6,15,d))};
  terrain(scene,190,190,hf,pbr('forest_leaves_02',{color:0x9fc4a0}),4);
  const w=water(scene,{w:30,sun:V(-.3,.8,-.4).normalize(),sunColor:0x8fd8ff,color:0x03161a,dist:.8,size:5});w.position.set(14,-1.5,-6);
  scene.add(new T.HemisphereLight(0x6fa8c8,0x1c2410,1.1));moonLight(scene,0x9fd0ff,1.6,-40,90,-30,0,0,75);
  const cols=[[14,-6,8.5]],trees=[];for(let k=0;k<13;k++){const a=k/13*6.283;if(Math.abs(Math.atan2(Math.sin(a-1.5708),Math.cos(a-1.5708)))>=.5)cols.push([Math.cos(a)*5.4,-44+Math.sin(a)*5.4,1])}
  for(let i=0;i<900&&trees.length<110;i++){const [x,z]=spot(7,85);if(Math.hypot(x-14,z+6)<13||Math.hypot(x,z+40)<13||(Math.abs(x)<3.5&&z<14&&z>-38)||trees.some(t=>(t[0]-x)**2+(t[1]-z)**2<30))continue;trees.push([x,z,.55+rnd()*.9]);if(Math.hypot(x,z)<62)cols.push([x,z,1+rnd()*.2])}
  const bark=pbr('bark_brown_02',{color:0xb8a090},1);
  const trunkParts=[tube(curve([[0,-.5,0],[.15,4,.1],[-.2,9,0],[.3,14,-.2],[0,19,0]]),22,t=>1.05*(1-t*.75)+.55*Math.pow(1-t,9),12)];
  for(let k=0;k<6;k++){const a=k/6*6.283;trunkParts.push(tube(curve([[0,1.6,0],[Math.cos(a)*1.3,.35,Math.sin(a)*1.3],[Math.cos(a+.3)*2.8,-.3,Math.sin(a+.3)*2.8]]),10,t=>.42*(1-t)+.05,7))}
  for(let k=0;k<7;k++){const a=k*2.4,y=7+k*1.6;trunkParts.push(tube(curve([[0,y,0],[Math.cos(a)*2.4,y+1.6,Math.sin(a)*2.4],[Math.cos(a)*5,y+2,Math.sin(a)*5]]),9,t=>.34*(1-t)+.05,7))}
  const tg=mergeGeometries(trunkParts);
  inst(scene,tg,bark,trees.length,(O,i)=>{const [x,z,s]=trees[i];O.position.set(x,hf(x,z),z);O.scale.set(s,s*(.9+rnd()*.3),s);O.rotation.y=rnd()*6}).castShadow=true;
  const leaf=canvasTex(256,256,g=>{for(let i=0;i<520;i++){const a=rnd()*6.28,r=Math.sqrt(rnd())*112,x=128+Math.cos(a)*r,y=128+Math.sin(a)*r;g.fillStyle=`hsl(${130+rnd()*55},${35+rnd()*25}%,${12+rnd()*24}%)`;g.save();g.translate(x,y);g.rotate(rnd()*6);g.beginPath();g.ellipse(0,0,11,5,0,0,7);g.fill();g.restore()}});
  const lm=std({map:leaf,alphaTest:.5,side:T.DoubleSide,emissive:0x1a3a34,emissiveMap:leaf,emissiveIntensity:.5});
  const card=mergeGeometries([0,1,2].map(k=>{const p=new T.PlaneGeometry(1,1);p.rotateY(k*1.05);p.rotateX(k*.5);return p}));
  inst(scene,card,lm,trees.length*(HI?16:10),(O,i)=>{const [x,z,s]=trees[i/(HI?16:10)|0],a=rnd()*6.28,r=rnd()*6*s;O.position.set(x+Math.cos(a)*r,hf(x,z)+(11+rnd()*10)*s,z+Math.sin(a)*r);O.scale.setScalar((3+rnd()*4)*s);O.rotation.set(rnd()-.5,rnd()*6,rnd()-.5)});
  const list=(n,r0,r1,s0,s1,dy=0)=>[...Array(n)].map(()=>{const [x,z]=spot(r0,r1);return[x,hf(x,z)+dy,z,s0+rnd()*(s1-s0),rnd()*6]}).filter(a=>Math.hypot(a[0]-14,a[2]+6)>10);
  scatter(scene,'fern_02',list(260,4,50,.9,2.4));scatter(scene,'rock_moss_set_01',list(22,8,55,1.6,4.5,-.1));scatter(scene,'shrub_02',list(70,9,58,1,2.4));
  scatter(scene,'tree_stump_01',list(9,9,40,1.4,2.6));scatter(scene,'dead_tree_trunk',list(7,12,45,3,6));scatter(scene,'flower_gazania',list(60,4,30,.4,.8));scatter(scene,'periwinkle_plant',list(45,4,35,.5,1));
  // glowing mushrooms
  const clusters=[...Array(48)].map(()=>spot(5,45)),cap=new T.LatheGeometry([[0,.42],[.2,.4],[.38,.3],[.46,.14],[.42,.1],[.1,.16],[0,.16]].map(p=>new T.Vector2(...p)),30),stem=new T.CylinderGeometry(.07,.12,.4,8);stem.translate(0,0,0);
  const hues=[0x3fe0ff,0xc46bff,0x5dffb0,0xff7ac8],mush=[];
  {const p=cap.attributes.position,c=[];for(let i=0;i<p.count;i++){const y=p.getY(i),x=p.getX(i),z=p.getZ(i),dot=Math.sin(x*23)*Math.sin(z*23)>.55&&y>.2;const k=dot?2.2:.25+sm(.45,.1,y)*.9;c.push(k,k,k)}cap.setAttribute('color',new T.Float32BufferAttribute(c,3))}for(const [x,z] of clusters){const c=hues[rnd()*4|0];for(let k=0;k<5;k++){const X=x+rnd()*1.8-.9,Z=z+rnd()*1.8-.9;mush.push([X,hf(X,Z),Z,.35+rnd()*(k?.5:1.4),c])}}
  inst(scene,stem,std({color:0xcfc8b0,emissive:0x333026}),mush.length,(O,i)=>{const [x,y,z,s]=mush[i];O.position.set(x,y+.2*s,z);O.scale.setScalar(s)});
  inst(scene,cap,new T.MeshBasicMaterial({vertexColors:true}),mush.length,(O,i)=>{const [x,y,z,s,c]=mush[i];O.position.set(x,y+.2*s,z);O.scale.setScalar(s);return new T.Color(c).multiplyScalar(.45)});
  const gp=[],gc=[],gs=[];mush.forEach(([x,y,z,s,c],i)=>{if(i%3)return;const k=new T.Color(c);gp.push(x,y+.6*s,z);gc.push(k.r*.6,k.g*.6,k.b*.6);gs.push(s*2.2)});points(scene,gp,gc,gs);
  clusters.slice(0,7).forEach(([x,z],i)=>{const l=new T.PointLight(hues[i%4],14,14,1.7);l.position.set(x,hf(x,z)+1.4,z);scene.add(l)});
  // the great hollow tree
  const gy=hf(0,-44);for(let k=0;k<13;k++){const a=k/13*6.283;if(Math.abs(Math.atan2(Math.sin(a-1.5708),Math.cos(a-1.5708)))<.5)continue;mesh(scene,tube(curve([[Math.cos(a)*7,-.5,Math.sin(a)*7],[Math.cos(a)*3.6,3,Math.sin(a)*3.6],[Math.cos(a+.4)*3,11,Math.sin(a+.4)*3],[Math.cos(a+.8)*4,22,Math.sin(a+.8)*4],[Math.cos(a+1)*11,29,Math.sin(a+1)*11]]),34,t=>1.25*(1-t*.8),10),bark,0,gy,-44)}
  for(let i=0;i<26;i++){const l=sprite(0xffd27a,.9,.9);l.position.set((rnd()-.5)*11,gy+5+rnd()*11,-44+(rnd()-.5)*8);scene.add(l)}
  const treeL=new T.PointLight(0xffc870,60,26,1.6);treeL.position.set(0,gy+5,-43);scene.add(treeL);
  // fireflies, moonbeams, fairies
  const fp=[],fc=[],fs=[];for(let i=0;i<900;i++){const [x,z]=spot(0,55);fp.push(x,hf(x,z)+.3+rnd()*6,z);if(rnd()<.6)fc.push(1,.85,.35);else fc.push(.4,.9,1);fs.push(.12+rnd()*.2)}points(scene,fp,fc,fs,1);
  const ray=new T.MeshBasicMaterial({color:0x9fd8ff,transparent:true,opacity:.035,blending:T.AdditiveBlending,depthWrite:false,side:T.DoubleSide});
  for(let i=0;i<14;i++){const [x,z]=spot(6,45);const m=mesh(scene,new T.CylinderGeometry(.4,2.6,30,12,1,true),ray,x,13,z);m.rotation.z=.28;m.castShadow=false}
  const fairies=[...Array(7)].map((_,i)=>{const g=new T.Group();g.add(sprite([0xfff0a0,0xff9ae0,0x9af0ff][i%3],1));const wm=new T.MeshBasicMaterial({color:0xcff4ff,transparent:true,opacity:.55,side:T.DoubleSide,blending:T.AdditiveBlending,depthWrite:false});
    const ws=[-1,1].map(s=>{const sh=new T.Shape();sh.moveTo(0,0);sh.bezierCurveTo(s*.2,.35,s*.55,.35,s*.42,.05);sh.bezierCurveTo(s*.4,-.2,s*.15,-.18,0,0);const w=new T.Mesh(new T.ShapeGeometry(sh),wm);g.add(w);return w});const [x,z]=i<2?[i?3:-3,2]:spot(5,35);g.userData={x,z,ws,p:rnd()*7};scene.add(g);return g});
  const update=(dt,t)=>{w.material.uniforms.time.value=t*.3;for(const f of fairies){const u=f.userData,x=u.x+Math.sin(t*.6+u.p)*3,z=u.z+Math.cos(t*.45+u.p*2)*3;f.position.set(x,hf(x,z)+2+Math.sin(t*1.7+u.p)*.7,z);u.ws.forEach((w,i)=>w.rotation.y=(i?1:-1)*Math.sin(t*22)*.9);f.lookAt(cam.position)}};
  return{scene,update,friends:fairies.map((f,i)=>[f,['A fairy giggles: “Stars love quiet places.”','A fairy whispers: “The great tree keeps its secret.”','A fairy says: “Look past the glowing mushrooms.”'][i%3]]),heightAt:walkable(hf,60,cols),spawn:[0,hf(0,22),22,0],speed:5.5,stars:[[-26,hf(-26,-14)+.0,-14],[30,hf(30,10),10],[6,hf(6,-18),-18]],treasure:[0,gy,-44],
    hints:['A star hides among the trees to the west.','Another glimmers east, beyond the pond.','One waits near the water, on the way to the great tree.']}}

// ========== DRAGON'S CAVE ==========
function buildCave(){seed=77;const scene=new T.Scene();scene.fog=new T.FogExp2(0x160b14,.013);scene.background=new T.Color(0x07040a);skyEnv(scene,'rogland_moonlit_night');
  const hz=V(0,0,-24),hf=(x,z)=>{const d=Math.hypot(x,z+24);return Math.sin(x*.17)*Math.sin(z*.13)*.7+Math.sin(x*.41+z*.31)*.15+Math.max(0,1-d/13)*3.4+sm(46,62,Math.hypot(x,z))*9};
  const rock=pbr('rock_face_03',{color:0xb09a98});terrain(scene,150,170,hf,rock,6);
  const wall=lumpy(60,42,6);{const u=wall.attributes.uv;for(let i=0;i<u.count;i++)u.setXY(i,u.getX(i)*26,u.getY(i)*12)}const wm=pbr('cliff_side',{color:0x8a7078,side:T.BackSide});mesh(scene,wall,wm).castShadow=false;
  scene.add(new T.HemisphereLight(0x8a6a9a,0x3a1c10,1.3));
  const cols=[[0,-24,8.5]];
  const sp=new T.ConeGeometry(1,1,11,7);{const p=sp.attributes.position;for(let i=0;i<p.count;i++){const y=p.getY(i),k=1+.25*Math.sin(y*19+p.getX(i)*5)+.12*Math.sin(p.getZ(i)*11+y*33);p.setXYZ(i,p.getX(i)*k,y,p.getZ(i)*k)}sp.computeVertexNormals();sp.translate(0,.5,0)}
  const stal=[];for(let i=0;i<90;i++){const [x,z]=spot(12,52);if(Math.abs(x)<6&&z>-20)continue;const r=.5+rnd()*1.4;stal.push([x,z,r]);if(Math.hypot(x,z)<46)cols.push([x,z,r*.8])}
  inst(scene,sp,rock,stal.length,(O,i)=>{const [x,z,r]=stal[i];O.position.set(x,hf(x,z)-.3,z);O.scale.set(r,r*(2+rnd()*3),r)});
  inst(scene,sp,rock,260,O=>{const [x,z]=spot(0,52);O.position.set(x,41*Math.sqrt(Math.max(0,1-(x*x+z*z)/3600)),z);O.rotation.x=Math.PI;O.scale.set(.4+rnd()*1.6,2+rnd()*9,.4+rnd()*1.6)});
  scatter(scene,'rock_face_01',[...Array(14)].map((_,i)=>{const a=i/14*6.283;return[Math.cos(a)*50,0,Math.sin(a)*50,14+rnd()*8,-a-1.57]}));
  scatter(scene,'rock_07',[...Array(45)].map(()=>{const [x,z]=spot(12,48);return[x,hf(x,z)-.2,z,1+rnd()*3,rnd()*6]}));
  // crystals
  const cg=mergeGeometries([new T.CylinderGeometry(.32,.38,2,6).translate(0,1,0),new T.ConeGeometry(.32,.7,6).translate(0,2.35,0)]);
  const cl=[...Array(30)].map(()=>spot(14,47)).filter(([x,z])=>!(Math.abs(x)<5&&z>-16)),cc=[0x8a5cff,0x35d6ff,0xff4f9a];
  inst(scene,cg,new T.MeshStandardMaterial({color:0xffffff,roughness:.08,metalness:.4,transparent:true,opacity:.88,emissive:0x2a1450,emissiveIntensity:1.6,envMapIntensity:2}),cl.length*7,(O,i)=>{const k=i/7|0,[x,z]=cl[k];O.position.set(x+rnd()-.5,hf(x,z)-.2,z+rnd()-.5);O.rotation.set((rnd()-.5)*1.1,rnd()*6,(rnd()-.5)*1.1);O.scale.setScalar(.3+rnd()*.9);return new T.Color(cc[k%3]).multiplyScalar(1.3)});
  const gp=[],gc=[],gs=[];cl.forEach(([x,z],i)=>{const k=new T.Color(cc[i%3]);gp.push(x,hf(x,z)+1.4,z);gc.push(k.r*.55,k.g*.55,k.b*.55);gs.push(7);if(i<7){const l=new T.PointLight(k,45,22,1.6);l.position.set(x,hf(x,z)+2.5,z);scene.add(l)}});points(scene,gp,gc,gs);
  // lava rivulets
  const lava=new T.ShaderMaterial({uniforms:{t:UT},transparent:true,fog:false,vertexShader:'varying vec2 v;varying vec3 w;void main(){v=uv;w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}',
    fragmentShader:`uniform float t;varying vec2 v;varying vec3 w;float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5);}float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
    void main(){float a=n(w.xz*.7+vec2(t*.15,t*.1))*.6+n(w.xz*2.1-t*.2)*.4;float e=1.-length(v-.5)*2.;vec3 c=mix(vec3(.12,.02,.0),vec3(3.2,1.,.15),smoothstep(.38,.75,a));gl_FragColor=vec4(c,smoothstep(0.,.35,e+a*.3-.2));}`});
  for(const [x,z,s] of [[-24,-6,13],[26,-30,15],[18,8,8]]){const m=mesh(scene,new T.CircleGeometry(s/2,40),lava,x,hf(x,z)+.55,z);m.rotation.x=-Math.PI/2;cols.push([x,z,s*.36]);const l=new T.PointLight(0xff5a14,90,26,1.6);l.position.set(x,hf(x,z)+2,z);scene.add(l)}
  // the hoard
  const gold=std({color:0xd99a2b,metalness:1,roughness:.34,emissive:0x140a00,envMapIntensity:1.1});
  inst(scene,new T.CylinderGeometry(.17,.17,.045,12),gold,HI?9000:2800,O=>{const [x,z]=spot(0,12.5);O.position.set(x,hf(x,z-24)+.05+rnd()*.16,z-24);O.rotation.set((rnd()-.5)*1.3,rnd()*6,(rnd()-.5)*1.3)});
  const around=(n,r0,r1,s0,s1)=>[...Array(n)].map(()=>{const [x,z]=spot(r0,r1);return[x,hf(x,z-24),z-24,s0+rnd()*(s1-s0),rnd()*6]});
  scatter(scene,'brass_goblets',around(12,7,13,1,1.6),0xffd080);scatter(scene,'brass_vase_01',around(14,8,14,.8,1.6),0xffd080);scatter(scene,'treasure_chest',around(5,9,14,1.8,2.4));scatter(scene,'kite_shield',around(6,8,13,1.4,2));
  const hl=new T.PointLight(0xffb850,45,32,1.5);hl.position.set(3,11,-15);scene.add(hl);const rim=new T.PointLight(0x6a8aff,90,34,1.5);rim.position.set(-10,13,-32);scene.add(rim);
  const sparks=[],sc=[],ss=[];for(let i=0;i<260;i++){const [x,z]=spot(0,13);sparks.push(x,hf(x,z-24)+.25,z-24);sc.push(.6,.45,.2);ss.push(.18)}points(scene,sparks,sc,ss,1);
  // the sleeping dragon
  const scaleDraw=(bg,fg)=>(g,w,h)=>{g.fillStyle=bg;g.fillRect(0,0,w,h);for(let r=0;r<17;r++)for(let c=-1;c<9;c++){const x=c*32+(r%2)*16,y=r*16-8,gr=g.createLinearGradient(0,y,0,y+24);gr.addColorStop(0,bg);gr.addColorStop(1,fg);g.fillStyle=gr;g.beginPath();g.moveTo(x,y);g.quadraticCurveTo(x+2,y+24,x+16,y+26);g.quadraticCurveTo(x+30,y+24,x+32,y);g.fill();g.strokeStyle='#0008';g.stroke()}};
  const st=canvasTex(256,256,scaleDraw('#2a0a0c','#b0362a')),sb=canvasTex(256,256,scaleDraw('#111','#eee'));for(const x of [st,sb])x.wrapS=x.wrapT=T.RepeatWrapping;sb.colorSpace=T.NoColorSpace;
  const skin=std({map:st,bumpMap:sb,bumpScale:5,roughness:.42,metalness:.35,side:T.DoubleSide}),horn=std({color:0xd8c49a,roughness:.45});
  const D=new T.Group();D.position.set(0,hf(0,-24)-.4,-24);scene.add(D);
  const body=curve([[9.5,.3,1],[8,.4,-5],[2,.7,-8],[-5,1,-5.5],[-7,1.7,0],[-4,2.4,3.5],[1,2.3,3.2],[4,1.6,4.5],[3.6,1.25,7.2],[1.6,1.2,8.6]]);
  const rad=t=>t<.55?lerp(.08,2.15,sm(0,.55,t)):t<.72?2.15:lerp(2.15,.72,sm(.72,.95,t));
  mesh(D,tube(body,170,rad,22,.92),skin);
  const spike=new T.ConeGeometry(.22,1,7).translate(0,.45,0);for(let i=3;i<70;i++){const t=i/72,p=body.getPointAt(t),r=rad(t),m=mesh(D,spike,horn,p.x,p.y+r*.86,p.z);m.scale.setScalar(.25+r*.5);m.lookAt(V().copy(p).add(D.position).add(body.getTangentAt(t).multiplyScalar(-1)).setY(D.position.y+p.y+r*.86));m.rotateX(.6)}
  const H=new T.Group();H.position.set(1.6,1.25,8.6);H.rotation.y=-1.15;D.add(H);
  mesh(H,tube(curve([[0,0,-.6],[0,.15,.6],[0,0,1.7],[0,-.15,2.8],[0,-.12,3.5]]),40,t=>t<.25?lerp(.7,1.1,t*4):t<.93?lerp(1.1,.42,sm(.25,.9,t)):lerp(.42,.05,(t-.93)/.07),20,.72),skin);
  mesh(H,tube(curve([[0,-.55,0],[0,-.65,1.6],[0,-.6,3.1]]),20,t=>lerp(.6,.12,t),14,.5),skin);
  const lids=[],eyes=[];for(const s of [-1,1]){mesh(H,tube(curve([[s*.6,.65,.4],[s*1.1,1.3,-.5],[s*1.3,1.5,-1.7],[s*1.2,1.35,-2.6]]),24,t=>.24*(1-t)+.02,9),horn);mesh(H,tube(curve([[s*.85,.2,.2],[s*1.5,.4,-.6],[s*1.7,.3,-1.2]]),12,t=>.14*(1-t)+.01,7),horn);
    const lid=mesh(H,new T.SphereGeometry(.3,14,10),skin,s*.68,.5,1.25);lid.scale.set(.8,.55,1.2);lids.push(lid);const e=mesh(H,new T.SphereGeometry(.2,12,10),new T.MeshBasicMaterial({color:new T.Color(5,2.6,.2)}),s*.8,.52,1.3);const pu=mesh(e,new T.SphereGeometry(.06,8,8),std({color:0}),s*.17,0,.04);pu.scale.set(.5,2.6,.8);e.visible=false;eyes.push(e);
    mesh(H,new T.SphereGeometry(.09,8,8),std({color:0x050202}),s*.26,.22,3.28);for(let k=0;k<5;k++){const tooth=mesh(H,new T.ConeGeometry(.06,.28,6),horn,s*(.55-k*.05),-.34,1.5+k*.36);tooth.rotation.x=Math.PI}}
  for(const [a,b,c] of [[[1,1.8,4.5],[1,.3,6.8],[.2,-.1,8]],[[5,1.3,4],[6.4,.3,5.8],[5.8,0,7]],[[-6,1.8,-2],[-9,.7,-.5],[-8.6,.2,2]]]){mesh(D,tube(curve([a,b,c]),16,t=>lerp(.95,.34,t),12),skin);for(let k=-1;k<2;k++)mesh(D,tube(curve([c,[c[0]+k*.45,c[1]-.05,c[2]+.55],[c[0]+k*.65,c[1]-.3,c[2]+.95]]),8,t=>.17*(1-t)+.015,6),horn)}
  const wings=[-1,1].map(s=>{const W=new T.Group();W.position.set(s*1.3-.5,3.4,1.5-s*1.6);D.add(W);const tips=[[s*5,6,-3],[s*8.5,3.4,-5],[s*8,.2,-6.5],[s*5,-1,-7]],el=[s*3,4.2,-1.2];
    mesh(W,tube(curve([[0,0,0],[s*1.6,3,-.3],el]),14,t=>lerp(.5,.28,t),9),skin);for(const p of tips)mesh(W,tube(curve([el,[(el[0]+p[0])/2,(el[1]+p[1])/2+.6,(el[2]+p[2])/2],p]),14,t=>lerp(.2,.03,t),7),skin);
    const P=[],U=[];const rim=[[0,0,0],...tips.slice().reverse()].map(a=>V(...a)),all=[V(...tips[0]),V(...tips[1]),V(...tips[2]),V(...tips[3]),V(0,0,0)];const e=V(...el);
    for(let i=0;i<all.length-1;i++){const a=all[i],b=all[i+1],mid=a.clone().add(b).multiplyScalar(.5).lerp(e,.22);for(const tri of [[e,a,mid],[e,mid,b]])for(const q of tri){P.push(q.x,q.y,q.z);U.push(q.x/3,q.y/3)}}
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(P,3));g.setAttribute('uv',new T.Float32BufferAttribute(U,2));g.computeVertexNormals();mesh(W,g,std({color:0x7a1a16,roughness:.55,side:T.DoubleSide,transparent:true,opacity:.94,emissive:0x200503}));return W});
  const head=()=>H.getWorldPosition(V());const smoke=[...Array(14)].map((_,i)=>{const s=new T.Sprite(new T.SpriteMaterial({map:softT,color:0x9a8a90,transparent:true,depthWrite:false}));scene.add(s);return{s,p:i/14}});
  const fire=[...Array(90)].map(()=>{const s=sprite(0xff7a20,1);s.visible=false;scene.add(s);return{s,p:rnd()}});
  let wake=0,angry=0;
  const update=(dt,t,ctx)=>{const br=Math.sin(t*1.15);D.scale.y=1+br*.018;H.position.y=1.25+br*.07+(angry>0?1.6:0);wings.forEach((w,i)=>w.rotation.z=br*.02*(i?1:-1)+(angry>0?Math.sin(t*5)*.25*(i?1:-1):0));
    const hp=head(),dist=cam.position.distanceTo(hp),near=dist<17;
    if(angry>0){angry-=dt}else{wake=clamp(wake+dt*(near&&ctx.move>.62?.75:-.22),0,1);if(wake>=1){angry=2.6;ctx.roar();ctx.say('The dragon woke! Tiptoe: push the joystick only a little.',5)}else if(wake>.45&&ctx.move>.62)ctx.say('Shhh… the dragon stirs. Walk slowly.',1.5)}
    if(angry>0&&angry<.8){ctx.reset();angry=0;wake=0}
    lids.forEach(l=>l.visible=wake<.4&&angry<=0);eyes.forEach(e=>e.visible=!lids[0].visible);
    const fw=V(0,0,1).applyQuaternion(H.getWorldQuaternion(new T.Quaternion())),nose=hp.clone().addScaledVector(fw,3.4);
    for(const q of smoke){q.p=(q.p+dt*.22)%1;q.s.position.copy(nose).addScaledVector(fw,q.p*2).add(V(0,q.p*q.p*3,0));q.s.scale.setScalar(.3+q.p*1.8);q.s.material.opacity=.28*Math.sin(q.p*3.14)*(br>-.2?1:.3)}
    const dir=cam.position.clone().sub(nose).normalize();for(const q of fire){q.s.visible=angry>0;if(!q.s.visible)continue;q.p=(q.p+dt*1.6)%1;q.s.position.copy(nose).addScaledVector(dir,q.p*13).add(V(Math.sin(q.p*40+t*9)*q.p*2,Math.cos(q.p*31+t*7)*q.p*2,0));q.s.scale.setScalar(.6+q.p*4);q.s.material.opacity=1-q.p}};
  return{scene,update,heightAt:walkable(hf,45,cols),spawn:[0,hf(0,30),30,0],speed:5,stars:[[-33,hf(-33,-22),-22],[31,hf(31,-6),-6],[8,hf(8,-39),-39]],treasure:[-9,hf(-9,-13),-13],
    hints:['A star glints far to the west. Mind the lava.','Search the eastern wall.','One lies behind the dragon. Go softly.']}}

// ========== MERMAID KINGDOM ==========
function buildSea(){seed=91;const scene=new T.Scene();const deep=new T.Color(0x04324a);scene.fog=new T.FogExp2(deep,.023);gradientSky(scene,0x1a8fa8,0x02202f);skyEnv(scene,'rogland_moonlit_night');
  const hf=(x,z)=>Math.sin(x*.08)*Math.cos(z*.09)*1.3+Math.sin(x*.3+z*.22)*.25;
  const caustic=m=>{m.onBeforeCompile=s=>{s.uniforms.t=UT;s.vertexShader='varying vec3 cw;\n'+s.vertexShader.replace('#include <fog_vertex>','#include <fog_vertex>\n{vec4 q=vec4(transformed,1.);\n#ifdef USE_INSTANCING\nq=instanceMatrix*q;\n#endif\ncw=(modelMatrix*q).xyz;}');
    s.fragmentShader='uniform float t;varying vec3 cw;\n'+s.fragmentShader.replace('#include <dithering_fragment>',`#include <dithering_fragment>
    {vec2 p=cw.xz*.55;float c=0.;for(int i=1;i<4;i++){float f=float(i);p+=vec2(sin(p.y+t*.6/f),cos(p.x+t*.5/f));c+=abs(sin(p.x*.8+p.y*.6));}c=pow(1.-c/3.,3.)*2.4;gl_FragColor.rgb+=vec3(.25,.8,.85)*c*.2*exp(-length(cw-cameraPosition)*.035);}`)};return m};
  terrain(scene,200,190,hf,caustic(pbr('coast_sand_01',{color:0x9ac8c4})),5);
  scene.add(new T.HemisphereLight(0x5fc4d8,0x08202c,1.15));moonLight(scene,0x9ff4ff,1.4,15,100,10,0,0,70);
  const surf=new T.ShaderMaterial({uniforms:{t:UT},transparent:true,depthWrite:false,side:T.DoubleSide,fog:false,blending:T.AdditiveBlending,vertexShader:'varying vec3 w;void main(){w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}',
    fragmentShader:'uniform float t;varying vec3 w;void main(){vec2 p=w.xz*.16;float c=0.;for(int i=1;i<5;i++){float f=float(i);p+=vec2(sin(p.y+t*.7/f),cos(p.x+t*.6/f))*.9;c+=abs(sin(p.x+p.y*.7));}c=pow(1.-c/4.,3.);gl_FragColor=vec4(vec3(.4,.95,1.)*c,.9*exp(-length(w.xz-cameraPosition.xz)*.02));}'});
  mesh(scene,new T.PlaneGeometry(400,400),surf,0,32,0).rotation.x=Math.PI/2;
  const ray=new T.MeshBasicMaterial({color:0x9ffcff,transparent:true,opacity:.035,blending:T.AdditiveBlending,depthWrite:false,side:T.DoubleSide});
  const rays=[...Array(16)].map(()=>{const [x,z]=spot(5,55),m=mesh(scene,new T.CylinderGeometry(.5,3.5,36,10,1,true),ray,x,16,z);m.castShadow=false;return m});
  const cols=[];
  // coral
  const branch=(n)=>{const parts=[];const grow=(p,d,r,k)=>{const q=p.clone().addScaledVector(d,.45+rnd()*.3);parts.push(tube(new T.QuadraticBezierCurve3(p,p.clone().lerp(q,.5).add(V(rnd()*.2-.1,0,rnd()*.2-.1)),q),4,t=>r*(1-t*.3),6));if(k>0)for(let i=0;i<2;i++)grow(q,d.clone().add(V(rnd()*1.6-.8,rnd()*.5,rnd()*1.6-.8)).normalize(),r*.68,k-1);else parts.push(new T.SphereGeometry(r*.85,6,5).translate(q.x,q.y,q.z))};grow(V(0,0,0),V(0,1,0),.17,n);return mergeGeometries(parts.map(g=>g.toNonIndexed()))};
  const ccol=[0xff5f8d,0xff9d4a,0xc86bff,0x36d7c0,0xffd25e];
  for(let v=0;v<4;v++){inst(scene,branch(3),caustic(std({color:0xffffff,roughness:.7,emissive:0x1a0814})),70,O=>{const [x,z]=spot(6,58);O.position.set(x,hf(x,z)-.1,z);O.rotation.y=rnd()*6;O.scale.setScalar(.6+rnd()*1.9);return ccol[rnd()*5|0]})}
  inst(scene,lumpy(1,.7,4),caustic(pbr('rock_face_03',{color:0x7aa0a8})),110,O=>{const [x,z]=spot(8,70);O.position.set(x,hf(x,z),z);O.scale.setScalar(.5+rnd()*2.2);O.rotation.y=rnd()*6});
  // swaying kelp
  const kg=new T.PlaneGeometry(.7,9,3,24);kg.translate(0,4.5,0);{const p=kg.attributes.position;for(let i=0;i<p.count;i++){const y=p.getY(i);p.setX(i,p.getX(i)*(1-y/10)*(1+.3*Math.sin(y*4)))}}
  const km=std({color:0x2f8a54,side:T.DoubleSide,emissive:0x062416});km.onBeforeCompile=s=>{s.uniforms.t=UT;s.vertexShader='uniform float t;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n{float a=t*.9+instanceMatrix[3].x+position.y*.45;transformed.x+=sin(a)*position.y*.13;transformed.z+=cos(a*.8)*position.y*.09;}')};
  const kc=[...Array(46)].map(()=>spot(10,62));km.userData.noSolid=1;inst(scene,kg,km,kc.length*9,(O,i)=>{const [x,z]=kc[i/9|0],X=x+rnd()*3-1.5,Z=z+rnd()*3-1.5;O.position.set(X,hf(X,Z)-.2,Z);O.rotation.y=rnd()*6;O.scale.set(1,.5+rnd()*1.2,1)});
  // ruined colonnade and palace
  const marble=caustic(pbr('worn_mossy_plasterwall',{color:0x8fb8b4},1));
  for(let i=0;i<8;i++)for(const s of [-7,7]){const z=12-i*7,y=hf(s,z),h=i%3===2?3+rnd()*3:9;const p=[[0,0],[1.2,0],[1.2,.3],[.95,.5],[.75,.8],[.66,h],[.95,h+.3],[1.15,h+.7],[0,h+.7]].map(q=>new T.Vector2(...q));mesh(scene,new T.LatheGeometry(p,18),marble,s,y,z);cols.push([s,z,1.3])}
  const pearlM=std({color:0x8fd0e0,metalness:.75,roughness:.22,emissive:0x0c3440,envMapIntensity:1.4});
  const palace=(x,z,r,h)=>{mesh(scene,new T.CylinderGeometry(r*.92,r,h,24),marble,x,h/2-1,z);const dome=[[0,r*2],[.1,r*1.75],[r*.5,r*1.35],[r*1.02,r*.8],[r*1.1,r*.35],[r*.9,0]].map(q=>new T.Vector2(...q)).reverse();mesh(scene,new T.LatheGeometry(dome,28),pearlM,x,h-1,z);const g=sprite(0x9ffcff,r*1.6,.9);g.position.set(x,h-1+r*2.1,z);scene.add(g);
    for(let k=3;k<h-2;k+=3.2)for(let a=0;a<8;a++){const an=a/8*6.283+k;const w=mesh(scene,new T.SphereGeometry(.42,10,8),new T.MeshBasicMaterial({color:new T.Color(2.2,1.7,.8)}),x+Math.sin(an)*r*.93,k,z+Math.cos(an)*r*.93);w.scale.set(1,1.5,.4);w.rotation.y=an}cols.push([x,z,r+.8])};
  palace(0,-60,7,16);palace(-12,-56,3.4,12);palace(12,-56,3.4,12);palace(-19,-63,2.6,20);palace(19,-63,2.6,20);
  for(const s of [-1,1]){const l=new T.PointLight(0x7ffcf0,30,30,1.5);l.position.set(s*8,8,-48);scene.add(l)}
  place(scene,'gothic_statue',-4,hf(-4,-46)-.2,-46,6,.3);place(scene,'marble_bust_01',11,hf(11,8)-.2,8,2.2,-1);place(scene,'dutch_ship_medium',-30,hf(-30,-14)-3,-14,24,.8,g=>{g.rotation.z=.42;g.rotation.x=-.12});cols.push([-30,-14,7]);
  const sl=[...Array(60)].map(()=>{const [x,z]=spot(3,45);return[x,hf(x,z),z,.4+rnd(),rnd()*6]});scatter(scene,'lambis_shell',sl);scatter(scene,'treasure_chest',[[-26,hf(-26,-6),-6,2.2,1],[24,hf(24,-30),-30,2,4]]);
  // fish schools, jellyfish, bubbles
  const fg=mergeGeometries([new T.SphereGeometry(.22,10,8).scale(.45,.7,1.5),new T.ConeGeometry(.2,.3,4).rotateX(Math.PI/2).scale(.2,1,1).translate(0,0,-.45)].map(g=>g.toNonIndexed()));
  const schools=[...Array(9)].map((_,i)=>{const n=45,im=new T.InstancedMesh(fg,std({color:[0xffb13d,0x54d8ff,0xff6fae,0xd8f26a,0xc7d4ff][i%5],metalness:.55,roughness:.3,emissive:0x0c1a22}),n);im.frustumCulled=false;scene.add(im);const [x,z]=spot(5,35);return{im,x,z,y:3+rnd()*11,r:5+rnd()*12,sp:(.12+rnd()*.2)*(i%2?1:-1),o:[...Array(n)].map(()=>[rnd()*.7,(rnd()-.5)*2.4,(rnd()-.5)*3,rnd()*6])}});
  const jm=new T.MeshStandardMaterial({color:0xff9ae8,emissive:0xb03a9a,emissiveIntensity:1.2,transparent:true,opacity:.55,side:T.DoubleSide,depthWrite:false});
  const jelly=[...Array(22)].map(()=>{const g=new T.Group(),bell=mesh(g,new T.SphereGeometry(.7,18,10,0,6.283,0,1.8),jm);for(let k=0;k<8;k++){const a=k/8*6.283;mesh(g,tube(curve([[Math.cos(a)*.45,0,Math.sin(a)*.45],[Math.cos(a)*.6,-.8,Math.sin(a)*.6],[Math.cos(a)*.3,-1.7,Math.sin(a)*.3],[Math.cos(a)*.5,-2.4,Math.sin(a)*.5]]),10,t=>.035*(1-t)+.006,4),jm)}const [x,z]=spot(6,48);g.userData={x,z,y:4+rnd()*14,p:rnd()*7,bell,ghost:1};g.position.set(x,0,z);scene.add(g);return g});
  const bp=[],bc=[],bs=[];for(let i=0;i<700;i++){const [x,z]=spot(0,55);bp.push(x,rnd()*14,z);bc.push(.55,.85,1);bs.push(.05+rnd()*.12)}points(scene,bp,bc,bs,2);
  // the mermaid
  const tail=std({color:0x1fbfae,metalness:.7,roughness:.22,emissive:0x06403c,envMapIntensity:2}),skin=std({color:0xd9a78c,roughness:.6,emissive:0x2a1410}),hair=std({color:0x7a1f3a,roughness:.45,side:T.DoubleSide,emissive:0x2a0812});
  const M=new T.Group();M.userData.ghost=1;M.scale.setScalar(1.5);scene.add(M);const lower=new T.Group();M.add(lower);
  const tg=tube(curve([[0,0,.1],[0,-.1,-.5],[0,.05,-1.3],[0,0,-2.1],[0,.05,-2.6]]),48,t=>t<.15?lerp(.19,.27,t/.15):lerp(.27,.045,sm(.15,1,t)),20);mesh(lower,tg,tail);
  for(const s of [-1,1]){const sh=new T.Shape();sh.moveTo(0,0);sh.bezierCurveTo(s*.2,.25,s*.75,.4,s*.85,.85);sh.bezierCurveTo(s*.4,.7,s*.15,.55,0,.35);const f=mesh(lower,new T.ShapeGeometry(sh),std({color:0x5ff0dc,transparent:true,opacity:.8,side:T.DoubleSide,emissive:0x105a54}),0,.05,-2.55);f.rotation.x=-Math.PI/2}
  mesh(M,tube(curve([[0,0,.05],[0,.04,.3],[0,.07,.62],[0,.1,.86]]),18,t=>t<.35?lerp(.19,.14,t/.35):t<.75?lerp(.14,.21,(t-.35)/.4):lerp(.21,.07,(t-.75)/.25),18,.75),skin);
  mesh(M,new T.SphereGeometry(.09,12,10),tail,-.085,.19,.6);mesh(M,new T.SphereGeometry(.09,12,10),tail,.085,.19,.6);mesh(M,new T.SphereGeometry(.165,20,16),skin,0,.14,1.08).scale.set(.9,1,1.05);
  for(const s of [-1,1])mesh(M,tube(curve([[s*.18,.08,.72],[s*.36,.02,.5],[s*.44,0,.18],[s*.4,.05,-.1]]),18,t=>lerp(.06,.025,t),9),skin);
  mesh(M,new T.SphereGeometry(.19,18,12,0,6.283,0,1.7),hair,0,.19,1.06).rotation.x=-.5;
  const locks=[...Array(16)].map((_,i)=>{const a=(i/15-.5)*2.6,m=mesh(M,tube(curve([[Math.sin(a)*.14,.14+Math.cos(a)*.15,1.08],[Math.sin(a)*.28,.2+Math.cos(a)*.16,.65],[Math.sin(a)*.38,.16+Math.cos(a)*.15,.15],[Math.sin(a)*.5,.2,-.35-rnd()*.5]]),16,t=>.04*(1-t)+.005,6),hair);return m});
  const mg=sprite(0x7ffce8,3.5,.25);M.add(mg);
  const O=new T.Object3D();
  const update=(dt,t)=>{for(const s of schools){const a=t*s.sp,cx=s.x+Math.cos(a)*s.r,cz=s.z+Math.sin(a)*s.r,head=Math.atan2(-Math.sin(a)*s.sp,Math.cos(a)*s.sp);s.o.forEach((o,i)=>{O.position.set(cx+o[1]+Math.sin(t+o[3])*.4,s.y+o[2]*.6+Math.sin(t*2+o[3])*.2,cz+o[0]*5*Math.sin(o[3]));O.rotation.set(0,head+Math.sin(t*9+o[3])*.18,0);O.updateMatrix();s.im.setMatrixAt(i,O.matrix)});s.im.instanceMatrix.needsUpdate=true}
    for(const j of jelly){const u=j.userData,p=Math.sin(t*1.6+u.p);j.position.y=u.y+Math.sin(t*.35+u.p)*2.2;u.bell.scale.set(1-p*.12,1+p*.18,1-p*.12)}
    const a=t*.22,x=Math.cos(a)*11,z=-26+Math.sin(a)*11;M.position.set(x,6+Math.sin(t*.7)*1.5,z);M.rotation.set(Math.cos(t*.7)*-.12,-a,Math.sin(t*1.3)*.08,'YXZ');lower.rotation.x=Math.sin(t*3.2)*.16;locks.forEach((l,i)=>l.rotation.y=Math.sin(t*2+i)*.035);
    rays.forEach((r,i)=>r.rotation.z=.22+Math.sin(t*.25+i)*.08)};
  return{scene,update,friends:[[M,'The mermaid sings: “Welcome, little explorer. Look up, the sea hides things high.”']],heightAt:walkable(hf,55,cols),swim:true,floor:hf,spawn:[0,5,26,0],speed:6,stars:[[-22,2,-12],[18,14,-18],[0,7,-46]],treasure:[0,hf(0,-30),-30],
    hints:['A star rests near the sunken ship, to the west.','Look up! One floats high to the east. Swim by looking up and moving forward.','The palace doors guard the last one.']}}
// ---------- solid world: the player bumps into things ----------
let grid=new Map(),boxes=[];
const CELL=1.6,ck=(i,j)=>(i+500)*1000+(j+500);
function buildSolids(scene){grid=new Map();boxes=[];scene.updateMatrixWorld(true);
  const a=V(0,0,0),b=V(0,0,0),c=V(0,0,0),im=new T.Matrix4(),mx=new T.Matrix4();
  const walk=o=>{if(o.userData.ghost)return;
    if(o.isMesh){const mt=o.material,g=o.geometry,p=g.attributes.position;
      if(p&&!mt.userData.noSolid&&!mt.isShaderMaterial&&mt.blending!==T.AdditiveBlending&&!(mt.transparent&&mt.opacity<.6)&&mt.depthWrite!==false&&!(o.isInstancedMesh&&(o.count>1000||!o.frustumCulled))){
        const n=o.isInstancedMesh?o.count:1,idx=g.index,tris=(idx?idx.count:p.count)/3;if(!g.boundingBox)g.computeBoundingBox();
        for(let k=0;k<n;k++){if(o.isInstancedMesh){o.getMatrixAt(k,im);mx.multiplyMatrices(o.matrixWorld,im)}else mx.copy(o.matrixWorld);
          if(o.userData.model&&tris>600){const bb=g.boundingBox.clone().applyMatrix4(mx),sx=(bb.max.x-bb.min.x)*.08,sz=(bb.max.z-bb.min.z)*.08;if(bb.max.x-bb.min.x<40)boxes.push([bb.min.x+sx,bb.max.x-sx,bb.min.y,bb.max.y,bb.min.z+sz,bb.max.z-sz]);continue}
          for(let t=0;t<tris;t++){const i0=idx?idx.getX(t*3):t*3,i1=idx?idx.getX(t*3+1):t*3+1,i2=idx?idx.getX(t*3+2):t*3+2;
            a.fromBufferAttribute(p,i0).applyMatrix4(mx);b.fromBufferAttribute(p,i1).applyMatrix4(mx);c.fromBufferAttribute(p,i2).applyMatrix4(mx);
            if(Math.max(a.y,b.y,c.y)<-8||Math.min(a.y,b.y,c.y)>34)continue;
            const x0=Math.floor(Math.min(a.x,b.x,c.x)/CELL),x1=Math.floor(Math.max(a.x,b.x,c.x)/CELL),z0=Math.floor(Math.min(a.z,b.z,c.z)/CELL),z1=Math.floor(Math.max(a.z,b.z,c.z)/CELL);
            if((x1-x0+1)*(z1-z0+1)>1500)continue;const tri=new T.Triangle(a.clone(),b.clone(),c.clone());
            for(let i=x0;i<=x1;i++)for(let j=z0;j<=z1;j++){const key=ck(i,j);let l=grid.get(key);if(!l)grid.set(key,l=[]);l.push(tri)}}}}}
    for(const ch of o.children)walk(ch)};walk(scene)}
const _p=new T.Vector3(),_q=new T.Vector3();
function hitAt(x,y,z,r){for(const [x0,x1,y0,y1,z0,z1] of boxes)if(y+r>y0&&y-r<y1&&x+r>x0&&x-r<x1&&z+r>z0&&z-r<z1)return true;
  _p.set(x,y,z);const r2=r*r;for(let i=Math.floor((x-r)/CELL);i<=Math.floor((x+r)/CELL);i++)for(let j=Math.floor((z-r)/CELL);j<=Math.floor((z+r)/CELL);j++){const l=grid.get(ck(i,j));if(l)for(const t of l){t.closestPointToPoint(_p,_q);if(_q.distanceToSquared(_p)<r2)return true}}return false}
// feet = ground height; anything from knee to head blocks
const bumps=(x,feet,z)=>hitAt(x,feet+.95,z,.36)||hitAt(x,feet+1.5,z,.36);
// ========== the game ==========
const NAMES={harbour:['Moonlit Harbour','The Spellbook','📖'],forest:['Fairy Forest','The Wand','🪄'],cave:["Dragon's Cave",'The Hourglass of Hours','⏳'],sea:['Mermaid Kingdom','The Moon Pearl','🫧']};
const BUILD={harbour:buildHarbour,forest:buildForest,cave:buildCave,sea:buildSea};
let save={stars:{harbour:[],forest:[],cave:[],sea:[]},got:{},gems:{}};try{const s=JSON.parse(localStorage.getItem('fourtreasures'));if(s&&s.stars){save=s;save.gems||={}}}catch(e){}
const keep=()=>{try{localStorage.setItem('fourtreasures',JSON.stringify(save))}catch(e){}};

// sound
let ac,out,mood='harbour',bell=2;
function sound(){if(ac){ac.resume();return}try{ac=new (window.AudioContext||window.webkitAudioContext)();out=ac.createGain();out.gain.value=.7;const d=ac.createDelay(1);d.delayTime.value=.33;const fb=ac.createGain();fb.gain.value=.32;out.connect(ac.destination);out.connect(d);d.connect(fb).connect(d);fb.connect(ac.destination);
  const nb=ac.createBuffer(1,ac.sampleRate*4,ac.sampleRate),a=nb.getChannelData(0);let b=0;for(let i=0;i<a.length;i++){b=(b+.02*(Math.random()*2-1))/1.02;a[i]=b*3}
  const s=ac.createBufferSource();s.buffer=nb;s.loop=true;const lp=ac.createBiquadFilter(),g=ac.createGain();g.gain.value=.2;s.connect(lp).connect(g).connect(out);s.start();sound.lp=lp;
  const l=ac.createOscillator(),lg=ac.createGain();l.frequency.value=.12;lg.gain.value=.12;l.connect(lg).connect(g.gain);l.start();
  sound.pad=[0,1,2].map(()=>{const o=ac.createOscillator(),og=ac.createGain();og.gain.value=.02;o.connect(og).connect(out);o.start();return o});tone(mood)}catch(e){}}
const MOOD={harbour:{lp:520,pad:[146.8,220,293.7],n:[587,659,880,988,1175,1319]},forest:{lp:1400,pad:[164.8,246.9,329.6],n:[659,740,988,1109,1319,1480]},cave:{lp:220,pad:[65.4,98,130.8],n:[196,233,262,311,392]},sea:{lp:340,pad:[130.8,196,261.6],n:[523,587,784,880,1047]}};
function tone(k){mood=k;if(!ac)return;sound.lp.frequency.value=MOOD[k].lp;sound.pad.forEach((o,i)=>o.frequency.setTargetAtTime(MOOD[k].pad[i],ac.currentTime,1))}
function note(f,when=0,v=.06,len=1.6,type='sine'){if(!ac)return;const o=ac.createOscillator(),g=ac.createGain(),t=ac.currentTime+when;o.type=type;o.frequency.value=f;g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(v,t+.02);g.gain.exponentialRampToValueAtTime(.001,t+len);o.connect(g).connect(out);o.start(t);o.stop(t+len)}
const jingle=()=>[0,2,4,5,7].forEach((k,i)=>note(523*Math.pow(2,[0,2,4,5,7,9,11,12][k]/12),i*.13,.09,2));
const roar=()=>{for(let i=0;i<7;i++)note(48+Math.random()*40,i*.09,.16,1.5,'sawtooth');navigator.vibrate?.([200,80,300])};

// words
let msgT=0;function say(t,d=4){const m=$('msg');m.textContent=t;m.style.opacity=1;msgT=d}
const gemCount=()=>Object.values(save.gems).reduce((a,g)=>a+g.length,0);
function hud(){const s=save.stars[cur];$('stars').textContent=(save.got[cur]?NAMES[cur][2]+' found':['★','★','★'].map((c,i)=>i<s.length?'★':'☆').join(' '))+'  💎'+(save.gems[cur]||[]).length;$('inv').textContent=Object.keys(NAMES).map(k=>save.got[k]?NAMES[k][2]:'·').join('')}

// treasures and stars
const goldM=std({color:0xffd36a,metalness:1,roughness:.2,emissive:0x6a4300});
const starG=(()=>{const s=new T.Shape();for(let i=0;i<10;i++){const a=i/10*6.283+1.5708,r=i%2?.2:.48;s[i?'lineTo':'moveTo'](Math.cos(a)*r,Math.sin(a)*r)}const g=new T.ExtrudeGeometry(s,{depth:.1,bevelThickness:.06,bevelSize:.05,bevelSegments:2});g.center();return g})();
function marker(obj,col,beamH){const g=new T.Group();g.add(obj);g.add(sprite(col,2.6,.55));const b=new T.Mesh(new T.CylinderGeometry(.35,.55,beamH,16,1,true),new T.MeshBasicMaterial({color:col,transparent:true,opacity:.14,blending:T.AdditiveBlending,depthWrite:false,side:T.DoubleSide}));b.position.y=beamH/2-1;g.add(b);return g}
function treasureModel(k){const g=new T.Group();
  if(k==='harbour'){const cover=std({color:0x3a1450,roughness:.5,emissive:0x14061e});mesh(g,new T.BoxGeometry(.8,1.05,.06),cover,0,0,.13);mesh(g,new T.BoxGeometry(.8,1.05,.06),cover,0,0,-.13);mesh(g,new T.BoxGeometry(.1,1.05,.32),cover,-.4,0,0);mesh(g,new T.BoxGeometry(.72,.98,.2),std({color:0xf0e4c0,emissive:0x443c20}),.01,0,0);mesh(g,new T.TorusGeometry(.22,.035,8,6),goldM,.02,0,.18);mesh(g,new T.OctahedronGeometry(.11),new T.MeshBasicMaterial({color:new T.Color(1,3,4)}),.02,0,.19)}
  else if(k==='forest'){const wood=pbr('bark_brown_02',{color:0x9a7050});mesh(g,tube(curve([[0,-.8,0],[.06,-.3,.03],[-.04,.2,-.02],[0,.65,0]]),30,t=>lerp(.09,.035,t)+.02*Math.pow(Math.sin(t*26),2)*(1-t),10),wood);mesh(g,new T.TorusGeometry(.1,.022,8,20),goldM,0,-.35,0).rotation.x=1.57;mesh(g,new T.OctahedronGeometry(.16),new T.MeshBasicMaterial({color:new T.Color(2,3.5,4)}),0,.82,0).scale.y=1.6;g.rotation.z=.5}
  else if(k==='cave'){const glass=new T.MeshStandardMaterial({color:0xcfefff,transparent:true,opacity:.3,roughness:.05,metalness:.3});mesh(g,new T.LatheGeometry([[.34,-.55],[.32,-.38],[.06,-.04],[.045,0],[.06,.04],[.32,.38],[.34,.55]].map(p=>new T.Vector2(...p)),28),glass);const sand=new T.MeshBasicMaterial({color:new T.Color(3,2,.6)});mesh(g,new T.ConeGeometry(.24,.25,20),sand,0,-.4,0);mesh(g,new T.ConeGeometry(.2,.22,20),sand,0,.2,0).rotation.x=3.1416;for(const y of [-.6,.6])mesh(g,new T.CylinderGeometry(.46,.46,.09,28),goldM,0,y,0);for(let i=0;i<3;i++){const a=i*2.09;mesh(g,new T.CylinderGeometry(.035,.035,1.2,8),goldM,Math.cos(a)*.4,0,Math.sin(a)*.4)}}
  else{mesh(g,new T.SphereGeometry(.38,32,24),std({color:0xf4fbff,metalness:.7,roughness:.12,emissive:0x3a7080}));mesh(g,new T.SphereGeometry(.8,18,10,0,6.283,1.8,1.34),std({color:0xffb8d8,side:T.DoubleSide,metalness:.4,roughness:.3,emissive:0x40102a}),0,.15,0)}
  return g}

const comp=new EffectComposer(R,new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,samples:HI?4:2}));const rp=new RenderPass(new T.Scene(),cam);comp.addPass(rp);const bloom=new UnrealBloomPass(new T.Vector2(256,256),.55,.6,.86);bloom.enabled=HI;comp.addPass(bloom);comp.addPass(new OutputPass());
comp.addPass(new ShaderPass({uniforms:{tDiffuse:{value:null}},vertexShader:'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:`uniform sampler2D tDiffuse;varying vec2 v;void main(){vec3 c=texture2D(tDiffuse,v).rgb;float l=dot(c,vec3(.299,.587,.114));
  c=mix(c,vec3(l),.06);vec3 night=c*vec3(.82,.88,1.14)+vec3(.004,.006,.028),gold=c*vec3(1.09,.99,.82);c=mix(night,gold,smoothstep(.45,.85,l));c=(c-.5)*1.05+.49;
  c*=1.-.28*smoothstep(.35,.85,distance(v,vec2(.5)));gl_FragColor=vec4(c,1.);}`}));
function resize(){R.setSize(innerWidth,innerHeight);cam.aspect=innerWidth/innerHeight;cam.fov=cam.aspect<1?72:56;cam.updateProjectionMatrix();comp.setPixelRatio(R.getPixelRatio());comp.setSize(innerWidth,innerHeight);PX.value=innerHeight*R.getPixelRatio()/(2*Math.tan(cam.fov*Math.PI/360))}
addEventListener('resize',resize);resize();

let cur='harbour',W=null,playing=false,stars=[],treasure=null,trail=[],fire=null,busy=false;
const pos=V(0,0,0);let yaw=0,pitch=0,eye=0,phase=0;
const gemG=new T.OctahedronGeometry(.22);let gems=[],greet=0;
function reachable(){const [sx,sy,sz]=W.spawn,free=(X,h,Z)=>!bumps(X,h,Z),st=.7,seen=new Set(),q=[[sx+.03,sz+.03,sy]],out=[];while(q.length&&out.length<9000){const [x,z,y]=q.pop();for(const [dx,dz] of [[st,0],[-st,0],[0,st],[0,-st]]){const X=x+dx,Z=z+dz,h=W.heightAt(X,Z,y);if(h===null)continue;const k=Math.round(X/st)+','+Math.round(Z/st);if(seen.has(k)||!free(X,h,Z))continue;seen.add(k);q.push([X,Z,h]);out.push([X,h,Z])}}return out}
function placeGems(){const got=save.gems[cur]||(save.gems[cur]=[]),spots=[];
  if(W.swim){for(let i=0;spots.length<12&&i<999;i++){const x=rnd()*80-40,z=rnd()*70-45;if(W.heightAt(x,z)!==null&&!hitAt(x,3+rnd(),z,1))spots.push([x,2.5+rnd()*12,z])}}
  else{const c=reachable();for(let i=0;spots.length<12&&i<4000;i++){const p=c[rnd()*c.length|0];if(spots.every(s=>Math.hypot(s[0]-p[0],s[2]-p[2])>(i<2000?9:4)))spots.push([p[0],p[1]+1.2,p[2]])}}
  const mat=new T.MeshBasicMaterial({color:new T.Color(.9,2.2,3.2)});
  gems=spots.map((p,i)=>{if(got.includes(i))return null;const g=new T.Group();g.add(new T.Mesh(gemG,mat),sprite(0x6fd8ff,1.3,.45));g.children[0].scale.y=1.5;g.position.set(...p);W.scene.add(g);return g})}
let props=[];const knock=(g,r)=>props.push({g,r,t:-1});
function toSpawn(){const [x,y,z,w]=W.spawn;pos.set(x,y,z);eye=y;yaw=w;pitch=-.03}
function dispose(s){s.traverse(o=>{o.geometry?.dispose?.();o.dispose?.()})}
function addTreasure(){const [x,y,z]=W.treasure;treasure=marker(treasureModel(cur),0xffe0a0,14);treasure.position.set(x,y+(W.swim?2:1.5),z);W.scene.add(treasure)}
async function enter(k){if(busy)return;busy=true;W?.scene.environment?.dispose();sound();playing=false;for(const id of ['map','start','mapB','stars','inv','hintB','joy'])$(id).classList.add('hide');$('loading').classList.remove('hide');$('lname').textContent=NAMES[k][0];$('load').textContent='Opening the portal…';
  await new Promise(r=>setTimeout(r,60));if(W){dispose(W.scene);W=null}for(const m in modelCache)delete modelCache[m];pending.length=0;
  cur=k;props=[];W=BUILD[k]();
  if(!HI){const L=[];W.scene.traverse(o=>o.isPointLight&&L.push(o));L.sort((a,b)=>b.intensity-a.intensity).slice(4).forEach(l=>l.removeFromParent())}tone(k);
  await Promise.race([Promise.all(pending).then(()=>Promise.all(pending)),new Promise(r=>setTimeout(r,45000))]);
  rp.scene=W.scene;const loose=props.map(p=>p.g);loose.forEach(g=>g.userData.ghost=1);buildSolids(W.scene);toSpawn();trail=[];treasure=null;fire=null;
  stars=W.stars.map((p,i)=>{if(save.stars[k].includes(i)||save.got[k])return null;const m=new T.Mesh(starG,new T.MeshBasicMaterial({color:new T.Color(3.5,2.5,.8)}));const g=marker(m,0xffc850,9);g.position.set(p[0],p[1]+(W.swim?0:1.3),p[2]);W.scene.add(g);return g});
  if(save.stars[k].length>=3&&!save.got[k])addTreasure();
  if(Object.keys(NAMES).every(n=>save.got[n])&&k==='harbour')startFireworks();
  placeGems();R.shadowMap.needsUpdate=true;$('loading').classList.add('hide');for(const id of ['mapB','stars','inv','hintB','joy'])$(id).classList.remove('hide');hud();playing=true;busy=false;
  setTimeout(()=>{R.shadowMap.needsUpdate=true},2500);
  say(fire?'All four treasures are home. The night is celebrating you! ✨':save.got[k]?'You have already found '+NAMES[k][1]+'. Wander as you like.':k==='cave'?'Find 3 stars. Tiptoe near the dragon: push gently.':k==='sea'?'Find 3 stars. Look up or down and push forward to swim.':'Find the 3 hidden stars to wake '+NAMES[k][1]+'.',6)}
function showMap(){paused=false;$('pause').classList.add('hide');ac?.resume();playing=false;msgT=0;$('msg').style.opacity=0;const m=$('map');m.classList.remove('hide');for(const id of ['mapB','stars','inv','hintB','joy'])$(id).classList.add('hide');
  const all=Object.keys(NAMES).every(n=>save.got[n]);
  m.innerHTML='<h1>The Magic Map</h1><div>💎 '+gemCount()+' of 48 moon gems'+(gemCount()>=48?' · 👑 Keeper of the Moon':'')+'</div>'+Object.entries(NAMES).map(([k,v])=>`<button class="card" data-k="${k}">${v[2]} ${v[0]}<small>${save.got[k]?v[1]+' found ✓':v[1]+' · '+save.stars[k].length+' of 3 stars'}</small></button>`).join('')+(all?'<button class="btn" data-k="harbour">🎆 The Celebration</button>':'')+'<button class="card" id="again" style="text-align:center;font-size:14px">Start over</button>';
  m.querySelectorAll('[data-k]').forEach(b=>b.onclick=()=>enter(b.dataset.k));let sure=false;$('again').onclick=e=>{if(!sure){sure=true;e.target.textContent='Tap again to erase progress';return}save={stars:{harbour:[],forest:[],cave:[],sea:[]},got:{},gems:{}};keep();showMap()}}
// ---------- app: full screen, pause, back button, offline ----------
let paused=false;
const fullscreen=async()=>{try{await document.documentElement.requestFullscreen({navigationUI:'hide'});await screen.orientation.lock('landscape')}catch(e){}};
const arm=()=>{if(history.state!=='game')history.pushState('game','')};
function pause(){if(paused||$('start').classList.contains('hide')===false)return;paused=true;jx=jy=0;jid=lid=null;knob.style.transform='';ac?.suspend();$('pause').classList.remove('hide')}
function resume(){paused=false;$('pause').classList.add('hide');ac?.resume();arm();fullscreen();last=performance.now()}
$('go').onclick=()=>{sound();fullscreen();arm();$('start').classList.add('hide');showMap()};
$('mapB').onclick=pause;$('resume').onclick=resume;$('toMap').onclick=()=>{resume();showMap()};
$('q').textContent=$('q2').textContent='Graphics: '+(HI?'Beautiful':'Smooth');
$('q').onclick=$('q2').onclick=()=>{try{localStorage.setItem('eternia-q',HI?'smooth':'beautiful')}catch(e){}location.reload()};
addEventListener('popstate',pause);
document.addEventListener('visibilitychange',()=>{if(document.hidden){ac?.suspend();pause()}else if(!paused)ac?.resume()});
addEventListener('pagehide',()=>ac?.suspend());
let installer=null;addEventListener('beforeinstallprompt',e=>{e.preventDefault();installer=e;$('install').classList.remove('hide')});
$('install').onclick=()=>{installer?.prompt();$('install').classList.add('hide')};
if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
(async()=>{const b=$('dl');if(!('caches'in window)){b.classList.add('hide');return}
  try{const {version,files,mb}=await (await fetch('files.json')).json(),c=await caches.open(version);
  const missing=async()=>{const m=[];for(const f of files)if(!await c.match(f))m.push(f);return m};
  const done=()=>{b.textContent='✓ Downloaded. Plays offline';b.disabled=true};
  if(!(await missing()).length)return done();b.textContent=`⬇ Download game (${mb} MB)`;
  b.onclick=async()=>{b.disabled=true;const need=await missing();let n=0;try{for(const f of need){const r=await fetch(f,{cache:'reload'});if(!r.ok)throw 0;await c.put(f,r);b.textContent=`Downloading… ${Math.round(++n/need.length*100)}%`}done()}catch(e){b.textContent='Stopped. Tap to continue';b.disabled=false}}}catch(e){b.classList.add('hide')}})();

function target(){const i=stars.findIndex(s=>s);if(i>=0){let best=null,bi=0;stars.forEach((s,k)=>{if(s&&(!best||s.position.distanceTo(cam.position)<best.position.distanceTo(cam.position))){best=s;bi=k}});return[best.position,W.hints[bi]]}return treasure?[treasure.position,'The treasure has woken. Follow the golden light.']:null}
$('hintB').onclick=()=>{const a=target();if(!a){say('This place has given you its treasure. Open the map.');return}say(a[1],5);note(1319,0,.08);note(1760,.12,.06);
  const from=cam.position.clone().add(V(0,-.5,-2).applyQuaternion(cam.quaternion)),dir=a[0].clone().sub(from),len=Math.min(dir.length(),18);dir.normalize();
  for(let i=0;i<60;i++){const s=sprite(0xffe08a,.3+Math.random()*.25);s.visible=false;W.scene.add(s);trail.push({s,from,dir,len,t:-i*.04})}};

// fireworks for the finale
function startFireworks(){const list=[];fire={list,wait:0}}
function fireworks(dt){fire.wait-=dt;if(fire.wait<0){fire.wait=.35;const c=new T.Color().setHSL(Math.random(),1,.62),o=V((Math.random()-.5)*44,22+Math.random()*24,-60-Math.random()*25).applyAxisAngle(V(0,1,0),yaw).add(pos);
    c.multiplyScalar(2.6);for(let i=0;i<80;i++){const s=sprite(c,1.7);s.material.fog=false;s.position.copy(o);W.scene.add(s);fire.list.push({s,v:V(Math.random()-.5,Math.random()-.5,Math.random()-.5).normalize().multiplyScalar(8+Math.random()*7),l:1.6})}note(90,0,.12,.8,'triangle')}
  fire.list=fire.list.filter(p=>{p.l-=dt;if(p.l<=0){W.scene.remove(p.s);p.s.material.dispose();return false}p.v.y-=dt*5;p.v.multiplyScalar(1-dt*1.2);p.s.position.addScaledVector(p.v,dt);p.s.material.opacity=Math.min(1,p.l);return true})}

// controls
let jx=0,jy=0,jid=null,lid=null,lx=0,ly=0;const joy=$('joy'),knob=$('knob');
function stick(e){const r=joy.getBoundingClientRect();let dx=e.clientX-r.left-56,dy=e.clientY-r.top-56;const m=Math.hypot(dx,dy);if(m>42){dx*=42/m;dy*=42/m}jx=dx/42;jy=-dy/42;knob.style.transform=`translate(${dx}px,${dy}px)`}
joy.addEventListener('pointerdown',e=>{sound();jid=e.pointerId;joy.setPointerCapture(jid);stick(e)});
R.domElement.addEventListener('pointerdown',e=>{sound();lid=e.pointerId;lx=e.clientX;ly=e.clientY;R.domElement.setPointerCapture(lid)});
addEventListener('pointermove',e=>{if(e.pointerId===jid)stick(e);else if(e.pointerId===lid){yaw-=(e.clientX-lx)*.0038;pitch=clamp(pitch-(e.clientY-ly)*.0034,-1.1,1.1);lx=e.clientX;ly=e.clientY}});
const end=e=>{if(e.pointerId===jid){jid=null;jx=jy=0;knob.style.transform=''}if(e.pointerId===lid)lid=null};addEventListener('pointerup',end);addEventListener('pointercancel',end);
const keys={};addEventListener('keydown',e=>keys[e.key]=1);addEventListener('keyup',e=>keys[e.key]=0);

function step(dt,t){
  const f=clamp(jy+(keys.ArrowUp||keys.w?1:0)-(keys.ArrowDown||keys.s?1:0),-1,1),s=clamp(jx+(keys.ArrowRight||keys.d?1:0)-(keys.ArrowLeft||keys.a?1:0),-1,1),move=Math.min(1,Math.hypot(f,s)),v=W.speed*dt;
  const cp=W.swim?Math.cos(pitch):1,dx=(-Math.sin(yaw)*f*cp+Math.cos(yaw)*s)*v,dz=(-Math.cos(yaw)*f*cp-Math.sin(yaw)*s)*v;
  if(W.swim){const stuck=hitAt(pos.x,pos.y,pos.z,.4),open=(X,Y,Z)=>W.heightAt(X,Z)!==null&&(stuck||!hitAt(X,Y,Z,.4));
    if(open(pos.x+dx,pos.y,pos.z+dz)){pos.x+=dx;pos.z+=dz}else if(open(pos.x+dx,pos.y,pos.z))pos.x+=dx;else if(open(pos.x,pos.y,pos.z+dz))pos.z+=dz;
    const ny=clamp(pos.y+Math.sin(pitch)*f*v,W.floor(pos.x,pos.z)+1.3,24);if(open(pos.x,ny,pos.z))pos.y=ny;cam.position.set(pos.x,pos.y+Math.sin(t*1.2)*.12,pos.z)}
  else{const stuck=bumps(pos.x,pos.y,pos.z);let h;const go=(X,Z)=>(h=W.heightAt(X,Z,pos.y))!==null&&(stuck||!bumps(X,h,Z))&&(pos.x=X,pos.z=Z,pos.y=h,true);
    if(move>0&&!go(pos.x+dx,pos.z+dz)&&!go(pos.x+dx,pos.z))go(pos.x,pos.z+dz);
    for(const p of props){const ox=p.g.position.x-pos.x,oz=p.g.position.z-pos.z,d=Math.hypot(ox,oz);if(d<p.r+.3&&Math.abs(p.g.position.y-pos.y)<1){
      if(p.t<0){p.t=0;p.dir=V(ox,0,oz).normalize();p.axis=V(p.dir.z,0,-p.dir.x);p.q=p.g.quaternion.clone();p.from=p.g.position.clone();note(90,0,.12,.35,'triangle');navigator.vibrate?.(40)}
      else if(p.t>=1){const k=(p.r+.3-d)/(d||1);pos.x-=ox*k;pos.z-=oz*k}}}
    phase+=dt*move*9;eye+=(pos.y-eye)*Math.min(1,dt*10);cam.position.set(pos.x,eye+1.75+Math.sin(phase)*.045,pos.z)}
  for(const p of props)if(p.t>=0&&p.t<1){p.t=Math.min(1,p.t+dt*2.2);const e=p.t*p.t;p.g.quaternion.setFromAxisAngle(p.axis,e*1.5708).multiply(p.q);p.g.position.copy(p.from).addScaledVector(p.dir,e*.9);p.g.position.y+=e*.4}
  cam.rotation.set(pitch,yaw,0,'YXZ');
  W.update(dt,t,{move,say,roar,reset:toSpawn});
  const near=(p)=>Math.hypot(p.x-cam.position.x,p.z-cam.position.z)<2.2&&Math.abs(p.y-cam.position.y)<3.2;
  stars.forEach((g,i)=>{if(!g)return;g.children[0].rotation.y=t*1.8;if(near(g.position)){W.scene.remove(g);stars[i]=null;save.stars[cur].push(i);keep();hud();jingle();navigator.vibrate?.(60);
    if(save.stars[cur].length>=3){addTreasure();say(NAMES[cur][1]+' has woken! Follow the golden light.',6)}else say('A star! '+(3-save.stars[cur].length)+' to go.',3)}});
  gems.forEach((g,i)=>{if(!g)return;g.children[0].rotation.y=t*2+i;if(near(g.position)){W.scene.remove(g);gems[i]=null;save.gems[cur].push(i);keep();hud();const n=MOOD[cur].n;note(n[i%n.length]*2,0,.07,.7);note(n[(i+2)%n.length]*2,.09,.05,.7);
    if(save.gems[cur].length===12)say(gemCount()>=48?'👑 All 48 moon gems! You are the Keeper of the Moon.':'💎 Every moon gem here is yours!',5)}});
  greet-=dt;if(greet<0&&W.friends){for(const [o,text] of W.friends){if(o.getWorldPosition(V(0,0,0)).distanceTo(cam.position)<4.5){say(text,4);greet=25;break}}}
  if(treasure){treasure.children[0].rotation.y=t;treasure.children[0].position.y=Math.sin(t*2)*.15;if(near(treasure.position)){W.scene.remove(treasure);treasure=null;save.got[cur]=true;keep();hud();jingle();setTimeout(jingle,700);navigator.vibrate?.([80,60,160]);
    const all=Object.keys(NAMES).every(n=>save.got[n]);say(all?'✨ All four treasures found! Open the map for the Celebration.':'✨ You found '+NAMES[cur][1]+'! Open the map for your next place.',9)}}
  trail=trail.filter(p=>{p.t+=dt;if(p.t<0)return true;const k=p.t/1.6;if(k>=1){W.scene.remove(p.s);return false}p.s.visible=true;p.s.position.copy(p.from).addScaledVector(p.dir,p.len*k);p.s.position.y+=Math.sin(k*9+p.t)*.35;p.s.material.opacity=Math.sin(k*3.14);return true});
  if(fire)fireworks(dt);
  bell-=dt;if(bell<0){const n=MOOD[cur].n,slow=cur==='cave'?.75:.42;let k=Math.random()*n.length|0;const count=4+(Math.random()*5|0);for(let i=0;i<count;i++){k=clamp(k+[-2,-1,-1,1,1,2][Math.random()*6|0],0,n.length-1);note(n[k],i*slow,.032,2.2);if(i%4===0)note(n[k]/4,i*slow,.035,3,'triangle')}bell=count*slow+1.5+Math.random()*3}
}
let last=performance.now(),acc=0,frames=0,low=false;
R.setAnimationLoop(now=>{const raw=(now-last)/1000;last=now;const dt=Math.min(.05,raw),t=now/1000;
  msgT-=dt;if(msgT<0)$('msg').style.opacity=0;
  if(!playing||!W||paused)return;UT.value=t;step(dt,t);comp.render();
  if(++frames>30){acc+=raw;if(frames===120){if(acc/90>.038&&R.getPixelRatio()>.7){R.setPixelRatio(Math.max(.7,R.getPixelRatio()*.82));resize()}acc=0;frames=0}}});
window.__q={enter,pos,mm(){return __q.W},set(x,y,z,w,p){pos.set(x,y,z);eye=y;yaw=w;pitch=p},get W(){return W},get playing(){return playing},showMap,save:()=>save,get gems(){return gems},collect(){const a=target();if(a){pos.set(a[0].x,a[0].y-(W.swim?0:1.3),a[0].z);eye=pos.y}}};
