// (1) Procedural noise and (8) caustics, shared by every shader.
export const NOISE = /* glsl */ `
float hash21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float hash31(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vnoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x),f.y); }
float vnoise3(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(hash31(i),hash31(i+vec3(1,0,0)),f.x),mix(hash31(i+vec3(0,1,0)),hash31(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash31(i+vec3(0,0,1)),hash31(i+vec3(1,0,1)),f.x),mix(hash31(i+vec3(0,1,1)),hash31(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*vnoise(p); p=mat2(1.6,1.2,-1.2,1.6)*p+7.3; a*=.5; } return s; }
`;
export const CAUSTIC = /* glsl */ `
float caustic(vec2 uv,float time){
  vec2 p=mod(uv*6.28318,6.28318)-250., i=p; float c=1.;
  for(int n=0;n<4;n++){ float t=time*(1.-3.5/float(n+1));
    i=p+vec2(cos(t-i.x)+sin(t+i.y),sin(t-i.y)+cos(t+i.x));
    c+=1./length(vec2(p.x/(sin(i.x+t)/.005),p.y/(cos(i.y+t)/.005))); }
  c=1.17-pow(c/4.,1.4); return pow(abs(c),8.);
}`;
export const LAMPS = 6;
/** Uniforms every patched material shares. */
export const SHARED = /* glsl */ `
uniform float uTime,uRain; uniform vec3 uMoonDir,uMoonCol; uniform vec3 uLampP[${LAMPS}],uLampC[${LAMPS}];
varying vec3 vWPos;
${NOISE}${CAUSTIC}
vec3 lampLight(vec3 P,vec3 N){ vec3 s=vec3(0.); for(int i=0;i<${LAMPS};i++){ vec3 d=uLampP[i]-P; float q=dot(d,d); s+=uLampC[i]*max(0.,dot(N,d)/sqrt(q)*.8+.2)*30./(q+14.); } return s; }
`;
