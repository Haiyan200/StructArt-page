(()=>{
/* An articulated Gaussian is projected as an ellipse from its 3D covariance.
   SH coefficients retain the trained view-dependent appearance. */
const vertexSource = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D geometry, harmonics;
uniform mat4 view, projection, joints[32];
uniform vec2 viewport;
uniform vec3 eye;
uniform int highlightedPart;
layout(location=0) in vec2 corner;
layout(location=1) in uint index;
out vec2 local;
flat out vec4 color;
vec4 readTex(highp sampler2D tex, int i) {
    int w = textureSize(tex, 0).x;
    return texelFetch(tex, ivec2(i % w, i / w), 0);
}

vec3 radiance(int i, vec3 dir) {
    float x=dir.x, y=dir.y, z=dir.z;
    float b[16]=float[16](0.28209479, -0.48860251*y, 0.48860251*z, -0.48860251*x,
        1.09254843*x*y, -1.09254843*y*z, 0.31539157*(3.*z*z-1.), -1.09254843*x*z, 0.54627422*(x*x-y*y),
        -0.59004359*y*(3.*x*x-y*y), 2.89061144*x*y*z, -0.45704580*y*(5.*z*z-1.),
        0.37317633*z*(5.*z*z-3.), -0.45704580*x*(5.*z*z-1.), 1.44530572*z*(x*x-y*y), -0.59004359*x*(x*x-3.*y*y));
    vec3 rgb=vec3(.5);
    for(int k=0;k<4;k++){
        vec4 a=readTex(harmonics,12*i+3*k), c=readTex(harmonics,12*i+3*k+1), d=readTex(harmonics,12*i+3*k+2);
        rgb+=b[4*k]*a.xyz+b[4*k+1]*vec3(a.w,c.xy)+b[4*k+2]*vec3(c.zw,d.x)+b[4*k+3]*d.yzw;
    }
    return max(rgb,vec3(0.));
}
void main() {
    int i=int(index);
    vec4 origin=readTex(geometry,3*i), a=readTex(geometry,3*i+1), b=readTex(geometry,3*i+2);
    mat4 joint=joints[int(origin.w)];
    vec4 world=joint*vec4(origin.xyz,1.);
    vec4 v=view*world, clip=projection*v;
    if (clip.w<=0. || abs(clip.z)>clip.w) { gl_Position=vec4(2.,2.,2.,1.); return; }
    mat3 cov=mat3(a.x,a.y,a.z,a.y,b.x,b.y,a.z,b.y,b.z);
    mat3 basis=mat3(view)*mat3(joint);
    mat3 vcov=basis*cov*transpose(basis);
    float depth=-v.z;
    vec2 focal=.5*viewport*vec2(projection[0][0],projection[1][1]);
    vec3 jx=focal.x/depth*vec3(1.,0.,v.x/depth), jy=focal.y/depth*vec3(0.,1.,v.y/depth);
    float xx=dot(jx,vcov*jx)+.3, yy=dot(jy,vcov*jy)+.3, xy=dot(jx,vcov*jy);
    float mid=.5*(xx+yy), gap=length(vec2(.5*(xx-yy),xy));
    float theta=.5*atan(2.*xy,xx-yy+1e-12);
    vec2 axis=vec2(cos(theta),sin(theta));
    local=3.0*corner;
    vec2 offset=axis*sqrt(mid+gap)*local.x+vec2(-axis.y,axis.x)*sqrt(max(.01,mid-gap))*local.y;
    gl_Position=vec4(clip.xy+2.*offset/viewport*clip.w,clip.zw);
    vec3 rgb=radiance(i,normalize(world.xyz-eye));
    if(int(origin.w)==highlightedPart) rgb=mix(rgb,vec3(.12,.63,.80),.45);
    color=vec4(rgb,a.w);
}`;
const fragmentSource = `#version 300 es
precision highp float;
in vec2 local;
flat in vec4 color;
out vec4 pixel;
void main() {
    float alpha=min(.99,color.a*exp(-.5*dot(local,local)));
    if(alpha<1./255.) discard;
    pixel=vec4(color.rgb,alpha);
}`;

function compileProgram(gl) {
    const program=gl.createProgram();
    for (const [type,source] of [[gl.VERTEX_SHADER,vertexSource],[gl.FRAGMENT_SHADER,fragmentSource]]) {
        const shader=gl.createShader(type);
        gl.shaderSource(shader,source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
        gl.attachShader(program,shader);
        gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    return program;
}

function makeRenderer(canvas) {
    const gl=canvas.getContext('webgl2',{alpha:false,depth:false,antialias:false});
    if (!gl) throw Error('WebGL 2 is required for interactive rendering.');
    const program=compileProgram(gl);
    gl.useProgram(program);
    const u=Object.fromEntries(['view','projection','joints[0]','eye','viewport','geometry','harmonics','highlightedPart']
        .map(key=>[key,gl.getUniformLocation(program,key)]));
    const quad=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,quad);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
    const orderBuffer=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,orderBuffer);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribIPointer(1,1,gl.UNSIGNED_INT,0,0);
    gl.vertexAttribDivisor(1,1);
    gl.uniform1i(u.geometry,0);
    gl.uniform1i(u.harmonics,1);
    gl.clearColor(1,1,1,1);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
    const textures=[gl.createTexture(),gl.createTexture()];
    const A=window.ArtScene;
    const camera=new A.PerspectiveCamera(34,1,.01,100);
    camera.up.set(0,0,1);
    const controls=new A.OrbitControls(camera,canvas);
    controls.enableDamping=false;
    // At rest, render only in response to a camera, viewport or pose change.
    controls.addEventListener('change',schedule);
    let frame=0, data, model, poses, highlightedPart=-1, depths, order, matrices, transforms;
    const bins=new Uint32Array(16384);
    function schedule() {
        if (!frame) frame=requestAnimationFrame(draw);
    }
    function texture(unit,values,internal,type) {
        const width=Math.min(2048,gl.getParameter(gl.MAX_TEXTURE_SIZE));
        const height=Math.ceil(values.length/(4*width));
        const padded=new values.constructor(height*width*4);
        padded.set(values);
        gl.activeTexture(gl.TEXTURE0+unit);
        gl.bindTexture(gl.TEXTURE_2D,textures[unit]);
        gl.texImage2D(gl.TEXTURE_2D,0,internal,width,height,0,gl.RGBA,type,padded);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
    }
    function reset(){
        if (!model) return;
        const radius=model.radius;
        camera.near=radius/100;
        camera.far=radius*100;
        controls.target.fromArray(model.center);
        camera.position.set(-1.35,-1,.85).normalize().multiplyScalar(radius*3.45).add(controls.target);
        controls.minDistance=radius*.24;
        controls.maxDistance=radius*12;
        controls.update();
        schedule();
    }
    function load(info,bytes){
        const n=info.count;
        if (bytes.byteLength!==144*n || info.parts.length>32) throw Error('Incomplete reconstruction data.');
        model=info;
        data=new Float32Array(bytes,0,n*12);
        texture(0,data,gl.RGBA32F,gl.FLOAT);
        texture(1,new Uint16Array(bytes,n*48),gl.RGBA16F,gl.HALF_FLOAT);
        depths=new Float32Array(n);
        order=new Uint32Array(n);
        matrices=new Float32Array(16*info.parts.length);
        transforms=info.parts.map(()=>new A.Group());
        poses=new Float32Array(info.parts.length);
        highlightedPart=-1;
        reset();
        cancelAnimationFrame(frame);
        draw();
        if (gl.getError()!==gl.NO_ERROR || gl.isContextLost()) {
            throw Error('Could not draw the interactive reconstruction.');
        }
    }
    function updateJoints(){
        model.parts.forEach((joint,i)=>{
            const group=transforms[i],pose=poses[i];
            if(joint.kind==='slide') group.position.fromArray(joint.travel).multiplyScalar(pose);
            if(joint.kind==='hinge'){
                group.quaternion.setFromAxisAngle(new A.Vector3(...joint.axis).normalize(),joint.angle*pose);
                const pivot=new A.Vector3(...joint.pivot);
                group.position.copy(pivot).applyQuaternion(group.quaternion).negate().add(pivot);
            }
            group.updateMatrix();
            matrices.set(group.matrix.elements,16*i);
        });
    }
    // Sort by camera-space depth after articulation. Counting sort keeps dragging responsive.
    function depthOrder() {
        const n=model.count, view=camera.matrixWorldInverse.elements;
        const planes=model.parts.map((part,k)=>{
            const m=matrices.subarray(16*k,16*k+16);
            return [0,4,8,12].map(j=>m[j]*view[2]+m[j+1]*view[6]+m[j+2]*view[10]+m[j+3]*view[14]);
        });
        let min=Infinity,max=-Infinity;
        for(let i=0;i<n;i++){
            const j=12*i,p=planes[data[j+3]];
            const d=p[0]*data[j]+p[1]*data[j+1]+p[2]*data[j+2]+p[3];
            depths[i]=d;min=Math.min(min,depths[i]);max=Math.max(max,depths[i]);
        }
        const scale=(bins.length-1)/(max-min||1);
        bins.fill(0);
        for(let i=0;i<n;i++){
            const bin=Math.min(bins.length-1,Math.floor((depths[i]-min)*scale));
            depths[i]=bin;bins[bin]++;
        }
        let sum=0;
        for(let i=0;i<bins.length;i++){ const count=bins[i];bins[i]=sum;sum+=count; }
        for(let i=0;i<n;i++) order[bins[depths[i]]++]=i;
        gl.bufferData(gl.ARRAY_BUFFER,order,gl.DYNAMIC_DRAW);
    }
    function draw(){
        frame=0;
        if(!model) return;
        const ratio=Math.min(devicePixelRatio,1.5);
        const w=Math.round(canvas.clientWidth*ratio), h=Math.round(canvas.clientHeight*ratio);
        if(!w||!h) return;
        if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
        camera.aspect=w/h;
        camera.fov=2*Math.atan(Math.tan(17*Math.PI/180)/Math.min(1,w/h))*180/Math.PI;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
        updateJoints();
        depthOrder();
        gl.viewport(0,0,w,h);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform1i(u.highlightedPart,highlightedPart);
        gl.uniform2f(u.viewport,w,h);
        gl.uniform3f(u.eye,camera.position.x,camera.position.y,camera.position.z);
        gl.uniformMatrix4fv(u.view,false,camera.matrixWorldInverse.elements);
        gl.uniformMatrix4fv(u.projection,false,camera.projectionMatrix.elements);
        gl.uniformMatrix4fv(u['joints[0]'],false,matrices);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,model.count);
    }
    const observer=new ResizeObserver(schedule);
    observer.observe(canvas);
    function dispose() {
        cancelAnimationFrame(frame);
        observer.disconnect();
        controls.removeEventListener('change',schedule);
        controls.dispose();
    }
    return {load,reset,dispose,setPose(index,value){poses[index]=value;schedule();},
        highlight(index){highlightedPart=index;schedule();}};
}

const gallery=document.querySelector('#objects');
const canvas=gallery.querySelector('canvas');
const buttons=[...gallery.querySelectorAll('[data-object]')];
const status=gallery.querySelector('[role=status]');
const play=gallery.querySelector('.play');
const panel=gallery.querySelector('.joint-panel');
const rows=panel.querySelector('.joint-rows');
const preview=gallery.querySelector('.object-preview');
let tracks=[];
const reset=gallery.querySelector('.reset');
const label=gallery.querySelector('.selection');
// Classic scripts can read sibling files when index.html is opened from disk.
function readLocalModel(url,signal){
    return new Promise((resolve,reject)=>{
        signal.throwIfAborted();
        const tag=document.createElement('script');
        const clean=()=>{
            signal.removeEventListener('abort',abort);
            tag.remove();
        };
        const abort=()=>{
            clean();
            reject(new DOMException('Selection changed','AbortError'));
        };
        tag.onload=()=>{
            clean();
            try {
                const raw=atob(tag.payload);
                const data=new Uint8Array(raw.length);
                for(let i=0;i<raw.length;i++) data[i]=raw.charCodeAt(i);
                resolve(data.buffer);
            } catch(error){reject(error);}
        };
        tag.onerror=()=>{clean();reject(new Error('Could not read the local reconstruction.'));};
        tag.src=url;
        signal.addEventListener('abort',abort,{once:true});
        document.head.append(tag);
    });
}

let renderer,request,started=false,animation=0,active;
function stop(){
    cancelAnimationFrame(animation);
    animation=0;
    play.textContent='Play motion';
    play.setAttribute('aria-pressed','false');
}
function setPose(track,value){
    track.slider.value=value;
    renderer.setPose(track.index,track.slider.valueAsNumber);
}
function showParts(model){
    const parts=model.parts.map((part,index)=>({part,index}))
        .filter(({part})=>part.kind!=='fixed')
        .sort((a,b)=>Number(a.part.gtLink.slice(5))-Number(b.part.gtLink.slice(5)));
    tracks=parts.map(({part,index})=>{
        const row=document.createElement('label');
        row.className='joint-row';
        const slider=document.createElement('input');
        Object.assign(slider,{type:'range',min:'0',max:'1',step:'0.001',value:'0'});
        row.append(part.name,slider);
        rows.append(row);
        slider.addEventListener('input',()=>{stop();renderer.setPose(index,slider.valueAsNumber);});
        slider.addEventListener('focus',()=>renderer.highlight(index));
        slider.addEventListener('blur',()=>renderer.highlight(-1));
        return {index,slider};
    });
    panel.open=true;
    panel.hidden=false;
}
async function choose(button){
    started=true;
    request?.abort();
    const pending=new AbortController();
    request=pending;
    stop();
    buttons.forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
    active=button;
    label.textContent=button.dataset.label;
    preview.src=button.dataset.preview;
    preview.alt=button.dataset.label+' reconstruction';
    preview.hidden=false;
    panel.hidden=true;
    rows.replaceChildren();
    tracks=[];
    play.disabled=reset.disabled=true;
    canvas.style.visibility='hidden';
    status.textContent='Loading reconstruction…';
    try {
        const model=window.projectModels.find(item=>item.scene===button.dataset.object);
        const bytes=await readLocalModel('media/gaussians/'+model.file,pending.signal);
        if(pending.signal.aborted) return;
        renderer??=makeRenderer(canvas);
        renderer.load(model,bytes);
        preview.hidden=true;
        canvas.style.visibility='visible';
        status.textContent='';
        showParts(model);
        play.disabled=reset.disabled=false;
    } catch(err){
        if(pending.signal.aborted) return;
        console.error(err);
        status.textContent=err.message.includes('WebGL')?err.message:'Interactive view unavailable. Select the object to retry.';
    }
}
buttons.forEach(b=>b.addEventListener('click',()=>choose(b)));
reset.addEventListener('click',()=>renderer.reset());
play.addEventListener('click',()=>{
    if(animation){stop();return;}
    for(const track of tracks) setPose(track,0);
    const start=performance.now();
    let last=0;
    function step(time){
        if(time-last>=33){
            const pose=(1-Math.cos((time-start)*Math.PI/2200))/2;
            for(const track of tracks) setPose(track,pose);
            last=time;
        }
        animation=requestAnimationFrame(step);
    }
    play.textContent='Pause motion';
    play.setAttribute('aria-pressed','true');
    animation=requestAnimationFrame(step);
});
new IntersectionObserver(([entry])=>{
    if(entry.isIntersecting&&!started) choose(buttons[0]);
    if(!entry.isIntersecting) stop();
},{rootMargin:'160px'}).observe(gallery);
document.addEventListener('visibilitychange',()=>{if(document.hidden) stop();});
canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();request?.abort();stop();renderer?.dispose();renderer=null;
    panel.hidden=true;preview.hidden=false;play.disabled=reset.disabled=true;status.textContent='Restoring graphics…';});
canvas.addEventListener('webglcontextrestored',()=>{renderer=null;choose(active||buttons[0]);});

})();
