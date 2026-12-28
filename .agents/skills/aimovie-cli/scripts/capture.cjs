'use strict';
const {spawn,execFileSync} = require('node:child_process');
const {once} = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {sample} = require('./editor.cjs');
const {findPython} = require('./python.cjs');

function geometry(T) {
  const cube = new T.BoxGeometry();
  return {
    cube, set:cube, sphere:new T.SphereGeometry(0.5,24,24),
    cylinder:new T.CylinderGeometry(0.5,0.5,1,24),
    cone:new T.ConeGeometry(0.5,1,24), plane:new T.PlaneGeometry(),
    torus:new T.TorusGeometry(0.4,0.15,16,32),
    body:new T.CapsuleGeometry(0.22,0.6,8,16),
    head:new T.SphereGeometry(0.16,16,16).translate(0,0.55,0),
    direction:new T.CylinderGeometry(0.02,0.02,0.4,8).rotateX(Math.PI/2).translate(0,0.55,0.32),
    arrow:new T.ConeGeometry(0.065,0.15,8).rotateX(Math.PI/2).translate(0,0.55,0.59)
  };
}

// A CPU viewfinder for machines without a display or a WebGL context.
function viewfinder(studio, scene, width, height) {
  const T = studio.THREE;
  const meshes = geometry(T);
  const camera = new T.PerspectiveCamera(45,width/height,0.1,50);
  const depth = new Float32Array(width*height);
  const pixels = Buffer.alloc(width*height*3);
  const light = new T.Vector3(6,8,4).normalize();
  const fill = new T.Vector3(-4,3,-5).normalize();
  function pixel(x,y,z,color) {
    const index = y*width+x;
    if (z < camera.near || z > camera.far || z >= depth[index]) return;
    depth[index] = z;
    const offset = index*3;
    if (scene.depthMode) {
      const gray = Math.round(255*Math.max(0,1-z/scene.depthRange));
      pixels[offset] = pixels[offset+1] = pixels[offset+2] = gray;
    } else {
      pixels[offset] = color[0];
      pixels[offset+1] = color[1];
      pixels[offset+2] = color[2];
    }
  }
  function project(vertex) {
    const z = -vertex.z;
    if (z <= 0) return null;
    vertex.applyMatrix4(camera.projectionMatrix);
    return {x:(1+vertex.x)*width/2,y:(1-vertex.y)*height/2,z};
  }
  function line(a,b,color) {
    if (!a || !b) return;
    const steps = Math.min(4*width,Math.ceil(Math.max(Math.abs(b.x-a.x),Math.abs(b.y-a.y))));
    for (let i=0;i<steps;i++) {
      const t=i/steps, x=Math.floor(a.x+t*(b.x-a.x)), y=Math.floor(a.y+t*(b.y-a.y));
      if (x>=0 && x<width && y>=0 && y<height) pixel(x,y,1/((1-t)/a.z+t/b.z),color);
    }
  }
  function triangle(a,b,c,color) {
    if (!a || !b || !c) return;
    const dx=b.x-a.x, dy=b.y-a.y, ex=c.x-a.x, ey=c.y-a.y;
    const area=dx*ey-dy*ex;
    if (Math.abs(area)<1e-8) return;
    const left=Math.max(0,Math.floor(Math.min(a.x,b.x,c.x)));
    const right=Math.min(width-1,Math.ceil(Math.max(a.x,b.x,c.x)));
    const top=Math.max(0,Math.floor(Math.min(a.y,b.y,c.y)));
    const bottom=Math.min(height-1,Math.ceil(Math.max(a.y,b.y,c.y)));
    for (let y=top;y<=bottom;y++) {
      for (let x=left;x<=right;x++) {
        const u=((x+0.5-a.x)*ey-(y+0.5-a.y)*ex)/area;
        const v=((y+0.5-a.y)*dx-(x+0.5-a.x)*dy)/area;
        if (u>=0 && v>=0 && u+v<=1) pixel(x,y,1/((1-u-v)/a.z+u/b.z+v/c.z),color);
      }
    }
  }
  function draw(proxy,mesh) {
    const rotation = new T.Quaternion().setFromEuler(new T.Euler(...proxy.rotation));
    const world = new T.Matrix4().compose(new T.Vector3(...proxy.position), rotation, new T.Vector3(...proxy.scale));
    const normalMatrix = new T.Matrix3().getNormalMatrix(world);
    const modelView = new T.Matrix4().multiplyMatrices(camera.matrixWorldInverse,world);
    const pos=mesh.attributes.position, normals=mesh.attributes.normal, indices=mesh.index.array;
    const vertices = Array.from({length:pos.count},(_,i)=>project(new T.Vector3().fromBufferAttribute(pos,i).applyMatrix4(modelView)));
    const base=new T.Color(proxy.color);
    for (let i=0;i<indices.length;i+=3) {
      const a=indices[i], b=indices[i+1], c=indices[i+2];
      const normal = new T.Vector3().fromBufferAttribute(normals,a)
        .add(new T.Vector3().fromBufferAttribute(normals,b))
        .add(new T.Vector3().fromBufferAttribute(normals,c)).applyNormalMatrix(normalMatrix);
      const brightness=0.6+0.7*Math.max(0,normal.dot(light));
      const blue=0.25*Math.max(0,normal.dot(fill));
      const rgb=base.clone().multiply(new T.Color(brightness+blue*0.12,brightness+blue*0.38,brightness+blue))
        .convertLinearToSRGB().toArray().map(v=>Math.round(Math.min(1,v)*255));
      triangle(vertices[a],vertices[b],vertices[c],rgb);
    }
  }
  return frame=>{
    const pose=sample(studio,scene,frame);
    depth.fill(Infinity);
    pixels.fill(0);
    camera.position.fromArray(pose.camera.position);
    camera.lookAt(new T.Vector3(...pose.camera.target));
    camera.rotateZ(T.MathUtils.degToRad(pose.camera.roll));
    camera.fov=pose.camera.fov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const ground=(x,z)=>project(new T.Vector3(x,0,z).applyMatrix4(camera.matrixWorldInverse));
    for (let i=-10;i<=10;i++) {
      const color=i===0 ? [30,30,46] : [22,22,31];
      line(ground(-10,i),ground(10,i),color);
      line(ground(i,-10),ground(i,10),color);
    }
    for (const proxy of pose.proxies) {
      const parts=proxy.kind==='character' ? ['body','head','direction','arrow'] : [proxy.kind];
      for (const part of parts) draw(proxy,meshes[part]);
    }
    return pixels;
  };
}
async function capture(studio,scene,project_id,call) {
  const height=studio.previs.RENDER_RESOLUTIONS.find(r=>r.id===scene.renderResolution).height;
  const width=Math.round(height*studio.previs.aspectRatioValue(scene.aspectRatio)/2)*2;
  const render=viewfinder(studio,scene,width,height);
  const python=findPython(studio.root,'imageio_ffmpeg');
  const ffmpeg=execFileSync(python,['-c','import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())'],{encoding:'utf8'}).trim();
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'aimovie-'));
  const file=path.join(directory,'previs.webm');
  try {
    const encoder=spawn(ffmpeg,['-loglevel','error','-f','rawvideo','-pix_fmt','rgb24',
      '-s',width+'x'+height,'-r',String(scene.fps),'-i','pipe:0','-an','-c:v','libvpx-vp9',
      '-pix_fmt','yuv420p','-deadline','realtime','-cpu-used','5','-b:v','0','-crf','25',file],
      {windowsHide:true,stdio:['pipe','ignore','inherit']});
    const done=once(encoder,'close');
    try {
      for (let i=0;i<scene.durationFrames;i++) {
        await new Promise((resolve,reject)=>encoder.stdin.write(render(i),err=>err?reject(err):resolve()));
      }
      encoder.stdin.end();
      const [exit]=await done;
      if (exit) throw Error('FFmpeg failed '+exit);
    } finally {
      if (encoder.exitCode===null) encoder.kill();
    }
    return await call('render_previs_to_mp4',{project_id,form:{file,resolution:scene.renderResolution,aspect_ratio:scene.aspectRatio}});
  } finally {
    fs.rmSync(directory,{recursive:true,force:true});
  }
}
module.exports={capture};