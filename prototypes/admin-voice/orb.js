export function createOrb(canvas) {
  const gl = canvas.getContext("webgl", { alpha: true, antialias: true });
  let state = "ready";
  if (!gl) {
    const c = canvas.getContext("2d");
    if (c) {
      const g = c.createRadialGradient(220, 190, 10, 270, 270, 220);
      g.addColorStop(0, "#e45e4c");
      g.addColorStop(0.65, "#a62827");
      g.addColorStop(1, "#300c0b");
      c.fillStyle = g;
      c.beginPath();
      c.arc(270, 270, 220, 0, Math.PI * 2);
      c.fill();
    }
    return (s) => {
      state = s;
    };
  }
  const vertex = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";
  const fragment = `precision highp float;uniform float t;uniform float energy;uniform vec2 size;
 float hash(vec3 p){p=fract(p*.3183099+vec3(.1,.2,.3));p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
 float noise(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
 float fbm(vec3 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*noise(p);p=p*2.03+vec3(2.1,1.3,3.2);a*=.5;}return s;}
 void main(){vec2 uv=(gl_FragCoord.xy/size-.5)*2.35;float r=length(uv);float edge=1.-smoothstep(.94,1.0,r);if(r>1.02){gl_FragColor=vec4(0.);return;}float z=sqrt(max(0.,1.-r*r));vec3 p=vec3(uv,z);float angle=.6*sin(p.y*3.+t*.15)+t*.06;mat2 rot=mat2(cos(angle),-sin(angle),sin(angle),cos(angle));p.xy=rot*p.xy;vec3 q=vec3(fbm(p*3.+t*.12),fbm(p*3.+vec3(5,2,1)-t*.09),fbm(p*3.+vec3(1,5,2)));float f=fbm(p*2.4+q*2.8+vec3(0,t*.08,0));float ribbons=pow(1.-abs(sin((f+p.y*.1)*11.)),3.);float light=.38+.62*max(0.,dot(normalize(vec3(uv,z)),normalize(vec3(-.6,.7,1.))));vec3 col=mix(vec3(.16,.015,.018),vec3(.79,.10,.07),f)*light;col+=ribbons*vec3(.49,.075,.045)*(.6+energy*.4);col+=pow(1.-z,4.)*vec3(.55,.07,.035);col+=pow(max(0.,dot(normalize(vec3(uv,z)),normalize(vec3(-.6,.8,.3)))),20.)*vec3(.24,.05,.03);gl_FragColor=vec4(col,edge);}`;
  function shader(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  }
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, vertex));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(program);
  gl.useProgram(program);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW,
  );
  const pos = gl.getAttribLocation(program, "p");
  gl.enableVertexAttribArray(pos);
  gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
  const time = gl.getUniformLocation(program, "t"),
    energy = gl.getUniformLocation(program, "energy");
  gl.uniform2f(
    gl.getUniformLocation(program, "size"),
    canvas.width,
    canvas.height,
  );
  gl.viewport(0, 0, canvas.width, canvas.height);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let last = 0,
    phase = 0;
  function frame(ms) {
    if (ms - last > 32) {
      phase +=
        (ms - last) *
        0.001 *
        (state === "speaking" ? 1.5 : state === "listening" ? 1 : 0.35);
      last = ms;
      if (canvas.offsetParent !== null) {
        gl.uniform1f(time, reduced.matches ? 0 : phase);
        gl.uniform1f(energy, state === "ready" ? 0 : 1);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return (s) => {
    state = s;
  };
}
