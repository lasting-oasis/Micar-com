// Build a single offline file from the pinned artist meshes and the nine comparison pairs.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { createRequire } = require('node:module');
const sim = createRequire(path.resolve(__dirname, '../../apps/sim/package.json'));
const bundler = createRequire(sim.resolve('vite/package.json'))('esbuild');
const library = path.resolve(path.dirname(sim.resolve('three')), '..');
const [input, output] = process.argv.slice(2);
if (!input || !output) throw Error('Use node build.cjs <directory with meshes and captures> <output.html>');
const records=require('./models.json');
const binary=(id,bytes)=>'<script type="application/octet-stream" id="'+id+'">'+bytes.toString('base64')+'</script>';
const chunks=['<script type="application/json" id="records">'+JSON.stringify(records)+'</script>'];
for(const r of records){
  const asset=fs.readFileSync(path.join(input,r.key+'.glb'));
  if(crypto.createHash('sha256').update(asset).digest('hex')!==r.sha)throw Error('Unexpected source '+r.name);
  chunks.push(binary('mesh-'+r.key,asset));
  for(const variant of ['game','reference'])for(const view of ['front','side','rear']){
    const id=[r.key,variant,view].join('-');chunks.push(binary(id,fs.readFileSync(path.join(input,id+'.jpg'))));
  }
}
for(const [id,file] of [['decoder-js','draco_wasm_wrapper.js'],['decoder-wasm','draco_decoder.wasm']])
  chunks.push(binary(id,fs.readFileSync(path.join(library,'examples/jsm/libs/draco/gltf',file))));
const bundle=bundler.buildSync({entryPoints:[path.join(__dirname,'viewer.mjs')],bundle:true,write:false,minify:true,
  format:'iife',alias:{three:library},legalComments:'inline'});
chunks.push('<script>'+bundle.outputFiles[0].text.replace(/<\/script/gi,'<\\/script')+'</script>');
fs.writeFileSync(output,fs.readFileSync(path.join(__dirname,'studio.html'),'utf8').replace('<!--PAYLOAD-->',()=>chunks.join('\n')));
