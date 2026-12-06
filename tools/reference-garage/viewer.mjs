import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
const data=JSON.parse(document.getElementById('records').textContent);
const $=s=>document.getElementById(s);
const bytes=id=>Uint8Array.from(atob($(id).textContent),c=>c.charCodeAt(0));
const urls=new Map();
function resource(id,type) {
  if(!urls.has(id)) urls.set(id,URL.createObjectURL(new Blob([bytes(id)],{type})));
  return urls.get(id);
}
const holder=$('stage'), canvas=$('model'), select=$('selection'), note=$('note');
let renderer, controls, camera, scene, loader, generation=0, active, key='ferrari', mode='model', view='front';
const cached=new Map();
const views={front:[.71,.29],side:[Math.PI/2,.10],rear:[2.48,.29]};
function frame(){
  const size=holder.getBoundingClientRect();
  if(!size.width||!size.height||!renderer)return;
  renderer.setSize(size.width,size.height,false);camera.aspect=size.width/size.height;camera.updateProjectionMatrix();
  renderer.render(scene,camera);
}
function preset(){
  if(!controls)return;
  const [az,elev]=views[view],distance=Math.max(6.2,6.1/camera.aspect);
  controls.target.set(0,.72,0);
  camera.position.set(Math.sin(az)*Math.cos(elev)*distance,.72+Math.sin(elev)*distance,Math.cos(az)*Math.cos(elev)*distance);
  controls.update();frame();
}
function init(){
  renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:false});
  renderer.setPixelRatio(Math.min(2,devicePixelRatio));renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  scene=new THREE.Scene();scene.background=new THREE.Color('#242a2e');
  const pm=new THREE.PMREMGenerator(renderer),room=new RoomEnvironment();
  scene.environment=pm.fromScene(room,.055).texture;pm.dispose();room.dispose();
  scene.add(new THREE.HemisphereLight(0xf1f5ff,0x96928b,1.5));
  const light=new THREE.DirectionalLight(0xfff1e3,1.8);light.position.set(-4,7,4);scene.add(light);
  const floor=new THREE.Mesh(new THREE.CircleGeometry(23,96),new THREE.MeshStandardMaterial({color:'#42494b',roughness:.8,metalness:.1}));floor.rotation.x=-Math.PI/2;floor.position.y=-.01;scene.add(floor);
  camera=new THREE.PerspectiveCamera(36,1,.03,90);controls=new OrbitControls(camera,canvas);
  controls.minDistance=2;controls.maxDistance=15;controls.maxPolarAngle=Math.PI*.495;controls.enablePan=false;controls.addEventListener('change',frame);
  const manager=new THREE.LoadingManager();manager.setURLModifier(url=>url.endsWith('draco_wasm_wrapper.js')?resource('decoder-js','text/javascript'):url.endsWith('draco_decoder.wasm')?resource('decoder-wasm','application/wasm'):url);
  const draco=new DRACOLoader(manager);draco.setDecoderConfig({type:'wasm'});draco.setWorkerLimit(2);
  loader=new GLTFLoader(manager).setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder);
  new ResizeObserver(frame).observe(holder);frame();preset();
}
function prepare(root,rec){
  const wrapper=new THREE.Group();root.rotation.y+=rec.key==='bmw'?0:Math.PI;wrapper.add(root);
  wrapper.updateMatrixWorld(true);const b=new THREE.Box3().setFromObject(wrapper,true),c=b.getCenter(new THREE.Vector3()),scale=4.65/(b.max.z-b.min.z);
  wrapper.scale.setScalar(scale);wrapper.position.set(-c.x*scale,-b.min.y*scale,-c.z*scale);
  root.traverse(o=>{
    if(!o.isMesh)return;
    const m=o.material,n=m.name;
    if(rec.key==='bmw'&&n==='Mesheslivery1Mtl'){o.visible=false;return;}
    if((rec.key==='bmw'&&/m8rim/i.test(n))||(rec.key==='ferrari'&&(/^rim_|^wheel(?:_?\d*)$/.test(o.name)))){
      o.material=new THREE.MeshStandardMaterial({color:'#80858b',roughness:.27,metalness:.9});return;
    }
    if(rec.key==='ferrari'&&n==='Glass_Gray'){m.color.set('#33444f');m.transparent=true;m.opacity=.23;m.depthWrite=false;m.roughness=.08;m.metalness=.13;}
    const paint=rec.key==='ferrari'?n==='Body_Color':rec.key==='bmw'?n==='Meshesbody151Mtl':o.name.includes('primary')&&!o.name.includes('primary004');
    if(paint)o.material=new THREE.MeshPhysicalMaterial({color:rec.color,metalness:.38,roughness:.25,clearcoat:1,clearcoatRoughness:.08});
  });
  return wrapper;
}
function compare(){
  for(const which of ['game','reference'])$(which+'-photo').src=resource([key,which,view].join('-'),'image/jpeg');
}
async function show(){
  const id=++generation, rec=data.find(x=>x.key===key);
  $('title').textContent=rec.name;$('spec').textContent=rec.spec;$('identity').textContent=rec.game+'  ·  '+rec.match;
  $('author').textContent=rec.credit;$('author').href=rec.source;
  $('comparison').hidden=mode!=='compare';holder.hidden=mode==='compare';
  $('inspect').setAttribute('aria-pressed',String(mode==='model'));$('compare').setAttribute('aria-pressed',String(mode==='compare'));
  document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===view)));
  compare();
  if(mode==='compare')return;
  try{
    if(!renderer)init();
    note.textContent='Loading geometry…';note.hidden=false;
    if(!cached.has(key))cached.set(key,loader.parseAsync(bytes('mesh-'+key).buffer,'').then(a=>prepare(a.scene,rec)));
    const obj=await cached.get(key);if(id!==generation)return;
    if(active)scene.remove(active);active=obj;scene.add(active);note.hidden=true;frame();preset();
  }catch(e){note.hidden=false;note.textContent='3D could not open. Choose Garage comparison to see the rendered models.';console.error(e);}
}
for(const rec of data){const opt=document.createElement('option');opt.value=rec.key;opt.textContent=rec.name;select.add(opt);}
select.onchange=()=>{key=select.value;show()};
$('compare').onclick=()=>{mode='compare';show()};$('inspect').onclick=()=>{mode='model';show()};
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{view=b.dataset.view;show()});
show();
